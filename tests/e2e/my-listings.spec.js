// My Listings (owner, 1 Dec 2026; docs/AGREED-2026-11-30-listing-documents-lines.md, items 27, 28, 29, 45).
//
//   Item118 My Listings is a table of Ref. No., Type, Commodity, Qty, Incoterm, Price, Status, Updated and a ••• column, under
//           tabs with counts: All, Available, Under Review, Negotiation, Closed (archived listings are under Closed); each tab
//           holds exactly its own listings, and the price is worded as the Trade Board words it
//   Item119 Every row has a ••• menu: Edit, Renew, Close and Remove (a closed listing has no Renew or Close); each does what it
//           says
//   Item132 Renew is offered only on an Available listing
//   Item120 The saved searches and the watchlist are the sixth tab of My Listings, not a box below the list
//
// Rows are found by reference number, never by position.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen, showMyTab, myRow, pressRowAction } = require('./helpers/session');
const { query } = require('../../scripts/db');

let member;
const ref = {};

test.describe('my listings', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    assertConfigured();
    await cleanup();
    member = await createAccount({ label: 'mlmem', role: 'participant', status: 'approved',
      meta: { first_name: 'Matilda', last_name: 'Listmaker', company: 'Listmaker Metals', phone: '+32471559091' } });
    const mk = async (type, commodity, status, extra = '') => (await query(
      `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, ${type === 'sell' ? 'origin' : 'destination'}, status,
         reference_number, poster_role, principal_kind, docs_seen, truth_confirmed_at${extra ? ', price_type, price_reference, price_direction, price_adjust_kind, price_adjust, currency, price_unit' : ''})
       values ($1, $2, $3, 250, 'Metric tons', 'FOB', 'Peru', $4, public.next_reference($2), 'principal', $5, $6, now()${extra ? ", 'reference', 'LME', 'premium', 'amount', 120, 'USD', 'Metric tons'" : ''})
       returning reference_number`,
      [member.profileId, type, commodity, status, type === 'sell' ? 'producer' : null, type === 'sell' ? 'held' : null])).rows[0].reference_number;
    ref.avail1 = await mk('sell', 'Antimony', 'available', 'ref');
    ref.avail2 = await mk('buy', 'Zinc Ingots', 'available');
    ref.review = await mk('sell', 'Iron Ore', 'under_review');
    ref.nego = await mk('sell', 'Tin Ingots', 'negotiation');
    ref.closed = await mk('sell', 'Lead Ingots', 'closed');
    ref.archived = await mk('sell', 'Nickel Ingots', 'archived');
    await query(`insert into public.saved_searches (user_id, commodity) values ($1, 'Antimony')`, [member.profileId]);
  });

  test.afterAll(async () => { await cleanup(); });

  test('Item118 tabs with counts, each holding its own listings, and a table of nine columns', async ({ page }) => {
    await signIn(page, member, 'app.html');
    const tab = (name) => page.locator(`.my-tab[data-my-tab="${name}"]`);
    await expect(tab('all')).toHaveText('All (6)', { timeout: 20_000 });
    await expect(tab('available')).toHaveText('Available (2)');
    await expect(tab('under_review')).toHaveText('Under Review (1)');
    await expect(tab('negotiation')).toHaveText('Negotiation (1)');
    await expect(tab('closed'), 'archived listings are counted under Closed').toHaveText('Closed (2)');
    await expect(tab('saved')).toHaveText('Saved searches & watchlist');

    // allTextContents() does not wait. loadMyListings draws the table only after its second fetch (the documents each listing
    // indicates) and until then #my-listings-list holds the "Loading" line, so the headers were read while there were none
    // (CI run on #199: an empty list). Wait for the header row to be there; the columns are still checked exactly below.
    await expect(page.locator('#my-listings-list thead th').first(), 'the table has been drawn').toBeVisible({ timeout: 20_000 });
    const headers = await page.locator('#my-listings-list thead th').allTextContents();
    expect(headers.slice(0, 8), 'the columns').toEqual(['Ref. No.', 'Type', 'Commodity', 'Qty', 'Incoterm', 'Price', 'Status', 'Updated']);
    expect(headers, 'the last column is the ••• one').toHaveLength(9);

    const shows = async (name, refs, absent) => {
      await showMyTab(page, name);
      for (const r of refs) await expect(myRow(page, r), `${name}: ${r}`).toHaveCount(1);
      for (const r of absent) await expect(myRow(page, r), `${name} must not hold ${r}`).toHaveCount(0);
    };
    await shows('all', Object.values(ref), []);
    await shows('available', [ref.avail1, ref.avail2], [ref.review, ref.nego, ref.closed, ref.archived]);
    await shows('under_review', [ref.review], [ref.avail1, ref.nego, ref.closed]);
    await shows('negotiation', [ref.nego], [ref.avail1, ref.review, ref.closed]);
    await shows('closed', [ref.closed, ref.archived], [ref.avail1, ref.avail2, ref.review, ref.nego]);

    // The price reads as the Trade Board words it; the type is a tag; the status is a word beside a dot.
    await showMyTab(page, 'all');
    const row = myRow(page, ref.avail1);
    await expect(row.locator('td[data-label="Price"]')).toHaveText('LME + 120 USD per metric ton');
    await expect(myRow(page, ref.avail2).locator('td[data-label="Price"]'), 'no price: an em dash, not an empty cell').toHaveText('\u2014');
    await expect(row.locator('td[data-label="Type"] .my-tag')).toHaveText('SELL');
    await expect(myRow(page, ref.avail2).locator('td[data-label="Type"] .my-tag')).toHaveText('BUY');
    await expect(row.locator('td[data-label="Status"]')).toHaveText('Available');
    await expect(row.locator('td[data-label="Qty"]')).toHaveText('250 Metric tons');
  });

  test('Item132 the ••• menu offers Renew only on an Available listing: never on Under Review, Negotiation, Closed or Archived', async ({ page }) => {
    await signIn(page, member, 'app.html');
    await expect(myRow(page, ref.avail1)).toBeVisible({ timeout: 20_000 });
    const itemsOf = async (r) => {
      const row = myRow(page, r);
      await row.locator('.row-menu-btn').click();
      const items = await row.locator('.row-menu-list button').allTextContents();
      await row.locator('.row-menu-btn').click();
      return items;
    };
    expect(await itemsOf(ref.avail1), 'Available keeps Renew').toEqual(['Edit', 'Renew', 'Close', 'Remove']);
    expect(await itemsOf(ref.review), 'Under Review has no Renew').toEqual(['Edit', 'Close', 'Remove']);
    expect(await itemsOf(ref.nego), 'Negotiation has no Renew').toEqual(['Edit', 'Close', 'Remove']);
    expect(await itemsOf(ref.closed), 'Closed has no Renew').toEqual(['Edit', 'Remove']);
    expect(await itemsOf(ref.archived), 'Archived has no Renew').toEqual(['Edit', 'Remove']);
  });

  test('Item119 the ••• menu: Edit, Renew, Close and Remove each do what they say', async ({ page }) => {
    await signIn(page, member, 'app.html');
    await expect(myRow(page, ref.avail1)).toBeVisible({ timeout: 20_000 });

    // The items of an open listing, and of a closed one (no Renew, no Close).
    const itemsOf = async (r) => {
      const row = myRow(page, r);
      await row.locator('.row-menu-btn').click();
      const items = await row.locator('.row-menu-list button').allTextContents();
      await row.locator('.row-menu-btn').click();
      return items;
    };
    expect(await itemsOf(ref.avail1)).toEqual(['Edit', 'Renew', 'Close', 'Remove']);
    expect(await itemsOf(ref.closed)).toEqual(['Edit', 'Remove']);

    // Renew: "still current", the listing is not changed.
    const before = (await query('select updated_at, status from public.listings where reference_number = $1', [ref.avail2])).rows[0];
    await pressRowAction(myRow(page, ref.avail2), 'renew');
    await expect(page.locator('.toast-success')).toBeVisible({ timeout: 15_000 });
    await expect.poll(async () => (await query('select updated_at from public.listings where reference_number = $1', [ref.avail2])).rows[0].updated_at > before.updated_at,
      { timeout: 15_000 }).toBe(true);
    expect((await query('select status from public.listings where reference_number = $1', [ref.avail2])).rows[0].status).toBe('available');

    // Edit: the form opens on THIS listing.
    await pressRowAction(myRow(page, ref.review), 'edit');
    await expect(page.locator('#screen-new-listing')).toBeVisible();
    await expect(page.locator('#listing-form-title'), 'the form opened on the listing whose menu was pressed').toContainText(ref.review, { timeout: 15_000 });
    await expect(page.locator('#quantity')).toHaveValue('250');
    await openScreen(page, 'my-listings');

    // Close: the listing is closed, not deleted, and moves from its tab to Closed.
    await pressRowAction(myRow(page, ref.nego), 'close');
    await expect.poll(async () => (await query('select status from public.listings where reference_number = $1', [ref.nego])).rows[0].status, { timeout: 15_000 }).toBe('closed');
    await expect(page.locator('.my-tab[data-my-tab="negotiation"]')).toHaveText('Negotiation (0)', { timeout: 15_000 });
    await expect(page.locator('.my-tab[data-my-tab="closed"]')).toHaveText('Closed (3)');

    // Remove: asks first, then the listing is gone.
    page.once('dialog', (dialog) => dialog.accept());
    await pressRowAction(myRow(page, ref.archived), 'remove');
    await expect.poll(async () => (await query('select count(*)::int n from public.listings where reference_number = $1', [ref.archived])).rows[0].n, { timeout: 15_000 }).toBe(0);
    await expect(myRow(page, ref.archived)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator('.my-tab[data-my-tab="all"]')).toHaveText('All (5)');
  });

  test('Item120 the saved searches are the sixth tab, not a box below the list', async ({ page }) => {
    await signIn(page, member, 'app.html');
    await expect(myRow(page, ref.avail1)).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#my-saved-panel'), 'hidden while the listings are shown').toBeHidden();
    await expect(page.locator('#saved-searches-list')).toBeHidden();
    await showMyTab(page, 'saved');
    await expect(page.locator('#my-saved-panel')).toBeVisible();
    await expect(page.locator('#my-listings-list'), 'the table is hidden while the saved searches are shown').toBeHidden();
    await expect(page.locator('#saved-searches-list .list-row')).toHaveCount(1, { timeout: 15_000 });
    await expect(page.locator('#saved-searches-list')).toContainText('Antimony');
    // The tabs are in the order the owner chose: the saved searches come last.
    const order = await page.locator('.my-tab').evaluateAll((els) => els.map((e) => e.dataset.myTab));
    expect(order).toEqual(['all', 'available', 'under_review', 'negotiation', 'closed', 'saved']);
  });
});
