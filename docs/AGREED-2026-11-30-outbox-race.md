# AGREED 30 Nov 2026: the teardown's outbox race (test infrastructure)

Source: Supervisor 2's job order of 30 Nov 2026, after `mailbox-flow` test 6 failed on CI run 46400360530 (attempt 2). No checklist item fits (it is about the test system, not what the platform does for members); it follows `docs/AGREED-2026-11-30-cancel-leaves-nothing.md` and `docs/AGREED-2026-11-23-ci-speed.md` (two workers).

## The race
`cleanup()` (`tests/e2e/helpers/fixtures.js`) deletes the `email_outbox` rows addressed to its accounts early, and deletes the accounts last. `trg_queue_listing_emails()` (sql/008) queues one row for EVERY approved profile whenever ANY listing is posted, linked to that listing. With two workers, a listing posted by the other worker between the two steps queues a row for an account of this worker; nothing of this worker removes it (it belongs to the other worker's listing), and `mailbox-flow` test 6 then finds it ("outbox 3"). It disappears later, when the other worker deletes its listing. After the account is deleted nothing can be queued for it (the trigger joins `profiles`), so the window closes there.

## The change
- `cleanup()` deletes the rows addressed to its accounts a SECOND time, right after the accounts are deleted; and when no account is left it still deletes rows addressed to its tag (the by-run mode of `scripts/cleanup-run-fixtures.js` needs that). Only rows addressed to the tag's own addresses; nothing else.
- A test seam, `cleanup({ afterOutboxDelete })`, used only by the new spec.
- `sql/tests/49_outbox_race.sql` (no migration): shows the mechanism in the database, T1 to T4.
- `tests/e2e/outbox-race.spec.js` (runs alone, listed in `exclusive-specs.js`): posts a listing from an account of another tag at the exact moment, through `cleanup()` itself. Fails without the second delete (one row left), passes with it.

## What was and was not run
`test:sql` (T1 to T4) and `prepush` ran locally. The new spec was run locally against a throwaway PostgreSQL with the whole schema and a small stand-in for the Supabase Auth admin calls (create and delete user): 1 failed without the second delete ("mail left addressed to accounts that no longer exist"), 1 passed with it. It has NOT been run against staging; CI is that run. That the race caused the failure of 30 Nov is the likely cause, not a shown one (the rows were gone when read).
