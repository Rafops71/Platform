#!/usr/bin/env node
//
// Fails the build if a publishing job in .github/workflows/ci.yml could publish
// the site without every check having passed.
//
// WHY A SCRIPT, AND NOT A COMMENT
//
// The whole gate rests on one documented GitHub rule - "If a job fails or is
// skipped, all jobs that need it are skipped" - and on one exception to it:
// a job whose `if:` uses always() (or another status function such as
// failure() or !cancelled()) runs anyway. One word in one line would turn the
// gate back into an alarm that rings after members already have the broken
// version, which is exactly the state this project was in until 2026-10-25.
// A comment in ci.yml saying "never use always() here" cannot enforce itself.
// This can, and it costs a second.
//
// Plain text, not a YAML parser: no YAML library is installed, and this check
// must not depend on adding one.

const fs = require('fs');
const path = require('path');

// DEPLOY_GATE_ROOT lets scripts/test-deploy-gate.js point the check at a copy
// of the workflows with a deliberate break in it. Unset, it checks the repo.
const GATE_ROOT = process.env.DEPLOY_GATE_ROOT || path.join(__dirname, '..');
const FILE = path.join(GATE_ROOT, '.github', 'workflows', 'ci.yml');
// "stress" is not here since 25 Nov 2026: it runs in the nightly run (security-grid.yml), not per push
// (docs/AGREED-2026-11-25-ci-step5.md). Nothing that runs after the publish (the live smoke check) or at night
// may be a requirement either: the list below is EXACT, so a nightly job cannot be made a gate by accident.
const REQUIRED = ['database', 'checklist', 'safari', 'package'];
const STATUS_FUNCTIONS = /\b(always|failure|cancelled)\s*\(/;

const text = fs.readFileSync(FILE, 'utf8');
const lines = text.split('\n');
const problems = [];

// A publishing job's block: from "  <job>:" to the next two-space job key.
// Every job that publishes anywhere gets the same checks.
function checkPublishingJob(job) {
const start = lines.findIndex(l => new RegExp(`^  ${job}:\\s*$`).test(l));
if (start === -1) {
  problems.push(`ci.yml has no \`${job}\` job, so nothing publishes the site behind the gate.`);
} else {
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^  [A-Za-z0-9_-]+:\s*$/.test(lines[i])) { end = i; break; }
  }
  const block = lines.slice(start, end).filter(l => !/^\s*#/.test(l)).join('\n');

  const needs = (block.match(/^\s{4}needs:\s*\[([^\]]*)\]/m) || [])[1];
  if (!needs) {
    problems.push(`the ${job} job has no \`needs:\` list, so it would not wait for the checks.`);
  } else {
    const have = needs.split(',').map(s => s.trim()).filter(Boolean);
    for (const req of REQUIRED) {
      if (!have.includes(req)) problems.push(`the ${job} job does not wait for \`${req}\`.`);
    }
    for (const extra of have.filter((h) => !REQUIRED.includes(h))) {
      problems.push(`the ${job} job waits for \`${extra}\`, which is not one of the gate's checks (${REQUIRED.join(', ')}). The nightly run and the live smoke check are not part of the gate.`);
    }
  }

  const cond = (block.match(/^\s{4}if:\s*(.+)$/m) || [])[1] || '';
  if (STATUS_FUNCTIONS.test(cond)) {
    problems.push(`the ${job} job's \`if:\` uses a status function (${cond.trim()}), so it would publish even after a failed check.`);
  }
  if (!/refs\/heads\/main/.test(cond)) {
    problems.push(`the ${job} job is not limited to main, so a branch run could publish.`);
  }
}
}
for (const job of ['deploy-cloudflare', 'deploy-www']) checkPublishingJob(job);

