#!/usr/bin/env node
// A message insert must not fail because an Operator account is deleted at the same moment (found by CI run 46949746455 of PR #185, 2 Dec 2026).
//
//   node scripts/operator-fanout-race-test.js            the function as the repository has it (sql/082 applied): must save every message; exits 0
//   node scripts/operator-fanout-race-test.js --no-lock  CONTROL: the function as it was before sql/082: must lose the message (exits 0 only when the race is seen)
//
// WHAT HAPPENED. A message from a member fires trg_notify_new_message, which calls notify_operators (sql/002_updates.sql): ONE
// `insert into notifications ... select ... from profiles where role = 'operator' and status = 'approved'`. The foreign key
// notifications.user_id -> profiles(id) is checked at the end of that statement. If another session deletes one of those Operator
// profiles (committing) between the statement's read of profiles and that check, the whole insert fails with
// `notifications_user_id_fkey`, and the member's message is not saved. The browser suite hit it on the machine that inserted a message while
// another machine's teardown was deleting its test Operators.
//
// HOW IT IS SHOWN. On a throwaway local PostgreSQL only (scripts/pg-harness.js), each round: one session inserts a message from a member
// while a second session deletes an Operator (auth user, which cascades to its profile) 150 ms later. The window between the read and the
// foreign key check is microseconds, far too narrow to hit reliably, so the scratch database gets a trigger that pauses 400 ms before each
// notification row is stored: the only thing it changes is how WIDE the window is, not what happens in it. A repeat is only a repeat of the
// same interleaving. Expected:
//   --no-lock (control)  the message insert FAILS with notifications_user_id_fkey in every round
//   default (sql/082)    the message insert succeeds, and the delete WAITS for it (it is not refused)
// The default run also shows that two Operators deleted at the same moment do not deadlock against a message insert, and that the
// registration caller (a new pending member) is protected the same way.
//
// It is not part of `npm run test:sql` (that uses one connection) nor of the prepush run.

'use strict';

const { start } = require('./pg-harness');

const ROUNDS = 6;
const NO_LOCK = process.argv.includes('--no-lock');
const PAUSE_MS = 400;
const DELETE_AFTER_MS = 150;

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

