#!/usr/bin/env node
//
// Removes the test accounts, listings, messages and mail of ONE CI run: the run this job belongs to. It runs as the last
// step of the two browser-suite jobs (ci.yml, `if: always()`), so it runs when the suite passed, when it failed, and when
// the run was CANCELLED, which is the case it exists for.
//
// WHY. Every push to a pull request cancels the previous run (cancel-superseded.yml). A cancelled job never reaches its
// spec files' afterAll, so its accounts, messages and notifications stayed on the shared staging database until the
// two-hour orphan sweep in tests/e2e/helpers/fixtures.js. Specs that look a message up by its text then found two (the
// run's own and the cancelled run's) and failed: Item 27 and mailbox-flow on 30 Nov 2026, twice in one day.
// GitHub's documentation says an `always()` step "will always execute ... even when canceled", and that a cancelled job's
// other steps get SIGINT then SIGTERM (docs.github.com, expressions and workflow-cancellation pages, read 30 Nov 2026).
//
// WHAT IT TOUCHES. Only accounts whose address carries THIS run's tag: myplatform-e2e-ci<RUN_ID>x<ATTEMPT>w<slot>- (a
// worker's accounts) or myplatform-e2e-ci<RUN_ID>x<ATTEMPT>- (a job with no worker slot, such as Safari). The run id is
// unique to the run and the attempt to the attempt, so another run's accounts, another attempt's accounts, local test
// accounts and real members can never match. There is NO orphan sweep here: that stays where it was.
//
//   node scripts/cleanup-run-fixtures.js            needs the SUPABASE_* values the suite uses, and GITHUB_RUN_ID / GITHUB_RUN_ATTEMPT
//   node scripts/cleanup-run-fixtures.js --self-test   which addresses the patterns match and which they must not (no database)

'use strict';

const E2E_PREFIX = 'myplatform-e2e-';   // the same as fixtures.js; the self-test below checks that

/** The LIKE patterns of one run's accounts. The 'w' and the '-' after the attempt number are what keep attempt 1 from
 *  matching attempt 10 and run 123 from matching run 1234. */
function runPatterns(runId, attempt) {
  if (!/^\d+$/.test(String(runId)) || !/^\d+$/.test(String(attempt))) {
    throw new Error(`refusing to build patterns from run id "${runId}" and attempt "${attempt}": both must be plain numbers`);
  }
  return [`${E2E_PREFIX}ci${runId}x${attempt}w%`, `${E2E_PREFIX}ci${runId}x${attempt}-%`];
}

// What a LIKE pattern means, for the self-test: % is any run of characters, _ any one.
function likeToRegex(pattern) {
  const body = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.');
  return new RegExp(`^${body}$`);
}

/** The staging Supabase project (the same address ci.yml's TARGET_URL names for a pull request). */
const STAGING_REF = 'pqxlfgvjoowawzgoszna';
function isStaging(url) {
  return url === `https://${STAGING_REF}.supabase.co`;
}

