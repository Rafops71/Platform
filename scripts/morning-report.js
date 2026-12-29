#!/usr/bin/env node
//
// The morning report: what changed, what was tested, what passed, what failed,
// and what is not working - written by a script, not by a model.
//
// WHY A SCRIPT
//
// The owner asked to wake up to a report without having to supervise anything.
// The tempting version asks an AI to summarise the night. That would be a model
// describing the work of a model, costing usage every day and saying something
// slightly different each time - the opposite of what this project's
// verification rule demands. Everything below is read from GitHub's own records
// and the live site, and the same night always produces the same report.
//
// WHAT IT CHECKS, AND WHY EACH ONE
//
//   - commits to main in the last 24 hours, so nothing changes unannounced
//   - every workflow run in that window, failures named
//   - the latest CI run on main, job by job, and the checklist's own
//     "N of N functions proven" line read from its log
//   - scheduled jobs that went GREEN WHILE SKIPPING their real work. The email
//     sender did exactly that for weeks: every run green, no email ever sent.
//     A skipped step in a scheduled run is reported as NOT WORKING, never as ok.
//   - scheduled jobs that did NOT START AT ALL (28 Dec 2026). A job that never ran has no run to be red, so the list of runs cannot show it: SCHEDULED
//     below says how long each may be silent, and scripts/check-safety-net.js fails the build when a scheduled job is missing from it.
//   - which revision the live site is actually serving (/REVISION), compared
//     with main, so "deployed" is a fact read off the site and not an inference
//   - that the front page (www.myplatform.trade) answers and still shows the
//     owner's line "Where opportunity meets discretion."
//   - open pull requests and whether their checks pass
//
// RUNNING IT
//
//   GITHUB_TOKEN=... node scripts/morning-report.js            # prints the report
//   GITHUB_TOKEN=... node scripts/morning-report.js --issue    # also files it as an issue
//
// In .github/workflows/morning-report.yml it runs on a schedule and files the
// issue; on a pull request it only writes to the job summary, so a change to
// this script is tested before it can post anything.

'use strict';

const REPO = process.env.GITHUB_REPOSITORY || 'Rafops71/Platform';
const TOKEN = process.env.GITHUB_TOKEN || '';
// The platform's own address (since 2026-10-29): app.myplatform.trade, on
// Cloudflare Pages, the only place the app is published (the old GitHub Pages
// copy is no longer published). SITE_URL overrides it.
const SITE = (process.env.SITE_URL || 'https://app.myplatform.trade/').replace(/\/?$/, '/');
// The front page (since 2026-10-29): a separate Cloudflare project. It has no
// REVISION file, so it is checked by what a visitor sees: it answers, and it
// carries the owner's headline. FRONT_URL and FRONT_PHRASE override them.
const FRONT_URL = (process.env.FRONT_URL || 'https://www.myplatform.trade/');
const FRONT_PHRASE = process.env.FRONT_PHRASE || 'Where opportunity meets discretion.';
// No @mention by default (owner, 2026-10-27): the report is read each morning
// by a scheduled Claude session, which sends him a plain brief only when
// something is wrong. A mention would email him the raw report as well.
// Set REPORT_MENTION to a login to bring the email back.
const OWNER_LOGIN = process.env.REPORT_MENTION || '';
const FILE_ISSUE = process.argv.includes('--issue');
const API = 'https://api.github.com';
const HOURS = Number(process.env.REPORT_HOURS) || 24;

// Local testing only: REPORT_VIA_GH=1 reads GitHub through the `gh` command a
// Claude Code session already has, so the report can be checked against real
// data before CI ever runs it. In GitHub Actions the built-in GITHUB_TOKEN is
// used and this path is never taken. Read-only: it refuses to file an issue.
function viaGh(pathname, raw) {
  const { execFileSync } = require('child_process');
  const out = execFileSync('gh', ['api', pathname.replace(API, '')], { encoding: 'utf8', maxBuffer: 64 << 20 });
  return raw ? out : JSON.parse(out);
}

async function gh(pathname, { raw = false, method = 'GET', body } = {}) {
  if (process.env.REPORT_VIA_GH) {
    if (method !== 'GET') throw new Error('REPORT_VIA_GH is read-only; it will not file an issue.');
    return viaGh(pathname, raw);
  }
  const res = await fetch(pathname.startsWith('http') ? pathname : API + pathname, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`${method} ${pathname} -> HTTP ${res.status}`);
  return raw ? res.text() : res.json();
}

const short = (sha) => (sha || '').slice(0, 7);
const firstLine = (s) => String(s || '').split('\n')[0];
const hhmm = (iso) => (iso || '').slice(11, 16);

/** Every workflow with a schedule, and how many hours may pass since its last scheduled start. GitHub starts these late, often by many hours
 *  (daily ones were seen 24 to 28 hours apart, the email backup up to 9), so the limits leave room for that and still notice one missed turn. */
