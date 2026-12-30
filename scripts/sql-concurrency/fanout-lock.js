'use strict';
// The proof of Item 133 (docs/CHECKLIST.md): the Operator fan-out lock of sql/082. It needs SEVERAL database sessions at the same moment (one
// inserting a message while another removes an Operator), which a .sql file run on one connection cannot do, so it is a second kind of suite in
// scripts/run-sql-tests.js: it receives the harness, runs against the same throwaway PostgreSQL, and prints its assertions in exactly the form
// the checklist table reads ("  PASS  Tn Item133 ..."). The nightly scripts/operator-fanout-race-test.js runs the very same code.
//
// THE RACE. A member's message (or registration) fires a trigger that calls notify_operators(): ONE statement that reads every approved Operator
// profile and inserts one notification each. The foreign key notifications.user_id -> profiles(id) is checked at the END of that statement. If
// another session removes one of those Operator profiles and commits in between, the whole statement fails and the member's message is not
// saved. That window is microseconds, so a pause trigger (only for the test's own Operators) widens it to 400 ms; it changes how WIDE the
// window is, not what happens in it. sql/082 adds `for key share` to the SELECT: the removal then WAITS for the insert instead of breaking it.
//
// THE NEGATIVE CONTROL. SQL_TEST_FANOUT_CONTROL=no-lock puts the pre-082 function (sql/002's text, no lock) in place first: the same assertions
// must FAIL (the message is lost, nothing waits). T5 is the same race in generate_matches_for_listing (sql/123); its control puts sql/108's text back. scripts/check-fanout-control.js runs exactly that and requires it.

const ROUNDS = 6;
const PAUSE_MS = 400;

const NAMES = [
  'T1 Item133 the message insert succeeded in every round while an Operator was removed during it',
  'T2 Item133 each Operator removal waited for the message insert (a lock wait the database shows) and then went through',
  'T3 Item133 two Operators removed at the same moment did not deadlock or refuse a message insert',
  'T4 Item133 a registration succeeded while an Operator was removed at the same moment',
  'T5 Item133 a listing that finds a match was saved while an Operator was removed at the same moment',
];

const OLD_FUNCTION = `
create or replace function public.notify_operators(p_type text, p_message text, p_related_id uuid default null)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.notifications (user_id, type, message, related_id)
  select p.id, p_type, p_message, p_related_id
  from public.profiles p
  where p.role = 'operator' and p.status = 'approved';
$$;`;

const sqlFile = (name) => require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'sql', name), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const uid = (kind, n) => `fa0e0000-000${kind}-400${kind}-800${kind}-${String(n).padStart(12, '0')}`;

/** Runs the four assertions. pg is the harness ({ client, newClient }). Returns { names, results: [{ name, passed, detail }], log: [lines], stats }. */
// Not a stopwatch: wait until the database SHOWS some session asleep in the pause trigger (it holds its key-share lock by then), up to 10 s.
async function insertIsPaused(admin) {
  for (let i = 0; i < 200; i++) {
    const n = Number((await admin.query("select count(*) c from pg_stat_activity where wait_event = 'PgSleep'")).rows[0].c);
    if (n > 0) return true;
    await sleep(50);
  }
  return false;
}

// How many removals the database shows waiting on a lock; polled (up to 1.5 s) until at least one shows, so a slow machine does not decide the answer.
async function lockWaiters(admin) {
  let n = 0;
  for (let i = 0; i < 30 && n === 0; i++) {
    n = Number((await admin.query("select count(*) c from pg_stat_activity where wait_event_type = 'Lock' and query ilike 'delete from auth.users%'")).rows[0].c);
    if (n === 0) await sleep(50);
  }
  return n;
}