function selfTest() {
  const pats = runPatterns('46363352164', '1').map(likeToRegex);
  const hit = (email) => pats.some((r) => r.test(email));
  const cases = [
    // [address, must match?, why]
    ['myplatform-e2e-ci46363352164x1w0-expmine-0a1b2c3d@example.invalid', true, 'a worker-0 account of this run and attempt'],
    ['myplatform-e2e-ci46363352164x1w1-wtpost-0a1b2c3d@example.invalid', true, 'a worker-1 account'],
    ['myplatform-e2e-ci46363352164x1-units-0a1b2c3d@example.invalid', true, 'an account of a job with no worker slot (Safari)'],
    ['myplatform-e2e-ci46363352164x1w99-tdadecoy-0a1b2c3d@example.invalid', true, 'the teardown-audit decoy account (slot 99): a cancelled run cannot leave it behind'],
    ['myplatform-e2e-ci46363352164x2w0-expmine-0a1b2c3d@example.invalid', false, 'the next ATTEMPT of the same run'],
    ['myplatform-e2e-ci46363352164x10w0-expmine-0a1b2c3d@example.invalid', false, 'attempt 10 (1 must not match 10)'],
    ['myplatform-e2e-ci463633521640x1w0-expmine-0a1b2c3d@example.invalid', false, 'a different run whose id starts the same'],
    ['myplatform-e2e-ci4636335216x1w0-expmine-0a1b2c3d@example.invalid', false, 'a different run whose id is a prefix'],
    ['myplatform-e2e-ci46363352165x1w0-expmine-0a1b2c3d@example.invalid', false, 'the run after it'],
    ['myplatform-e2e-locala1b2c3d4w0-expmine-0a1b2c3d@example.invalid', false, 'a local test account'],
    ['jericho-e2e-ci46363352164x1w0-expmine-0a1b2c3d@example.invalid', false, 'the legacy prefix'],
    ['member-example@example.invalid', false, 'a real member (any address that is not a test account)'],
    ['myplatform-e2e-ci46363352164x1@example.invalid', false, 'no label and no dash after the tag'],
  ];
  let bad = 0;
  for (const [email, want, why] of cases) {
    const got = hit(email);
    console.log(`${got === want ? 'ok  ' : 'FAIL'}  ${want ? 'matches' : 'does not match'}: ${why}`);
    if (got !== want) bad++;
  }
  // The prefix here must be the one the fixtures really use, or the patterns would match nothing.
  const { E2E_PREFIX: used, RUN_PREFIX } = require('../tests/e2e/helpers/fixtures');
  const same = used === E2E_PREFIX && RUN_PREFIX.startsWith(E2E_PREFIX);
  console.log(`${same ? 'ok  ' : 'FAIL'}  the prefix is the one the test fixtures use`);
  if (!same) bad++;
  for (const [url, want, why] of [
    [`https://${STAGING_REF}.supabase.co`, true, 'the staging project'],
    ['https://coarclhafggkakmpggfh.supabase.co', false, 'the live project'],
    [`https://${STAGING_REF}.supabase.co.evil.example`, false, 'a look-alike address'],
    ['', false, 'no address'],
  ]) {
    const got = isStaging(url);
    console.log(`${got === want ? 'ok  ' : 'FAIL'}  ${want ? 'is' : 'is not'} treated as staging: ${why}`);
    if (got !== want) bad++;
  }
  let threw = 0;
  for (const [id, att] of [['', '1'], ['12;3', '1'], ['123', ''], ['123', '1 or 1=1'], [undefined, '1']]) {
    try { runPatterns(id, att); } catch { threw++; }
  }
  const ok = threw === 5;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  refuses a run id or attempt that is not a plain number (${threw} of 5)`);
  if (!ok) bad++;
  console.log(bad ? `\n${bad} self-test case(s) failed` : `\nAll ${cases.length + 6} self-test checks passed`);
  process.exit(bad ? 1 : 0);
}

async function main() {
  const runId = process.env.GITHUB_RUN_ID;
  const attempt = process.env.GITHUB_RUN_ATTEMPT || '1';
  if (!runId) {
    console.log('GITHUB_RUN_ID is not set: this step belongs to a CI run, and has nothing to remove outside one.');
    return;
  }
  const patterns = runPatterns(runId, attempt);
  // STAGING ONLY. ci.yml skips this step on a push (which runs on LIVE); this is the second lock, so that no mistake in a
  // workflow can point it at the live project.
  const url = process.env.SUPABASE_URL || '';
  if (!isStaging(url)) {
    console.log(`Not the staging project (${url ? 'the address is not staging' : 'no address set'}): nothing is removed. This step only ever cleans up staging.`);
    return;
  }
  const { cleanup, assertConfigured } = require('../tests/e2e/helpers/fixtures');
  assertConfigured();
  const label = `ci${runId}x${attempt}`;
  console.log(`Removing the test accounts of run ${label}: ${patterns.join('  ')}`);
  const result = await cleanup({ prefixes: patterns, label });
  console.log(`Removed ${result.profiles} test account(s) of run ${label} (and their listings, messages, mail and notifications).`);
}

if (process.argv.includes('--self-test')) selfTest();
else main().catch((e) => {
  // The step is marked continue-on-error in ci.yml: a failed clean-up must not turn a green suite red, and it must not be
  // silent either. The two-hour sweep is still behind it.
  console.error(`::warning::Clean-up of this run's test accounts failed: ${e.message}`);
  process.exit(1);
});
