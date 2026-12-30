// What a poster says about their own listing (sql/033, docs/AGREED items
// 16-22): the role questions on the form, the owner's two-degrees rule, and
// what Browse and the Operator console each show of the answers.
//
// The database half - every refusal, the server's clock on the tick - is in
// sql/tests/20. This is the half a member actually meets.

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, signOut, openScreen, submitListing, pickCommodity, openTradeRow, closeTradeDetail } = require('./helpers/session');
const { query } = require('../../scripts/db');

const OFFER = { commodity: 'Iron Ore — Fines', quantity: '310', unit: 'Metric tons', incoterm: 'FOB', origin: 'Chile' };

let poster, reader, operator;

test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  operator = await createAccount({ label: 'stmtop', role: 'operator', status: 'approved' });
  poster   = await createAccount({ label: 'stmtposter', role: 'participant', status: 'approved' });
  reader   = await createAccount({ label: 'stmtreader', role: 'participant', status: 'approved' });
});

test.afterAll(async () => { await cleanup(); });

async function fillOffer(page) {
  await openScreen(page, 'new-listing');
  await page.check('input[name="type"][value="sell"]');
  await pickCommodity(page, OFFER.commodity);
  await page.fill('#quantity', OFFER.quantity);
  await page.selectOption('#unit', OFFER.unit);
  await page.selectOption('#incoterm', OFFER.incoterm);
  await page.selectOption('#location', OFFER.origin);
  await page.fill('#specification', '99.5%');   // required (Item 173)
}

async function postedBy(account) {
  const { rows } = await query(
    `select count(*)::int n from public.listings
      where user_id = (select id from public.profiles where email = $1)`, [account.email]);
  return rows[0].n;
}

