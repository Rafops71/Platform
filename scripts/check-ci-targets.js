#!/usr/bin/env node
'use strict';
// Which database does each CI run touch? Pull requests: STAGING. Pushes to main: LIVE. Nothing else.
//
// WHY (docs/AGREED-2026-11-16-tooling.md, item 4). The browser suites in ci.yml (the Function checklist
// and Safari) used to run on the live project for every pull request. They now run on staging for a
// pull request and stay on live for a push to main, which is what gates publishing. A rule that moves
// a gate from one database to another must not be able to weaken the gate by accident, so this
// reads .github/workflows/ci.yml and fails the build if:
//   1. the concurrency group is not exactly "ci-staging-database for a pull request, otherwise
//      ci-live-database" (a push must stay in the group apply-sql.yml shares with live);
//   2. either browser job's TARGET_* block differs from the canonical one below, i.e. if anything
//      other than a pull request could resolve to a staging value, or a pull request to a live one;
//   3. any secrets.SUPABASE_* / secrets.STAGING_* appears anywhere else in the file, except the two
//      named steps that have a reason (the read-only "applied live?" probe and the staging bring-up,
//      which only runs on pull requests);
//   4. a SERVE_* line (the test server's override of the project) is not empty on a push;
//   5. the NIGHTLY RUN (docs/AGREED-2026-11-25-ci-step5.md): the security grid, the pictures and "Volume and
//      concurrency" (stress) run in security-grid.yml on its schedule and by hand, and NOT in ci.yml, so they
//      are not on any pull request and not on any push. ci.yml must have none of those jobs and no crowd
//      scan; security-grid.yml must have a schedule, a manual trigger and all three jobs, and the crowd scan.
//      Staging still takes turns inside a pull request: Safari waits for the checklist.
//   6. only a pull request that changes documents alone may skip the browser chain (docs/ROADMAP-2026-11-22.md 0.6, step 2).
//   7. CANCEL LEAVES NOTHING (30 Nov 2026): both browser jobs end with a step that runs scripts/cleanup-run-fixtures.js
//      under `if: always() && pull request` (so also when the run was cancelled, and never on a push, which runs on LIVE), with continue-on-error, so a cancelled run's test accounts
//      do not stay on the shared staging database for two hours.
// It also evaluates the rule for both events and prints what each one resolves to.
//   node scripts/check-ci-targets.js            check the real file
//   node scripts/check-ci-targets.js --self-test   break a copy several ways and require a failure each time

const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', '.github', 'workflows', 'ci.yml');
const GRID_FILE = path.join(__dirname, '..', '.github', 'workflows', 'security-grid.yml');
const OP_FILE = path.join(__dirname, '..', '.github', 'workflows', 'staging-operator.yml');
const PR = "github.event_name == 'pull_request'";
const STAGING_URL = "'https://pqxlfgvjoowawzgoszna.supabase.co'";

const CANONICAL = {
  TARGET_URL: `${PR} && ${STAGING_URL} || secrets.SUPABASE_URL`,
  TARGET_ANON_KEY: `${PR} && '<STAGING-ANON-KEY>' || secrets.SUPABASE_ANON_KEY`,
  TARGET_SERVICE_ROLE_KEY: `${PR} && secrets.STAGING_SUPABASE_SERVICE_ROLE_KEY || secrets.SUPABASE_SERVICE_ROLE_KEY`,
  TARGET_DB_URL: `${PR} && secrets.STAGING_SUPABASE_DB_URL || secrets.SUPABASE_DB_URL`,
};
const GROUP = `${PR} && 'ci-staging-database' || 'ci-live-database'`;
const ALLOWED_STEPS = {
  'Is every new migration applied live?': { secret: 'secrets.SUPABASE_DB_URL', needsPrOnly: false },
  "Bring staging up to this commit's SQL": { secret: 'secrets.STAGING_SUPABASE_DB_URL', needsPrOnly: true },
};

function exprOf(line) { const m = /\$\{\{\s*(.*?)\s*\}\}/.exec(line); return m ? m[1] : null; }
// A long public key is shown as a placeholder so the canonical text stays readable.
const norm = (e) => e && e.replace(/'eyJ[\w.-]+'/g, "'<STAGING-ANON-KEY>'");

/** The text of one job (from "  <id>:" to the next job at the same indent). */
function jobBlock(text, id) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l === `  ${id}:`);
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) if (/^  [A-Za-z][\w-]*:\s*$/.test(lines[i])) { end = i; break; }
  return lines.slice(start, end).join('\n');
}
const runsOf = (block) => (block || '').split('\n').filter((l) => /^\s+run: /.test(l)).map((l) => l.trim());
// The one command that runs in the nightly grid and never in a pull request's grid.
const NIGHTLY_ONLY_RUN = 'run: node scripts/crowd-scan.js';
const MOVED_JOBS = ['grid', 'layout', 'pictures', 'stress'];

