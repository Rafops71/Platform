# AGREED 30 Nov 2026: a cancelled CI run leaves nothing on staging

Source: Supervisor 2's job order of 30 Nov 2026 ("cancel leaves nothing"), after the cause bit twice that day. No checklist item fits: the checklist lists what the platform does for members, and this is about the test system itself. This carries out the part of `docs/AGREED-2026-11-23-ci-speed.md` (step 1, cancel the superseded run) that left one cost open: what a cancelled browser run leaves behind (named in the header of `.github/workflows/cancel-superseded.yml`).

## The cause
Every push to a pull request cancels the previous run. A cancelled job never reaches its spec files' `afterAll`, so its test accounts, messages and notifications stay on the shared staging database until the two-hour orphan sweep (`tests/e2e/helpers/fixtures.js`). Specs that look a message up by its text (`where body = ...`) then find the cancelled run's copy as well as their own: Item 27 and `mailbox-flow` failed on 30 Nov 2026, twice in one day, on rows left by runs that only a push had cancelled.

## What is built (option 1)
- `scripts/cleanup-run-fixtures.js`: removes the test accounts of ONE run (their listings, messages, mail, deals and notifications, by the same code the specs' own teardown uses) whose address carries that run's id and attempt: `myplatform-e2e-ci<RUN_ID>x<ATTEMPT>w<slot>-...` or `...x<ATTEMPT>-...`. Another run, another attempt (1 does not match 10), a local test account or a real member can never match; the script has a self-test of exactly that and refuses a run id that is not a plain number. No orphan sweep: that stays where it is.
- `.github/workflows/ci.yml`: both browser jobs (Function checklist, Safari) end with a step "Remove this run's test accounts (also when the run was cancelled)": `if: ${{ always() && github.event_name == 'pull_request' }}`, `continue-on-error: true`, `timeout-minutes: 4`. **Pull requests only, which means staging only** (the job's `TARGET_*` rule): a push to main runs on LIVE, where the step is skipped and the suite's own `afterAll` stays the only clean-up, exactly as today. The script is a second lock: it does nothing unless `SUPABASE_URL` is exactly the staging project's address (self-test: the live address, a look-alike address and no address are all refused). GitHub's documentation (read 30 Nov 2026): an `always()` step "will always execute ... even when canceled"; when a job is cancelled its other steps get SIGINT, then SIGTERM after 7500 ms, and the server ends what is left after a 5 minute cancellation period.
- `scripts/check-ci-targets.js` fails the build if either job loses that step, if its `if:` stops being `always()` and pull-request-only, or if it stops being `continue-on-error` (5 more deliberate breaks, 27 in all).
- `tests/e2e/helpers/fixtures.js`: `cleanup()` takes `{ prefixes, label }` for that script; called with no argument it does what it always did.

## What it does not cover (the two-hour sweep stays behind it)
A runner that is lost, a job killed by the server after the 5 minute period, or a clean-up that fails (it is then a warning annotation, not a red run).

## Not in this change (option 2, for the supervisor to decide)
Making the specs that find a message by its fixed text (`mailbox-flow`, `market-scenario`, `full-flow`, `item78-*`, `translate`) immune to a leftover row, by putting the run's tag into those message texts. Nothing is changed in any spec here.