const SCHEDULED = {
  'send-emails.yml': 18,
  'database-backup.yml': 36,
  'hygiene.yml': 36,
  'reminders.yml': 36,
  'security-grid.yml': 36,
  'morning-report.yml': 36,
  'heartbeat.yml': 4 * 24,
  'business-update.yml': 8 * 24,
};

/** The scheduled jobs that are silent for too long, or switched off. `ask(file)` gives { name, state, last } - `last` is the time of the last
 *  scheduled start, or null. One that cannot be read is reported too: silence is what this looks for. */
async function silentJobs(ask, now = Date.now()) {
  const found = [];
  for (const [file, hours] of Object.entries(SCHEDULED)) {
    let job;
    try { job = await ask(file); } catch (e) { found.push(`**${file}**: could not be asked when it last ran (${e.message}).`); continue; }
    if (job.state !== 'active') { found.push(`**${job.name}** is switched off on GitHub (${job.state}), so it does not run.`); continue; }
    // A run this report belongs to is under way: its own last start is now.
    if (!job.last) { found.push(`**${job.name}** has never started on its schedule.`); continue; }
    const silent = (now - new Date(job.last).getTime()) / 3600e3;
    if (silent > hours) found.push(`**${job.name}** has not started for ${Math.round(silent)} hours (it should at least every ${hours}).`);
  }
  return found;
}

/** Is the platform up, and is it the commit main is at?
 *
 *  Three different failures used to look alike: a network error, an error page
 *  (a 404 or Cloudflare's 522 is HTML, not a revision) and a site that answers
 *  without a revision. The error page was reported as "still on the old branch
 *  publishing, Settings > Pages" - a GitHub Pages sentence that is wrong now
 *  (nothing publishes there any more).
 *  Each is named for what it is, and none waits for ever (20 s). */