function check(text, gridText) {
  const problems = [];
  const lines = text.split('\n');

  // 1. the group
  const g = lines.find((l) => /^\s{2}group:/.test(l) && l.includes('ci-'));
  if (!g || exprOf(g) !== GROUP) problems.push(`concurrency group must be: ${GROUP}`);

  // 2. the TARGET blocks, in exactly two jobs
  for (const [name, canon] of Object.entries(CANONICAL)) {
    const hits = lines.filter((l) => new RegExp(`^\\s+${name}:`).test(l));
    if (hits.length !== 4) problems.push(`${name} must be declared exactly four times (the browser machines, the job for the files that must run alone, the Function checklist job that cleans up, and safari), found ${hits.length}`);
    for (const h of hits) if (norm(exprOf(h)) !== canon) problems.push(`${name} differs from the rule: ${norm(exprOf(h))}`);
  }

  // 3. every other mention of a database secret, by step
  let step = '';
  let stepIf = '';
  let job = '';
  lines.forEach((l, i) => {
    const jm = /^  ([A-Za-z][\w-]*):\s*$/.exec(l);
    if (jm) job = jm[1];
    if (/^\S/.test(l) && !/^jobs:/.test(l)) job = '';
    const sm = /^\s+- name:\s*(.*)$/.exec(l);
    if (sm) { step = sm[1].trim(); stepIf = ''; }
    const im = /^\s+if:\s*(.*)$/.exec(l);
    if (im && step) stepIf = im[1].trim();
    if (!/secrets\.(SUPABASE_|STAGING_)/.test(l) && !/pqxlfgvjoowawzgoszna/.test(l)) return;
    if (/^\s+TARGET_/.test(l)) return;                    // checked in 2
    if (/^\s*#/.test(l)) return;                          // a comment
    const allowed = ALLOWED_STEPS[step];
    // the step's `if:` may sit after its env block, so look ahead a few lines for it
    const ahead = lines.slice(i, i + 12).join('\n');
    const prOnly = /if:\s*github\.event_name == 'pull_request'/.test(ahead) || stepIf === "github.event_name == 'pull_request'";
    if (allowed && l.includes(allowed.secret) && (!allowed.needsPrOnly || prOnly)) return;
    problems.push(`line ${i + 1}: a database secret or the staging address outside the rule, in step "${step}": ${l.trim()}`);
  });

  // 4. SERVE_* empty on a push
  for (const l of lines.filter((x) => /^\s+SERVE_SUPABASE_(URL|KEY):/.test(x))) {
    const e = exprOf(l) || '';
    if (!new RegExp(`^${PR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} && env\\.TARGET_(URL|ANON_KEY) \\|\\| ''$`).test(e)) problems.push(`SERVE_* must be empty unless a pull request: ${l.trim()}`);
  }

  // 5. the nightly run holds the grid, the pictures and stress; ci.yml holds none of them
  const needsOf = (blk) => ((/^    needs: (.*)$/m.exec(blk || '') || [])[1] || '');
  const ifOf = (blk) => ((/^    if: (.*)$/m.exec(blk || '') || [])[1] || '');
  for (const j of MOVED_JOBS) {
    if (jobBlock(text, j)) problems.push(`ci.yml has a "${j}" job: it runs in the nightly run (security-grid.yml) only, never on a pull request or a push (docs/AGREED-2026-11-25-ci-step5.md)`);
  }
  if (/scripts\/crowd-scan\.js/.test(text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n'))) problems.push('the crowd scan is in ci.yml: it is nightly only (owner, 17 Nov 2026)');
  if (gridText != null) {
    const body = gridText.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
    if (!/^on:\n\s+schedule:\n\s+- cron: /m.test(body)) problems.push('security-grid.yml has no schedule: the nightly run would never happen');
    if (!/^\s+workflow_dispatch:/m.test(body)) problems.push('security-grid.yml cannot be run by hand (no workflow_dispatch)');
    if (/^\s+(pull_request|push):/m.test(body)) problems.push('security-grid.yml runs on a pull request or a push: it must be nightly and by hand only');
    for (const j of ['grid', 'pictures', 'stress']) if (!jobBlock(gridText, j)) problems.push(`security-grid.yml has no "${j}" job: it must run in the nightly run`);
    const nightlyRuns = runsOf(jobBlock(gridText, 'grid')).join('\n') + '\n' + runsOf(jobBlock(gridText, 'stress')).join('\n');
    if (!nightlyRuns.includes(NIGHTLY_ONLY_RUN)) problems.push('the crowd scan is missing from the nightly grid in security-grid.yml: it must run there (owner, 17 Nov 2026)');
    const st = jobBlock(gridText, 'stress') || '';
    for (const cmd of ['npm run stress', 'npm run check:recommend-cap', 'npm run check:operator-fanout', 'npm run test:sender']) if (!st.includes(cmd)) problems.push(`the nightly stress job does not run \`${cmd}\``);
    if (/secrets\.SUPABASE_/.test(body.replace(/secrets\.STAGING_[A-Z_]+/g, ''))) problems.push('security-grid.yml names a LIVE secret: the nightly run touches staging only');
  }
  // 6. only a pull request that changes documents alone may skip the browser chain (docs/ROADMAP-2026-11-22.md 0.6, step 2).
  //    A push to main and a manual run always run everything: that run gates publishing.
  const changes = jobBlock(text, 'changes');
  const checklistJob = jobBlock(text, 'checklist');
  const safariJob = jobBlock(text, 'safari');
  if (!changes) problems.push('ci.yml has no "changes" job: the rule for skipping the browser chain on a documents-only pull request lives there');
  else {
    // The branch for anything that is not a pull request must say browser=true and then END (exit 0) before any other line
    // can run, so no later line, however it got there, can turn a push's answer into false.
    if (!/if \[ "\$EVENT" != "pull_request" \]; then\n\s+echo "browser=true" >> "\$GITHUB_OUTPUT"\n\s+echo "[^\n]*"\n\s+exit 0\n\s+fi/.test(changes)) problems.push('the "changes" job must answer browser=true for anything that is not a pull request and then exit 0 at once (a push to main must never skip the checklist)');
    const falseAt = changes.indexOf('browser=false');
    const exitAt = changes.indexOf('exit 0');
    if (falseAt >= 0 && exitAt >= 0 && falseAt < exitAt) problems.push('"browser=false" is written before the push branch has ended');
    if (/browser=\$\{?[a-z]/i.test(changes.slice(0, exitAt < 0 ? 0 : exitAt))) problems.push('the push branch must not compute its answer');
  }
  // The browser suite runs on machines (the matrix of "checklist_shard"), after ONE staging bring-up ("staging_sql"); "checklist" is the job that
  // prints the table from every machine's report (docs/AGREED-2026-11-30-listing-documents-lines.md, decision 48).
  const shardJob = jobBlock(text, 'checklist_shard');
  const sqlJob = jobBlock(text, 'staging_sql');
  const BROWSER_ONLY = "${{ needs.changes.outputs.browser == 'true' }}";
  const FINAL_IF = "${{ always() && needs.changes.outputs.browser == 'true' && needs.staging_sql.result == 'success' }}";
  for (const [name, blk] of [['staging_sql', sqlJob], ['checklist_shard', shardJob]]) {
    if (!blk) { problems.push(`ci.yml has no "${name}" job`); continue; }
    if (ifOf(blk) !== BROWSER_ONLY) problems.push(`the ${name} job's "if" must be exactly: ${BROWSER_ONLY} (it is: ${ifOf(blk) || 'missing'})`);
    if (!/\bchanges\b/.test(needsOf(blk))) problems.push(`the ${name} job must wait for "changes"`);
  }
  if (checklistJob) {
    if (ifOf(checklistJob) !== FINAL_IF) problems.push(`the checklist job's "if" must be exactly: ${FINAL_IF} (it is: ${ifOf(checklistJob) || 'missing'})`);
    if (!/\bchanges\b/.test(needsOf(checklistJob))) problems.push('the checklist job must wait for "changes"');
    for (const need of ['staging_sql', 'checklist_shard']) if (!new RegExp(`\\b${need}\\b`).test(needsOf(checklistJob))) problems.push(`the checklist job must wait for "${need}"`);
    if (!/--merge shard-reports --shards (\d+|\$\{\{[^}]*\}\})/.test(checklistJob)) problems.push('the checklist job must print the table from the machines\' reports (npm run checklist -- --merge shard-reports --shards N)');
  }
  // 8. DECISION 48: the staging bring-up happens ONCE, in its own job, before any machine; no browser machine applies SQL, and no machine removes
  //    the run's accounts (it would delete the accounts the other machines are using: only the job that prints the table does, after all of them).
  if (shardJob) {
    if (!/\bstaging_sql\b/.test(needsOf(shardJob))) problems.push('the checklist_shard job must wait for "staging_sql": the machines must not start before staging has this commit\'s SQL');
    if (/apply-sql/.test(shardJob.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n'))) problems.push('the checklist_shard job applies SQL: with several machines they would all apply the same new migration at once. Only the staging_sql job does');
    if (/cleanup-run-fixtures/.test(shardJob.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n'))) problems.push('the checklist_shard job removes the run\'s test accounts: that would delete the accounts the other machines are using. Only the checklist job does, after every machine');
    // The matrix: "${{ fromJSON(github.event_name == 'pull_request' && '[1,2,3,4]' || '[1]') }}": the machines of a pull request, then of everything else.
    const listed = /^\s+shard: \$\{\{ fromJSON\(github\.event_name == 'pull_request' && '\[([^\]]*)\]' \|\| '\[([^\]]*)\]'\) \}\}/m.exec(shardJob);
    const count = (s) => s.split(',').map((x) => x.trim()).filter(Boolean).length;
    const prMachines = listed ? count(listed[1]) : 0;
    const pushMachines = listed ? count(listed[2]) : 0;
    if (!listed) problems.push("the checklist_shard matrix must be: shard: ${{ fromJSON(github.event_name == 'pull_request' && '[1,2,...]' || '[1]') }} (machines of a pull request, then of a push)");
    else {
      // A push to main (the run that gates publishing) stays on ONE machine until the pull-request runs have shown the sharded suite stable.
      if (pushMachines !== 1) problems.push(`a push to main must run ONE browser machine, the matrix gives ${pushMachines}`);
      // The table job is told how many reports to expect: the machines, plus the job for the files that must run alone (pull requests only).
      const told = /--merge shard-reports --shards \$\{\{ github\.event_name == 'pull_request' && '(\d+)' \|\| '(\d+)' \}\}/.exec(checklistJob || '');
      if (!told) problems.push("the checklist job must be told how many reports to expect: --shards ${{ github.event_name == 'pull_request' && 'N' || 'M' }}");
      else {
        if (Number(told[1]) !== prMachines + 1) problems.push(`a pull request runs ${prMachines} machine(s) and the files that must run alone: the checklist job must expect ${prMachines + 1} reports, it expects ${told[1]}`);
        if (Number(told[2]) !== pushMachines) problems.push(`a push runs ${pushMachines} machine(s) and no separate job: the checklist job must expect ${pushMachines} report(s), it expects ${told[2]}`);
      }
      // The job for the files that must run alone: after EVERY machine, pull requests only, one worker, a slot no machine uses.
      const exJob = jobBlock(text, 'checklist_exclusive');
      if (!exJob) problems.push('ci.yml has no "checklist_exclusive" job: the files in tests/e2e/exclusive-specs.js would never run on a pull request');
      else {
        const exCode = exJob.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
        for (const need of ['changes', 'staging_sql', 'checklist_shard']) if (!new RegExp(`\\b${need}\\b`).test(needsOf(exJob))) problems.push(`the checklist_exclusive job must wait for "${need}": these files count whole tables, so no machine may be writing while they run`);
        if (ifOf(exJob) !== "${{ !cancelled() && needs.changes.outputs.browser == 'true' && needs.staging_sql.result == 'success' }}") problems.push(`the checklist_exclusive job's "if" must be exactly the !cancelled() one with NO event test: on a push the job must run and SUCCEED (a skipped job skips Safari, the build and every publishing job below it, even through the always() table job); it runs after a red machine but not in a run a newer push cancelled (it is: ${ifOf(exJob) || 'missing'})`);
        // On a push this job runs NOTHING but one echo; every other step is for a pull request only.
        const exSteps = exJob.split(/^      - /m).slice(1);
        const PR_IFS = ["${{ github.event_name == 'pull_request' }}", "${{ always() && github.event_name == 'pull_request' }}", "${{ failure() && github.event_name == 'pull_request' }}"];
        const stepIf = (st) => ((/^        if: (.*)$/m.exec(st) || [])[1] || '').trim();
        const exFree = exSteps.filter((st) => !PR_IFS.includes(stepIf(st)));
        if (exFree.length !== 1 || !/^name: Outside a pull request, the files that run alone ran inside the single machine\n/.test(exFree[0]) || stepIf(exFree[0]) !== '' || /\buses:|node |npx |npm /.test(exFree[0].replace(/^name:[^\n]*\n/, '').replace(/^\s*#[^\n]*\n/gm, '')) || !/run: echo "not a pull request - /.test(exFree[0])) problems.push('the checklist_exclusive job must have exactly ONE step whose own `if` is not exactly one of the pull-request forms (`${{ github.event_name == \'pull_request\' }}`, with always() or failure() before the event test): the echo step named "Outside a pull request, the files that run alone ran inside the single machine", which has no `if` and only echoes; every checkout, install, test and upload step is for a pull request only');
        const exWorkers = /E2E_WORKERS: (\$\{\{[^\n]*\}\})/.exec(exJob);
        const shWorkers = /E2E_WORKERS: (\$\{\{[^\n]*\}\})/.exec(shardJob);
        if (!exWorkers || !shWorkers || exWorkers[1] !== shWorkers[1]) problems.push('the checklist_exclusive job must set E2E_WORKERS exactly as the machines do (it decides which project holds the files that must run alone, and its slot offset assumes the machines\' workers)');
        if (/E2E_SLOT_OFFSET/.test(shardJob.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n'))) problems.push('the checklist_shard job sets E2E_SLOT_OFFSET: a machine\'s slot offset is computed from its number (two machines with the same offset would delete each other\'s accounts)');
        if (!/node scripts\/checklist-report\.js --run-exclusive/.test(exCode)) problems.push('the checklist_exclusive job must run: node scripts/checklist-report.js --run-exclusive');
        if (/apply-sql/.test(exCode)) problems.push('the checklist_exclusive job applies SQL: only the staging_sql job does');
        if (/cleanup-run-fixtures/.test(exCode)) problems.push('the checklist_exclusive job removes the run\'s test accounts: only the checklist job does, after every job');
        const workers = /E2E_WORKERS: \$\{\{ github\.event_name == 'pull_request' && '(\d+)'/.exec(shardJob);
        const offset = /E2E_SLOT_OFFSET: '(\d+)'/.exec(exJob);
        if (!workers || !offset || Number(offset[1]) !== prMachines * Number(workers[1])) problems.push(`the checklist_exclusive job's E2E_SLOT_OFFSET must be machines x workers = ${prMachines} x ${workers ? workers[1] : '?'}, so its slot is one no machine uses (it is: ${offset ? offset[1] : 'missing'})`);
        if (!/\bchecklist_exclusive\b/.test(needsOf(checklistJob || ''))) problems.push('the checklist job must wait for "checklist_exclusive"');
        if (!/needs\.checklist_exclusive\.result != 'success'/.test(checklistJob || '')) problems.push('the checklist job must fail when the files that must run alone did not pass (needs.checklist_exclusive.result)');
      }
      if (prMachines > 1 && !/E2E_EXCLUSIVE_JOB: '1'/.test(shardJob)) problems.push('several machines need E2E_EXCLUSIVE_JOB: \'1\' in the checklist_shard job, said once the job for the files that must run alone exists');
    }
    if (!/E2E_SHARD: \$\{\{ matrix\.shard \}\}\/\$\{\{ strategy\.job-total \}\}/.test(shardJob)) problems.push('the checklist_shard job must tell the suite its slice (E2E_SHARD: matrix.shard/strategy.job-total)');
  }
  if (checklistJob) {
    // The clean-up comes BEFORE the table (and the database suite inside it), so a run cancelled while the machines work does not leave its
    // accounts waiting behind minutes of other steps; the verdict on the machines' own result comes AFTER it, so the table is printed first.
    const at = (needle) => checklistJob.indexOf(needle);
    if (at("Remove this run's test accounts") < 0 || at('- name: Tick/cross table') < 0 || at("Remove this run's test accounts") > at('- name: Tick/cross table')) problems.push('the checklist job must remove the run\'s test accounts BEFORE its table step');
    const verdict = /^      - name: Every browser machine passed\n        if: \$\{\{ always\(\) && \(needs\.checklist_shard\.result != 'success' \|\| needs\.checklist_exclusive\.result != 'success'\) \}\}\n        run: \|[\s\S]*?exit 1/m.exec(checklistJob);
    if (!verdict) problems.push('the checklist job must fail when a browser machine did not pass (a step "Every browser machine passed" under if: always() && (the result of the machines, or of the exclusive job, is not success) that ends in exit 1; on a push the exclusive job succeeds, so the test needs no event)');
    else if (at('- name: Every browser machine passed') < at('- name: Tick/cross table')) problems.push('the "Every browser machine passed" step must come after the table');
  }
  if (sqlJob) {
    const probeAt = sqlJob.indexOf('node scripts/check-applied-live.js');
    const applyAt = sqlJob.indexOf('node scripts/apply-sql.js --only-new');
    if (probeAt < 0 || applyAt < 0 || probeAt > applyAt) problems.push('the staging_sql job must run the applied-live probe BEFORE the staging bring-up, as the one job did');
  }
  for (const [name, blk] of [['database', jobBlock(text, 'database')], ['safari', safariJob], ['package', jobBlock(text, 'package')]]) {
    if (blk && /apply-sql\.js --only-new/.test(blk.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n'))) problems.push(`the ${name} job applies SQL to staging: only the staging_sql job does`);
  }
  // 7. cancel leaves nothing: the job that prints the table (after every machine) and Safari remove their own run's accounts, also when cancelled
  for (const [name, blk] of [['checklist', checklistJob], ['safari', safariJob]]) {
    if (!blk) continue;
    const m = /^      - name: Remove this run's test accounts[^\n]*\n([\s\S]*?)(?=^      - |^  [A-Za-z][\w-]*:\s*$|(?![\s\S]))/m.exec(blk);
    if (!m) { problems.push(`the ${name} job has no "Remove this run's test accounts" step: a cancelled run would leave its test accounts on staging for two hours`); continue; }
    const body = m[1].split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
    if (!/^\s+if: \$\{\{ always\(\) && github\.event_name == 'pull_request' \}\}\s*$/m.test(body)) problems.push(`the ${name} job's clean-up step must run under "if: \${{ always() && github.event_name == 'pull_request' }}": always() so it runs when the run is cancelled, and pull requests only because a push runs on LIVE and this step must never touch live`);
    if (!/^\s+continue-on-error: true\s*$/m.test(body)) problems.push(`the ${name} job's clean-up step must be continue-on-error: a failed clean-up is a warning, not a red run`);
    if (!/run: node scripts\/cleanup-run-fixtures\.js\s*$/m.test(body)) problems.push(`the ${name} job's clean-up step must run scripts/cleanup-run-fixtures.js`);
  }
  // 9. THE PUBLISH CHAIN CAN NEVER BE SKIPPED ON A PUSH (3 Dec 2026): GitHub skips every job that needs a skipped job, all the way down
  //    ("a failure or skip applies to all jobs in the dependency chain from the point of failure or skip onwards", docs.github.com, using jobs
  //    in a workflow), also through a job that runs under always(). The exclusive job was skipped on a push; Safari, the build and the three
  //    publishing jobs were skipped with it, and nothing was published from 8c53344 until this rule. So every job that Safari, the build or a
  //    publishing job needs, directly or not, has a job-level `if` that is never false on a push (no `event_name == 'pull_request'`, no
  //    `event_name != 'push'`; the `changes` job writes browser=true on every push, a rule above). The publishing jobs themselves may test for a push.
  {
    const ids = [...text.matchAll(/^  ([A-Za-z][\w-]*):\s*$/gm)].map((m) => m[1]);
    const needTokens = (blk) => needsOf(blk).split(/[\s,\[\]]+/).filter(Boolean);
    const ancestors = new Set();
    const walk = (id) => { for (const n of needTokens(jobBlock(text, id))) if (ids.includes(n) && !ancestors.has(n)) { ancestors.add(n); walk(n); } };
    // The chain is Safari, the build (package) and EVERYTHING that needs one of them, however it is named (a publishing job added later is covered).
    const tail = new Set(['safari', 'package'].filter((id) => ids.includes(id)));
    for (const need of ['safari', 'package']) if (!ids.includes(need)) problems.push(`ci.yml has no "${need}" job: the publish-chain rule cannot be checked`);
    for (let grew = true; grew;) { grew = false; for (const id of ids) if (!tail.has(id) && needTokens(jobBlock(text, id)).some((n) => tail.has(n))) { tail.add(id); grew = true; } }
    for (const id of tail) walk(id);
    for (const id of new Set([...ancestors, ...tail])) {
      const cond = ifOf(jobBlock(text, id) || '');
      if (cond && /github\.event_name\s*==\s*'pull_request'|github\.event_name\s*!=\s*'push'/.test(cond)) problems.push(`the job "${id}" is in the publish chain (Safari, the build or a publishing job needs it, directly or not) and its job-level "if" is false on a push (${cond}): it would be SKIPPED, and so would everything below it; give it an "if" that does not exclude a push and put the event test on its steps`);
    }
  }
  // staging still takes turns inside a pull request: Safari waits for the checklist
  if (safariJob && !/\bchecklist\b/.test(needsOf(safariJob))) problems.push('the safari job must wait for "checklist": staging jobs take turns');
  return problems;
}

/** What the rule resolves to for an event: 'staging', 'live', or 'mixed'. */
function resolve(event) {
  const kinds = Object.values(CANONICAL).map((c) => {
    const m = /^(.*?) && (.*?) \|\| (.*)$/.exec(c);
    const picked = event === 'pull_request' ? m[2] : m[3];
    return /STAGING|pqxlfg/.test(picked) ? 'staging' : 'live';
  });
  return new Set(kinds).size === 1 ? kinds[0] : 'mixed';
}

/** The two workflows that take a turn on the one staging database must QUEUE (queue: max), never let a third run cancel the waiting one. */
function queueProblems(name, text) {
  const body = text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  const m = /^concurrency:\n((?:[ \t]+.*\n)+)/m.exec(body);
  if (!m) return [`${name} has no workflow-level concurrency block`];
  const p = [];
  if (!/^\s+group:\s*staging-database\s*$/m.test(m[1])) p.push(`${name}: the concurrency group must be exactly staging-database`);
  if (!/^\s+queue:\s*max\s*$/m.test(m[1])) p.push(`${name}: the concurrency block must say "queue: max" (without it a third run cancels the one that is waiting)`);
  if (/cancel-in-progress:\s*true/.test(m[1])) p.push(`${name}: cancel-in-progress must not be true on the staging line (and GitHub rejects it together with queue: max)`);
  return p;
}

if (process.argv.includes('--self-test')) {
  const real = fs.readFileSync(FILE, 'utf8');
  const gridReal = fs.readFileSync(GRID_FILE, 'utf8');
  if (check(real, gridReal).length) { console.error('self-test FAILED: the real file does not pass:\n' + check(real, gridReal).join('\n')); process.exit(1); }
  const mutations = {
    'a push resolves to staging': (t) => t.replace(`|| secrets.SUPABASE_DB_URL }}`, `|| secrets.STAGING_SUPABASE_DB_URL }}`),
    'a pull request resolves to live': (t) => t.replace(`secrets.STAGING_SUPABASE_SERVICE_ROLE_KEY || secrets.SUPABASE_SERVICE_ROLE_KEY`, `secrets.SUPABASE_SERVICE_ROLE_KEY || secrets.SUPABASE_SERVICE_ROLE_KEY`),
    'the group stops separating live from staging': (t) => t.replace(`'ci-staging-database' || 'ci-live-database'`, `'ci-live-database' || 'ci-live-database'`),
    'a browser step names a live secret directly': (t) => t.replace(`SUPABASE_DB_URL: \${{ env.TARGET_DB_URL }}\n          SERVE_SUPABASE_URL`, `SUPABASE_DB_URL: \${{ secrets.SUPABASE_DB_URL }}\n          SERVE_SUPABASE_URL`),
    'a publishing job is handed the staging key': (t) => t.replace(`  deploy-www:\n    name: Publish the front page to Cloudflare Pages\n`, `  deploy-www:\n    name: Publish the front page to Cloudflare Pages\n    env:\n      K: \${{ secrets.STAGING_SUPABASE_SERVICE_ROLE_KEY }}\n`),
    'the push branch no longer ends at once': (t) => t.replace('echo "Not a pull request: every suite always runs (this is the run that gates publishing)."\n            exit 0', 'echo "Not a pull request: every suite always runs (this is the run that gates publishing)."'),
    'a push could skip the checklist': (t) => t.replace('echo "browser=true" >> "$GITHUB_OUTPUT"\n            echo "Not a pull request', 'echo "browser=false" >> "$GITHUB_OUTPUT"\n            echo "Not a pull request'),
    'the checklist can be skipped for another reason': (t) => t.replace("    if: ${{ needs.changes.outputs.browser == 'true' }}\n    runs-on", "    if: ${{ needs.changes.outputs.browser == 'true' && github.actor != 'x' }}\n    runs-on"),
    'Safari stops waiting for the checklist': (t) => t.replace(/(  safari:[\s\S]*?)    needs: checklist\n/, '$1    needs: changes\n'),
    'the grid comes back as a job of ci.yml': (t) => t.replace('\n  package:\n', '\n  grid:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo\n\n  package:\n'),
    'the pictures come back as a job of ci.yml': (t) => t.replace('\n  package:\n', '\n  pictures:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo\n\n  package:\n'),
    'stress comes back as a job of ci.yml': (t) => t.replace('\n  package:\n', '\n  stress:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm run stress\n\n  package:\n'),
    'the crowd scan appears in ci.yml': (t) => t.replace('\n  package:\n', '\n  extra:\n    runs-on: ubuntu-latest\n    steps:\n      - run: node scripts/crowd-scan.js\n\n  package:\n'),
    'the checklist job loses its clean-up step': (t) => t.replace(/(\n  checklist:\n[\s\S]*?)      - name: Remove this run's test accounts[^\n]*\n[\s\S]*?run: node scripts\/cleanup-run-fixtures\.js\n/, '$1'),
    'the clean-up waits behind the table': (t) => { const m = /(\n  checklist:\n[\s\S]*?)(      # FIRST, before the download[\s\S]*?run: node scripts\/cleanup-run-fixtures\.js\n\n)([\s\S]*?)(      - name: Every browser machine passed)/.exec(t); return m ? t.replace(m[0], m[1] + m[3] + m[2] + m[4]) : t; },
    'the table job stops failing when a machine did not pass': (t) => t.replace("needs.checklist_shard.result != 'success'", "needs.checklist_shard.result == 'never'"),
    'the machine verdict comes before the table': (t) => { const m = /(      - name: Every browser machine passed\n[\s\S]*?exit 1\n)/.exec(t); return m ? t.replace(m[1], '').replace('      - name: Tick/cross table\n        run: npm run checklist -- --merge', m[1] + '\n      - name: Tick/cross table\n        run: npm run checklist -- --merge') : t; },
    'the Safari job loses its clean-up step': (t) => t.replace(/(  safari:[\s\S]*?)      - name: Remove this run's test accounts[^\n]*\n[\s\S]*?run: node scripts\/cleanup-run-fixtures\.js\n/, '$1'),
    'a clean-up step stops running when cancelled': (t) => t.replace("        if: ${{ always() && github.event_name == 'pull_request' }}\n        continue-on-error: true", "        if: ${{ failure() && github.event_name == 'pull_request' }}\n        continue-on-error: true"),
    'a clean-up step would also run on a push, on LIVE': (t) => t.replace("        if: ${{ always() && github.event_name == 'pull_request' }}\n        continue-on-error: true", '        if: always()\n        continue-on-error: true'),
    'a clean-up failure turns the run red': (t) => t.replace("        continue-on-error: true\n        timeout-minutes: 4", '        timeout-minutes: 4'),
    // decision 48: the machines, the one staging bring-up and the job that prints the table
    'a browser machine applies SQL itself': (t) => t.replace("      - name: Keep this machine's report\n", "      - name: Apply SQL on a machine\n        run: node scripts/apply-sql.js --only-new\n\n      - name: Keep this machine's report\n"),
    'a browser machine removes the run\'s accounts': (t) => t.replace("      - name: Keep this machine's report\n", "      - name: Remove this run's test accounts (a machine)\n        run: node scripts/cleanup-run-fixtures.js\n\n      - name: Keep this machine's report\n"),
    'the machines stop waiting for the staging bring-up': (t) => t.replace('    needs: [changes, staging_sql]\n    # Skipped only on a pull request that changes documents alone (see the "changes" job); always runs otherwise.', '    needs: changes\n    # Skipped only on a pull request that changes documents alone (see the "changes" job); always runs otherwise.'),
    'the table job stops waiting for the machines': (t) => t.replace('    needs: [changes, staging_sql, checklist_shard]\n', '    needs: [changes, staging_sql]\n'),
    'the table job loses always()': (t) => t.replace("${{ always() && needs.changes.outputs.browser == 'true' && needs.staging_sql.result == 'success' }}", "${{ needs.changes.outputs.browser == 'true' }}"),
    'a fifth machine is added without telling the table job': (t) => t.replace("'[1,2,3,4]'", "'[1,2,3,4,5]'"),
    'the table job is told more reports than exist on a pull request': (t) => t.replace("&& '5' || '1'", "&& '7' || '1'"),
    'a push to main is sharded': (t) => t.replace("|| '[1]') }}", "|| '[1,2]') }}"),
    'the files that must run alone are not waited for by the table job': (t) => t.replace('    needs: [changes, staging_sql, checklist_shard, checklist_exclusive]\n', '    needs: [changes, staging_sql, checklist_shard]\n'),
    'the files that must run alone start before the machines have finished': (t) => t.replace('    needs: [changes, staging_sql, checklist_shard]\n    # After EVERY browser machine', '    needs: [changes, staging_sql]\n    # After EVERY browser machine'),
    'the files that must run alone are SKIPPED on a push again (the 3 Dec regression)': (t) => t.replace("    if: ${{ !cancelled() && needs.changes.outputs.browser == 'true' && needs.staging_sql.result == 'success' }}\n    runs-on", "    if: ${{ !cancelled() && github.event_name == 'pull_request' && needs.changes.outputs.browser == 'true' && needs.staging_sql.result == 'success' }}\n    runs-on"),
    'the files that must run alone start even when a newer push cancelled the run': (t) => t.replace("    if: ${{ !cancelled() && needs.changes.outputs.browser == 'true' && needs.staging_sql.result == 'success' }}\n    runs-on", "    if: ${{ always() && needs.changes.outputs.browser == 'true' && needs.staging_sql.result == 'success' }}\n    runs-on"),
    'a step of the files that must run alone gets an if that is also true on a push': (t) => t.replace("      - run: npm ci\n        if: ${{ github.event_name == 'pull_request' }}\n\n\n      - name: Confirm", "      - run: npm ci\n        if: ${{ github.event_name == 'pull_request' || always() }}\n\n\n      - name: Confirm"),
    'the echo step of the files that must run alone is gone': (t) => t.replace(/      - name: Outside a pull request, the files that run alone ran inside the single machine\n[\s\S]*?\n\n/, ''),
    'a checkout of the files that must run alone also runs on a push': (t) => t.replace("      - uses: actions/checkout@v5\n        if: ${{ github.event_name == 'pull_request' }}\n      - uses: actions/setup-node@v5\n        if: ${{ github.event_name == 'pull_request' }}\n        with:\n          node-version: '22'\n          cache: npm\n      - run: npm ci\n        if: ${{ github.event_name == 'pull_request' }}\n\n\n      - name: Confirm", "      - uses: actions/checkout@v5\n      - uses: actions/setup-node@v5\n        if: ${{ github.event_name == 'pull_request' }}\n        with:\n          node-version: '22'\n          cache: npm\n      - run: npm ci\n        if: ${{ github.event_name == 'pull_request' }}\n\n\n      - name: Confirm"),
    'the tests of the files that must run alone also run on a push': (t) => t.replace("      - name: Tick/cross table\n        if: ${{ github.event_name == 'pull_request' }}\n        # scripts/serve.js is started by playwright.config.js — nothing to start\n        # here. Exits non-zero if any function is crossed or unproven.\n        #\n        # WHICH DATABASE: staging on a pull request, live on a push to main or a manual run\n        # (TARGET_* at the top of this job). SERVE_* make the test server hand the pages the\n        # same project, since js/supabase-config.js names live; they are empty on a push.\n        env:\n          SUPABASE_URL: ${{ env.TARGET_URL }}\n          SUPABASE_PUBLISHABLE_KEY: ${{ env.TARGET_ANON_KEY }}\n          SUPABASE_SERVICE_ROLE_KEY: ${{ env.TARGET_SERVICE_ROLE_KEY }}\n          SUPABASE_DB_URL: ${{ env.TARGET_DB_URL }}\n          SERVE_SUPABASE_URL: ${{ github.event_name == 'pull_request' && env.TARGET_URL || '' }}\n          SERVE_SUPABASE_KEY: ${{ github.event_name == 'pull_request' && env.TARGET_ANON_KEY || '' }}\n          OPERATOR_EMAIL: ${{ secrets.OPERATOR_EMAIL }}\n          # How many spec files run at once (docs/AGREED-2026-11-23-ci-speed.md, PR 2). Pull requests run on staging with 2.\n          # A push to main (live, the run that gates publishing) stays at 1 until the pull-request runs have shown the\n          # parallel suite stable over several runs; then this is the one line to change. With more than 1, the files in\n          # tests/e2e/exclusive-specs.js run alone after the others (scripts/checklist-report.js).\n          E2E_WORKERS: ${{ github.event_name == 'pull_request' && '2' || '1' }}\n          # This job's accounts carry a slot no machine uses: after the machines' slots (4 machines x 2 workers = w0..w7), so w8\n          # (scripts/check-ci-targets.js checks the number against the matrix).\n          E2E_SLOT_OFFSET: '8'\n        run: node scripts/checklist-report.js --run-exclusive", "      - name: Tick/cross table\n        env:\n          E2E_SLOT_OFFSET: '8'\n          E2E_WORKERS: ${{ github.event_name == 'pull_request' && '2' || '1' }}\n        run: node scripts/checklist-report.js --run-exclusive"),
    'the table job stops treating the exclusive job as part of the gate on a push again': (t) => t.replace("(needs.checklist_shard.result != 'success' || needs.checklist_exclusive.result != 'success')", "(needs.checklist_shard.result != 'success' || (github.event_name == 'pull_request' && needs.checklist_exclusive.result != 'success'))"),
    'a machine job gets an event test in its if (it would be skipped on a push)': (t) => t.replace("  checklist_shard:\n", "  checklist_shard:\n    # (mutation)\n").replace(/(  checklist_shard:[\s\S]*?    if: \$\{\{ needs\.changes\.outputs\.browser == 'true')/, "$1 && github.event_name != 'x'"),
    'the table job (the publish chain goes through it) gets an event test in its if': (t) => t.replace("    if: ${{ always() && needs.changes.outputs.browser == 'true' && needs.staging_sql.result == 'success' }}\n    runs-on: ubuntu-latest\n    env:", "    if: ${{ always() && github.event_name == 'pull_request' && needs.changes.outputs.browser == 'true' && needs.staging_sql.result == 'success' }}\n    runs-on: ubuntu-latest\n    env:"),
    'the files that must run alone use another worker count than the machines': (t) => t.replace(/(  checklist_exclusive:[\s\S]*?E2E_WORKERS: \$\{\{ github\.event_name == 'pull_request' && )'2'/, "$1'3'"),
    'a machine sets its own slot offset': (t) => t.replace("          E2E_EXCLUSIVE_JOB: '1'\n", "          E2E_EXCLUSIVE_JOB: '1'\n          E2E_SLOT_OFFSET: '0'\n"),
    'the files that must run alone share a slot with a machine': (t) => t.replace("E2E_SLOT_OFFSET: '8'", "E2E_SLOT_OFFSET: '6'"),
    'the files that must run alone are not run': (t) => t.replace('--run-exclusive', '--run-machine'),
    'the table job stops failing when the files that must run alone did not pass': (t) => t.replace("needs.checklist_exclusive.result != 'success'", "needs.checklist_exclusive.result == 'never'"),
    'the machine is not told its slice': (t) => t.replace('E2E_SHARD: ${{ matrix.shard }}/${{ strategy.job-total }}', 'E2E_SHARD: 1/1'),
    'the probe runs after the staging bring-up': (t) => t.replace(/(      - name: Is every new migration applied live\?[\s\S]*?        run: node scripts\/check-applied-live\.js\n)([\s\S]*?)(        run: node scripts\/apply-sql\.js --only-new\n)/, '$2$3$1'),
    'the staging bring-up job can be skipped for another reason': (t) => t.replace("  staging_sql:\n    name: Bring staging up to date\n    needs: changes\n    # Skipped only on a pull request that changes documents alone, like the browser suites (see the \"changes\" job).\n    if: ${{ needs.changes.outputs.browser == 'true' }}", "  staging_sql:\n    name: Bring staging up to date\n    needs: changes\n    if: ${{ needs.changes.outputs.browser == 'true' && github.actor != 'x' }}"),
    'the test server override stays set on a push': (t) => t.replace(`SERVE_SUPABASE_URL: \${{ github.event_name == 'pull_request' && env.TARGET_URL || '' }}`, `SERVE_SUPABASE_URL: \${{ env.TARGET_URL }}`),
  };
  for (const [what, mutate] of Object.entries(mutations)) {
    const mutated = mutate(real);
    if (mutated === real) { console.error(`self-test FAILED: the mutation "${what}" did not change the file`); process.exit(1); }
    if (!check(mutated, gridReal).length) { console.error(`self-test FAILED: "${what}" was not caught`); process.exit(1); }
  }
  // the nightly file is broken instead
  const nightlyBreaks = {
    'the crowd scan is dropped from the nightly': (g) => g.replace(/      - name: Forty members at once\n(?:        if: [^\n]*\n)?        run: node scripts\/crowd-scan\.js\n/, ''),
    'the nightly loses its schedule': (g) => g.replace(/  schedule:\n    - cron: [^\n]*\n/, ''),
    'the nightly cannot be run by hand': (g) => g.replace('  workflow_dispatch: {}\n', ''),
    'the nightly runs on every pull request': (g) => g.replace('on:\n  schedule:', 'on:\n  pull_request:\n  schedule:'),
    'the nightly loses the stress job': (g) => g.replace('  stress:\n    name: Volume and concurrency', '  stress_gone:\n    name: Volume and concurrency'),
    'the nightly stress job loses the cap check': (g) => g.replace('npm run check:recommend-cap', 'echo skipped'),
    'the nightly stress job loses the Operator fan-out check': (g) => g.replace('npm run check:operator-fanout 2>&1', 'echo skipped 2>&1').replace('npm run check:operator-fanout -- --no-lock', 'echo skipped'),
    'the nightly loses the pictures': (g) => g.replace('\n  pictures:\n', '\n  pictures_gone:\n'),
    'the nightly is handed a live secret': (g) => g.replace('secrets.STAGING_SUPABASE_DB_URL', 'secrets.SUPABASE_DB_URL'),
  };
  for (const [what, mutate] of Object.entries(nightlyBreaks)) {
    const mutated = mutate(gridReal);
    if (mutated === gridReal) { console.error(`self-test FAILED: the mutation "${what}" did not change security-grid.yml`); process.exit(1); }
    if (!check(real, mutated).length) { console.error(`self-test FAILED: "${what}" was not caught`); process.exit(1); }
  }
  const queueFiles = { 'security-grid.yml': gridReal, 'staging-operator.yml': fs.readFileSync(OP_FILE, 'utf8') };
  let queueBreaks = 0;
  for (const [name, real0] of Object.entries(queueFiles)) {
    if (queueProblems(name, real0).length) { console.error('self-test FAILED: the real ' + name + ' does not pass the queue rule:\n' + queueProblems(name, real0).join('\n')); process.exit(1); }
    for (const [what, mutate] of Object.entries({
      'queue: max is dropped': (t) => t.replace('  queue: max\n', ''),
      'queue is set to single': (t) => t.replace('  queue: max\n', '  queue: single\n'),
      'the group is renamed': (t) => t.replace('group: staging-database', 'group: some-other-group'),
      'cancel-in-progress becomes true': (t) => t.replace('cancel-in-progress: false', 'cancel-in-progress: true'),
    })) {
      const mutated = mutate(real0);
      if (mutated === real0) { console.error(`self-test FAILED: the mutation "${what}" did not change ${name}`); process.exit(1); }
      if (!queueProblems(name, mutated).length) { console.error(`self-test FAILED: "${what}" in ${name} was not caught`); process.exit(1); }
      queueBreaks++;
    }
  }
  console.log(`CI target rule: the real file passes and all ${Object.keys(mutations).length + Object.keys(nightlyBreaks).length + queueBreaks} deliberate breaks are caught.`);
  process.exit(0);
}

const problems = check(fs.readFileSync(FILE, 'utf8'), fs.readFileSync(GRID_FILE, 'utf8'))
  .concat(queueProblems('security-grid.yml', fs.readFileSync(GRID_FILE, 'utf8')), queueProblems('staging-operator.yml', fs.readFileSync(OP_FILE, 'utf8')));
if (problems.length) {
  console.error('\nCI target check FAILED\n');
  problems.forEach((p) => console.error('  • ' + p));
  process.exit(1);
}
console.log(`CI target rule OK: a pull request's browser suites use ${resolve('pull_request').toUpperCase()}, a push to main uses ${resolve('push').toUpperCase()}.`);
