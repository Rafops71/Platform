// Turns test results into a tick/cross table, one line per function, and fails
// if any function on the checklist has no passing test.
//
// docs/CHECKLIST.md is the source of truth for what the platform is supposed to
// do. This script reads it, runs the checks, and matches the two up by an ItemNN
// tag. The exit code is the point: it is 0 only when every listed function has
// at least one passing check and no failing one. CI gates the build on it.
//
// Evidence comes from BOTH suites, because they prove different kinds of thing
// and neither is a substitute for the other:
//
//   db  — sql/tests. An assertion named "Tn ItemNN …" counts for that item.
//         This is where the prohibitions belong: row-level security, the rate
//         limits, what one account cannot read. Proving those through a browser
//         would test the screen, not the rule.
//   ui  — the Playwright suite. A test whose title contains `ItemNN` counts.
//         This is where the flows belong: the things a person does.
//
// The browser half runs the WHOLE suite rather than a tagged subset. A tag is
// a second thing to keep in step with the title, and a test that proves an item
// while sitting outside the tagged group would be silently uncounted — the one
// failure mode this report exists to prevent.
//
// An item may be proven by either or both. What it may NOT be is proven by a
// suite that did not run: if a suite fails to start, every item is reported
// unproven rather than quietly ticked from the other source.
//
//   npm run checklist                 # run both suites and report
//   npm run checklist -- --dry        # report from the last run, do not re-run
//   npm run checklist -- --db-only    # skip the browser suite
//   npm run checklist -- --ui-only    # skip the database suite
//
// Three ways to fail, all deliberate:
//   - an item with no test at all        (a function nobody checks)
//   - an item whose test failed          (a function that is broken)
//   - a test whose ItemNN is not listed  (a test checking something untracked)
//
// The third matters because it catches the checklist and the suite drifting
// apart, which is how a list like this quietly stops meaning anything.

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// CHECKLIST_ROOT lets the self-test (scripts/check-checklist-report.js) point the report at a made-up checklist and made-up results.
const ROOT = process.env.CHECKLIST_ROOT ? path.resolve(process.env.CHECKLIST_ROOT) : path.resolve(__dirname, '..');
const CHECKLIST = path.join(ROOT, 'docs', 'CHECKLIST.md');
const UI_RESULTS = path.join(ROOT, 'checklist-results.json');
const DB_RESULTS = path.join(ROOT, 'checklist-sql.txt');

const GREEN = '\x1b[32m', RED = '\x1b[31m', YELLOW = '\x1b[33m';
const DIM = '\x1b[2m', BOLD = '\x1b[1m', OFF = '\x1b[0m';

function readChecklist() {
  if (!fs.existsSync(CHECKLIST)) {
    console.error(`No checklist at ${CHECKLIST}`);
    process.exit(2);
  }
  const items = new Map();
  for (const line of fs.readFileSync(CHECKLIST, 'utf8').split('\n')) {
    // | 07 | Registration is refused unless the Terms are accepted | MUST NOT |
    const m = line.match(/^\|\s*(\d{2,3})\s*\|\s*(.+?)\s*\|\s*(does|MUST NOT)\s*\|/);
    if (m) items.set(m[1], { text: m[2], kind: m[3] });
  }
  if (!items.size) {
    console.error('Checklist has no items — expected rows like "| 01 | ... | does |".');
    process.exit(2);
  }
  return items;
}

/** One Playwright run of one project, as the parsed JSON report (or why there is none). */
/** The slice of the suite this machine runs, from E2E_SHARD="i/N" (1-based; unset = the whole suite). */
function shardOf(env = process.env) {
  const raw = env.E2E_SHARD;
  if (raw === undefined || raw === '') return { index: 1, total: 1, flag: [] };
  const m = /^(\d+)\/(\d+)$/.exec(raw);
  if (!m || Number(m[1]) < 1 || Number(m[2]) < 1 || Number(m[1]) > Number(m[2])) {
    console.error(`E2E_SHARD must look like 2/4 (this machine's number, then how many machines), found "${raw}"`);
    process.exit(2);
  }
  return { index: Number(m[1]), total: Number(m[2]), flag: Number(m[2]) > 1 ? [`--shard=${m[1]}/${m[2]}`] : [] };
}

