#!/usr/bin/env node
'use strict';
// The alarms must be able to ring (docs/AGREED-2026-12-28-safety-net.md). Fails the build when:
//   1. a workflow calls an address with curl and does not ask curl to fail on an error answer: curl calls a 401 or a 500 a success, so the run
//      stays green while the job did nothing (the reminders and the heartbeat did this until 28 Dec 2026);
//   2. a workflow has a schedule and the morning report does not watch it, or the report watches one that has none.
// And it proves silentJobs() of the morning report on made-up jobs. No network, no key.   npm run check:safety-net

const fs = require('fs');
const path = require('path');
const { SCHEDULED, silentJobs } = require('./morning-report');

const WF = path.join(__dirname, '..', '.github', 'workflows');
const files = () => Object.fromEntries(fs.readdirSync(WF).filter((n) => /\.ya?ml$/.test(n)).map((n) => [n, fs.readFileSync(path.join(WF, n), 'utf8')]));

function problemsIn(all, watched) {
  const found = [];
  for (const [name, raw] of Object.entries(all)) {
    const text = raw.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n').replace(/\\\n\s*/g, ' ');
    for (const line of text.split('\n')) {
      for (const call of line.split(/&&|\|\||[|;]|\$\(/).filter((c) => /(^|\s)curl\s/.test(c))) {
        if (!/\s(--fail(-with-body)?|-[a-zA-Z]*f[a-zA-Z]*)(\s|$)/.test(call)) found.push(`${name}: a curl that does not fail on an error answer: ${call.trim().slice(0, 90)}`);
      }
    }
    const scheduled = /^\s*-\s*cron:/m.test(text);
    if (scheduled && !(name in watched)) found.push(`${name} has a schedule and the morning report does not watch it (SCHEDULED in scripts/morning-report.js).`);
    if (!scheduled && name in watched) found.push(`${name} has no schedule, and the morning report would call it silent for ever.`);
  }
  for (const name of Object.keys(watched)) if (!(name in all)) found.push(`the morning report watches ${name}, which does not exist.`);
  return found;
}

async function main() {
  let failed = 0;
  const check = (label, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) { failed++; if (detail) console.log(`        ${detail}`); } };
  const good = files();
  const real = problemsIn(good, SCHEDULED);
  check('every curl in a workflow fails on an error answer, and every scheduled job is watched', real.length === 0, real.join('\n        '));

  // The check is broken on purpose, and must notice each time.
  const swap = (name, a, b) => { if (!good[name].includes(a)) throw new Error(`${name}: nothing to break`); return { ...good, [name]: good[name].replace(a, b) }; };
  check('a reminders call that hides errors is caught', problemsIn(swap('reminders.yml', 'curl -sS --fail-with-body', 'curl -sS'), SCHEDULED).length === 1);
  check('a heartbeat call that hides errors is caught', problemsIn(swap('heartbeat.yml', 'curl -sS --fail ', 'curl -sS '), SCHEDULED).length === 1);
  check('a new scheduled job nobody watches is caught', problemsIn({ ...good, 'new.yml': "on:\n  schedule:\n    - cron: '1 1 * * *'\n" }, SCHEDULED).length === 1);
  check('a watched job whose schedule was removed is caught', problemsIn(swap('hygiene.yml', "- cron: '40 6 * * *'", ''), SCHEDULED).length === 1);

  const now = Date.parse('2026-12-28T12:00:00Z');
  const hoursAgo = (h) => new Date(now - h * 3600e3).toISOString();
  const ask = (over) => async (file) => {
    if (over[file] === 'error') throw new Error('HTTP 500');
    return { name: file, state: 'active', last: hoursAgo(1), ...over[file] };
  };
  const said = async (over) => silentJobs(ask(over), now);
  check('all jobs started lately: nothing is said', (await said({})).length === 0);
  check('GitHub a few hours late (28 hours between two days) is not an alarm', (await said({ 'database-backup.yml': { last: hoursAgo(28) } })).length === 0);
  const late = await said({ 'database-backup.yml': { last: hoursAgo(49) } });
  check('a backup that missed its day is named', late.length === 1 && /database-backup\.yml.*49 hours/.test(late[0]), late.join());
  check('a job GitHub switched off is named', /switched off/.test((await said({ 'reminders.yml': { state: 'disabled_inactivity' } })).join()));
  check('a job that never started, and one that cannot be asked, are named', (await said({ 'hygiene.yml': { last: null }, 'heartbeat.yml': 'error' })).length === 2);

  console.log(failed ? `\n${failed} failed.` : '\nThe alarms can ring.');
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
