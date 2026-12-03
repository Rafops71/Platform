#!/usr/bin/env node
'use strict';
// PROOF that scripts/verify-restore.sql (run by the nightly backup job and by the restore drill, in a PUBLIC repository whose run logs are public)
// prints PRESENCE ONLY: no row count reaches its output. The owner chose this on 3 Dec 2026 (a count is the size of the business).
//
// WHAT "NO COUNT" MEANS HERE, precisely: every message the script produces (each NOTICE, each WARNING, and the text of the error it raises
// when something is missing or empty) contains NO DIGIT at all, apart from the fixed phrase 'All 14 core tables are present.' (14 is the number of
// tables the script names, not a row count; it is removed before the test looks). So no line of the form '<table> ... <digits>' and no
// 'restored: <digits>' can appear. What this does NOT cover, on purpose: the byte size of the encrypted file, its age in days, pg_restore's exit
// code and its count of error lines: those are not row counts and the workflows still print them.
//
// It runs the real script against the real schema of a throwaway local PostgreSQL (scripts/pg-harness.js): the success path, then each way it can
// fail (no Operator, an empty activity log, a missing table), and prints what each said.
//
//   su pgtest -c "cd /home/user/Platform && node scripts/test-verify-output.js"     (non-root; part of npm run prepush)

const fs = require('fs');
const path = require('path');
const { start, translateMetaCommands, splitStatements } = require('./pg-harness');

if (process.getuid && process.getuid() === 0) { console.error('Run this as a non-root user (su pgtest -c "...").'); process.exit(2); }

// VERIFY_SQL_FILE: the negative control (an OLD copy that prints counts must make this test FAIL), never used by prepush.
const SQL_FILE = process.env.VERIFY_SQL_FILE || path.join(__dirname, 'verify-restore.sql');
const FIXED = 'All 14 core tables are present.';
let failed = 0;
function check(label, ok, detail = '') { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) { failed++; if (detail) console.log(String(detail).split('\n').slice(0, 20).map((l) => '        ' + l).join('\n')); } }

(async () => {
  // 0. static: no raise statement carries a count placeholder (the only % allowed is the list of missing table NAMES)
  const code = fs.readFileSync(SQL_FILE, 'utf8').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  const raises = [...code.matchAll(/raise\s+(notice|warning|exception)\s+'([^']*)'([^;]*);/gi)];
  const withPlaceholder = raises.filter((m) => m[2].includes('%'));
  check('STATIC: no raise in verify-restore.sql has a % placeholder except the list of missing table names', withPlaceholder.length === 1 && /missing these tables/.test(withPlaceholder[0][2]), withPlaceholder.map((m) => m[2]).join('\n'));

  const pg = await start({ quiet: true });
  const c = pg.client;
  const messages = [];
  c.on('notice', (n) => messages.push(`${n.severity}: ${n.message}`));
  try {
    // the platform in miniature: an approved Operator (the first account needs no invitation), a member, an activity log row
    await c.query("insert into auth.users (id, email, raw_user_meta_data) values ('0d0d0000-0000-4000-8000-000000000001', 'vo-op@example.invalid', jsonb_build_object('first_name','Op','last_name','Erator'))");
    await c.query("update public.profiles set role = 'operator', status = 'approved' where email = 'vo-op@example.invalid'");
    await c.query("select public.test_invite('vo-m@example.invalid')");
    await c.query("insert into auth.users (id, email, raw_user_meta_data) values ('0d0d0000-0000-4000-8000-000000000002', 'vo-m@example.invalid', jsonb_build_object('first_name','Mem','last_name','Ber'))");
    await c.query("insert into public.activity_log (action) values ('verify-output test')");

    const runVerify = async () => {
      messages.length = 0;
      let error = null; let verdict = null;
      for (const st of splitStatements(translateMetaCommands(fs.readFileSync(SQL_FILE, 'utf8')))) {
        try { const r = await c.query(st); if (r && r.rows && r.rows[0] && r.rows[0].verdict) verdict = r.rows[0].verdict; }
        catch (e) { error = e.message; break; }   // ON_ERROR_STOP
      }
      return { out: [...messages, ...(error ? [`ERROR: ${error}`] : [])], error, verdict };
    };
    const noDigits = (out) => !/\d/.test(out.join('\n').replace(FIXED, ''));
    const show = (out) => out.map((l) => '        ' + l).join('\n');

    // 1. success
    let r = await runVerify();
    console.log(show(r.out));
    check('SUCCESS: it passes, says "Profiles restored: yes", "Auth users restored: yes", "Activity log has rows: yes", and no digit of a count appears', !r.error && r.verdict && r.out.some((l) => /Profiles restored: yes/.test(l)) && r.out.some((l) => /Auth users restored: yes/.test(l)) && r.out.some((l) => /Activity log has rows: yes/.test(l)) && noDigits(r.out), show(r.out));

    // 2. each failure, inside a transaction that is rolled back
    const failing = async (label, mutate, expectText) => {
      await c.query('begin');
      try { await c.query(mutate); } catch (e) { await c.query('rollback'); check(`${label}: the test setup failed (${e.message})`, false); return; }
      const res = await runVerify();
      await c.query('rollback');
      console.log(`  [${label}]`); console.log(show(res.out));
      check(`${label}: it still FAILS, names what is wrong, and no digit appears`, !!res.error && expectText.test(res.error) && noDigits(res.out), show(res.out));
    };
    await failing('NO APPROVED OPERATOR', "update public.profiles set role = 'participant'", /no approved Operator/);
    await failing('EMPTY ACTIVITY LOG', 'delete from public.activity_log', /empty activity_log/);
    await failing('A MISSING TABLE', 'alter table public.email_outbox rename to email_outbox_gone', /missing these tables: email_outbox/);

    // 3. and the database is as it was
    r = await runVerify();
    check('AFTER THE ROLLBACKS: it passes again', !r.error && !!r.verdict && noDigits(r.out), show(r.out));
  } catch (e) {
    console.log('ERROR  ' + (e.stack || e.message)); failed++;
  } finally {
    await pg.stop();
  }
  console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll verify-output checks passed: no row count reaches the output.');
  process.exit(failed ? 1 : 0);
})();
