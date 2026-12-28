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

function run(rows, browser, database, slowly = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'checklist-selftest-'));
  try {
    fs.mkdirSync(path.join(dir, 'docs'));
    fs.writeFileSync(path.join(dir, 'docs', 'CHECKLIST.md'), rows.map(([n, text]) => `| ${n} | ${text} | does |`).join('\n') + '\n');
    fs.writeFileSync(path.join(dir, 'checklist-results.json'), JSON.stringify({ suites: [{ specs: browser }] }));
    fs.writeFileSync(path.join(dir, 'checklist-sql.txt'), database.join('\n') + '\n');
    if (slowly) {
      const piped = spawnSync('sh', ['-c', '"$0" "$1" --dry 2>&1 | (sleep 1; cat)', process.execPath, REPORT],
        { env: { ...process.env, CHECKLIST_ROOT: dir }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      return { status: piped.status, out: strip(piped.stdout || '') };
    }
    const res = spawnSync(process.execPath, [REPORT, '--dry'], { env: { ...process.env, CHECKLIST_ROOT: dir }, encoding: 'utf8' });
    return { status: res.status, out: strip((res.stdout || '') + (res.stderr || '')) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** Several machines' reports: shardSpecs is one list of specs per machine. `expected` is how many the table is told to expect. */
function runMerge(rows, shardSpecs, database, expected) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'checklist-selftest-'));
  try {
    fs.mkdirSync(path.join(dir, 'docs'));
    fs.writeFileSync(path.join(dir, 'docs', 'CHECKLIST.md'), rows.map(([n, text]) => `| ${n} | ${text} | does |`).join('\n') + '\n');
    shardSpecs.forEach((specs, i) => {
      fs.mkdirSync(path.join(dir, 'shards', `shard-report-${i + 1}`), { recursive: true });
      fs.writeFileSync(path.join(dir, 'shards', `shard-report-${i + 1}`, 'checklist-results.json'), JSON.stringify({ suites: [{ specs }] }));
    });
    fs.mkdirSync(path.join(dir, 'shards'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'checklist-sql.txt'), database.join('\n') + '\n');
    const res = spawnSync(process.execPath, [REPORT, '--dry', '--merge', path.join(dir, 'shards'), '--shards', String(expected)],
      { env: { ...process.env, CHECKLIST_ROOT: dir }, encoding: 'utf8' });
    return { status: res.status, out: strip((res.stdout || '') + (res.stderr || '')) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** What one machine's step does (--run-machine --dry): reads its report and gives a verdict on ITS tests only. `stats` as Playwright writes them. */
function runMachineStep(specs, stats, mode = '--run-machine') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'checklist-selftest-'));
  try {
    fs.mkdirSync(path.join(dir, 'docs'));
    fs.writeFileSync(path.join(dir, 'docs', 'CHECKLIST.md'), '| 07 | proven in the browser | does |\n| 08 | proven only in the database | does |\n');
    fs.writeFileSync(path.join(dir, 'checklist-results.json'), JSON.stringify({ suites: [{ specs }], stats }));
    const res = spawnSync(process.execPath, [REPORT, mode, '--dry'], { env: { ...process.env, CHECKLIST_ROOT: dir }, encoding: 'utf8' });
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

  // A long table read slowly, as a CI log reads it: the last rows and the verdict must still arrive. On 28 Dec 2026 the table of PR 276 stopped
  // at row 180 of 182, with no list of crosses: the report ended itself while part of its output was still waiting in the pipe.
  const many = Array.from({ length: 400 }, (_, i) => [String(i + 100), `${'a long line '.repeat(40)}`]);
  const long = run(many, [], [], true);
  expect(line(long.out, '499').includes('✗') && /400 function\(s\) not proven/.test(long.out), `a long table must be printed to its end, got ${long.out.length} characters ending "${long.out.slice(-60)}"`);

  // Several machines (decision 48). Two shards each prove one item: the merged table ticks both, and exits 0.
  const two = [['07', 'two digits'], ['100', 'three digits']];
  const merged = runMerge(two, [[spec('Item07 on machine one', 'passed')], [spec('Item100 on machine two', 'passed')]], [], 2);
  expect(merged.status === 0, `two shard reports that prove every row must exit 0, got ${merged.status}: ${merged.out.slice(-300)}`);
  expect(line(merged.out, '07').includes('✓') && line(merged.out, '100').includes('✓'), 'items proven on different machines must both be ticked');
  // A machine that never reported: the other's ticks must not stand in for it.
  const missing = runMerge(two, [[spec('Item07 on machine one', 'passed')]], [], 2);
  expect(missing.status === 1 && /INCOMPLETE/.test(missing.out) && /expected 2 shard report/.test(missing.out), `a missing shard report must make the table INCOMPLETE and exit 1, got ${missing.status}`);
  // A machine that ran nothing proves nothing.
  const empty = runMerge(two, [[spec('Item07 on machine one', 'passed')], []], [], 2);
  expect(empty.status === 1 && /INCOMPLETE/.test(empty.out) && /ran nothing/.test(empty.out), `a shard report with no tests must make the table INCOMPLETE and exit 1, got ${empty.status}`);
  // A failing test on one machine crosses its item even though the other machine passed.
  const failing = runMerge(two, [[spec('Item07 on machine one', 'passed')], [spec('Item100 on machine two', 'failed')]], [], 2);
  expect(failing.status === 1 && line(failing.out, '100').includes('✗'), 'a failing test on one machine must cross its item and exit 1');
  // More reports than machines expected is also wrong (a stale folder must not be read).
  const extra = runMerge(two, [[spec('Item07 a', 'passed')], [spec('Item100 b', 'passed')], [spec('Item07 c', 'passed')]], [], 2);
  expect(extra.status === 1 && /INCOMPLETE/.test(extra.out), 'more shard reports than machines expected must make the table INCOMPLETE');

  // One machine's own step. Items proven only in the database have no browser check on a machine: that must NOT turn the machine red (the table
  // job gives that verdict). A failing test, or no tests at all, does.
  const machineOk = runMachineStep([spec('Item07 on this machine', 'passed')], { expected: 1, unexpected: 0, flaky: 0, skipped: 0 });
  expect(machineOk.status === 0 && !/no check/.test(machineOk.out), `a machine whose tests passed must exit 0 even though item 08 is proven only in the database, got ${machineOk.status}: ${machineOk.out.slice(-200)}`);
  const machineRed = runMachineStep([spec('Item07 on this machine', 'failed')], { expected: 0, unexpected: 1, flaky: 0, skipped: 0 });
  expect(machineRed.status === 1, `a machine with a failing test must exit 1, got ${machineRed.status}`);
  // The job for the files that must run alone gives the same kind of verdict on its own report.
  const exclusiveOk = runMachineStep([spec('Item07 a file that runs alone', 'passed')], { expected: 1, unexpected: 0, flaky: 0, skipped: 0 }, '--run-exclusive');
  expect(exclusiveOk.status === 0, `the job for the files that run alone must exit 0 when its tests passed, got ${exclusiveOk.status}`);
  const exclusiveRed = runMachineStep([spec('Item07 a file that runs alone', 'failed')], { expected: 0, unexpected: 1, flaky: 0, skipped: 0 }, '--run-exclusive');
  expect(exclusiveRed.status === 1, `the job for the files that run alone must exit 1 when one failed, got ${exclusiveRed.status}`);
  // Four machines and the job for the files that run alone: five reports, all read.
  const five = runMerge([['07', 'a'], ['100', 'b'], ['101', 'c'], ['102', 'd'], ['103', 'e']],
    [[spec('Item07 m1', 'passed')], [spec('Item100 m2', 'passed')], [spec('Item101 m3', 'passed')], [spec('Item102 m4', 'passed')], [spec('Item103 alone', 'passed')]], [], 5);
  expect(five.status === 0 && ['07', '100', '101', '102', '103'].every((n) => line(five.out, n).includes('✓')), `five reports (four machines and the files that run alone) must all be read, got ${five.status}`);
  const fourOnly = runMerge([['07', 'a'], ['103', 'e']], [[spec('Item07 m1', 'passed')], [spec('Item07 m2', 'passed')], [spec('Item07 m3', 'passed')], [spec('Item07 m4', 'passed')]], [], 5);
  expect(fourOnly.status === 1 && /expected 5 shard report/.test(fourOnly.out), 'a pull request whose job for the files that run alone never reported must be INCOMPLETE');
  const machineNone = runMachineStep([], { expected: 0, unexpected: 0, flaky: 0, skipped: 0 });
  expect(machineNone.status === 1, `a machine that ran no tests must exit 1, got ${machineNone.status}`);

  // The worker slots of one run are unique across its machines, and unchanged on one machine.
  const { slotOf } = require('../tests/e2e/helpers/slots');
  expect(slotOf({ TEST_PARALLEL_INDEX: '1' }) === 'w1', 'without an offset the slot is what it always was (w1)');
  expect(slotOf({}) === '', 'without a worker index there is no slot');
  const slots = [];
  for (let shard = 1; shard <= 4; shard++) for (let w = 0; w < 2; w++) slots.push(slotOf({ TEST_PARALLEL_INDEX: String(w), E2E_SLOT_OFFSET: String((shard - 1) * 2) }));
  expect(new Set(slots).size === 8 && slots.join() === 'w0,w1,w2,w3,w4,w5,w6,w7', `4 machines x 2 workers must give 8 distinct slots w0..w7, got ${slots.join()}`);

  if (problems.length) {
    console.error('checklist report self-test FAILED:\n  - ' + problems.join('\n  - '));
    return 1;
  }
  console.log('checklist report self-test: a three-digit item is ticked when proven, crossed when it has no test, crossed when its test fails; two-digit items read as before; several machines\' reports merge, a missing or empty or extra report makes the table INCOMPLETE; worker slots are unique across machines.');
  return 0;
}

if (process.argv.includes('--self-test')) process.exit(selfTest());
console.log('Usage: node scripts/check-checklist-report.js --self-test');
