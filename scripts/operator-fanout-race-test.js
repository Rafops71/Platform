#!/usr/bin/env node
// A message insert must not fail because an Operator account is deleted at the same moment (found by CI run 46949746455 of PR #185, 2 Dec 2026).
//
//   node scripts/operator-fanout-race-test.js              the function as it is in the repository now
//   node scripts/operator-fanout-race-test.js --candidate  the candidate: the same function with `for key share` on the Operator rows it notifies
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
//   current function    the message insert FAILS with notifications_user_id_fkey in every round   -> this script exits 1 (the race is proven)
//   --candidate         the message insert succeeds, and the delete WAITS for it (it is not refused) -> exits 0
//
// It is not part of `npm run test:sql` (that uses one connection) nor of the prepush run.

'use strict';

const { start } = require('./pg-harness');

const ROUNDS = 6;
const CANDIDATE = process.argv.includes('--candidate');
const PAUSE_MS = 400;
const DELETE_AFTER_MS = 150;

const CANDIDATE_FUNCTION = `
create or replace function public.notify_operators(p_type text, p_message text, p_related_id uuid default null)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.notifications (user_id, type, message, related_id)
  select p.id, p_type, p_message, p_related_id
  from public.profiles p
  where p.role = 'operator' and p.status = 'approved'
  for key share of p;
$$;`;

(async () => {
  const pg = await start({ quiet: true });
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
  if (CANDIDATE) {
    await admin.query(CANDIDATE_FUNCTION);
    console.log('CANDIDATE: notify_operators locks the Operator rows it notifies (for key share)');
  } else {
    console.log('CURRENT: notify_operators as it is in sql/002_updates.sql');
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
    const [messageResult, deleteResult] = await Promise.all([sender, deleter]);

    const isFk = /notifications_user_id_fkey/.test(messageResult);
    if (messageResult === 'OK') saved++;
    else if (isFk) failed++;
    if (deleteResult.ms > PAUSE_MS - DELETE_AFTER_MS - 50) waited++;
    console.log(`round ${round}: message ${messageResult.slice(0, 90)} | delete ${deleteResult.result} after ${deleteResult.ms} ms`);

    // Operators of earlier rounds are gone; leave nothing for the next round to notify.
    await admin.query(`delete from public.messages where body = $1`, [`race ${round}`]);
    await admin.query(`delete from auth.users where id = $1::uuid`, [uid]);
  }

  console.log(`\nrounds: ${ROUNDS}, message saved: ${saved}, message refused by the foreign key: ${failed}, delete had to wait for the insert: ${waited}`);
  await pg.stop();
  if (CANDIDATE) {
    const ok = saved === ROUNDS && failed === 0 && waited === ROUNDS;
    console.log(ok ? 'PASS: with the lock the message is saved every time and the delete waits for it (it is not refused).'
                   : 'FAIL: the candidate does not hold.');
    process.exit(ok ? 0 : 1);
  }
  console.log(failed > 0 ? `RACE PROVEN: the current function lost the message in ${failed} of ${ROUNDS} rounds.`
                         : 'NO RACE SEEN: this run proves nothing (the window was not hit).');
  process.exit(failed > 0 ? 1 : 2);
})().catch((e) => { console.error('ERROR', e.message); process.exit(3); });
