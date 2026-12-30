// The price on a listing: Fixed, or a Reference price; the commodity and unit lists (owner, 30 Nov 2026;
// docs/AGREED-2026-11-30-listing-documents-lines.md, items 9, 11, 12 and 13).
//
//   Item107 A listing can carry a reference price (a benchmark, premium or discount, an amount or a percentage), and Browse,
//           the Operator's Read panel and Spanish word it exactly as the owner fixed: "Price: LME + 120 USD per metric ton",
//           "Price: Brent - 3%", and a fixed price "9,500 USD per metric ton"
//   Item108 Gold (Bullion and Doré), Silver, Platinum and Palladium are in the commodity drop-down
//   Item109 The member chooses everything themselves: nothing is pre-selected or suggested for a reference price or a unit,
//           Bushels is no longer offered, and a listing that already stores it still shows it
//
// Rows are found by reference number, read from the database for this spec's own poster; other specs post listings at the
// same time on the other worker.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, signOut, openScreen, waitForListSettled, clickUntilPanel, submitListing, pickCommodity, restoreEnglish, myRow, pressRowAction, tradeRow, openTradeRow, closeTradeDetail } = require('./helpers/session');
const { query } = require('../../scripts/db');

let poster, reader, operator;
const ref = {};

const REFERENCES = ['LME', 'LBMA (gold)', 'Brent', 'WTI', 'Shanghai exchange (SHFE)', 'Platts'];

async function startListing(page, notes) {
  await openScreen(page, 'new-listing');
  await page.check('input[name="type"][value="sell"]');
  await pickCommodity(page, 'Antimony — Ingots');
  await page.fill('#quantity', '10');
  await page.selectOption('#unit', 'Metric tons');
  await page.selectOption('#incoterm', 'FOB');
  await page.selectOption('#location', 'Chile');
  await page.fill('#notes', notes);
}

const savedRef = async (notes) => (await query(
  'select reference_number from public.listings where notes = $1 and user_id = $2', [notes, poster.profileId])).rows[0]?.reference_number;

