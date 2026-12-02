// Renew is offered only on an Available listing (owner decision 52, 2 Dec 2026; docs/AGREED-2026-11-30-listing-documents-lines.md).
//
//   Item131 The 30-day "still available" question and its button appear only on a stale Available listing: never on a stale
//           Under Review or Negotiation listing (their ••• menu is tested in my-listings.spec.js)
//
// A listing cannot be made stale by updating it (protect_listing_columns() sets updated_at on every UPDATE), so each is inserted
// already backdated.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn } = require('./helpers/session');
const { query } = require('../../scripts/db');

let owner;
const ref = {};

async function insertStale(status, commodity) {
  const { rows } = await query(
    `insert into public.listings
       (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number, created_at, updated_at)
     values ($1, 'sell', $2, 100, 'Metric tons', 'FOB', 'Chile', $3, public.next_reference('sell'),
             now() - interval '50 days', now() - interval '45 days')
     returning reference_number`, [owner.profileId, commodity, status]);
  return rows[0].reference_number;
}

test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  owner = await createAccount({ label: 'renewonly', role: 'participant', status: 'approved' });
  ref.available = await insertStale('available', 'E2E Renew Only Available');
  ref.review = await insertStale('under_review', 'E2E Renew Only Review');
  ref.nego = await insertStale('negotiation', 'E2E Renew Only Negotiation');
});

test.afterAll(async () => { await cleanup(); });

test('Item131 the 30-day question and its "still available" button appear only on a stale Available listing', async ({ page }) => {
  await signIn(page, owner, 'app.html');
  const rowFor = (r) => page.locator('#my-listings-list tbody.my-row', { hasText: r });
  await expect(rowFor(ref.available)).toBeVisible({ timeout: 20_000 });
  await expect(rowFor(ref.available).locator('[data-renew]'), 'a stale Available listing is asked').toBeVisible();
  await expect(rowFor(ref.review)).toBeVisible();
  await expect(rowFor(ref.nego)).toBeVisible();
  await expect(rowFor(ref.review).locator('.stale-notice, [data-renew]'), 'a stale Under Review listing is not asked').toHaveCount(0);
  await expect(rowFor(ref.nego).locator('.stale-notice, [data-renew]'), 'a stale Negotiation listing is not asked').toHaveCount(0);
});