function playwrightRun(project, extra = [], { slotOffset = null } = {}) {
  const shard = shardOf();
  const workersNow = Math.max(1, Math.floor(Number(process.env.E2E_WORKERS || 1)) || 1);
  const res = spawnSync(
    'npx',
    // --project, explicitly. Without it this runs EVERY project,
    // which since the Safari project was added means launching WebKit - a
    // browser this job does not install, because Safari has a job of its own
    // with its own install step. The whole checklist went red on a browser
    // that was never meant to run here.
    ['playwright', 'test', `--project=${project}`, ...shard.flag, ...extra, '--reporter', 'json'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32',
      // Unique worker slots across the machines of one run (tests/e2e/helpers/slots.js).
      env: { ...process.env, E2E_SLOT_OFFSET: String(slotOffset !== null ? slotOffset : (shard.index - 1) * workersNow) } },
  );
  // Playwright exits non-zero when tests fail. That is expected: a failure is a
  // cross on the table, not a reason to abandon the report. No output at all is
  // different - the suite never ran, and nothing it would have proven counts.
  if (!res.stdout) return { raw: '', why: (res.stderr || `playwright (${project}) produced no output`).slice(0, 800) };
  return { raw: res.stdout };
}

function runBrowserSuite() {
  console.log(`${DIM}Running the browser suite …${OFF}`);
  const workers = Math.max(1, Math.floor(Number(process.env.E2E_WORKERS || 1)) || 1);
  if (shardOf().total > 1) {
    // Refused BEFORE any test runs, not after: several machines are only correct with more than one worker (the files that must run alone are
    // then split off the main project) and only once a job of its own runs those files (E2E_EXCLUSIVE_JOB=1, set by that job's workflow).
    if (workers === 1) { console.error('Sharding needs E2E_WORKERS above 1: with one worker the files that must run alone are part of the main project.'); process.exit(2); }
    if (process.env.E2E_EXCLUSIVE_JOB !== '1') { console.error('Sharding needs a job that runs the files in tests/e2e/exclusive-specs.js (E2E_EXCLUSIVE_JOB=1): without one nothing would run them.'); process.exit(2); }
  }
  const first = playwrightRun('chromium');
  if (!first.raw) return { ok: false, raw: '', why: first.why };
  if (shardOf().total > 1) {
    // One machine of several: this machine's slice of the ordinary files only. The files that must run alone are not split
    // across machines (they count whole tables): they run once, in a job of their own, after every slice has finished.
    fs.writeFileSync(UI_RESULTS, first.raw);
    return { ok: true, raw: first.raw };
  }
  if (workers === 1) {
    // One worker: every spec file ran in order, in the one project, as it always has.
    fs.writeFileSync(UI_RESULTS, first.raw);
    return { ok: true, raw: first.raw };
  }

  // More than one worker: the "chromium" project ran everything except tests/e2e/exclusive-specs.js, in parallel. Those
  // files now run ALONE, on one worker, with the database to themselves (they assert on whole tables), and the two
  // reports are merged into one so the table below reads exactly as if it had been a single run.
  console.log(`${DIM}Running the files that must run alone (tests/e2e/exclusive-specs.js) …${OFF}`);
  const second = playwrightRun('chromium-exclusive', ['--workers=1']);
  if (!second.raw) return { ok: false, raw: '', why: `the exclusive spec files did not run: ${second.why}` };
  let a, b;
  try { a = JSON.parse(first.raw); b = JSON.parse(second.raw); } catch { return { ok: false, raw: '', why: 'a Playwright JSON report could not be parsed' }; }
  const sum = (k) => (a.stats?.[k] || 0) + (b.stats?.[k] || 0);
  const merged = {
    ...a,
    suites: [...(a.suites || []), ...(b.suites || [])],
    errors: [...(a.errors || []), ...(b.errors || [])],
    stats: { ...(a.stats || {}), expected: sum('expected'), unexpected: sum('unexpected'), flaky: sum('flaky'), skipped: sum('skipped'),
             duration: sum('duration') },
  };
  const raw = JSON.stringify(merged);
  fs.writeFileSync(UI_RESULTS, raw);
  return { ok: true, raw };
}