async function run(pg, { control = process.env.SQL_TEST_FANOUT_CONTROL || '' } = {}) {
  const noLock = control === 'no-lock';
  const admin = pg.client;
  const log = [];
  const made = { users: [], messages: [] };
  const operator = async (id, email) => {
    await admin.query('select public.test_invite($1)', [email]);
    await admin.query("insert into auth.users (id, email, raw_user_meta_data) values ($1::uuid, $2, jsonb_build_object('first_name','Olga','last_name','Op'))", [id, email]);
    await admin.query("update public.profiles set role = 'operator', status = 'approved' where email = $1", [email]);
    await admin.query('insert into public.fanout_targets (id) select id from public.profiles where email = $1', [email]);
    made.users.push(id);
  };
  const message = (client, member, body) => client.query("insert into public.messages (sender_id, body, status) values ($1, $2, 'pending_review')", [member, body]).then(() => 'OK', (e) => 'ERR ' + e.message);
  const del = (client, id) => client.query('delete from auth.users where id = $1::uuid', [id]).then(() => 'deleted', (e) => 'ERR ' + e.message);

  try {
    if (noLock) { await admin.query(OLD_FUNCTION); await admin.query(sqlFile('revert/123_match_notice_lock_revert.sql')); log.push('CONTROL: notify_operators as it was before sql/082 and the matches as before sql/123 (no lock)'); }
    else {
      const locked = (await admin.query("select prosrc ~* 'for key share of p' as l from pg_proc where proname = 'notify_operators' and pronamespace = 'public'::regnamespace")).rows[0].l;
      if (!locked) throw new Error('the repository function has no key-share lock: sql/082 is not applied');
      await admin.query(sqlFile('123_match_notice_lock.sql'));   // sql/tests/81 runs sql/108 again, which carries this function without the lock
      log.push('REPOSITORY: notify_operators with sql/082 (for key share on the Operator rows it notifies)');
    }

    // A member who sends the messages, and the pause (only for this test's own Operators, so Operators left by other suites cost nothing).
    await admin.query("select public.test_invite('fanout-member@example.invalid')");
    await admin.query("insert into auth.users (id, email, raw_user_meta_data) values ($1::uuid, 'fanout-member@example.invalid', jsonb_build_object('first_name','Mia','last_name','Member'))", [uid(1, 1)]);
    made.users.push(uid(1, 1));
    await admin.query("update public.profiles set status = 'approved' where email = 'fanout-member@example.invalid'");
    const member = (await admin.query("select id from public.profiles where email = 'fanout-member@example.invalid'")).rows[0].id;
    await admin.query(`
      create table public.fanout_targets (id uuid primary key);
      create function public.fanout_pause() returns trigger language plpgsql as $$
      begin if exists (select 1 from public.fanout_targets t where t.id = new.user_id) then perform pg_sleep(${PAUSE_MS} / 1000.0); end if; return new; end $$;
      create trigger fanout_pause before insert on public.notifications for each row execute function public.fanout_pause();`);

    // T1 + T2: one message insert in flight, an Operator removed during it, six rounds.
    let saved = 0, refused = 0, waited = 0, wentThrough = 0;
    for (let round = 1; round <= ROUNDS; round++) {
      const id = uid(2, round);
      await operator(id, `fanout-op-${round}@example.invalid`);
      const a = await pg.newClient(); const b = await pg.newClient();
      const sender = message(a, member, `fanout race ${round}`);
      if (!(await insertIsPaused(admin))) log.push(`round ${round}: the insert never reached the pause (10 s)`);
      const t0 = Date.now();
      const deleter = del(b, id).then((r) => ({ r, ms: Date.now() - t0 }));
      const sawWait = (await lockWaiters(admin)) > 0;   // the wait is shown by the database, not a stopwatch
      const [m, d] = await Promise.all([sender, deleter]);
      if (m === 'OK') saved++; else if (/notifications_user_id_fkey/.test(m)) refused++;
      if (sawWait) waited++;
      if (d.r === 'deleted') wentThrough++;
      log.push(`round ${round}: message ${m.slice(0, 90)} | delete ${d.r} after ${d.ms} ms | lock wait seen: ${sawWait ? 'yes' : 'no'}`);
      await admin.query('delete from public.messages where body = $1', [`fanout race ${round}`]);
      await admin.query('delete from auth.users where id = $1::uuid', [id]);   // already gone when the delete went through
    }
    log.push(`rounds: ${ROUNDS}, message saved: ${saved}, refused by the foreign key: ${refused}, removal waited: ${waited}, removal went through: ${wentThrough}`);

    // T3: two Operators removed at the same moment while a message insert is in flight.
    const ops = [uid(3, 1), uid(3, 2)];
    await operator(ops[0], 'fanout-two-1@example.invalid'); await operator(ops[1], 'fanout-two-2@example.invalid');
    const [c1, c2, c3] = [await pg.newClient(), await pg.newClient(), await pg.newClient()];
    const send = message(c1, member, 'fanout two deletes');
    if (!(await insertIsPaused(admin))) log.push('two removals: the insert never reached the pause (10 s)');
    // The insert takes its key-share locks one Operator row at a time (the pause trigger sits between them), so at this moment the removal of the
    // row it holds waits and the removal of a row it has not reached yet may already be through: at least ONE removal must be seen waiting on a lock
    // (without the lock there is none, and the control run shows 0). Key-share locks never block each other and the removals touch different rows,
    // so neither removal waits on the other: that is why no deadlock is possible, and why they may finish in either order.
    const d2 = del(c2, ops[0]); const d3 = del(c3, ops[1]);
    const waiting = await lockWaiters(admin);
    const two = await Promise.all([send, d2, d3]);
    const twoOk = two[0] === 'OK' && two[1] === 'deleted' && two[2] === 'deleted' && waiting >= 1;
    log.push(`two Operators removed at once: message ${two[0].slice(0, 70)} | removals ${two[1]}, ${two[2]} | removals seen waiting on a lock: ${waiting}`);
    await admin.query("delete from public.messages where body = 'fanout two deletes'");

    // T4: the registration caller.
    await operator(uid(4, 1), 'fanout-op-reg@example.invalid');
    const [r1, r2] = [await pg.newClient(), await pg.newClient()];
    await admin.query("select public.test_invite('fanout-newcomer@example.invalid')");
    const reg = r1.query("insert into auth.users (id, email, raw_user_meta_data) values ($1::uuid, 'fanout-newcomer@example.invalid', jsonb_build_object('first_name','New','last_name','Comer'))", [uid(5, 1)]).then(() => 'OK', (e) => 'ERR ' + e.message);
    made.users.push(uid(5, 1));
    if (!(await insertIsPaused(admin))) log.push('registration: the insert never reached the pause (10 s)');
    const d4 = del(r2, uid(4, 1));
    const regWaiting = await lockWaiters(admin);
    const rr = await Promise.all([reg, d4]);
    const regOk = rr[0] === 'OK' && rr[1] === 'deleted' && regWaiting >= 1;
    log.push(`registration while an Operator is removed: registration ${rr[0].slice(0, 70)} | removal ${rr[1]} | removal seen waiting on a lock: ${regWaiting}`);

    // T5: a listing that meets a request. The function is called by itself, so that no other notice of the same insert holds the lock already.
    const listing = async (type, ref) => (await admin.query(`insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, ${type === 'sell' ? 'origin' : 'destination'},
        status, reference_number, held) values ($1, $2, 'Fanout metal', 10, 'Metric tons', 'FOB', 'Peru', 'available', $3, true) returning id`, [member, type, ref])).rows[0].id;
    const [sell, buy] = [await listing('sell', 'SELL-FANOUT'), await listing('buy', 'BUY-FANOUT')];
    await admin.query('alter table public.listings disable trigger user');
    await admin.query('update public.listings set held = false where id = any($1::uuid[])', [[sell, buy]]);
    await admin.query('alter table public.listings enable trigger user');
    await operator(uid(6, 1), 'fanout-op-match@example.invalid');
    const [m1, m2] = [await pg.newClient(), await pg.newClient()];
    const match = m1.query('select public.generate_matches_for_listing($1)', [sell]).then(() => 'OK', (e) => 'ERR ' + e.message);
    if (!(await insertIsPaused(admin))) log.push('match: the notice never reached the pause (10 s)');
    const d5 = del(m2, uid(6, 1));
    const matchWaiting = await lockWaiters(admin);
    const mm = await Promise.all([match, d5]);
    const matchOk = mm[0] === 'OK' && mm[1] === 'deleted' && matchWaiting >= 1;
    log.push(`match while an Operator is removed: match ${mm[0].slice(0, 90)} | removal ${mm[1]} | removal seen waiting on a lock: ${matchWaiting}`);

    const results = [
      { name: NAMES[0], passed: saved === ROUNDS && refused === 0, detail: `${saved} of ${ROUNDS} saved, ${refused} refused by the foreign key` },
      { name: NAMES[1], passed: waited === ROUNDS && wentThrough === ROUNDS, detail: `${waited} of ${ROUNDS} waited, ${wentThrough} of ${ROUNDS} went through` },
      { name: NAMES[2], passed: twoOk, detail: `${two.map((x) => x.slice(0, 40)).join(' | ')} | ${waiting} removal(s) seen waiting (1 or more needed)` },
      { name: NAMES[3], passed: regOk, detail: `${rr.map((x) => x.slice(0, 40)).join(' | ')} | ${regWaiting} removal(s) seen waiting (1 or more needed)` },
      { name: NAMES[4], passed: matchOk, detail: `${mm.map((x) => x.slice(0, 60)).join(' | ')} | ${matchWaiting} removal(s) seen waiting (1 or more needed)` },
    ];
    return { names: NAMES, results, log, stats: { rounds: ROUNDS, saved, refused, waited, wentThrough } };
  } finally {
    // Everything this suite made is removed, whatever happened: the pause, the helper table, the test's own rows.
    for (const sql of [
      'drop trigger if exists fanout_pause on public.notifications',
      'drop function if exists public.fanout_pause()',
      "delete from public.messages where body like 'fanout %'",
      "delete from public.listings where reference_number in ('SELL-FANOUT', 'BUY-FANOUT')",
      ...made.users.map((id) => `delete from auth.users where id = '${id}'::uuid`),
      "delete from auth.users where email like 'fanout-%@example.invalid'",
      "delete from public.invitations where email like 'fanout-%@example.invalid'",
      'drop table if exists public.fanout_targets',
    ]) { try { await admin.query(sql); } catch { /* best effort: the throwaway database dies with the run */ } }
    if (noLock) { try { await admin.query(sqlFile('082_notify_operators_lock.sql')); await admin.query(sqlFile('123_match_notice_lock.sql')); } catch { /* as above */ } }
  }
}

module.exports = { run, NAMES, ROUNDS };
