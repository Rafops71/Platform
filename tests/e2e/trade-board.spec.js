// The Trade Board (owner, 1 Dec 2026; docs/AGREED-2026-11-30-listing-documents-lines.md, items 34, 35, 37, 39, 42, 45).
//
//   Item116 The Trade Board shows ONE side at a time, "Offers · for sale (n)" or "Requests · wanted (n)", as a table of Ref. No.,
//           Type, Commodity, Qty, Incoterm, Price and Posted, with filters for Commodity, Incoterm, Status and Sort, and NO
//           origin or destination filter or column
//   Item117 A row opens a window with all the listing's details (origin or destination, quantity, incoterm, price,
//           specification, notes, the listing member's role, the documentation line, status, posted), and the one button
//           says "Contact seller" on an offer and "Contact buyer" on a request, never anything about the Operator (MUST NOT)
//
// Rows are found by reference number, never by position: other specs post listings at the same time on the other worker.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen, waitForListSettled, tradeRows, tradeRow, showTradeSide, tradeCounts, openTradeRow, closeTradeDetail } = require('./helpers/session');
const { query } = require('../../scripts/db');

let poster, reader;
const ref = {};

test.describe('trade board', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    assertConfigured();
    await cleanup();
    poster = await createAccount({ label: 'tbpost', role: 'participant', status: 'approved',
      meta: { first_name: 'Tilda', last_name: 'Boardposter', company: 'Boardposter Metals', phone: '+32471559081' } });
    reader = await createAccount({ label: 'tbread', role: 'participant', status: 'approved',
      meta: { first_name: 'Rufus', last_name: 'Boardreader', company: 'Boardreader Trading', phone: '+32471559082' } });
    const mk = async (type, commodity, incoterm, place, extra = {}) => (await query(
      `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, ${type === 'sell' ? 'origin' : 'destination'}, status,
         reference_number, poster_role, principal_kind, docs_seen, specification, notes, price_conditions, currency, price_unit, truth_confirmed_at)
       values ($1, $2, $3, 120, 'Metric tons', $4, $5, 'available', public.next_reference($2), 'principal', $6, $7, $8, $9, $10, $11, $12, now())
       returning reference_number`,
      [poster.profileId, type, commodity, incoterm, place, type === 'sell' ? 'producer' : null, type === 'sell' ? 'held' : null,
       extra.specification || null, extra.notes || null, extra.price || null, extra.price ? 'USD' : null, extra.price ? 'Metric tons' : null])).rows[0].reference_number;
    ref.sellFob = await mk('sell', 'Antimony', 'FOB', 'Peru', { specification: 'Board spec 99%', notes: 'Board notes for the window', price: '9500' });
    ref.sellCif = await mk('sell', 'Antimony', 'CIF', 'Chile');
    ref.buyCif = await mk('buy', 'Antimony', 'CIF', 'Spain', { notes: 'Board request notes' });
  });

  test.afterAll(async () => { await cleanup(); });

  async function openBoard(page) {
    await signIn(page, reader, 'app.html');
    await openScreen(page, 'browse');
    await expect(tradeRow(page, ref.sellFob)).toBeVisible({ timeout: 20_000 });
    await waitForListSettled(page, '#browse-list');
  }

  test('Item116 one side at a time, a table of seven columns, the four filters, and no origin or destination', async ({ page }) => {
    await openBoard(page);
    await expect(page.locator('#screen-browse h2')).toHaveText('Trade Board');
    await expect(page.locator('#trade-offers')).toHaveText(/^Offers · for sale \(\d+\)$/);
    await expect(page.locator('#trade-requests')).toHaveText(/^Requests · wanted \(\d+\)$/);
    await expect(page.locator('#trade-offers'), 'the offers are shown first').toHaveAttribute('aria-pressed', 'true');
    const headers = await page.locator('#browse-list thead th').allTextContents();
    expect(headers, 'the columns').toEqual(['Ref. No.', 'Type', 'Commodity', 'Qty', 'Incoterm', 'Price', 'Posted']);
    await expect(page.locator('#browse-filter-region'), 'no origin or destination filter').toHaveCount(0);
    await expect(page.locator('#browse-filter-commodity')).toHaveCount(1);
    await expect(page.locator('#browse-filter-incoterm')).toHaveCount(1);
    await expect(page.locator('#browse-filter-status')).toHaveCount(1);
    await expect(page.locator('#browse-sort')).toHaveCount(1);
    expect(await page.locator('#screen-browse').innerText(), 'no Origin or Destination anywhere on the table or the filters')
      .not.toMatch(/Origin|Destination/);

    // Offers on one side, requests on the other, each with its tag.
    await expect(tradeRow(page, ref.sellCif)).toBeVisible();
    // A listing with no price shows an em dash in the Price column, not an empty cell (owner-approved picture); one with a price shows it.
    await expect(tradeRow(page, ref.sellCif).locator('td[data-label="Price"]')).toHaveText('\u2014');
    await expect(tradeRow(page, ref.sellFob).locator('td[data-label="Price"]')).toContainText('9,500');
    await expect(tradeRow(page, ref.buyCif), 'a request is not among the offers').toHaveCount(0);
    await expect(tradeRow(page, ref.sellFob).locator('.trade-tag')).toHaveText('SELL');
    await showTradeSide(page, 'buy');
    await expect(tradeRow(page, ref.buyCif)).toBeVisible({ timeout: 15_000 });
    await expect(tradeRow(page, ref.sellFob), 'an offer is not among the requests').toHaveCount(0);
    await expect(tradeRow(page, ref.buyCif).locator('.trade-tag')).toHaveText('BUY');

    // The numbers on the switch are what each side holds under the filters; the incoterm filter narrows both.
    await page.selectOption('#browse-filter-commodity', 'Antimony');
    await page.click('#browse-refresh-btn');
    const before = await tradeCounts(page);
    await page.selectOption('#browse-filter-incoterm', 'FOB');
    await page.click('#browse-refresh-btn');
    await expect.poll(async () => (await tradeCounts(page)).buy, { timeout: 15_000 }).toBeLessThan(before.buy);
    const after = await tradeCounts(page);
    expect(after.sell, 'the FOB offer is still counted').toBeGreaterThanOrEqual(1);
    await showTradeSide(page, 'sell');
    await expect(tradeRow(page, ref.sellFob)).toBeVisible({ timeout: 15_000 });
    await expect(tradeRow(page, ref.sellCif), 'the CIF offer is filtered out by the FOB filter').toHaveCount(0);
    // The switch number and the rows are drawn from ONE fetch (loadBrowseListings), so they must agree with each other at
    // the same moment. Comparing the table with a number read earlier breaks when another spec's Antimony FOB listing
    // appears or goes between the two reads (shared staging, parallel files): read both inside one poll instead.
    await expect.poll(async () => {
      const shown = await tradeRows(page).count();
      const counted = (await tradeCounts(page)).sell;
      return shown >= 1 && shown === counted ? 'same' : `rows ${shown}, switch ${counted}`;
    }, { timeout: 15_000, message: 'the rows on the table equal the number on the offers switch, read at the same moment' }).toBe('same');
  });

  test('Item117 a row opens a window with every detail, and the button names the other side, never the Operator', async ({ page }) => {
    await openBoard(page);
    const win = await openTradeRow(page, ref.sellFob);
    await expect(win.locator('h2')).toContainText(ref.sellFob);
    await expect(win).toContainText('Origin: Peru');
    await expect(win).toContainText('120 Metric tons');
    await expect(win).toContainText('FOB');
    await expect(win).toContainText('Specification / Grade: Board spec 99%');
    await expect(win).toContainText('Price: 9,500 USD per metric ton');
    await expect(win).toContainText('Notes: Board notes for the window');
    await expect(win.locator('[data-statements]')).toContainText('Listing member: Principal (Producer)');
    await expect(win).toContainText('Posted ');
    await expect(win.locator('.badge')).toHaveText('Available');
    await expect(win.locator('[data-contact]')).toHaveText('Contact seller');
    expect(await win.innerText(), 'the window never speaks of the Operator').not.toMatch(/Operator/);
    // The keyboard stays inside the window: Tab goes round its own controls and never reaches the page behind it.
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.getElementById('listing-detail').contains(document.activeElement)),
        `Tab ${i + 1} left the listing window`).toBe(true);
    }
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => document.getElementById('listing-detail').contains(document.activeElement)), 'Shift+Tab left the window').toBe(true);
    // Escape closes it, and so does a press outside it.
    await page.keyboard.press('Escape');
    await expect(page.locator('#listing-modal')).toBeHidden();
    await openTradeRow(page, ref.sellFob);
    await page.mouse.click(5, 5);
    await expect(page.locator('#listing-modal')).toBeHidden();

    // A request: Destination, and "Contact buyer".
    const request = await openTradeRow(page, ref.buyCif);
    await expect(request).toContainText('Destination: Spain');
    await expect(request.locator('[data-contact]')).toHaveText('Contact buyer');
    expect(await request.innerText()).not.toMatch(/Operator/);

    // The button starts a conversation about THIS listing.
    await request.locator('[data-contact]').click();
    await expect(page.locator('#contact-modal')).toBeVisible();
    await expect(page.locator('#contact-ref')).toContainText(ref.buyCif);
    await expect(page.locator('#listing-modal'), 'the listing window is closed when the message window opens').toBeHidden();
  });
});
