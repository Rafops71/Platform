// The test teardown leaves no mail addressed to its accounts, even when another worker posts a listing in the middle of it
// (docs/AGREED-2026-11-30-cancel-leaves-nothing.md, follow-up: the outbox race). Test infrastructure: it proves no function on docs/CHECKLIST.md.
//
// The race (CI run 46400360530, attempt 2, mailbox-flow test 6): cleanup() deletes the email_outbox rows addressed to its
// accounts early and deletes the accounts last. trg_queue_listing_emails() (sql/008) queues a row for every approved Operator (sql/099; for every member before)
// whenever ANY listing is posted, linked to that listing. A listing posted by another worker between the two queued a row for
// an account of this worker, and nothing of this worker removed it. sql/tests/49_outbox_race.sql shows the mechanism in the
// database; this reproduces it through cleanup() itself: the listing is posted by an account of ANOTHER tag, at the exact
// moment (cleanup's test seam afterOutboxDelete), so the result does not depend on timing. Without the second delete in
// cleanup() this test fails with one row; with it, none.
//
// It posts a listing, which queues a mail row for every approved Operator, a neighbour's included, so it runs alone
// (tests/e2e/exclusive-specs.js).

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured, RUN_PREFIX, RUN_TAG, E2E_PREFIX } = require('./helpers/fixtures');
const { query } = require('../../scripts/db');

// The "other worker": an account whose address does NOT start with this worker's RUN_PREFIX, so cleanup() never touches it.
const FOREIGN_LIKE = `${E2E_PREFIX}race${RUN_TAG}-%`;

test.afterAll(async () => {
  await cleanup();                                                          // this worker's own accounts
  await cleanup({ prefixes: [FOREIGN_LIKE], label: `race${RUN_TAG}` });     // the foreign account, its listing and its mail
});

test('cleanup() leaves no mail addressed to its accounts when another worker posts a listing in the middle of it', async () => {
  test.setTimeout(120_000);
  assertConfigured();
  await cleanup();

  const op = await createAccount({ label: 'raceop', role: 'operator', status: 'approved' });
  const foreign = await createAccount({ label: 'racepost', role: 'participant', status: 'approved' });
  // Give the second account another tag, in both places the address lives.
  const foreignEmail = `${E2E_PREFIX}race${RUN_TAG}-poster@example.invalid`;
  await query('update auth.users set email = $2 where id = $1', [foreign.userId, foreignEmail]);
  await query('update public.profiles set email = $2 where id = $1', [foreign.profileId, foreignEmail]);

  let posted = null;
  await cleanup({
    afterOutboxDelete: async () => {
      // "Another worker's spec posts a listing now." Queues a mail row for every approved Operator, op's included.
      const { rows } = await query(
        `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number)
         values ($1, 'sell', 'Race Copper', 1, 'Metric tons', 'FOB', 'Chile', 'available', public.next_reference('sell'))
         returning id`, [foreign.profileId]);
      posted = rows[0].id;
      const { rows: queued } = await query(
        'select count(*)::int n from public.email_outbox where related_listing_id = $1 and to_email like $2', [posted, `${RUN_PREFIX}%`]);
      expect(queued[0].n, 'the listing posted in the middle queued mail for this worker\'s still-existing account').toBeGreaterThan(0);
    },
  });
  expect(posted, 'the seam ran').not.toBeNull();

  const { rows } = await query('select to_email from public.email_outbox where to_email like $1', [`${RUN_PREFIX}%`]);
  expect(rows, 'mail left addressed to accounts that no longer exist').toEqual([]);
  const { rows: gone } = await query('select count(*)::int n from public.profiles where email like $1', [`${RUN_PREFIX}%`]);
  expect(gone[0].n).toBe(0);
  // the foreign account and its listing are still there: cleanup() touched only its own tag
  const { rows: stillThere } = await query('select count(*)::int n from public.listings where id = $1', [posted]);
  expect(stillThere[0].n, 'the other worker\'s listing was not touched').toBe(1);
  expect(op.userId).toBeTruthy();
});
