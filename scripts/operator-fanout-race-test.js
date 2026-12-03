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
// while a second session deletes an Operator (auth user, which cascades to its profile) once its message insert is paused in the database. The window between the read and the
// foreign key check is microseconds, far too narrow to hit reliably, so the scratch database gets a trigger that pauses 400 ms before each
// notification row is stored: the only thing it changes is how WIDE the window is, not what happens in it. A repeat is only a repeat of the
// same interleaving. Expected:
//   --no-lock (control)  the message insert FAILS with notifications_user_id_fkey in every round
//   default (sql/082)    the message insert succeeds, and the delete WAITS for it (it is not refused)
// The default run also shows that two Operators deleted at the same moment do not deadlock against a message insert, and that the
// registration caller (a new pending member) is protected the same way.
//
// The same code now ALSO runs inside `npm run test:sql` as the proof of checklist Item 133 (scripts/sql-concurrency/fanout-lock.js, wired in
// scripts/run-sql-tests.js), so every pull request and the checklist table run it. This script stays as the standalone, readable form (and the
// nightly check), with its --no-lock control.

'use strict';

const { start } = require('./pg-harness');
const suite = require('./sql-concurrency/fanout-lock');

const NO_LOCK = process.argv.includes('--no-lock');

let pgHandle = null;
(async () => {
  const pg = await start({ quiet: true });
  pgHandle = pg;
  const out = await suite.run(pg, { control: NO_LOCK ? 'no-lock' : '' });
  await pg.stop();
  for (const line of out.log) console.log(line);
  for (const r of out.results) console.log(`${r.passed ? 'PASS' : 'FAIL'}  ${r.name}  (${r.detail})`);
  const allPass = out.results.every((r) => r.passed);
  if (!NO_LOCK) {
    console.log(allPass ? '\nPASS: with the lock the message is saved every time, the removal waits for it (it is not refused), two removals do not deadlock, registration is protected.'
                        : '\nFAIL: the repository function does not hold.');
    process.exit(allPass ? 0 : 1);
  }
  const seen = out.stats.refused === out.stats.rounds;
  console.log(seen ? `\nCONTROL OK: without the lock the message was lost in ${out.stats.refused} of ${out.stats.rounds} rounds (the race is real and the script sees it).`
                   : `\nCONTROL FAILED: the race was seen in ${out.stats.refused} of ${out.stats.rounds} rounds; the default run proves nothing until it is.`);
  process.exit(seen ? 0 : 1);
})().catch(async (e) => { console.error('ERROR', e.message); try { if (pgHandle) await pgHandle.stop(); } catch (_) {} process.exit(3); });
