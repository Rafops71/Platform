#!/usr/bin/env node
//
// Self-test of the tick/cross table (scripts/checklist-report.js): the table must read a THREE-digit item as it reads a two-digit one.
//
// Until 2 Dec 2026 the report matched only two digits, in the checklist rows, the browser titles and the database assertions. Every item from
// 100 up was invisible to it: a passing test for one printed nothing, a failing one showed only as a stray, and an item with no test at all
// failed nothing. The run of PR #180 ticked 99 rows and none above. This test builds a made-up checklist and made-up results in a temporary
// folder (CHECKLIST_ROOT) and runs the real report over them, with no browser and no database:
//
//   a three-digit row with a passing browser test    -> ticked
//   a three-digit row with a passing database check  -> ticked
//   a three-digit row with NO test                   -> crossed, the report says "no check", exit code 1
//   a three-digit row with a FAILING test            -> crossed, the report says "failing", exit code 1
//   a three-digit test with no checklist row         -> named as not on the checklist, exit code 1
//   a two-digit row still reads as before            -> ticked
//   when every row is proven                         -> no cross, exit code 0
//
//   node scripts/check-checklist-report.js --self-test      (prepush and CI run this)

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPORT = path.join(__dirname, 'checklist-report.js');
const strip = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, '');

const spec = (title, status) => ({
  title, ok: status === 'passed',
  tests: [{ results: [{ status }] }],
});

function run(rows, browser, database) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'checklist-selftest-'));
  try {
    fs.mkdirSync(path.join(dir, 'docs'));
    fs.writeFileSync(path.join(dir, 'docs', 'CHECKLIST.md'), rows.map(([n, text]) => `| ${n} | ${text} | does |`).join('\n') + '\n');
    fs.writeFileSync(path.join(dir, 'checklist-results.json'), JSON.stringify({ suites: [{ specs: browser }] }));
    fs.writeFileSync(path.join(dir, 'checklist-sql.txt'), database.join('\n') + '\n');
    const res = spawnSync(process.execPath, [REPORT, '--dry'], { env: { ...process.env, CHECKLIST_ROOT: dir }, encoding: 'utf8' });
    return { status: res.status, out: strip((res.stdout || '') + (res.stderr || '')) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function selfTest() {
  const problems = [];
  const expect = (ok, what) => { if (!ok) problems.push(what); };
  const line = (out, num) => out.split('\n').find((l) => new RegExp(`^\\s*\\S\\s+${num}\\s`).test(l)) || '';

  const rows = [['07', 'two digits'], ['100', 'three digits, browser test passes'], ['101', 'three digits, no test at all'],
    ['102', 'three digits, browser test fails'], ['103', 'three digits, database check passes']];
  const browser = [spec('Item07 a two-digit item', 'passed'), spec('Item100 a three-digit item', 'passed'), spec('Item102 a failing three-digit item', 'failed')];
  const database = ['  PASS  T1 Item103 a three-digit database check'];
  const mixed = run(rows, browser, database);

  expect(mixed.status === 1, `with a missing and a failing three-digit item the report must exit 1, got ${mixed.status}`);
  expect(line(mixed.out, '07').includes('✓'), 'a two-digit row with a passing test must be ticked');
  expect(line(mixed.out, '100').includes('✓'), 'a three-digit row with a passing browser test must be ticked');
  expect(line(mixed.out, '103').includes('✓'), 'a three-digit row with a passing database check must be ticked');
  expect(line(mixed.out, '101').includes('✗'), 'a three-digit row with no test must be crossed');
  expect(/101 — no check for/.test(mixed.out), 'the report must say a three-digit row has no check');
  expect(line(mixed.out, '102').includes('✗'), 'a three-digit row with a failing test must be crossed');
  expect(/102 — 1 failing check/.test(mixed.out), 'the report must say a three-digit row has a failing check');

  // The third failure the gate names: a test claiming an item the checklist does not list, with three digits.
  const orphan = run([rows[0], rows[1]], [browser[0], browser[1], spec('Item199 a test for an item the checklist lacks', 'passed')], []);
  expect(orphan.status === 1, `a three-digit test with no checklist row must fail the report, got exit ${orphan.status}`);
  expect(/Item199/.test(orphan.out) && /not on the checklist/.test(orphan.out), 'the report must name a three-digit item the checklist does not list');

  const clean = run([rows[0], rows[1], rows[4]], [browser[0], browser[1]], database);
  expect(clean.status === 0, `with every row proven the report must exit 0, got ${clean.status}: ${clean.out.slice(-300)}`);

  if (problems.length) {
    console.error('checklist report self-test FAILED:\n  - ' + problems.join('\n  - '));
    return 1;
  }
  console.log('checklist report self-test: a three-digit item is ticked when proven, crossed when it has no test, crossed when its test fails; two-digit items read as before.');
  return 0;
}

if (process.argv.includes('--self-test')) process.exit(selfTest());
console.log('Usage: node scripts/check-checklist-report.js --self-test');