// GitHub Pages no longer publishes anything (the copy was switched off): NO workflow may contain a deploy-pages step. One
// coming back would be a second, ungated-looking way to publish; the Cloudflare jobs below are the only publishers.
const wfDir = path.dirname(FILE);
for (const f of fs.readdirSync(wfDir).filter(n => /\.ya?ml$/.test(n))) {
  const body = fs.readFileSync(path.join(wfDir, f), 'utf8')
    .split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
  const count = (body.match(/actions\/deploy-pages@/g) || []).length;
  if (count !== 0) {
    problems.push(`${f} contains ${count} deploy-pages step(s); GitHub Pages no longer publishes the site (only the Cloudflare jobs do).`);
  }
  const cf = (body.match(/cloudflare\/wrangler-action@/g) || []).length;
  // ci.yml: the app and the front page. demo-pages.yml: the demo, in its own
  // gated job (checked below). Any other file may not publish to Cloudflare.
  const expectedCf = f === 'ci.yml' ? 2 : (f === 'demo-pages.yml' || f === 'operator-demo-pages.yml') ? 1 : 0;
  if (cf !== expectedCf) {
    problems.push(`${f} contains ${cf} wrangler-action step(s); only ci.yml's deploy-cloudflare and deploy-www jobs, demo-pages.yml's publish-demo job and operator-demo-pages.yml's publish-operator-demo job may publish there (ci.yml: 2, the two demo files: 1).`);
  }
}

// The demo's one Cloudflare publish step: its own job, gated like the others.
// Same rules as the ci.yml jobs (main only, needs the checks, no status
// function, fails on a missing secret), with the demo's own needs and target.
// The same check for each demo site: its own file, its own publish job, its own
// Cloudflare project. Item 42 added the Operator demo; neither may publish to the
// other's project.
function checkDemoPublisher() {
  checkOnePublisher({ file: 'demo-pages.yml', job: 'publish-demo', project: 'myplatform-demo', dir: 'dist-demo' });
  checkOnePublisher({ file: 'operator-demo-pages.yml', job: 'publish-operator-demo', project: 'myplatform-operator-demo', dir: 'dist-demo-operator' });
}

function checkOnePublisher({ file, job, project, dir }) {
  const demo = fs.readFileSync(path.join(path.dirname(FILE), file), 'utf8').split('\n');
  const start = demo.findIndex(l => new RegExp(`^  ${job}:\\s*$`).test(l));
  if (start === -1) {
    problems.push(`${file} has no \`${job}\` job, so nothing publishes the site behind its tests.`);
    return;
  }
  let end = demo.length;
  for (let i = start + 1; i < demo.length; i++) {
    if (/^  [A-Za-z0-9_-]+:\s*$/.test(demo[i])) { end = i; break; }
  }
  const block = demo.slice(start, end).filter(l => !/^\s*#/.test(l)).join('\n');

  const needs = (block.match(/^\s{4}needs:\s*\[([^\]]*)\]/m) || [])[1] || '';
  if (!needs.split(',').map(x => x.trim()).includes('build')) {
    problems.push(`${file}: the publish-demo job does not wait for \`build\` (the demo's browser tests).`);
  }
  const cond = (block.match(/^\s{4}if:\s*(.+)$/m) || [])[1] || '';
  if (STATUS_FUNCTIONS.test(cond)) {
    problems.push(`${file}: the publish-demo job's \`if:\` uses a status function (${cond.trim()}).`);
  }
  if (!/refs\/heads\/main/.test(cond)) {
    problems.push(`${file}: the publish-demo job is not limited to main.`);
  }
  if (!/-z "\$CLOUDFLARE_API_TOKEN"/.test(block) || !/exit 1/.test(block)) {
    problems.push(`${file}: the publish-demo job does not fail when the Cloudflare secrets are missing.`);
  }
  const deployCmd = (block.match(/command:\s*(pages deploy .+)$/m) || [])[1] || '';
  const wantCmd = new RegExp(`^pages deploy ${dir} --project-name=${project} --branch=main\\b`);
  if (!wantCmd.test(deployCmd)) {
    problems.push(`${file}: the ${job} job does not deploy ${dir} to \`${project}\` on main.`);
  }
  const inBlock = (block.match(/cloudflare\/wrangler-action@/g) || []).length;
  if (inBlock !== 1) problems.push(`${file}: the ${job} job must hold the one wrangler step (found ${inBlock}).`);
}
checkDemoPublisher();

