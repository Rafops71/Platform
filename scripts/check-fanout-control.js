#!/usr/bin/env node
'use strict';
// THE NEGATIVE CONTROL of checklist Item 133 (docs/CHECKLIST.md): the SAME database suite that must pass with the sql/082 lock must FAIL when
// the lock is absent, or its green proves nothing. This runs `npm run test:sql` with SQL_TEST_FANOUT_CONTROL=no-lock (scripts/sql-concurrency/
// fanout-lock.js then puts the pre-082 function back first) and requires, all at once:
//   - the run exits non-zero;
//   - all four Item133 assertions are FAIL (the message is lost with notifications_user_id_fkey; nothing waits);
//   - NOTHING ELSE fails (an unrelated red must not pass as "the control worked").
// It is part of `npm run prepush` (a throwaway PostgreSQL, run as a non-root user like test:sql); it is not in the CI gate, which must stay green.
//
//   node scripts/check-fanout-control.js        (npm run check:fanout-control)

const { spawnSync } = require('child_process');
const path = require('path');
const { NAMES } = require('./sql-concurrency/fanout-lock');

if (process.getuid && process.getuid() === 0) { console.error('Run this as a non-root user (su pgtest -c "..."): PostgreSQL will not start as root.'); process.exit(2); }

const res = spawnSync('npm', ['run', '--silent', 'test:sql'], { cwd: path.join(__dirname, '..'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, SQL_TEST_FANOUT_CONTROL: 'no-lock' } });
const out = `${res.stdout || ''}${res.stderr || ''}`;
const failLines = out.split('\n').filter((l) => /^\s*FAIL\s/.test(l));
const problems = [];
if (res.status === 0) problems.push('the suite PASSED without the lock: the Item 133 proof cannot fail, so it proves nothing');
for (const name of NAMES) if (!failLines.some((l) => l.includes(name))) problems.push(`this assertion did not FAIL without the lock: ${name}`);
const other = failLines.filter((l) => !NAMES.some((n) => l.includes(n)));
if (other.length) problems.push(`something other than Item 133 failed in the control run (fix that first): ${other[0].trim().slice(0, 200)}`);
if (!/notifications_user_id_fkey/.test(out)) problems.push('the lost message was not reported with notifications_user_id_fkey, the error this race produces');
if (problems.length) { console.error('The Item 133 negative control does not hold:\n' + problems.map((p) => '  - ' + p).join('\n')); process.exit(1); }
console.log('Item 133 negative control: without the sql/082 lock the same suite fails all 4 Item133 assertions (the message is lost with notifications_user_id_fkey) and nothing else.');