/** Every shard's report, found under `dir` (one checklist-results.json each, the folder a downloaded artifact gets), merged into one
 *  report as if a single machine had run everything. EXACTLY `shards` reports must be there and each must hold tests: a machine
 *  that never ran, or ran nothing, proved nothing, and the table says INCOMPLETE rather than ticking what the others covered. */
function readShardReports(dir, shards) {
  const found = [];
  const walk = (d, depth) => {
    if (depth > 3 || !fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (e.name === 'checklist-results.json') found.push(p);
    }
  };
  walk(dir, 0);
  if (found.length !== shards) {
    return { ok: false, raw: '', why: `expected ${shards} shard report(s) under ${dir}, found ${found.length}${found.length ? ': ' + found.join(', ') : ''}` };
  }
  const reports = [];
  const countSpecs = (suite) => (suite.specs || []).length + (suite.suites || []).reduce((n, s) => n + countSpecs(s), 0);
  for (const f of found.sort()) {
    let r;
    try { r = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return { ok: false, raw: '', why: `the shard report ${f} could not be parsed` }; }
    if (!(r.suites || []).reduce((n, s) => n + countSpecs(s), 0)) return { ok: false, raw: '', why: `the shard report ${f} holds no tests: that machine ran nothing` };
    reports.push(r);
  }
  const sum = (key) => reports.reduce((n, r) => n + ((r.stats || {})[key] || 0), 0);
  const merged = {
    ...reports[0],
    suites: reports.flatMap((r) => r.suites || []),
    errors: reports.flatMap((r) => r.errors || []),
    stats: { ...(reports[0].stats || {}), expected: sum('expected'), unexpected: sum('unexpected'), flaky: sum('flaky'), skipped: sum('skipped'), duration: sum('duration') },
  };
  const raw = JSON.stringify(merged);
  fs.writeFileSync(UI_RESULTS, raw);
  return { ok: true, raw };
}

function runDatabaseSuite() {
  console.log(`${DIM}Running the database suite …${OFF}`);
  const res = spawnSync('npm', ['run', '--silent', 'test:sql'], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    shell: process.platform === 'win32',
  });
  const raw = (res.stdout || '') + (res.stderr || '');
  // The suite prints "PASS  Tn …" per assertion. If it printed none, it did not
  // get as far as asserting — a cluster that would not start, most often — and
  // the run proves nothing, however the exit code reads.
  if (!/^\s*(PASS|FAIL)\s+/m.test(raw)) {
    return { ok: false, raw, why: lastLines(raw, 6) || 'the database suite asserted nothing' };
  }
  fs.writeFileSync(DB_RESULTS, raw);
  return { ok: true, raw };
}

function lastLines(text, n) {
  return String(text).split('\n').filter((l) => l.trim()).slice(-n).join('\n  ');
}

/** Merge evidence into one map: ItemNN -> { db:{...}, ui:{...} }. */
function blank() {
  return { pass: 0, fail: 0, skip: 0, names: [] };
}

function bucket(found, key, source) {
  const row = found.get(key) || { db: blank(), ui: blank() };
  found.set(key, row);
  return row[source];
}

/** Browser tests that failed or were skipped but carry no item number.
 *  Kept separately because they explain the table: Playwright runs a serial
 *  describe in order and skips the rest once one test fails, so an untagged
 *  failure shows up as unexplained "skipped" rows against items that were
 *  never reached. Without this, the reader sees a blocked item and no cause. */
const strays = { failed: [], skipped: [] };

