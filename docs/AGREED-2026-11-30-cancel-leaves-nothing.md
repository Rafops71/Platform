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

## Follow-up: the outbox race (same job, 30 Nov 2026)
Found by the first full run of this change (CI run 46400360530, attempt 2: `mailbox-flow` test 6, "outbox expected 0, got 3"). Not caused by the clean-up step (it runs after the tests); a race of two-worker mode that already existed. Owner's go relayed by the Overseer: it is part of this job.

**The mechanism.** `cleanup()` (`tests/e2e/helpers/fixtures.js`) deletes the `email_outbox` rows addressed to its accounts early and deletes the accounts last. `trg_queue_listing_emails()` (sql/008) queues one row for EVERY approved profile whenever ANY listing is posted, linked to that listing. A listing posted by the other worker between those two steps queues a row for an account of this worker; nothing of this worker removes it (it belongs to the other worker's listing), and test 6 finds it. It disappears later, when the other worker deletes its listing. After the account is deleted nothing can be queued for it (the trigger joins `profiles`), so the window closes there.

**What the second delete covers.** `cleanup()` deletes the rows addressed to its accounts a SECOND time, right after the accounts are deleted: that closes the window for this worker's own addresses. When no account is left, it still deletes rows addressed to its tag by pattern, which the by-run clean-up (`scripts/cleanup-run-fixtures.js`) also needs. It touches only rows addressed to the tag's own addresses. It does not cover rows queued for an account while that account still exists AND is never cleaned up (a lost runner): that is the two-hour sweep's job.

**The test.** `sql/tests/49_outbox_race.sql` (T1 to T4, no migration) shows the mechanism in the database. `tests/e2e/outbox-race.spec.js` (runs alone; listed in `exclusive-specs.js`) posts a listing from an account of another tag at the exact moment, through `cleanup()` itself, using the seam `cleanup({ afterOutboxDelete })`. Run locally against a throwaway PostgreSQL with the whole schema and a small stand-in for the Supabase Auth admin calls (create and delete user): it FAILS without the second delete (one row left) and PASSES with it. Not run against staging: CI is that run. That the race caused the failure of 30 Nov is the likely cause, not a shown one (the rows were gone when read).

## 2 Dec 2026 - the audit trail of a run's own listings (hygiene job)

Ordered by the Supervisor (the daily hygiene check, scripts/verify-live.js, kept counting old "activity rows about something gone").

- **Cause, found in code.** The log triggers record `current_profile_id()`, which is NULL over the suite's direct SQL connection, so every
  audit row a SQL-seeded listing causes has no actor and is keyed ONLY by `details.listing_id`. `cleanup()` finds a run's listing rows
  through the listings that still exist when it starts. A spec that deleted its own listing first (tests/e2e/translate.spec.js, twice
  per run) left those rows where nothing could name them again.
- **Rule.** A spec deletes a listing or a message only through `removeTestListing()` (tests/e2e/helpers/fixtures.js), which removes the
  listing, its messages and the rows only they can name in one call. `scripts/check-test-deletes.js` fails the build (prepush and CI) for a
  raw delete in a spec (one spec, teardown-audit.spec.js, is named as the exception: showing the leak is its job).
- **Rule.** `cleanup()` no longer deletes every notification on the database whose target is gone. It deletes only those created since the
  run's own first account (its own tagged accounts, never the orphans being swept), minus five minutes. What only the page can delete
  (a member pressing Remove) is covered by that net; what is older is not this run's to remove.
- **Proof.** tests/e2e/teardown-audit.spec.js: a run's accounts and SQL-seeded listings, one removed mid-run, then `cleanup()`: none of the
  run's rows remain by the check's own predicate, and an audit row about a gone listing that no run made, and an old notification about
  something gone addressed to a real account, both survive.
- **The old rows on LIVE are not touched by this change.** Clearing them is the owner's decision.