// A CHECK THAT MAY FAIL, AND A SECOND WAY TO PUBLISH (owner, 29 Dec 2026; docs/AGREED-2026-12-29-publish-guard.md).
//
// Waiting for a check is worth nothing when the check reports success whatever happens, and the lists above are worth nothing when the
// site can be published by a step they do not look for. Everything here is an exact list of what is allowed today: a new exception has
// to be written down here, on purpose, in the same change.

/** Every job of a workflow, by name, without comment lines. */
function jobsOf(body) {
  const jobs = {};
  let name = null, inJobs = false;
  for (const l of body.split('\n')) {
    if (/^\S/.test(l) && !/^#/.test(l)) { inJobs = /^["']?jobs["']?\s*:/.test(l); name = null; }
    if (!inJobs || /^\s*#/.test(l)) continue;
    const m = l.match(/^  ["']?([A-Za-z0-9_-]+)["']?\s*:/);
    if (m) { name = m[1]; jobs[name] = []; }
    if (name) jobs[name].push(l);
  }
  return Object.fromEntries(Object.entries(jobs).map(([k, v]) => [k, v.join('\n')]));
}

// The checks, and the jobs those checks stand on. `needs` and `if` exactly as they must read; no `if` listed means none is allowed.
const GATE_JOBS = {
  changes: {},
  database: {},
  staging_sql: { needs: 'changes', if: "${{ needs.changes.outputs.browser == 'true' }}" },
  checklist_shard: { needs: '[changes, staging_sql]', if: "${{ needs.changes.outputs.browser == 'true' }}" },
  checklist_exclusive: { needs: '[changes, staging_sql, checklist_shard]',
    if: "${{ !cancelled() && needs.changes.outputs.browser == 'true' && needs.staging_sql.result == 'success' }}" },
  checklist: { needs: '[changes, staging_sql, checklist_shard, checklist_exclusive]',
    if: "${{ always() && needs.changes.outputs.browser == 'true' && needs.staging_sql.result == 'success' }}" },
  safari: { needs: 'checklist' },
  package: { needs: '[database, checklist]' },
};
// The one step that may fail: it removes a pull request's own test accounts and tests nothing.
const MAY_FAIL_STEP = "Remove this run's test accounts (also when the run was cancelled)";
// The only lines that may swallow an error: two reports about a run whose verdict is already given, and the "documents only" question.
const MAY_SWALLOW = ['run: npm run timings || true', 'run: npm run why || true', 'exit 0'];
const SWALLOWS = /\|\|\s*(true|:|echo|printf|exit\s+0)(?=\s|;|"|'|$)|\bset\s+\+[a-z]*e|\bset\s+\+o\s+errexit|\bexit\s+0\b|;\s*true\s*$/;

const ciJobs = jobsOf(text);
for (const [job, want] of Object.entries(GATE_JOBS)) {
  const block = ciJobs[job];
  if (!block) { problems.push(`ci.yml has no \`${job}\` job, and the gate stands on it.`); continue; }
  for (const key of ['needs', 'if']) {
    const have = (block.match(new RegExp(`^ {4}["']?${key}["']?\\s*:\\s*(.*)$`, 'm')) || [])[1];
    if ((have === undefined ? undefined : have.trim()) !== want[key]) {
      problems.push(`the ${job} job's \`${key}:\` is ${have === undefined ? 'missing' : `"${have.trim()}"`}; the gate expects ${want[key] ? `"${want[key]}"` : 'none'}.`);
    }
  }
  const steps = block.split(/^(?= {6}- )/m);
  steps.forEach((step, i) => {
    if (/continue-on-error/.test(step) && !(i > 0 && step.startsWith(`      - name: ${MAY_FAIL_STEP}\n`))) {
      problems.push(`the ${job} job has a \`continue-on-error\` ${i ? `in "${step.split('\n')[0].trim()}"` : 'on the whole job'}, so it reports success when it failed.`);
    }
  });
  for (const l of block.split('\n').map((x) => x.trim())) {
    if (!SWALLOWS.test(l)) continue;
    if (MAY_SWALLOW.includes(l) && (l !== 'exit 0' || job === 'changes')) continue;
    problems.push(`the ${job} job has a line that hides a failure: ${l}`);
  }
  if (/\bshell\s*["']?\s*:/.test(block)) problems.push(`the ${job} job sets its own \`shell:\`; GitHub's own stops at the first error, another may not.`);
}
if (/^["']?defaults["']?\s*:/m.test(text)) problems.push('ci.yml has a `defaults:` block, which can change how every check runs.');
const verdict = (ciJobs.checklist || '').split(/^(?= {6}- )/m).find((st) => st.startsWith('      - name: Every browser machine passed\n')) || '';
if (!verdict.includes("if: ${{ always() && (needs.checklist_shard.result != 'success' || needs.checklist_exclusive.result != 'success') }}") || !/^\s+exit 1$/m.test(verdict)) {
  problems.push('the checklist job no longer fails when a browser machine failed ("Every browser machine passed").');
}

// Publishing needs the Cloudflare key, whatever the step is called. So the key may be handed to these jobs and no other.
const KEY_JOBS = {
  'ci.yml': ['deploy-cloudflare', 'deploy-www'],
  'demo-pages.yml': ['publish-demo'],
  'operator-demo-pages.yml': ['publish-operator-demo'],
  'demo-cloudflare-setup.yml': ['setup'],            // makes the empty demo project; run by hand
  'operator-demo-cloudflare-setup.yml': ['setup'],   // the same for the Operator demo
};
const KEY = /cloudflare_[a-z_]*|\bCF_API_TOKEN\b|\bCF_ACCOUNT_ID\b/i;
const ALL_SECRETS = /secrets\s*:\s*["']?inherit|toJSON\s*\(\s*secrets|\$\{\{[^}]*\bsecrets\s*\[/i;
const PUBLISH_COMMAND = /\bwrangler\b|\bpages\s+(deploy|publish)\b|api\.cloudflare\.com/i;
for (const f of fs.readdirSync(wfDir).filter((n) => /\.ya?ml$/.test(n))) {
  const body = fs.readFileSync(path.join(wfDir, f), 'utf8');
  const allowed = KEY_JOBS[f] || [];
  const blocks = jobsOf(body);
  let rest = body.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  for (const block of Object.values(blocks)) rest = rest.replace(block, () => '');
  for (const [job, block] of [...Object.entries(blocks), ['(outside every job)', rest]]) {
    if (ALL_SECRETS.test(block)) problems.push(`${f}, ${job}: takes a secret without naming it, so this check cannot see whether it is the publishing key.`);
    if (allowed.includes(job)) continue;
    if (KEY.test(block)) problems.push(`${f}, ${job}: is handed the Cloudflare publishing key; only ${Object.entries(KEY_JOBS).map(([a, b]) => `${a} (${b.join(', ')})`).join(', ')} may hold it.`);
    if (PUBLISH_COMMAND.test(block)) problems.push(`${f}, ${job}: holds a Cloudflare publishing command outside the publishing jobs.`);
  }
}
for (const job of KEY_JOBS['ci.yml']) {
  const n = ((ciJobs[job] || '').match(/^\s+command:\s*pages deploy /gm) || []).length;
  if (n !== 1) problems.push(`the ${job} job must publish once (found ${n}).`);
}

if (problems.length) {
  console.error('Deploy gate: FAIL\n' + problems.map(p => '  - ' + p).join('\n'));
  process.exit(1);
}
console.log(`Deploy gate: OK. The site is published only from main, only after ${REQUIRED.join(', ')} pass.`);