function collectBrowser(raw, found) {
  let report;
  try {
    report = JSON.parse(raw);
  } catch {
    console.error('Could not parse the Playwright JSON report.');
    process.exit(2);
  }
  const walk = (suite) => {
    for (const spec of suite.specs || []) {
      const statusesAll = (spec.tests || []).flatMap((t) => t.results || []).map((r) => r.status);
      const allSkipped = statusesAll.length > 0 && statusesAll.every((st) => st === 'skipped');
      const m = String(spec.title).match(/\bItem(\d{2,3})\b/);
      if (!m) {
        if (!spec.ok && !allSkipped) strays.failed.push(String(spec.title).slice(0, 78));
        else if (allSkipped) strays.skipped.push(String(spec.title).slice(0, 78));
        continue;
      }
      const cell = bucket(found, m[1], 'ui');
      cell.names.push(String(spec.title).slice(0, 60));
      const statuses = (spec.tests || []).flatMap((t) => t.results || []).map((r) => r.status);
      if (statuses.length && statuses.every((s) => s === 'skipped')) cell.skip++;
      else if (spec.ok) cell.pass++;
      else cell.fail++;
    }
    for (const child of suite.suites || []) walk(child);
  };
  for (const suite of report.suites || []) walk(suite);
}

function collectDatabase(raw, found) {
  // "  PASS  T7 Item50 a participant cannot read another participant's row"
  for (const line of String(raw).split('\n')) {
    const m = line.match(/^\s*(PASS|FAIL)\s+(\S+)\s+Item(\d{2,3})\b\s*(.*)$/);
    if (!m) continue;
    const cell = bucket(found, m[3], 'db');
    cell.names.push(m[4].trim() || m[2]);
    if (m[1] === 'PASS') cell.pass++;
    else cell.fail++;
  }
}

/** The files that must run alone, by themselves (the project chromium-exclusive, one worker). Their report is left for the table job. */
function runExclusiveFiles() {
  console.log(`${DIM}Running the files that must run alone (tests/e2e/exclusive-specs.js) …${OFF}`);
  // The slot after every machine's, given by the workflow (checked there against the matrix); a machine never reads E2E_SLOT_OFFSET.
  const offset = Math.max(0, Math.floor(Number(process.env.E2E_SLOT_OFFSET || 0)) || 0);
  const run = playwrightRun('chromium-exclusive', ['--workers=1'], { slotOffset: offset });
  if (!run.raw) return { ok: false, raw: '', why: run.why };
  fs.writeFileSync(UI_RESULTS, run.raw);
  return { ok: true, raw: run.raw };
}

/** `--run-machine`: what ONE browser machine of a sharded run does. It runs its slice, leaves checklist-results.json for the job that prints the
 *  table, says in a line how it went, and exits non-zero if any test failed or nothing ran. It does NOT print the table: on one machine most
 *  items have no browser check on this slice (or are proven only in the database), and "no check" is the merged table's verdict to give. */