async function checkLiveSite(site, head, doFetch = fetch) {
  let res;
  try {
    res = await doFetch(site + 'REVISION', { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    return { live: `could not be reached (${e.message})`, problem: `The platform at ${site} could not be reached (${e.message}).` };
  }
  const rev = (await res.text()).trim();
  if (!res.ok) {
    return { live: `answered HTTP ${res.status}`, problem: `The platform at ${site} answered HTTP ${res.status}, so it is not being served.` };
  }
  if (!/^[0-9a-f]{40}$/.test(rev)) {
    return { live: 'answered, but not with a revision', problem: `${site}REVISION is not a commit: the site is not being published by the gate.` };
  }
  return {
    live: rev === head
      ? `serving the latest main, \`${short(rev)}\``
      : `serving \`${short(rev)}\`; main is at \`${short(head)}\` - the newer commit has not passed every check, or has not been published yet`,
    problem: null,
  };
}

/** Does the front page answer, and does it show the owner's headline?
 *  Checked in the HTML a visitor's browser receives, which carries the English
 *  headline as written (the Spanish one is set by script). */
async function checkFrontPage(url, phrase, doFetch = fetch) {
  let res;
  try {
    res = await doFetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    return { front: `could not be reached (${e.message})`, problem: `The front page at ${url} could not be reached (${e.message}).` };
  }
  if (!res.ok) {
    return { front: `answered HTTP ${res.status}`, problem: `The front page at ${url} answered HTTP ${res.status}.` };
  }
  const html = await res.text();
  if (!html.includes(phrase)) {
    return { front: 'answers, but the headline is missing', problem: `The front page at ${url} answers but does not show "${phrase}".` };
  }
  return { front: `answers and shows "${phrase}"`, problem: null };
}

async function main() {
  const since = new Date(Date.now() - HOURS * 3600e3).toISOString();
  const problems = [];   // anything that needs the owner, in plain words
  const out = [];

  // ------------------------------------------------------------- changes --
  const commits = await gh(`/repos/${REPO}/commits?sha=main&since=${since}&per_page=50`);
  const head = (await gh(`/repos/${REPO}/commits/main`)).sha;

  // ------------------------------------------------------- workflow runs --
  // Every page: the email sender alone runs about 96 times a day, so the first
  // 100 runs could leave a real failure unread.
  const runs = [];
  for (let page = 1; page <= 10; page += 1) {
    const batch = (await gh(`/repos/${REPO}/actions/runs?created=>=${since}&per_page=100&page=${page}`)).workflow_runs || [];
    runs.push(...batch);
    if (batch.length < 100) break;
  }
  const byWorkflow = new Map();
  for (const r of runs) {
    if (!byWorkflow.has(r.name)) byWorkflow.set(r.name, []);
    byWorkflow.get(r.name).push(r);
  }

  // A scheduled job that skipped its real work is not working, however green
  // its run is. Checked on the latest scheduled run of each workflow.
  const idle = [];
  for (const [name, list] of byWorkflow) {
    const sched = list.find((r) => r.event === 'schedule' && r.status === 'completed' && r.conclusion === 'success');   // a red one is reported as red below
    if (!sched) continue;
    const jobs = (await gh(`/repos/${REPO}/actions/runs/${sched.id}/jobs`)).jobs || [];
    for (const j of jobs) {
      for (const st of j.steps || []) {
        // GitHub's own post-job housekeeping steps are skipped routinely and
        // mean nothing; only steps the workflow itself defines count.
        if (st.conclusion === 'skipped' && !/^(Post |Set up job|Complete job)/.test(st.name)) {
          idle.push(`**${name}** ran green but skipped *${st.name}*`);
        }
      }
    }
  }

  // A job that never started leaves no run behind, so each scheduled one is asked when it last did.
  problems.push(...await silentJobs(async (file) => {
    const wf = await gh(`/repos/${REPO}/actions/workflows/${file}`);
    const last = ((await gh(`/repos/${REPO}/actions/workflows/${file}/runs?event=schedule&per_page=1`)).workflow_runs || [])[0];
    return { name: wf.name, state: wf.state, last: last ? last.created_at : null };
  }));

  // ------------------------------------------------- latest CI on main --
  const ciRuns = (await gh(`/repos/${REPO}/actions/workflows/ci.yml/runs?branch=main&per_page=1`)).workflow_runs || [];
  const ci = ciRuns[0];
  let ciJobs = [];
  let checklistLine = 'not read';
  if (ci) {
    ciJobs = (await gh(`/repos/${REPO}/actions/runs/${ci.id}/jobs`)).jobs || [];
    const cl = ciJobs.find((j) => j.name === 'Function checklist');
    if (cl && cl.conclusion) {
      try {
        const log = await gh(`/repos/${REPO}/actions/jobs/${cl.id}/logs`, { raw: true });
        const m = log.match(/(\d+) of (\d+) functions proven/);
        checklistLine = m ? `${m[1]} of ${m[2]} functions proven` : 'the log did not contain the proven-count line';
        if (m && m[1] !== m[2]) problems.push(`The checklist proves only ${m[1]} of ${m[2]} functions.`);
      } catch (e) {
        checklistLine = `could not read the log (${e.message})`;
      }
    }
  }

  // ------------------------------------------------------- the live site --
  const { live, problem } = await checkLiveSite(SITE, head);
  if (problem) problems.push(problem);
  const { front, problem: frontProblem } = await checkFrontPage(FRONT_URL, FRONT_PHRASE);
  if (frontProblem) problems.push(frontProblem);

  // ------------------------------------------------------ pull requests --
  const prs = await gh(`/repos/${REPO}/pulls?state=open&per_page=20`);
  const prLines = [];
  for (const pr of prs) {
    const checks = (await gh(`/repos/${REPO}/commits/${pr.head.sha}/check-runs?per_page=50`)).check_runs || [];
    // The test suite itself, by workflow, for this exact commit. Check runs
    // alone are not enough: a queued workflow creates none until its jobs
    // start, so the reviewer's job reporting green made the second version of
    // this report call a pull request "all checks green" whose tests had not
    // started. A pull request is green only when CI has FINISHED on its commit.
    const ciForPr = ((await gh(`/repos/${REPO}/actions/workflows/ci.yml/runs?head_sha=${pr.head.sha}&per_page=5`)).workflow_runs || [])
      .filter((r) => r.event === 'pull_request' || r.event === 'workflow_dispatch')[0];
    const bad = checks.filter((c) => c.conclusion && !['success', 'skipped', 'neutral'].includes(c.conclusion));
    const pending = checks.filter((c) => !c.conclusion);
    // No check runs at all is NOT green: nothing has been tested yet. The first
    // version of this report said "all checks green" for a pull request whose
    // CI had not started - the exact believed-versus-tested gap it exists for.
    const state = bad.length ? `**failing:** ${bad.map((c) => c.name).join(', ')}`
      : !ciForPr ? '**tests have not run on this commit - not tested**'
      : ciForPr.status !== 'completed' ? `tests ${ciForPr.status} - not yet tested`
      : ciForPr.conclusion !== 'success' ? `**tests ${ciForPr.conclusion}**`
      : pending.length ? `tests passed; ${pending.length} other check(s) still running`
      : 'tests passed, all checks green';
    prLines.push(`- #${pr.number} ${pr.title} — ${state}`);
  }

  // ------------------------------------------------------ assemble it --
  // A cancelled run is only a problem if nothing replaced it. GitHub keeps one
  // pending run per concurrency group and cancels the older one when a newer
  // push arrives - that is housekeeping, and reporting it daily would teach the
  // owner to ignore the report. But a cancellation with no newer run of the
  // same workflow on the same branch is work silently lost (it killed the
  // Spanish film twice), so that one is still reported.
  const replaced = (r) => runs.some((o) => o.workflow_id === r.workflow_id &&
    o.head_branch === r.head_branch && new Date(o.created_at) > new Date(r.created_at));
  // On a work-in-progress branch, a failure followed by a newer run of the same
  // workflow is a try that was fixed, not a problem: on 2026-10-28 thirteen of
  // them (picture-check tries on a pull request, all green before merging)
  // filed a "14 need attention" issue and emailed the owner for nothing. A
  // branch's latest run still counts, so a pull request left red is reported,
  // and every failure on main is reported whatever came after it.
  const failedRuns = runs.filter((r) => r.conclusion && !['success', 'skipped', 'neutral'].includes(r.conclusion)
    && !(r.conclusion === 'cancelled' && replaced(r))
    && !(r.head_branch !== 'main' && replaced(r))
    // A workflow since removed from the repository can never run again, so its
    // last run is history, not lost work (pictures.yml became a job of the
    // security grid on 2026-10-28).
    && !(String(r.path).startsWith('.github/workflows/')
      && !require('fs').existsSync(require('path').join(__dirname, '..', r.path))));
  for (const r of failedRuns) problems.push(`**${r.name}** ${r.conclusion} at ${hhmm(r.created_at)} UTC (run ${r.run_number}).`);
  for (const i of idle) problems.push(i + ' - so it is not doing its job.');
  const ciBad = ciJobs.filter((j) => j.conclusion && !['success', 'skipped'].includes(j.conclusion));
  for (const j of ciBad) problems.push(`Latest CI on main: **${j.name}** ${j.conclusion}.`);

  const day = new Date().toISOString().slice(0, 10);
  out.push(`# Morning report — ${day}`);
  out.push('');
  out.push(problems.length
    ? `## ⚠️ ${problems.length} thing(s) need attention`
    : '## ✅ Nothing needs attention');
  if (problems.length) { out.push(''); for (const p of problems) out.push(`- ${p}`); }
  out.push('');
  out.push(`## Changes to main, last ${HOURS} hours`);
  out.push(commits.length
    ? commits.map((c) => `- \`${short(c.sha)}\` ${firstLine(c.commit.message)}`).join('\n')
    : '- none');
  out.push('');
  out.push('## Latest test run on main');
  if (ci) {
    out.push(`Run ${ci.run_number}, commit \`${short(ci.head_sha)}\`, ${ci.conclusion || ci.status}.`);
    out.push(`Checklist: **${checklistLine}**.`);
    for (const j of ciJobs) {
      const mark = !j.conclusion ? '⏳' : j.conclusion === 'success' ? '✅' : j.conclusion === 'skipped' ? '➖' : '❌';
      out.push(`- ${mark} ${j.name}: ${j.conclusion || 'still running'}`);
    }
  } else {
    out.push('- no CI run found on main');
  }
  out.push('');
  out.push('## Live site');
  out.push(`- the platform (${SITE}): ${live}`);
  out.push(`- the front page (${FRONT_URL}): ${front}`);
  out.push('');
  out.push(`## Everything that ran, last ${HOURS} hours`);
  for (const [name, list] of byWorkflow) {
    const ok = list.filter((r) => r.conclusion === 'success').length;
    const running = list.filter((r) => !r.conclusion).length;
    const bad = list.length - ok - running;
    out.push(`- ${name}: ${list.length} run(s), ${ok} succeeded` +
      (bad ? `, **${bad} did not**` : '') + (running ? `, ${running} still running` : ''));
  }
  if (!byWorkflow.size) out.push('- nothing ran');
  out.push('');
  out.push('## Open pull requests');
  out.push(prLines.length ? prLines.join('\n') : '- none');
  out.push('');
  out.push('---');
  out.push(`Written by \`scripts/morning-report.js\` from GitHub's own records — no AI, no guesswork.${OWNER_LOGIN ? ` @${OWNER_LOGIN}` : ''}`);

  const text = out.join('\n');
  console.log(text);

  if (process.env.GITHUB_STEP_SUMMARY) {
    require('fs').appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
  }
  // Filed only when something needs attention (owner, 2026-10-28: too much
  // GitHub email). An all-clear report stays in the run's summary page.
  if (FILE_ISSUE && problems.length) {
    const issue = await gh(`/repos/${REPO}/issues`, {
      method: 'POST',
      body: { title: `Morning report — ${day}${problems.length ? ` — ${problems.length} need attention` : ' — all clear'}`, body: text },
    });
    console.log(`\nFiled as issue #${issue.number}: ${issue.html_url}`);
  }
}

module.exports = { SCHEDULED, silentJobs };

if (require.main === module) {
  main().catch((e) => {
    console.error('The morning report could not be produced:', e.message);
    process.exit(1);
  });
}
