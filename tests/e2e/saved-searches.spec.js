// Saved searches and the watchlist, which are the same feature: a saved search
// with only a commodity in it is "watch this commodity".
//
// The assertion that matters most is the match count. A count that disagrees
// with what Browse then shows is worse than no count at all - it would send
// somebody to an empty screen - so this spec saves a search, reads the number
// off the dashboard, opens it, and counts what Browse actually renders.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { openScreen, signIn, showMyTab, showTradeSide, tradeRows, tradeCounts } = require('./helpers/session');
const { query } = require('../../scripts/db');

// Both are in the seeded commodity list, because the Browse filter is a
// dropdown of that list and cannot select a name that is not in it.
const COMMODITY = 'Antimony';
const OTHER_COMMODITY = 'Zinc Concentrate';

let watcher, poster;

test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  watcher = await createAccount({ label: 'savedwatch', role: 'participant', status: 'approved' });
  poster = await createAccount({ label: 'savedpost', role: 'participant', status: 'approved' });

  // Two listings the watcher does not own, so what they see is the anonymised
  // view rather than their own rows.
  await insertListing(poster.profileId, 'sell', COMMODITY, 'Chile');
  await insertListing(poster.profileId, 'sell', COMMODITY, 'Peru');
  await insertListing(poster.profileId, 'buy', OTHER_COMMODITY, 'Spain');
});

test.afterAll(async () => { await cleanup(); });

async function insertListing(profileId, type, commodity, region) {
  const column = type === 'sell' ? 'origin' : 'destination';
  await query(
    `insert into public.listings
       (user_id, type, commodity, quantity, unit, incoterm, ${column}, status, reference_number)
     values ($1, $2, $3, 100, 'Metric tons', 'FOB', $4, 'available', public.next_reference($2))`,
    [profileId, type, commodity, region]
  );
}

/** How many listings match a set of criteria, asked of the database with the
 *  same rules the page applies. Hardcoding a number would make this spec depend
 *  on the live project holding no other Antimony listing, which is not
 *  something a test should assume about a database other people write to. */
async function expectedMatches({ commodity, listing_type, region, status, incoterm }) {
  const { rows } = await query(
    `select count(*)::int n from public.listings
      where status <> 'archived'
        and ($1::text is null or commodity ilike '%' || $1 || '%')
        and ($2::text is null or type = $2)
        and ($3::text is null or
             coalesce(case when type = 'sell' then origin else destination end, '') ilike '%' || $3 || '%')
        and ($4::text is null or status = $4)
        and ($5::text is null or incoterm = $5)`,
    [commodity || null, listing_type || null, region || null, status || null, incoterm || null]
  );
  return rows[0].n;
}

async function savedRows() {
  const { rows } = await query(
    'select * from public.saved_searches where user_id = $1 order by created_at', [watcher.profileId]);
  return rows;
}