test.describe.serial('listing statements', () => {

  test('Item67 an offer more than two steps from the principal is refused on the form', async ({ page }) => {
    await signIn(page, poster, 'app.html');
    await fillOffer(page);
    await page.selectOption('#poster_role', 'broker');
    await page.selectOption('#broker_via', 'further');
    await page.check('#truth-confirm');
    await page.click('#listing-submit-btn');

    await expect(page.locator('.toast-error').last()).toContainText(
      'MyPlatform accepts offers no more than two steps from the principal. Please post only offers within that distance.');
    expect(await postedBy(poster), 'a listing was saved beyond the two-step limit').toBe(0);
  });

  test('Item173 an offer or a request cannot be posted without its Specification / Grade, except Aluminum A7 and A8; gold has a list of purities', async ({ page }) => {
    const before = await postedBy(poster);
    await signIn(page, poster, 'app.html');
    await fillOffer(page);
    await page.selectOption('#poster_role', 'principal');
    await page.selectOption('#principal_kind', 'producer');
    await page.selectOption('#docs_held', 'held');
    await page.check('#truth-confirm');
    const box = page.locator('#specification');
    for (const type of ['sell', 'buy']) {
      await page.check(`input[name="type"][value="${type}"]`);
      await page.check('#truth-confirm');   // Sell or Buy changes the words of the tick box, so it starts empty again (Item199)
      for (const empty of ['', '   ']) {
        await box.fill(empty);
        await page.click('#listing-submit-btn');   // the browser's own required-field check stops it
        expect(await box.evaluate((e) => e.validity.valueMissing), `${type}: "${empty}" is not a grade`).toBe(true);
        await page.waitForTimeout(1000);
        await expect(page.locator('#screen-new-listing')).toBeVisible();
      }
    }
    expect(await postedBy(poster), 'a listing was saved without a grade').toBe(before);
    // Gold: a drop-down of purities instead of the text box, and it is required too.
    const purity = page.locator('#purity');
    const purities = () => purity.locator('option').evaluateAll((os) => os.map((o) => o.value));
    await pickCommodity(page, 'Gold — Doré');
    await expect(box).toBeHidden();
    expect(await purities()).toEqual(['', ...Array.from({ length: 26 }, (_, i) => `${95 - i}%`)]);
    await page.click('#listing-submit-btn');
    expect(await purity.evaluate((e) => e.validity.valueMissing), 'gold without a purity').toBe(true);
    await page.waitForTimeout(1000);
    expect(await postedBy(poster), 'gold was saved without a purity').toBe(before);
    await purity.selectOption('88%');
    await expect(box).toHaveValue('88%');       // the text box holds what is saved
    await pickCommodity(page, 'Gold — Bullion');
    await expect(box).toHaveValue('');          // the doré purity does not stay behind
    expect(await purities()).toEqual(['', '99.5%', '99.9%', '99.99%', '__other__']);
    await purity.selectOption('__other__');
    await expect(box).toBeVisible();
    await expect(box).toHaveAttribute('placeholder', 'Write the purity, for example: 99.5% or 99.99%');
    expect(await box.evaluate((e) => e.validity.valueMissing), 'another purity must be written').toBe(true);
    // Aluminum A7 and A8 say the grade in the name: the box may stay empty, and the star is gone.
    for (const name of ['Aluminum Ingots — A7', 'Aluminum Ingots — A8']) {
      await pickCommodity(page, name);
      await expect(box).toBeVisible();
      await expect(page.locator('#specification-star')).toBeHidden();
      expect(await box.evaluate((e) => e.validity.valid && e.value === ''), `${name}: an empty box is accepted`).toBe(true);
    }
    await pickCommodity(page, OFFER.commodity);
    await expect(page.locator('#specification-star')).toBeVisible();
    await expect(box).toHaveAttribute('placeholder', 'For example: 62% Fe');   // its own example, not what gold left behind
    expect(await box.evaluate((e) => e.validity.valueMissing), 'required again for the others').toBe(true);
  });

  test('Item66 the form will not publish without the truth box ticked', async ({ page }) => {
    await signIn(page, poster, 'app.html');
    await fillOffer(page);
    await page.selectOption('#poster_role', 'principal');
    // A principal's Sell offer also answers Producer or Trader (sql/043); the
    // question under test here is the missing truth tick, so answer that one.
    await page.selectOption('#principal_kind', 'producer');
    await page.selectOption('#docs_held', 'held');
    await page.click('#listing-submit-btn');

    await expect(page.locator('.toast-error').last()).toContainText('Please confirm that this offer is true');
    expect(await postedBy(poster)).toBe(0);
  });

  test('Item68 Browse shows the role and documents line; only the Operator sees the chain', async ({ page }) => {
    await signIn(page, poster, 'app.html');
    await fillOffer(page);
    await page.selectOption('#poster_role', 'broker');
    await page.selectOption('#broker_via', 'one_broker');
    await page.check('#doc-checklist input[value="Certificate of Origin"]');   // a ticked document is what the question is about
    await page.selectOption('#docs_seen', 'source_says');
    await submitListing(page);
    await expect.poll(() => postedBy(poster), { timeout: 20_000 }).toBe(1);

    const { rows } = await query(
      `select id, reference_number, truth_confirmed_at from public.listings
        where user_id = (select id from public.profiles where email = $1)`, [poster.email]);
    const listing = rows[0];
    expect(listing.truth_confirmed_at, 'the tick was not stamped').not.toBeNull();
    await signOut(page);

    await signIn(page, reader, 'app.html');
    await openScreen(page, 'browse');
    const row = await openTradeRow(page, listing.reference_number);   // the listing's own window (Trade Board, item 39)
    await expect(row.locator('[data-statements]')).toHaveText(
      'Listing member: Broker · Supporting documentation status: Documents advised by source', { timeout: 15_000 });
    await expect(row).not.toContainText('other broker');
    // The one date the poster's statements were confirmed (sql/064): fresh, so "Stated by".
    await expect(row.locator('[data-statements-date]')).toHaveText(/^Stated by the listing member on \d{2}\/\d{2}\/\d{4}$/);
    await signOut(page);

    await signIn(page, operator, 'operator.html');
    await openScreen(page, 'listings');
    await expect(page.locator(`[data-poster-for="${listing.id}"]`))
      .toContainText('Broker · via one other broker', { timeout: 15_000 });
  });

  test('Item66 a principal on a Sell offer must say Producer or Trader; a Buy request is never asked', async ({ page }) => {
    const before = await postedBy(poster);
    await signIn(page, poster, 'app.html');
    await fillOffer(page);
    await page.selectOption('#poster_role', 'principal');
    await expect(page.locator('#kind-row')).toBeVisible();
    await page.selectOption('#docs_held', 'held');
    await page.check('#truth-confirm');
    await page.click('#listing-submit-btn');
    await expect(page.locator('.toast-error').last()).toContainText('Please say whether you are a producer or a trader.');
    expect(await postedBy(poster), 'a Sell offer was saved with no Producer or Trader answer').toBe(before);

    await page.selectOption('#principal_kind', 'trader');
    await submitListing(page);
    await expect.poll(() => postedBy(poster), { timeout: 20_000 }).toBe(before + 1);
    const { rows } = await query(
      `select reference_number, principal_kind from public.listings
        where user_id = (select id from public.profiles where email = $1)
        order by created_at desc limit 1`, [poster.email]);
    expect(rows[0].principal_kind).toBe('trader');
    const sellRef = rows[0].reference_number;

    await openScreen(page, 'new-listing');
    await page.check('input[name="type"][value="buy"]');
    await page.selectOption('#poster_role', 'principal');
    await expect(page.locator('#kind-row'), 'Buy requests must not ask Producer or Trader').toBeHidden();
    await page.check('input[name="type"][value="sell"]');
    await expect(page.locator('#kind-row')).toBeVisible();
    await page.check('input[name="type"][value="buy"]');
    await pickCommodity(page, OFFER.commodity);
    await page.fill('#quantity', OFFER.quantity);
    await page.selectOption('#unit', OFFER.unit);
    await page.selectOption('#incoterm', OFFER.incoterm);
    await page.selectOption('#location', OFFER.origin);
  await page.fill('#specification', '99.5%');   // required (Item 173)
    // A Buy request is asked nothing about documents; a Sell offer is asked one question.
    await expect(page.locator('#docs-seen-row'), 'a Buy request must not ask about documents').toBeHidden();
    await expect(page.locator('#docs_showable'), 'the "can documents be shown" question is gone').toHaveCount(0);
    await page.check('#truth-confirm');
    await submitListing(page);
    await expect.poll(() => postedBy(poster), { timeout: 20_000 }).toBe(before + 2);
    const { rows: buy } = await query(
      `select reference_number, principal_kind from public.listings
        where user_id = (select id from public.profiles where email = $1)
        order by created_at desc limit 1`, [poster.email]);
    expect(buy[0].principal_kind, 'a Buy request carries no Producer or Trader').toBeNull();
    await signOut(page);

    await signIn(page, reader, 'app.html');
    await openScreen(page, 'browse');
    const sellWin = await openTradeRow(page, sellRef);
    await expect(sellWin.locator('[data-statements]'))
      .toHaveText('Listing member: Principal (Trader) · Supporting documentation: Documentation held and available', { timeout: 15_000 });
    // No listing carries the fixed "Document exchange" line any more (owner, 30 Nov 2026, item 1; Item102).
    await expect(sellWin.locator('[data-docs-line]')).toHaveCount(0);
    await closeTradeDetail(page);
    const buyWin = await openTradeRow(page, buy[0].reference_number);
    await expect(buyWin.locator('[data-statements]')).toHaveText('Listing member: Principal', { timeout: 15_000 });
    await expect(buyWin.locator('[data-docs-line]')).toHaveCount(0);
  });
  test('Item199 one tick box whose words follow the role and Sell or Buy; a change clears the tick', async ({ page }) => {
    await signIn(page, poster, 'app.html');
    await fillOffer(page);
    const row = page.locator('#truth-row'), text = page.locator('#truth-text'), box = page.locator('#truth-confirm');
    await expect(row, 'no role chosen: no box yet').toBeHidden();
    const TEXTS = {
      sell: {
        principal: 'I declare that this offer is true and accurate, and that any documents I state I hold are in my possession, genuine and unaltered. I understand that false offers or documents lead to suspension or removal, and are recorded.',
        source: 'I confirm that this offer is true to the best of my knowledge, based on the information and assurances given to me by my source, and that I have not altered any information I received. I understand that knowingly false offers lead to suspension or removal, and are recorded.',
      },
      buy: {
        principal: 'I declare that this request is genuine and that everything I state in it is true and accurate. I understand that false requests or statements lead to suspension or removal, and are recorded.',
        source: 'I confirm that this request is genuine to the best of my knowledge, based on the information given to me by my source, and that I have not altered any information I received. I understand that knowingly false requests lead to suspension or removal, and are recorded.',
      },
    };
    for (const type of ['sell', 'buy']) {
      await page.check(`input[name="type"][value="${type}"]`);
      for (const role of ['principal', 'mandated', 'broker']) {
        await page.selectOption('#poster_role', role);
        await expect(row).toBeVisible();
        await expect(text).toHaveText(TEXTS[type][role === 'principal' ? 'principal' : 'source']);
        await expect(box, `${type} ${role}: a tick given to another text does not count`).not.toBeChecked();
        await box.check();
      }
    }
    await page.check('input[name="type"][value="sell"]');
    await expect(box, 'Sell or Buy changes the words too').not.toBeChecked();
    await expect(row).toHaveCount(1);
  });

  test('Item200 a broker who ticks no document is not asked about documents, and a buyer reads "No supporting documentation stated"', async ({ page }) => {
    const before = await postedBy(poster);
    await signIn(page, poster, 'app.html');
    await fillOffer(page);
    await page.selectOption('#poster_role', 'broker');
    await page.selectOption('#broker_via', 'one_broker');
    const question = page.locator('#docs-seen-row'), doc = page.locator('#doc-checklist input[value="Certificate of Origin"]');
    await expect(question).toBeHidden();
    await doc.check();
    await expect(question).toBeVisible();
    await page.check('#truth-confirm');
    await page.click('#listing-submit-btn');
    await expect(page.locator('.toast-error').last()).toContainText('Please answer the question about documents.');
    expect(await postedBy(poster), 'a ticked document needs the answer').toBe(before);
    await doc.uncheck();
    await expect(question).toBeHidden();
    await submitListing(page);
    await expect.poll(() => postedBy(poster), { timeout: 20_000 }).toBe(before + 1);
    const { rows } = await query(
      `select reference_number, docs_seen from public.listings
        where user_id = (select id from public.profiles where email = $1) order by created_at desc limit 1`, [poster.email]);
    expect(rows[0].docs_seen).toBe('no');
    await signOut(page);
    await signIn(page, reader, 'app.html');
    await openScreen(page, 'browse');
    const win = await openTradeRow(page, rows[0].reference_number);
    await expect(win.locator('[data-statements]')).toHaveText('Listing member: Broker · No supporting documentation stated', { timeout: 15_000 });
    await expect(win.locator('[data-documents-line]')).toHaveCount(0);
  });

  // Readiness ticks (sql/066): optional, Principal only, for the Operator's eyes only.
  test('Item66 readiness ticks: only a Principal is offered them; the Operator sees them; no other member does', async ({ page }) => {
    const before = await postedBy(poster);
    await signIn(page, poster, 'app.html');
    await fillOffer(page);

    // Not a principal: nothing to tick.
    await page.selectOption('#poster_role', 'broker');
    await expect(page.locator('#readiness-row')).toBeHidden();
    await page.selectOption('#poster_role', 'mandated');
    await expect(page.locator('#readiness-row')).toBeHidden();

    // A producer sees the two producer ticks and none of the trader's.
    await page.selectOption('#poster_role', 'principal');
    await expect(page.locator('#readiness-row')).toBeHidden();  // until Producer or Trader is chosen
    await page.selectOption('#principal_kind', 'producer');
    await expect(page.locator('#readiness-intro')).toHaveText('Optional. You may indicate the current status of your supply.');
    await expect(page.locator('#readiness-row input[value="own_available"]')).toBeVisible();
    await expect(page.locator('#readiness-row input[value="own_scheduled"]')).toBeVisible();
    await expect(page.locator('#readiness-row input[value="ex_stock"]')).toBeHidden();
    await expect(page.locator('#readiness-row input[value="buy_ready"]')).toBeHidden();
    await page.check('#readiness-row input[value="own_available"]');

    // A trader sees the trader's two; the producer tick is cleared, not carried over.
    await page.selectOption('#principal_kind', 'trader');
    await expect(page.locator('#readiness-row input[value="ex_stock"]')).toBeVisible();
    await expect(page.locator('#readiness-row input[value="own_available"]')).toBeHidden();
    await expect(page.locator('#readiness-row input[value="own_available"]')).not.toBeChecked();
    await page.check('#readiness-row input[value="back_to_back"]');

    await page.selectOption('#docs_held', 'held');
    await page.check('#truth-confirm');
    await submitListing(page);
    await expect.poll(() => postedBy(poster), { timeout: 20_000 }).toBe(before + 1);
    const { rows } = await query(
      `select id, reference_number, readiness from public.listings
        where user_id = (select id from public.profiles where email = $1)
        order by created_at desc limit 1`, [poster.email]);
    expect(rows[0].readiness).toEqual(['back_to_back']);
    const sellRef = rows[0].reference_number;
    const sellId = rows[0].id;

    // A Buy request: the buyer's Principal wording, the buyer intro and the one tick.
    await openScreen(page, 'new-listing');
    await page.check('input[name="type"][value="buy"]');
    await expect(page.locator('#poster_role option[value="principal"]')).toHaveText('Principal - I purchase as the contracting party');
    await page.selectOption('#poster_role', 'principal');
    await expect(page.locator('#kind-row')).toBeHidden();
    await expect(page.locator('#readiness-intro')).toHaveText('Optional. You may indicate the current status of your purchase.');
    await expect(page.locator('#readiness-row input[value="buy_ready"]')).toBeVisible();
    await expect(page.locator('#readiness-row input')).toHaveCount(5);
    await page.check('input[name="type"][value="sell"]');
    await expect(page.locator('#poster_role option[value="principal"]'),
      'the seller\'s Principal wording is only the seller\'s half (owner, 30 Nov 2026, item 8)').toHaveText(
      'Principal - I produce the goods or hold legal title to them');
    await signOut(page);

    // PROHIBITION: another member never sees a tick, in Browse or anywhere else they can reach.
    await signIn(page, reader, 'app.html');
    await openScreen(page, 'browse');
    // The listing's own window is where everything about it shows, so the prohibition is asked of the window AND of the whole
    // Trade Board screen (not <main>, which also holds the New Listing form and its own tick labels).
    const row = await openTradeRow(page, sellRef);
    await expect(row.locator('[data-statements]')).toBeVisible({ timeout: 15_000 });
    await expect(row).not.toContainText('Back-to-back');
    for (const sentence of ['Own production', 'Ex-stock', 'Back-to-back', 'supply contract in place', 'Prepared to proceed']) {
      await expect(page.locator('#listing-detail'), `The listing window shows another member's tick: ${sentence}`).not.toContainText(sentence);
      await expect(page.locator('#screen-browse'), `The Trade Board shows another member's tick: ${sentence}`).not.toContainText(sentence);
    }
    const { data, error } = await page.evaluate(async (id) => {
      const r = await myplatform.from('listings').select('readiness').eq('id', id);
      return { data: r.data, error: r.error && r.error.message };
    }, sellId).catch(() => ({ data: [], error: 'client not reachable' }));
    expect(error ?? null).toBeNull();
    expect(data, "another member's listing must return no row, so no tick").toEqual([]);
    await signOut(page);

    // The Operator sees it in the listing view, under the poster's statements.
    await signIn(page, operator, 'operator.html');
    await openScreen(page, 'listings');
    await expect(page.locator(`[data-poster-for="${sellId}"]`))
      .toContainText('ticked: Back-to-back: supply contract in place.', { timeout: 15_000 });
  });
});