let pgHandle = null;
(async () => {
  const pg = await start({ quiet: true });
  pgHandle = pg;
  const admin = pg.client;

  // A member who sends the messages.
  await admin.query(`select public.test_invite('fanout-member@example.invalid')`);
  await admin.query(`insert into auth.users (id, email, raw_user_meta_data) values
    ('fa0e0000-0001-4001-8001-000000000001'::uuid, 'fanout-member@example.invalid', jsonb_build_object('first_name','Mia','last_name','Member'))`);
  await admin.query(`update public.profiles set status = 'approved' where email = 'fanout-member@example.invalid'`);
  const member = (await admin.query(`select id from public.profiles where email = 'fanout-member@example.invalid'`)).rows[0].id;

  // The only change to the throwaway database that is not the function under test: a pause before each notification row is stored.
  await admin.query(`
    create function public.race_pause() returns trigger language plpgsql as $$
    begin perform pg_sleep(${PAUSE_MS} / 1000.0); return new; end $$;
    create trigger race_pause before insert on public.notifications for each row execute function public.race_pause();`);
  if (NO_LOCK) {
    await admin.query(OLD_FUNCTION);
    console.log('CONTROL: notify_operators as it was before sql/082 (no lock)');
  } else {
    const locked = (await admin.query(`select prosrc ~* 'for key share of p' as l from pg_proc where proname = 'notify_operators' and pronamespace = 'public'::regnamespace`)).rows[0].l;
    if (!locked) { console.log('ERROR: the repository function has no key-share lock; sql/082 is not applied by the harness'); process.exit(3); }
    console.log('REPOSITORY: notify_operators with sql/082 (for key share on the Operator rows it notifies)');
  }

  let failed = 0, saved = 0, waited = 0;
  for (let round = 1; round <= ROUNDS; round++) {
    const email = `fanout-op-${round}@example.invalid`;
    const uid = `fa0e0000-0002-4002-8002-${String(round).padStart(12, '0')}`;
    await admin.query(`select public.test_invite($1)`, [email]);
    await admin.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1::uuid, $2, jsonb_build_object('first_name','Olga','last_name','Op'))`, [uid, email]);
    await admin.query(`update public.profiles set role = 'operator', status = 'approved' where email = $1`, [email]);

    const a = await pg.newClient();
    const b = await pg.newClient();
    const sender = a.query(`insert into public.messages (sender_id, body, status) values ($1, $2, 'pending_review')`, [member, `race ${round}`])
      .then(() => 'OK', (e) => 'ERR ' + e.message);
    await new Promise((r) => setTimeout(r, DELETE_AFTER_MS));
    const t0 = Date.now();
    const deleter = b.query(`delete from auth.users where id = $1::uuid`, [uid])
      .then(() => ({ result: 'deleted', ms: Date.now() - t0 }), (e) => ({ result: 'ERR ' + e.message, ms: Date.now() - t0 }));
    // The wait is shown by the database itself, not a stopwatch: a third connection sees the delete blocked on a lock while the insert is in flight.
    await new Promise((r) => setTimeout(r, 100));
    const sawWait = Number((await admin.query(`select count(*) c from pg_stat_activity where wait_event_type = 'Lock' and query ilike 'delete from auth.users%'`)).rows[0].c) > 0;
    const [messageResult, deleteResult] = await Promise.all([sender, deleter]);

    const isFk = /notifications_user_id_fkey/.test(messageResult);
    if (messageResult === 'OK') saved++;
    else if (isFk) failed++;
    if (sawWait) waited++;
    console.log(`round ${round}: message ${messageResult.slice(0, 90)} | delete ${deleteResult.result} after ${deleteResult.ms} ms`);

    // Operators of earlier rounds are gone; leave nothing for the next round to notify.
    await admin.query(`delete from public.messages where body = $1`, [`race ${round}`]);
    await admin.query(`delete from auth.users where id = $1::uuid`, [uid]);
  }

  console.log(`\nrounds: ${ROUNDS}, message saved: ${saved}, message refused by the foreign key: ${failed}, delete had to wait for the insert: ${waited}`);
  let extraOk = true;
  if (!NO_LOCK) {
    // (1) Two Operators deleted at the same moment while a message insert is in flight: no deadlock, every statement completes.
    const ops = [];
    for (const n of [1, 2]) {
      const email = `fanout-two-${n}@example.invalid`, uid = `fa0e0000-0003-4003-8003-${String(n).padStart(12, '0')}`;
      await admin.query(`select public.test_invite($1)`, [email]);
      await admin.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1::uuid, $2, jsonb_build_object('first_name','Two','last_name','Op'))`, [uid, email]);
      await admin.query(`update public.profiles set role = 'operator', status = 'approved' where email = $1`, [email]);
      ops.push(uid);
    }
    const [c1, c2, c3] = [await pg.newClient(), await pg.newClient(), await pg.newClient()];
    const send = c1.query(`insert into public.messages (sender_id, body, status) values ($1, 'two deletes', 'pending_review')`, [member]).then(() => 'OK', (e) => 'ERR ' + e.message);
    await new Promise((r) => setTimeout(r, DELETE_AFTER_MS));
    const del = (c, uid) => c.query(`delete from auth.users where id = $1::uuid`, [uid]).then(() => 'deleted', (e) => 'ERR ' + e.message);
    const res = await Promise.all([send, del(c2, ops[0]), del(c3, ops[1])]);
    const two = res[0] === 'OK' && res[1] === 'deleted' && res[2] === 'deleted';
    console.log(`two simultaneous Operator deletes: message ${res[0].slice(0, 60)} | deletes ${res[1]}, ${res[2]} -> ${two ? 'no deadlock, nothing refused' : 'PROBLEM'}`);
    extraOk = extraOk && two;
    await admin.query(`delete from public.messages where body = 'two deletes'`);

    // (2) The registration caller: a new pending member registers while an Operator is deleted.
    const email = 'fanout-op-reg@example.invalid', uid = 'fa0e0000-0004-4004-8004-000000000001';
    await admin.query(`select public.test_invite($1)`, [email]);
    await admin.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1::uuid, $2, jsonb_build_object('first_name','Reg','last_name','Op'))`, [uid, email]);
    await admin.query(`update public.profiles set role = 'operator', status = 'approved' where email = $1`, [email]);
    const r1 = await pg.newClient(), r2 = await pg.newClient();
    await admin.query(`select public.test_invite('fanout-newcomer@example.invalid')`);
    const reg = r1.query(`insert into auth.users (id, email, raw_user_meta_data) values ('fa0e0000-0005-4005-8005-000000000001'::uuid, 'fanout-newcomer@example.invalid', jsonb_build_object('first_name','New','last_name','Comer'))`).then(() => 'OK', (e) => 'ERR ' + e.message);
    await new Promise((r) => setTimeout(r, DELETE_AFTER_MS));
    const rd = del(r2, uid);
    const rres = await Promise.all([reg, rd]);
    const regOk = rres[0] === 'OK' && rres[1] === 'deleted';
    console.log(`registration while an Operator is deleted: registration ${rres[0].slice(0, 60)} | delete ${rres[1]} -> ${regOk ? 'fine' : 'PROBLEM'}`);
    extraOk = extraOk && regOk;
  }

  await pg.stop();
  if (!NO_LOCK) {
    const ok = saved === ROUNDS && failed === 0 && waited === ROUNDS && extraOk;
    console.log(ok ? 'PASS: with the lock the message is saved every time, the delete waits for it (it is not refused), two deletes do not deadlock, registration is protected.'
                   : 'FAIL: the repository function does not hold.');
    process.exit(ok ? 0 : 1);
  }
  console.log(failed === ROUNDS ? `CONTROL OK: without the lock the message was lost in ${failed} of ${ROUNDS} rounds (the race is real and the script sees it).`
                                : `CONTROL FAILED: the race was seen in ${failed} of ${ROUNDS} rounds; the default run proves nothing until it is.`);
  process.exit(failed === ROUNDS ? 0 : 1);
})().catch(async (e) => { console.error('ERROR', e.message); try { if (pgHandle) await pgHandle.stop(); } catch (_) {} process.exit(3); });
