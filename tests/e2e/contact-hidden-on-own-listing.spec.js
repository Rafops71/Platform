// The Contact button is not offered on a member's own listing (owner, 7 Dec 2026: option A;
// docs/AGREED-2026-12-07-hide-contact-own-listing.md).
//
//   Item135 A member never sees the Contact button on a listing they posted themselves, in the Trade Board window or in the window a
//           notice opens, while another member opening the same listing does (MUST NOT)

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured, RUN_WORD } = require('./helpers/fixtures');
const { signIn, signOut, openScreen, waitForListSettled, tradeRow, openTradeRow, closeTradeDetail } = require('./helpers/session');
const { query } = require('../../scripts/db');

let poster, reader, listing;
const COMMODITY = `Owncontact ${RUN_WORD}`;

test.describe('contact hidden on own listing', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    assertConfigured();
    await cleanup();
    poster = await createAccount({ label: 'ownpost', role: 'participant', status: 'approved',
      meta: { first_name: 'Olga', last_name: 'Ownposter', company: 'Ownposter Metals', phone: '+32471559091' } });
    reader = await createAccount({ label: 'ownread', role: 'participant', status: 'approved',
      meta: { first_name: 'Remi', last_name: 'Ownreader', company: 'Ownreader Trading', phone: '+32471559092' } });
    listing = (await query(
      `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number,
         poster_role, principal_kind, docs_seen, truth_confirmed_at)
       values ($1, 'sell', $2, 120, 'Metric tons', 'CIF', 'Chile', 'available', public.next_reference('sell'), 'principal', 'producer', 'held', now())
       returning id, reference_number`, [poster.profileId, COMMODITY])).rows[0];
    await query(
      `insert into public.notifications (user_id, type, message, related_id, is_read) values ($1, 'listing_reminder', $2, $3, false)`,
      [poster.profileId, `Your listing ${listing.reference_number} is over 30 days old - please confirm it is still valid or remove it.`, listing.id]);
  });

  test.afterAll(async () => { await cleanup(); });

  test('Item135 no Contact button on the member\'s own listing (board and notice); the other member has it', async ({ page }) => {
    // The poster, through the Trade Board.
    await signIn(page, poster, 'app.html');
    await openScreen(page, 'browse');
    await expect(tradeRow(page, listing.reference_number)).toBeVisible({ timeout: 20_000 });
    await waitForListSettled(page, '#browse-list');
    const win = await openTradeRow(page, listing.reference_number);
    await page.waitForTimeout(2000);   // the button is shown only after the member's own rows have been asked: give that time to finish
    await expect(win.locator('[data-contact]'), 'the Trade Board window of one\'s own listing has no Contact button').toBeHidden();
    await closeTradeDetail(page);

    // The poster, through the notice.
    await page.click('#bell');
    await page.locator('#notifications-list .list-row', { hasText: listing.reference_number }).click();
    await expect(page.locator('#listing-modal')).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(2000);
    await expect(page.locator('#listing-detail [data-contact]'), 'the window a notice opens has no Contact button on one\'s own listing').toBeHidden();
    await page.click('#listing-detail [data-close-listing]');

    // Another member sees the button on the same listing.
    await signOut(page);
    await signIn(page, reader, 'app.html');
    await openScreen(page, 'browse');
    await expect(tradeRow(page, listing.reference_number)).toBeVisible({ timeout: 20_000 });
    await waitForListSettled(page, '#browse-list');
    const theirs = await openTradeRow(page, listing.reference_number);
    await expect(theirs.locator('[data-contact]'), 'another member does see Contact').toBeVisible({ timeout: 20_000 });
  });
});
