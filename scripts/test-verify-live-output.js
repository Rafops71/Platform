#!/usr/bin/env node
'use strict';
// PROOF that scripts/verify-live.js (run daily by hygiene.yml in a PUBLIC repository whose run logs are public) prints PRESENCE ONLY about the
// data: no row count and no account address reaches its output. The owner chose this on 3 Dec 2026 (a count is the size of the business).
//
// WHAT "NO COUNT" MEANS HERE, precisely: from the DATA heading to the end of the output (DATA, HYGIENE, OPERATOR ACCOUNTS) there is NO DIGIT at all,
// and nowhere in the output is there an '@' (an address). The earlier sections (tables, functions, triggers, the policy count per table) describe
// the SCHEMA, not the data, and keep their numbers. The EXIT CODE is unchanged and checked: 1 when the hygiene check finds something, 0 when clean.
//
// It runs the real script as a child process against a throwaway local PostgreSQL (scripts/pg-harness.js), seeded with rows whose counts and
// addresses are distinctive, first dirty then clean.
//
//   su pgtest -c "cd /home/user/Platform && node scripts/test-verify-live-output.js"     (non-root; part of npm run prepush)

const path = require('path');
const { spawnSync } = require('child_process');
const { start } = require('./pg-harness');

if (process.getuid && process.getuid() === 0) { console.error('Run this as a non-root user (su pgtest -c "...").'); process.exit(2); }

// VERIFY_LIVE_FILE: the negative control (the OLD script, which prints counts and addresses, must make this test FAIL), never used by prepush.
const SCRIPT = process.env.VERIFY_LIVE_FILE || path.join(__dirname, 'verify-live.js');
let failed = 0;
function check(label, ok, detail = '') { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) { failed++; if (detail) console.log(String(detail).split('\n').slice(0, 25).map((l) => '        ' + l).join('\n')); } }

(async () => {
  const pg = await start({ quiet: true });
  const c = pg.client;
  try {
    // an approved Operator and several members, so that every count would be a number above one
    await c.query("insert into auth.users (id, email, raw_user_meta_data) values ('0d0d0000-0000-4000-8000-000000000001', 'vl-operator-addr@example.invalid', jsonb_build_object('first_name','Op','last_name','Erator'))");
    await c.query("update public.profiles set role = 'operator', status = 'approved' where email = 'vl-operator-addr@example.invalid'");
    for (let i = 1; i <= 4; i++) {
      await c.query('select public.test_invite($1)', [`vl-member-${i}@example.invalid`]);
      await c.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, jsonb_build_object('first_name','Mem','last_name','Ber'))", [`0d0d0000-0000-4000-8000-00000000010${i}`, `vl-member-${i}@example.invalid`]);
    }
    await c.query("insert into public.email_outbox (to_email, subject, body_text) values ('a1@example.invalid','s','b'), ('a2@example.invalid','s','b'), ('a3@example.invalid','s','b')");

    const run = () => {
      const r = spawnSync('node', [SCRIPT], { env: { ...process.env, SUPABASE_DB_URL: `postgresql://postgres:postgres@localhost:${pg.port}/myplatform` }, encoding: 'utf8', timeout: 60000 });
      return { code: r.status, out: (r.stdout || '') + (r.stderr || ''), stderr: r.stderr || '' };
    };
    const afterData = (out) => out.slice(out.indexOf('=========== DATA'));
    const common = (label, r) => {
      check(`${label}: the script ran to the end (reached OPERATOR ACCOUNTS)`, r.out.includes('=========== OPERATOR ACCOUNTS'), r.out);
      check(`${label}: no digit from the DATA heading to the end`, r.out.includes('=========== DATA') && !/\d/.test(afterData(r.out)), afterData(r.out));
      check(`${label}: no address ('@') anywhere in the output`, !r.out.includes('@'), r.out);
      check(`${label}: the Operator account is reported as present, as words`, /an Operator account exists\s*\|\s*yes/.test(r.out), afterData(r.out));
    };

    // 1. dirty: three queued mails to a test address -> hygiene finds something -> exit 1, in words only
    let r = run();
    console.log(afterData(r.out).split('\n').map((l) => '        ' + l).join('\n'));
    common('DIRTY', r);
    check('DIRTY: exit code is 1 (hygiene found something), as before', r.code === 1, `exit ${r.code}`);
    check('DIRTY: it names what it found, without a number', /Not clean\. Found: mail queued to a test address/.test(r.out), afterData(r.out));

    // 2. clean: exit 0
    await c.query('delete from public.email_outbox');
    r = run();
    console.log(afterData(r.out).split('\n').map((l) => '        ' + l).join('\n'));
    common('CLEAN', r);
    check('CLEAN: exit code is 0, as before', r.code === 0, `exit ${r.code}`);
    check('CLEAN: it says Clean.', /\n\s+Clean\./.test(r.out), afterData(r.out));

    // 3. no Operator at all: the row says NO (and the exit code is still 0 here, as before: it never failed on this)
    await c.query("update public.profiles set role = 'participant' where role = 'operator'");
    r = run();
    check('NO OPERATOR: the row says NO, as a word, with no digit', /an Operator account exists\s*\|\s*NO/.test(r.out) && !/\d/.test(afterData(r.out)), afterData(r.out));
  } catch (e) {
    console.log('ERROR  ' + (e.stack || e.message)); failed++;
  } finally {
    await pg.stop();
  }
  console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll verify-live output checks passed: no row count and no address reaches the output.');
  process.exit(failed ? 1 : 0);
})();