function runMachine(dry, exclusive = false) {
  // --dry reads the report left by an earlier run instead of running Playwright (used by the self-test).
  // exclusive: the job for the files that must run alone (tests/e2e/exclusive-specs.js): ONE worker, after every machine has finished.
  const run = dry
    ? (fs.existsSync(UI_RESULTS) ? { ok: true, raw: fs.readFileSync(UI_RESULTS, 'utf8') } : { ok: false, raw: '', why: 'no cached run to read' })
    : exclusive ? runExclusiveFiles() : runBrowserSuite();
  if (!run.ok) { console.error(`\n${RED}${BOLD}INCOMPLETE${OFF} — the browser suite did not run:\n  ${run.why}`); return 1; }
  let report;
  try { report = JSON.parse(run.raw); } catch { console.error('Could not parse the Playwright JSON report.'); return 1; }
  const count = (suite) => (suite.specs || []).length + (suite.suites || []).reduce((n, s) => n + count(s), 0);
  const tests = (report.suites || []).reduce((n, s) => n + count(s), 0);
  const st = report.stats || {};
  console.log(`\nThis machine ran ${tests} spec(s): ${st.expected || 0} passed, ${st.unexpected || 0} failed, ${st.flaky || 0} flaky, ${st.skipped || 0} skipped.`);
  if (!tests) { console.error(`${RED}${BOLD}FAIL${OFF} — this machine ran no tests.`); return 1; }
  if (st.unexpected) { console.error(`${RED}${BOLD}FAIL${OFF} — ${st.unexpected} test(s) failed on this machine; the table job names them.`); return 1; }
  return 0;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--run-machine')) process.exit(runMachine(argv.includes('--dry')));
  if (argv.includes('--run-exclusive')) process.exit(runMachine(argv.includes('--dry'), true));
  const dry = argv.includes('--dry');
  const dbOnly = argv.includes('--db-only');
  const uiOnly = argv.includes('--ui-only');
  // --merge DIR --shards N: the browser half is read from the reports N machines uploaded (DIR/<one folder each>/checklist-results.json),
  // not run here. Used by the job that prints the table when the browser suite ran on several machines.
  const mergeAt = argv.indexOf('--merge');
  const mergeDir = mergeAt >= 0 ? argv[mergeAt + 1] : null;
  const shardsAt = argv.indexOf('--shards');
  const shardCount = shardsAt >= 0 ? Number(argv[shardsAt + 1]) : 1;
  if (mergeAt >= 0 && (!mergeDir || mergeDir.startsWith('--') || !Number.isInteger(shardCount) || shardCount < 1)) {
    console.error('Usage: --merge <folder of shard reports> --shards <how many machines ran>');
    process.exit(2);
  }
  const items = readChecklist();
  const found = new Map();
  const broken = []; // suites that did not run; nothing they would prove counts

  const wantDb = !uiOnly;
  const wantUi = !dbOnly;

  if (dry) {
    if (wantDb && fs.existsSync(DB_RESULTS)) collectDatabase(fs.readFileSync(DB_RESULTS, 'utf8'), found);
    else if (wantDb) broken.push('database suite — no cached run to read');
    if (wantUi && mergeDir) {
      const ui = readShardReports(mergeDir, shardCount);
      if (ui.ok) collectBrowser(ui.raw, found);
      else broken.push(`browser suite did not run on every machine:\n  ${ui.why}`);
    } else if (wantUi && fs.existsSync(UI_RESULTS)) collectBrowser(fs.readFileSync(UI_RESULTS, 'utf8'), found);
    else if (wantUi) broken.push('browser suite — no cached run to read');
  } else {
    if (wantDb) {
      const db = runDatabaseSuite();
      if (db.ok) collectDatabase(db.raw, found);
      else broken.push(`database suite did not run:\n  ${db.why}`);
    }
    if (wantUi) {
      const ui = mergeDir ? readShardReports(mergeDir, shardCount) : runBrowserSuite();
      if (ui.ok) collectBrowser(ui.raw, found);
      else broken.push(`browser suite did not run:\n  ${ui.why}`);
    }
  }

  const crosses = [];
  const width = Math.max(...[...items.values()].map((i) => i.text.length));
  const verdicts = new Map();

  console.log(`\n${BOLD}Function checklist${OFF}\n`);
  for (const [num, item] of items) {
    const row = found.get(num);
    const db = row ? row.db : blank();
    const ui = row ? row.ui : blank();
    const pass = db.pass + ui.pass;
    const fail = db.fail + ui.fail;
    const skip = db.skip + ui.skip;

    // Which suite proved it. Shown because "proven in the database" and "proven
    // through the screen" are different assurances, and the difference matters
    // when deciding whether an item is really covered.
    const by = [db.pass ? 'db' : null, ui.pass ? 'ui' : null].filter(Boolean).join('+');

    let mark, note, verdict;
    if (fail) {
      mark = `${RED}✗${OFF}`; note = `${RED}${fail} failing${OFF}`; verdict = 'fail';
      crosses.push(`${num} — ${fail} failing check(s): ${item.text}`);
    } else if (pass) {
      mark = `${GREEN}✓${OFF}`; note = `${DIM}${pass} passing (${by})${OFF}`; verdict = 'pass';
    } else if (skip) {
      mark = `${YELLOW}−${OFF}`; note = `${YELLOW}skipped / blocked${OFF}`; verdict = 'skip';
      crosses.push(`${num} — every check skipped: ${item.text}`);
    } else {
      mark = `${RED}✗${OFF}`; note = `${RED}no check${OFF}`; verdict = 'none';
      crosses.push(`${num} — no check for "${item.text}"`);
    }
    verdicts.set(num, verdict);
    const must = item.kind === 'MUST NOT' ? `${DIM} [must not]${OFF}` : '';
    console.log(` ${mark} ${num}  ${item.text.padEnd(width)}  ${note}${must}`);
  }

  // A check claiming an item the checklist does not list. Catches the list and
  // the suites drifting apart, which is how a document like this stops meaning
  // anything without anyone noticing.
  const orphans = [...found.keys()].filter((k) => !items.has(k)).sort();
  if (orphans.length) {
    console.log(`\n${RED}Checks for items that are not on the checklist:${OFF}`);
    for (const o of orphans) {
      const r = found.get(o);
      console.log(`  Item${o} — ${[...r.db.names, ...r.ui.names].slice(0, 3).join('; ')}`);
    }
    crosses.push(`checks reference unlisted item(s): ${orphans.join(', ')}`);
  }

  if (strays.failed.length || strays.skipped.length) {
    console.log(`\n${DIM}Browser tests not on the checklist:${OFF}`);
    for (const t of strays.failed)  console.log(`  ${RED}failed${OFF}   ${t}`);
    for (const t of strays.skipped.slice(0, 12)) console.log(`  ${YELLOW}skipped${OFF}  ${t}`);
    if (strays.skipped.length > 12) console.log(`  ${DIM}… and ${strays.skipped.length - 12} more skipped${OFF}`);
    if (strays.failed.length) {
      console.log(`${DIM}  A failure here is still a real failure. It also explains skipped items:${OFF}`);
      console.log(`${DIM}  a serial spec stops at the first failure, so later tests never run.${OFF}`);
    }
  }

  const ticked = [...verdicts.values()].filter((v) => v === 'pass').length;
  console.log(`\n${BOLD}${ticked} of ${items.size} functions proven.${OFF}`);

  // From here on: set the exit code and return, never process.exit(). That call drops whatever is still waiting in the pipe, and the table is
  // long enough by now for its last rows and the list of crosses to be cut off (28 Dec 2026, PR 276).
  if (broken.length) {
    // Deliberately fatal. A suite that did not run has proven nothing, and the
    // other suite's ticks must not be allowed to stand in for it.
    console.log(`\n${RED}${BOLD}INCOMPLETE${OFF} — a suite did not run, so this table cannot be trusted:\n`);
    for (const b of broken) console.log(`  ${RED}•${OFF} ${b}`);
    console.log(`\n${DIM}Fix the run, or use --db-only / --ui-only to state deliberately which half you are checking.${OFF}`);
    process.exitCode = 1;
    return;
  }

  if (crosses.length) {
    console.log(`\n${RED}${BOLD}FAIL${OFF} — ${crosses.length} function(s) not proven:\n`);
    for (const c of crosses) console.log(`  ${RED}•${OFF} ${c}`);
    console.log(`\n${DIM}No build artifact should be produced from this state.${OFF}`);
    process.exitCode = 1;
    return;
  }

  // A failing test that carries no ItemNN is still a failing test. This block
  // used only to print such failures and then fall through to PASS, which
  // meant a red test could ship an artifact as long as it was not tied to a
  // checklist item — the opposite of what the gate is for. The message two
  // screens up already said "a failure here is still a real failure"; now the
  // exit code says it too.
  if (strays.failed.length) {
    console.log(
      `\n${RED}${BOLD}FAIL${OFF} — ${strays.failed.length} browser test(s) failed ` +
      'that are not tied to a checklist item:\n'
    );
    for (const t of strays.failed) console.log(`  ${RED}•${OFF} ${t}`);
    console.log(
      `\n${DIM}Every function on the checklist is proven, but the suite is not green.${OFF}\n` +
      `${DIM}No build artifact should be produced from this state. Run npm run why.${OFF}`
    );
    process.exitCode = 1;
    return;
  }

  if (dbOnly || uiOnly) {
    console.log(`${YELLOW}${BOLD}PARTIAL${OFF} — only the ${dbOnly ? 'database' : 'browser'} half was checked.`);
    process.exitCode = 0;
    return;
  }

  console.log(`${GREEN}${BOLD}PASS${OFF} — every function on the checklist has a passing check.`);
}

main();
