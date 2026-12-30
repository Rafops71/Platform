// Fixed English and Spanish commodity names (owner, 1 Dec 2026; docs/AGREED-2026-11-30-listing-documents-lines.md item 36, part 1).
//
//   Item127 A Spanish reader sees each known commodity under its fixed Spanish name (Trade Board table and window, the filter, My
//           Listings), the English reader sees the English name, the value stored and filtered on stays the English name, and a
//           commodity typed under "Other" is shown as typed in both languages
//
// Rows are found by reference number, never by position: other specs post listings at the same time on the other worker.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen, waitForListSettled, tradeRow, openTradeRow, closeTradeDetail, myRow, restoreEnglish } = require('./helpers/session');
const { query } = require('../../scripts/db');

let poster, reader;
const ref = {};
const OTHER = 'Cnamez Fixture Spice';

test.describe('commodity names', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    assertConfigured();
    await cleanup();
    poster = await createAccount({ label: 'cnpost', role: 'participant', status: 'approved',
      meta: { first_name: 'Cosima', last_name: 'Namepost', company: 'Namepost Metals', phone: '+32471559091' } });
    reader = await createAccount({ label: 'cnread', role: 'participant', status: 'approved',
      meta: { first_name: 'Rolf', last_name: 'Nameread', company: 'Nameread Trading', phone: '+32471559092' } });
    const mk = async (commodity) => (await query(
      `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number,
         poster_role, principal_kind, docs_seen, truth_confirmed_at)
       values ($1, 'sell', $2, 10, 'Metric tons', 'FOB', 'Peru', 'available', public.next_reference('sell'), 'principal', 'producer', 'held', now())
       returning reference_number`, [poster.profileId, commodity])).rows[0].reference_number;
    ref.known = await mk('Antimony — Ingots');
    ref.other = await mk(OTHER);
  });

  test.afterAll(async () => { await cleanup(); });

  test('Item127 the Spanish reader sees the fixed Spanish name, the English reader the English one, and a typed commodity as typed', async ({ page }) => {
    await signIn(page, reader, 'app.html');
    await openScreen(page, 'browse');
    await expect(tradeRow(page, ref.known)).toBeVisible({ timeout: 20_000 });
    await waitForListSettled(page, '#browse-list');
    await expect(tradeRow(page, ref.known).locator('td[data-label="Commodity"] [data-commodity-name]')).toHaveText('Antimony — Ingots');
    await expect(tradeRow(page, ref.other).locator('td[data-label="Commodity"] [data-commodity-name]')).toHaveText(OTHER);

    await page.click('#lang-toggle .lang-btn >> nth=1');
    await expect(tradeRow(page, ref.known).locator('[data-commodity-name]')).toContainText(['Antimonio'], { timeout: 15_000 });
    await expect(tradeRow(page, ref.other).locator('[data-commodity-name]'), 'a typed commodity is shown as typed').toHaveText(OTHER);
    const win = await openTradeRow(page, ref.known);
    await expect(win.locator('h2')).toContainText('Antimonio — Lingotes');
    await expect(win.locator('h2')).not.toContainText('Antimony');
    await closeTradeDetail(page);

    // The filter shows the Spanish name and filters on the English value underneath.
    const option = page.locator('#browse-filter-commodity option[value="Antimony — Ingots"]');
    await expect(option).toHaveText('Antimonio — Lingotes');
    await page.selectOption('#browse-filter-commodity', 'Antimony — Ingots');
    await page.click('#browse-refresh-btn');
    await expect(tradeRow(page, ref.known)).toBeVisible({ timeout: 15_000 });
    await expect(tradeRow(page, ref.other), 'the filter holds the English name underneath').toHaveCount(0);
    await restoreEnglish(page, reader.profileId);   // the Spanish choice is saved on the profile
  });

  test('Item127 the poster sees the fixed Spanish name in My Listings too', async ({ page }) => {
    await signIn(page, poster, 'app.html');
    await expect(myRow(page, ref.known)).toBeVisible({ timeout: 20_000 });
    await expect(myRow(page, ref.known).locator('td[data-label="Commodity"]')).toContainText('Antimony — Ingots');
    await page.click('#lang-toggle .lang-btn >> nth=1');
    await expect(myRow(page, ref.known).locator('td[data-label]').nth(2)).toContainText('Antimonio', { timeout: 15_000 });
    await expect(myRow(page, ref.other).locator('td[data-label]').nth(2)).toContainText(OTHER);
    await restoreEnglish(page, poster.profileId);
  });
});