test.describe('reference prices', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    assertConfigured();
    await cleanup();
    poster = await createAccount({ label: 'rppost', role: 'participant', status: 'approved',
      meta: { first_name: 'Rowan', last_name: 'Pricemere', company: 'Pricemere Metals', phone: '+32471559051' } });
    reader = await createAccount({ label: 'rpread', role: 'participant', status: 'approved',
      meta: { first_name: 'Rosalind', last_name: 'Quotefield', company: 'Quotefield Trading', phone: '+32471559052' } });
    operator = await createAccount({ label: 'rpop', role: 'operator', status: 'approved' });
  });

  test.afterAll(async () => { await cleanup(); });

  test('Item107 and Item109 the form: a Price type of Fixed or Reference price, the owner\'s drop-down with nothing chosen, and only the fields that apply', async ({ page }) => {
    await signIn(page, poster, 'app.html');
    await openScreen(page, 'new-listing');
    await expect(page.locator('#reference-block')).toBeHidden();
    await expect(page.locator('input[name="price_type"][value="fixed"]')).toBeChecked();
    await expect(page.locator('#price_conditions')).toBeVisible();
    await page.check('input[name="price_type"][value="reference"]');
    await expect(page.locator('#reference-block')).toBeVisible();
    await expect(page.locator('#price_conditions')).toBeHidden();
    // Exactly the owner's list, in his order, and nothing chosen for the member.
    expect(await page.locator('#price_reference option').evaluateAll((os) => os.map((o) => o.value)))
      .toEqual(['', ...REFERENCES, '__other__']);
    expect(await page.locator('#price_reference option').evaluateAll((os) => os.slice(1).map((o) => o.textContent.trim())))
      .toEqual([...REFERENCES, 'Other (write it)']);
    await expect(page.locator('#price_reference')).toHaveValue('');
    await expect(page.locator('#price_direction')).toHaveValue('');
    expect(await page.locator('#price_direction option').evaluateAll((os) => os.slice(1).map((o) => o.textContent.trim())))
      .toEqual(['Premium', 'Discount']);
    await expect(page.locator('input[name="price_adjust_kind"]:checked')).toHaveCount(0);
    // Choosing a commodity suggests nothing (item 13).
    await pickCommodity(page, 'Antimony — Ingots');
    await expect(page.locator('#price_reference')).toBeVisible();
    await expect(page.locator('#price_reference')).toHaveValue('');
    await expect(page.locator('#unit')).toHaveValue('');
    await expect(page.locator('#price_unit')).toHaveValue('');
    // Other (write it): a box to write it in.
    await expect(page.locator('#price_reference_other')).toBeHidden();
    await page.selectOption('#price_reference', '__other__');
    await expect(page.locator('#price_reference_other')).toBeVisible();
    await page.selectOption('#price_reference', 'LME');
    await expect(page.locator('#price_reference_other')).toBeHidden();
    // An amount uses Currency and Price per; a percentage does not.
    await page.check('input[name="price_adjust_kind"][value="amount"]');
    await expect(page.locator('#currency')).toBeVisible();
    await expect(page.locator('#price_unit')).toBeVisible();
    await page.check('input[name="price_adjust_kind"][value="percent"]');
    await expect(page.locator('#currency')).toBeHidden();
    await expect(page.locator('#price_unit')).toBeHidden();
    // Back to Fixed: the reference fields are gone and emptied.
    await page.check('input[name="price_type"][value="fixed"]');
    await expect(page.locator('#reference-block')).toBeHidden();
    await expect(page.locator('#price_reference')).toHaveValue('');
    await expect(page.locator('input[name="price_adjust_kind"]:checked')).toHaveCount(0);
    await expect(page.locator('#price_conditions')).toBeVisible();
    await expect(page.locator('#currency')).toBeVisible();
  });

  test('Item107 a reference price left half-filled is not sent', async ({ page }) => {
    await signIn(page, poster, 'app.html');
    await startListing(page, 'rp half filled');
    await page.check('input[name="price_type"][value="reference"]');
    await page.selectOption('#price_reference', 'Brent');
    await page.click('#listing-submit-btn');   // the browser's own required-field check stops it
    expect(await page.evaluate(() => document.getElementById('price_direction').validity.valueMissing)).toBe(true);
    await page.waitForTimeout(1500);
    expect((await query('select count(*)::int n from public.listings where notes = $1', ['rp half filled'])).rows[0].n).toBe(0);
  });

  test('Item107 three prices are saved with their pieces: an amount over LME, a percentage under Brent, and a written reference', async ({ page }) => {
    // One sign-in and four saves, each of which now waits for the save to END on My Listings (submitListing, and the waits before it),
    // so on a slow staging day the sum passed the 60 s default (CI run 47307095084). Nothing is asserted less: this only gives the test the time.
    test.setTimeout(150_000);
    await signIn(page, poster, 'app.html');

    await startListing(page, 'rp lme');
    await page.check('input[name="price_type"][value="reference"]');
    await page.selectOption('#price_reference', 'LME');
    await page.selectOption('#price_direction', 'premium');
    await page.check('input[name="price_adjust_kind"][value="amount"]');
    await page.fill('#price_adjust', '120');
    await page.selectOption('#currency', 'USD');
    await page.selectOption('#price_unit', 'Metric tons');
    await submitListing(page);
    // The save is not finished when the row exists: js/app.js submitListingForm goes on to the document checklist and only then
    // resets the form and shows My Listings, and keeps the button on "Saving…" until then (CI run on #200: the next listing's click
    // timed out on a disabled button, and a late reset can wipe a form already being filled). The saved screen is the signal.
    await expect(page.locator('#screen-my-listings')).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => savedRef('rp lme'), { timeout: 20_000 }).toBeTruthy();

    await startListing(page, 'rp brent');
    await page.check('input[name="price_type"][value="reference"]');
    await page.selectOption('#price_reference', 'Brent');
    await page.selectOption('#price_direction', 'discount');
    await page.check('input[name="price_adjust_kind"][value="percent"]');
    await page.fill('#price_adjust', '3');
    await submitListing(page);
    // Same wait as above: the save ends on My Listings (an edit does too: submitListingForm has one tail for both).
    await expect(page.locator('#screen-my-listings')).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => savedRef('rp brent'), { timeout: 20_000 }).toBeTruthy();

    await startListing(page, 'rp other');
    await page.check('input[name="price_type"][value="reference"]');
    await page.selectOption('#price_reference', '__other__');
    await page.fill('#price_reference_other', 'Fastmarkets copper');
    await page.selectOption('#price_direction', 'premium');
    await page.check('input[name="price_adjust_kind"][value="amount"]');
    await page.fill('#price_adjust', '5');
    await page.selectOption('#currency', 'EUR');
    await page.selectOption('#price_unit', 'Kilograms');
    await submitListing(page);
    // Same wait as above: the save ends on My Listings (an edit does too: submitListingForm has one tail for both).
    await expect(page.locator('#screen-my-listings')).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => savedRef('rp other'), { timeout: 20_000 }).toBeTruthy();

    await startListing(page, 'rp fixed');
    await page.fill('#price_conditions', '9500');
    await page.selectOption('#currency', 'USD');
    await page.selectOption('#price_unit', 'Metric tons');
    await submitListing(page);
    // Same wait as above: the save ends on My Listings (an edit does too: submitListingForm has one tail for both).
    await expect(page.locator('#screen-my-listings')).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => savedRef('rp fixed'), { timeout: 20_000 }).toBeTruthy();

    ref.lme = await savedRef('rp lme'); ref.brent = await savedRef('rp brent');
    ref.other = await savedRef('rp other'); ref.fixed = await savedRef('rp fixed');
    const stored = async (r) => (await query(
      `select price_type, price_reference, price_direction, price_adjust_kind, price_adjust::float8 as price_adjust,
              price_conditions, currency, price_unit from public.listings where reference_number = $1`, [r])).rows[0];
    expect(await stored(ref.lme)).toEqual({ price_type: 'reference', price_reference: 'LME', price_direction: 'premium',
      price_adjust_kind: 'amount', price_adjust: 120, price_conditions: null, currency: 'USD', price_unit: 'Metric tons' });
    expect(await stored(ref.brent)).toEqual({ price_type: 'reference', price_reference: 'Brent', price_direction: 'discount',
      price_adjust_kind: 'percent', price_adjust: 3, price_conditions: null, currency: null, price_unit: null });
    expect(await stored(ref.other)).toMatchObject({ price_type: 'reference', price_reference: 'Fastmarkets copper', price_adjust_kind: 'amount', currency: 'EUR', price_unit: 'Kilograms' });
    expect(await stored(ref.fixed)).toEqual({ price_type: 'fixed', price_reference: null, price_direction: null,
      price_adjust_kind: null, price_adjust: null, price_conditions: '9500', currency: 'USD', price_unit: 'Metric tons' });
  });

  test('Item107 Browse words each price exactly as the owner fixed it', async ({ page }) => {
    await signIn(page, reader, 'app.html');
    await openScreen(page, 'browse');
    await expect(tradeRow(page, ref.lme)).toBeVisible({ timeout: 20_000 });
    await waitForListSettled(page, '#browse-list');
    // The table's Price column carries the words without the label; the listing's own window carries them with it.
    const column = (r) => tradeRow(page, r).locator('td[data-label="Price"]');
    const cases = [[ref.lme, 'LME + 120 USD per metric ton'], [ref.brent, 'Brent - 3%'],
      [ref.other, 'Fastmarkets copper + 5 EUR per kilogram'], [ref.fixed, '9,500 USD per metric ton']];
    for (const [r, words] of cases) {
      await expect(column(r)).toHaveText(words);
      const win = await openTradeRow(page, r);
      await expect(win.locator('.list-row-meta', { hasText: /^\s*Price:/ })).toHaveText(`Price: ${words}`);
      await closeTradeDetail(page);
    }
  });

  test('Item107 the Operator\'s Read panel words the price the same way, in English', async ({ page }) => {
    await signIn(page, operator, 'operator.html');
    await openScreen(page, 'listings');
    for (const [r, text] of [[ref.lme, 'Price: LME + 120 USD per metric ton'], [ref.brent, 'Price: Brent - 3%'], [ref.fixed, 'Price: 9,500 USD per metric ton']]) {
      const row = page.locator('#listings-table tbody tr', { hasText: r });
      await expect(row).toBeVisible({ timeout: 20_000 });
      await waitForListSettled(page, '#listings-table');
      await clickUntilPanel(row.locator('[data-read-listing]'), page.locator('#listings-table tr.listing-read'));
      await expect(page.locator('#listings-table tr.listing-read')).toContainText(text);
      await row.locator('[data-read-listing]').click();
      await expect(page.locator('#listings-table tr.listing-read')).toHaveCount(0);
    }
  });

  test('Item107 in Spanish the same price reads with the Spanish words', async ({ page }) => {
    await signIn(page, reader, 'app.html');
    await page.click('#lang-toggle .lang-btn >> nth=1');
    await openScreen(page, 'browse');
    await expect(tradeRow(page, ref.lme)).toBeVisible({ timeout: 20_000 });
    await waitForListSettled(page, '#browse-list');
    const spanish = [[ref.lme, /^Precio: LME \+ 120 USD por tonelada métrica$/], [ref.brent, /^Precio: Brent - 3%$/],
      [ref.fixed, /^Precio: 9\.?500 USD por tonelada métrica$/]];
    for (const [r, pattern] of spanish) {
      const win = await openTradeRow(page, r);
      await expect(win.locator('.list-row-meta', { hasText: /^\s*Precio:/ })).toHaveText(pattern);
      await closeTradeDetail(page);
    }
    await restoreEnglish(page, reader.profileId);
  });

  test('Item107 editing a reference price back to Fixed clears the reference pieces', async ({ page }) => {
    await signIn(page, poster, 'app.html');
    await openScreen(page, 'my-listings');
    const mine = myRow(page, ref.lme);
    await expect(mine).toBeVisible({ timeout: 20_000 });
    await waitForListSettled(page, '#my-listings-list');
    await pressRowAction(mine, 'edit');
    await expect(page.locator('input[name="price_type"][value="reference"]')).toBeChecked({ timeout: 15_000 });
    await expect(page.locator('#price_reference')).toHaveValue('LME');
    await expect(page.locator('#price_direction')).toHaveValue('premium');
    await expect(page.locator('#price_adjust')).toHaveValue('120');
    await page.check('input[name="price_type"][value="fixed"]');
    await page.fill('#price_conditions', '9800');
    await page.selectOption('#currency', 'USD');
    await page.selectOption('#price_unit', 'Metric tons');
    await submitListing(page);
    // Same wait as above: the save ends on My Listings (an edit does too: submitListingForm has one tail for both).
    await expect(page.locator('#screen-my-listings')).toBeVisible({ timeout: 20_000 });
    await expect.poll(async () => (await query('select price_type from public.listings where reference_number = $1', [ref.lme])).rows[0].price_type,
      { timeout: 20_000 }).toBe('fixed');
    const { rows } = await query(
      'select price_reference, price_direction, price_adjust_kind, price_adjust, price_conditions from public.listings where reference_number = $1', [ref.lme]);
    expect(rows[0]).toEqual({ price_reference: null, price_direction: null, price_adjust_kind: null, price_adjust: null, price_conditions: '9800' });
  });

  test('Item108 Gold (Bullion and Doré), Silver, Platinum and Palladium are in the commodity drop-down, once each', async ({ page }) => {
    await signIn(page, poster, 'app.html');
    await openScreen(page, 'new-listing');
    await expect.poll(async () => (await page.locator('#commodity-select option').evaluateAll((os) => os.map((o) => o.value))).includes('Gold — Bullion'),
      { timeout: 20_000 }).toBe(true);
    const values = await page.locator('#commodity-select option').evaluateAll((os) => os.map((o) => o.value));
    for (const name of ['Gold — Bullion', 'Gold — Doré', 'Silver — Bullion', 'Platinum', 'Palladium']) {
      expect(values.filter((v) => v === name), name).toHaveLength(1);
    }
  });

  test('Item109 Bushels is not offered in either unit drop-down, and a listing that stores it still shows it', async ({ page }) => {
    const { rows } = await query(
      `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number,
         price_conditions, currency, price_unit, poster_role, principal_kind, docs_seen, truth_confirmed_at)
       values ($1, 'sell', 'Antimony — Ingots', 10, 'Bushels', 'FOB', 'Peru', 'available', public.next_reference('sell'),
               '12', 'USD', 'Bushels', 'principal', 'producer', 'held', now()) returning reference_number`, [poster.profileId]);
    ref.bushels = rows[0].reference_number;
    await signIn(page, reader, 'app.html');
    await openScreen(page, 'browse');
    const row = tradeRow(page, ref.bushels);
    await expect(row).toBeVisible({ timeout: 20_000 });
    await expect(row.locator('td[data-label="Qty"]')).toHaveText('10 Bushels');
    await expect(row.locator('td[data-label="Price"]')).toHaveText('12 USD per bushel');
    const win = await openTradeRow(page, ref.bushels);
    await expect(win).toContainText('Price: 12 USD per bushel');
    await closeTradeDetail(page);
    await openScreen(page, 'new-listing');
    for (const id of ['unit', 'price_unit']) {
      const values = await page.locator(`#${id} option`).evaluateAll((os) => os.map((o) => o.value));
      expect(values, `#${id}`).not.toContain('Bushels');
      expect(values, `#${id} still offers the others`).toContain('Metric tons');
    }
  });
});
