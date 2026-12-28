// Tapping a notice opens the listing it is about (owner, 7 Dec 2026: option A; docs/AGREED-2026-12-07-notification-opens-listing.md).
//
//   Item134 A member who taps a notice on the bell's Notifications page that is about a listing opens that listing, and an unread
//           notice is marked read by the same tap; a notice with no listing, or whose listing is closed, is only marked read:
//           the page does not change and no error is shown (MUST NOT)
//
// The notices are written straight into the database, as the triggers would write them (sql/002, 079): the point of this spec
// is what the tap does, not who writes the notice.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured, RUN_WORD } = require('./helpers/fixtures');
const { signIn } = require('./helpers/session');
const { query } = require('../../scripts/db');

let poster, member;
const COMMODITY = `Tapmetal ${RUN_WORD}`;
let open, closed, archived;

test.describe('notification opens its listing', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    assertConfigured();
    await cleanup();
    poster = await createAccount({ label: 'tapost', role: 'participant', status: 'approved',
      meta: { first_name: 'Paula', last_name: 'Tapposter', company: 'Tapposter Metals', phone: '+32471559081' } });
    member = await createAccount({ label: 'tapmem', role: 'participant', status: 'approved',
      meta: { first_name: 'Tomas', last_name: 'Tapmember', company: 'Tapmember Trading', phone: '+32471559082' } });
    const insert = async (status) => (await query(
      `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number,
         poster_role, principal_kind, docs_seen, truth_confirmed_at)
       values ($1, 'sell', $2, 120, 'Metric tons', 'CIF', 'Chile', $3, public.next_reference('sell'), 'principal', 'producer', 'held', now())
       returning id, reference_number`, [poster.profileId, COMMODITY, status])).rows[0];
    open = await insert('available');
    closed = await insert('closed');
    archived = await insert('archived');
    const notice = (type, message, relatedId) => query(
      `insert into public.notifications (user_id, type, message, related_id, is_read) values ($1, $2, $3, $4, false)`,
      [member.profileId, type, message, relatedId]);
    await notice('listing_status_changed', `Status of ${open.reference_number} changed to available.`, open.id);
    await notice('listing_status_changed', `Status of ${closed.reference_number} changed to closed.`, closed.id);
    await notice('listing_status_changed', `Status of ${archived.reference_number} changed to archived.`, archived.id);
    // A notice with no listing at all: related_id is NULL. Not a notice pointing at a deleted listing: that one is swept by another
    // worker's teardown before the page loads (fixtures.js cleanup() deletes notifications whose related_id names nothing; CI run
    // 47863273752 saw 4 rows, not 5), and removeTestListing() deletes the notice with the listing. cleanup() leaves NULL alone
    // ("it points at nothing by design": related_id is not null in its delete). An archived listing is the same lookup for the app:
    // get_public_listings does not return it.
    await notice('listing_status_changed', 'Status of a listing with no record changed.', null);
  });

  test.afterAll(async () => { await cleanup(); });

  test('Item134 a tap opens the listing and marks the notice read; no listing, or a closed one, only marks it read', async ({ page }) => {
    const isRead = async (text) => (await query(
      `select is_read from public.notifications where user_id = $1 and message like $2`, [member.profileId, `%${text}%`])).rows[0].is_read;
    await signIn(page, member, 'app.html', { landing: true });
    await page.click('#bell');
    await expect(page.locator('#notifications-list .list-row')).toHaveCount(5, { timeout: 20_000 });   // four above + registration_approved
    const row = (text) => page.locator('#notifications-list .list-row', { hasText: text });
    const modal = page.locator('#listing-modal');

    // 1. A notice about an open listing: the listing opens, the notice is read.
    await row(open.reference_number).click();
    await expect(modal, 'the listing the notice is about opens').toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#listing-detail')).toContainText(open.reference_number);
    await expect(page.locator('#listing-detail')).toHaveAttribute('data-listing-id', open.id);
    expect(await isRead(open.reference_number), 'the same tap marked it read').toBe(true);
    await page.click('[data-close-listing]');
    await expect(modal).toBeHidden();

    // 2. Tapped again, now read: it still opens the listing.
    await row(open.reference_number).click();
    await expect(modal, 'a read notice still opens its listing').toBeVisible({ timeout: 20_000 });
    await page.click('[data-close-listing]');

    // 3. A closed listing, a listing that is gone, and the registration notice: marked read, nothing opens, no error, same page.
    for (const text of [closed.reference_number, archived.reference_number, 'with no record', 'Your registration has been approved']) {
      await row(text).click();
      await page.waitForTimeout(1500);
      await expect(row(text), `"${text}": the tap marked it read on the page`).not.toContainText('●');
      await expect(modal, `"${text}": no listing window`).toBeHidden();
      await expect(page.locator('#screen-notifications'), `"${text}": still on Notifications`).toBeVisible();
      await expect(page.locator('.toast-error'), `"${text}": no error shown`).toHaveCount(0);
    }
    expect(await isRead(closed.reference_number)).toBe(true);
    expect(await isRead(archived.reference_number)).toBe(true);
    expect(await isRead('with no record'), 'a notice with no listing is marked read by the tap').toBe(true);
  });
});