test.describe.serial('saved searches and watchlist', () => {

  test('the dashboard says so when nothing is saved', async ({ page }) => {
    await signIn(page, watcher);
    await showMyTab(page, 'saved');
    await expect(page.locator('#saved-searches-list')).toContainText('Nothing saved yet', { timeout: 15_000 });
  });

  test('a search saved from the Trade Board appears on the dashboard with its criteria', async ({ page }) => {
    await signIn(page, watcher);
    await openScreen(page, 'browse');

    // The Trade Board has no origin or destination filter (item 34). A saved search holds the side the switch shows (decision 50), the
    // commodity, the incoterm and the status. A bare commodity is therefore still a watchlist entry (Item22), for that side.
    await page.selectOption('#browse-filter-commodity', { label: COMMODITY });
    await page.click('#browse-save-search-btn');
    await expect(page.locator('.toast-success')).toBeVisible({ timeout: 15_000 });

    const rows = await savedRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].commodity).toBe(COMMODITY);
    expect(rows[0].listing_type, 'the side the switch showed (Offers is the default)').toBe('sell');
    expect(rows[0].incoterm, 'no incoterm filter was set').toBeNull();
    expect(rows[0].region, 'no region').toBeNull();
    // Empty criteria are stored as null, never '', or the uniqueness index
    // would treat "any status" saved twice as two different searches.
    expect(rows[0].listing_status).toBeNull();

    await openScreen(page, 'my-listings');
    await showMyTab(page, 'saved');
    const saved = page.locator('#saved-searches-list .list-row');
    await expect(saved).toHaveCount(1, { timeout: 15_000 });
    await expect(saved).toContainText(COMMODITY);
  });

  test('Item23 the match count is the number of listings the Trade Board then shows, for the side the search was saved from', async ({ page }) => {
    const expected = await expectedMatches({ commodity: COMMODITY, listing_type: 'sell' });
    expect(expected).toBeGreaterThanOrEqual(2);   // this run's two Antimony Sell offers

    await signIn(page, watcher);
    await showMyTab(page, 'saved');
    const badge = page.locator('#saved-searches-list .list-row .badge').first();
    await expect(badge).toHaveText(`${expected} matching`, { timeout: 15_000 });

    // The count is only worth anything if opening the search lands on exactly those listings: it opens on the side it was saved from,
    // and the number of rows shown there is the count.
    await page.click('[data-open-search]');
    await expect(page.locator('#screen-browse')).toBeVisible();
    await expect(page.locator('.trade-switch-btn[data-side="sell"]')).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
    await expect.poll(async () => (await tradeCounts(page)).sell, { timeout: 15_000 }).toBe(expected);
    await expect(tradeRows(page)).toHaveCount(expected, { timeout: 15_000 });
    await expect(page.locator('#browse-filter-commodity')).toHaveValue(COMMODITY);
  });

  test('a commodity with a status is a narrower search of its own', async ({ page }) => {
    await signIn(page, watcher);
    await openScreen(page, 'browse');

    await page.selectOption('#browse-filter-commodity', { label: COMMODITY });
    await page.selectOption('#browse-filter-status', 'available');
    await page.click('#browse-save-search-btn');
    await expect(page.locator('.toast-success')).toBeVisible({ timeout: 15_000 });

    await openScreen(page, 'my-listings');
    await showMyTab(page, 'saved');
    const rows = page.locator('#saved-searches-list .list-row');
    await expect(rows).toHaveCount(2, { timeout: 15_000 });
    const available = await expectedMatches({ commodity: COMMODITY, listing_type: 'sell', status: 'available' });
    await expect(rows.filter({ hasText: `${available} matching` }).first()).toBeVisible();
    const stored = (await savedRows()).map((r) => r.listing_status).sort();
    expect(stored, 'one search with a status, one without').toEqual(['available', null].sort());
  });

  test('Item131 a search keeps its side and incoterm, opens with both put back, and one that differs only by incoterm is its own search', async ({ page }) => {
    await signIn(page, watcher);
    await openScreen(page, 'browse');
    await showTradeSide(page, 'buy');
    await page.selectOption('#browse-filter-commodity', { label: OTHER_COMMODITY });
    await page.selectOption('#browse-filter-incoterm', 'FOB');
    await page.click('#browse-save-search-btn');
    await expect(page.locator('.toast-success').last()).toBeVisible({ timeout: 15_000 });
    // The same commodity and side with another incoterm is a second search, not a duplicate.
    await page.selectOption('#browse-filter-incoterm', 'CIF');
    await page.click('#browse-save-search-btn');
    await expect.poll(async () => (await savedRows()).filter((r) => r.commodity === OTHER_COMMODITY).length, { timeout: 15_000 }).toBe(2);
    const stored = (await savedRows()).filter((r) => r.commodity === OTHER_COMMODITY);
    expect(stored.map((r) => r.listing_type), 'the side the switch showed').toEqual(['buy', 'buy']);
    expect(stored.map((r) => r.incoterm).sort()).toEqual(['CIF', 'FOB']);

    // Opening the FOB one puts the side and the incoterm back, after the page was left on the other side with another incoterm.
    await showTradeSide(page, 'sell');
    await page.selectOption('#browse-filter-incoterm', 'EXW');
    await openScreen(page, 'my-listings');
    await showMyTab(page, 'saved');
    const row = page.locator('#saved-searches-list .list-row').filter({ hasText: OTHER_COMMODITY }).filter({ hasText: 'FOB' });
    await expect(row).toContainText('Buy Request', { timeout: 15_000 });
    await row.locator('[data-open-search]').click();
    await expect(page.locator('#screen-browse')).toBeVisible();
    await expect(page.locator('.trade-switch-btn[data-side="buy"]')).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
    await expect(page.locator('#browse-filter-incoterm')).toHaveValue('FOB');
    await expect(page.locator('#browse-filter-commodity')).toHaveValue(OTHER_COMMODITY);
    const expected = await expectedMatches({ commodity: OTHER_COMMODITY, listing_type: 'buy', incoterm: 'FOB' });
    await expect.poll(async () => (await tradeCounts(page)).buy, { timeout: 15_000 }).toBe(expected);

    await query(`delete from public.saved_searches where user_id = $1 and commodity = $2`, [watcher.profileId, OTHER_COMMODITY]);
  });

  test('the same search cannot be saved twice', async ({ page }) => {
    await signIn(page, watcher);
    await openScreen(page, 'browse');

    await page.selectOption('#browse-filter-commodity', { label: COMMODITY });
    await page.click('#browse-save-search-btn');

    await expect(page.locator('.toast-error')).toContainText('already saved', { timeout: 15_000 });
    expect(await savedRows()).toHaveLength(2);
  });

  test('the labels follow the interface language', async ({ page }) => {
    // A search saved before the Trade Board may carry a side and a region: it still reads, and still follows the language.
    await query(`insert into public.saved_searches (user_id, commodity, listing_type, region) values ($1, $2, 'sell', 'Chile')`,
      [watcher.profileId, COMMODITY]);
    await signIn(page, watcher);
    await showMyTab(page, 'saved');
    await page.locator('.lang-btn', { hasText: 'ES' }).click();

    const saved = page.locator('#saved-searches-list .list-row').filter({ hasText: 'Chile' });
    await expect(saved).toContainText('Oferta de venta', { timeout: 15_000 });
    // Stored criteria, rendered label: a label written at save time would be
    // stuck in the language it was saved in.
    await expect(page.locator('#my-saved-panel h3')).toHaveText('Búsquedas guardadas y seguimiento');

    await page.locator('.lang-btn', { hasText: 'EN' }).click();
    await expect(saved).toContainText('Sell Offer', { timeout: 15_000 });
    await query(`delete from public.saved_searches where user_id = $1 and region = 'Chile'`, [watcher.profileId]);
  });

  test('a saved search can be removed', async ({ page }) => {
    await signIn(page, watcher);
    await showMyTab(page, 'saved');
    await page.click('[data-remove-search]');
    await expect(page.locator('.toast-success')).toBeVisible({ timeout: 15_000 });

    await expect.poll(async () => (await savedRows()).length, { timeout: 15_000 }).toBe(1);
    await expect(page.locator('#saved-searches-list .list-row')).toHaveCount(1);
  });

  test('one participant never sees another participant saved searches', async ({ page }) => {
    await signIn(page, poster);
    await showMyTab(page, 'saved');
    await expect(page.locator('#saved-searches-list')).toContainText('Nothing saved yet', { timeout: 15_000 });

    // Asked of the database directly, as a tampered page would: RLS is what
    // makes this true, not the query the dashboard happens to send.
    const visible = await page.evaluate(async () => {
      const { data } = await myplatform.from('saved_searches').select('*');
      return (data || []).length;
    });
    expect(visible).toBe(0);
  });
});
