// Items 191 to 194 (owner, 28 Dec 2026; docs/AGREED-2026-12-28-four-member-fixes.md) and 196 (docs/AGREED-2026-12-28-keep-half-written-listing.md).

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured, RUN_PREFIX } = require('./helpers/fixtures');
const { signIn, openScreen, pagePattern, pickCommodity, restoreEnglish } = require('./helpers/session');
const { query, connect } = require('../../scripts/db');

let member, unsigned, operator, listingId;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  assertConfigured();
  await cleanup();
  member = await createAccount({ label: 'fourmember', role: 'participant', status: 'approved' });
  unsigned = await createAccount({ label: 'fourunsigned', role: 'participant', status: 'approved' });
  operator = await createAccount({ label: 'fourop', role: 'operator', status: 'approved' });
  await query('delete from public.terms_acceptances where profile_id = $1', [unsigned.profileId]);
  const { rows } = await query(
    `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, specification, status, reference_number)
     values ($1, 'sell', 'Copper', 100, 'Metric tons', 'FOB', 'Chile', 'Grade A', 'available', public.next_reference('sell')) returning id`, [member.profileId]);
  listingId = rows[0].id;
});
test.afterAll(async () => { await cleanup(); });

test('Item191 Post a Listing after a half-way edit opens an empty form, not the listing that was being edited', async ({ page }) => {
  await signIn(page, member, 'app.html');
  const openEdit = async () => {
    await openScreen(page, 'my-listings');
    await page.locator('.my-row .row-menu-btn').first().click();
    await page.locator('[data-edit]').first().click();
    await expect(page.locator('#specification')).toHaveValue('Grade A');   // CONTROL: the form does hold the listing
  };
  for (const button of ['nav.tabs button[data-screen="new-listing"]', '#screen-my-listings [data-goto="new-listing"]']) {
    await openEdit();
    if (button.startsWith('nav')) await openScreen(page, 'home'); else await openScreen(page, 'my-listings');
    await page.click(button);
    await expect(page.locator('#listing-form-title')).toHaveText('Post a Listing');
    await expect(page.locator('#specification')).toHaveValue('');
    await expect(page.locator('#quantity')).toHaveValue('');
    expect(await page.evaluate(() => EDITING_LISTING_ID)).toBeNull();   // what decides between a new row and an overwrite
  }
  const { rows } = await query('select quantity::int q, specification s from public.listings where id = $1', [listingId]);
  expect(rows[0]).toEqual({ q: 100, s: 'Grade A' });
});

test('Item196 a half-written new listing is still there after a look at another page, and gone after Cancel or signing out', async ({ page }) => {
  await signIn(page, member, 'app.html');
  const form = async () => ({ kind: await page.locator('input[name="type"]:checked').inputValue().catch(() => null), quantity: await page.inputValue('#quantity'), unit: await page.inputValue('#unit'),
    country: await page.inputValue('#location'), notes: await page.inputValue('#notes') });
  const fillHalf = async () => {
    await page.check('input[name="type"][value="buy"]');
    await page.fill('#quantity', '120');
    await page.selectOption('#unit', 'Metric tons');
    await page.selectOption('#location', 'Chile');
    await page.fill('#notes', 'Ready in March');
  };
  const half = { kind: 'buy', quantity: '120', unit: 'Metric tons', country: 'Chile', notes: 'Ready in March' };
  await openScreen(page, 'new-listing');
  const empty = await form();
  expect(empty.quantity + empty.notes).toBe('');   // CONTROL: it opens empty
  await fillHalf();
  await openScreen(page, 'browse');
  await openScreen(page, 'new-listing');
  expect(await form()).toEqual(half);
  await page.click('#listing-cancel-btn');
  await openScreen(page, 'new-listing');
  expect(await form()).toEqual(empty);
  await fillHalf();
  await page.click('#logout-link');
  await page.waitForURL(pagePattern('index.html', { after: 'any' }));
  await signIn(page, member, 'app.html');
  await openScreen(page, 'new-listing');
  expect(await form()).toEqual(empty);
});

test('Item192 the signing page lets a member switch language and sign out', async ({ page }) => {
  await page.goto('/index.html');
  await page.fill('#email', unsigned.email);
  await page.fill('#password', unsigned.password);
  await page.click('#login-btn');
  await page.waitForURL(pagePattern('app.html'));
  await expect(page.locator('#terms-gate')).toBeVisible({ timeout: 20_000 });
  const title = page.locator('#terms-gate h2');
  const english = await title.innerText();
  await page.selectOption('#gate-country', 'Spain');
  await page.click('#lang-toggle .lang-btn >> nth=1');
  await expect(title).not.toHaveText(english);
  await expect(page.locator('#gate-country')).toHaveValue('Spain');
  await expect(page.locator('#gate-country option[value="Spain"]')).toHaveText('España');
  expect((await page.evaluate(() => latestPublishedTerms())).language).toBe('es');
  await page.click('#lang-toggle .lang-btn >> nth=0');
  await expect(title).toHaveText(english);
  await page.click('#logout-link');
  await page.waitForURL(pagePattern('index.html', { after: 'any' }));
});

test('Item193 an invitation sent again keeps its language', async ({ page }) => {
  const invited = `${RUN_PREFIX}again-es-${Date.now()}@example.invalid`;
  const subjects = async () => (await query('select subject from public.email_outbox where to_email = $1', [invited])).rows.map((r) => r.subject);
  await signIn(page, operator, 'operator.html');
  await openScreen(page, 'invitations');
  await page.fill('#invite-email', invited);
  await page.selectOption('#invite-language', 'es');
  await page.click('#create-invite-btn');
  await expect.poll(subjects, { timeout: 20_000 }).toHaveLength(1);
  const row = page.locator('#invitations-list .list-row', { hasText: invited });
  await row.locator('[data-inv-resend]').click();
  await expect.poll(subjects, { timeout: 20_000 }).toHaveLength(2);
  const [first, second] = await subjects();
  expect(first).toBe('Le han invitado a MyPlatform');
  expect(second).toBe(first);
});

test('Item194 the 30-day reminder leaves a renewed listing alone and does not make a quiet one look confirmed', async () => {
  // In a transaction that is rolled back: the job looks at every listing there is, other tests' too.
  const client = await connect();
  try {
    await client.query('begin');
    const add = async (days) => (await client.query(
      `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number, created_at, updated_at)
       values ($1, 'sell', 'Copper', 1, 'Metric tons', 'FOB', 'Chile', 'available', $2, now() - interval '90 days', now() - make_interval(days => $3)) returning id`,
      [member.profileId, `SELL-REMIND-${Date.now()}-${days}`, days])).rows[0].id;
    const renewed = await add(1);
    const quiet = await add(45);
    await client.query('select public.send_listing_reminders()');
    const asked = async (id) => (await client.query(`select count(*)::int n from public.notifications where related_id = $1 and type = 'listing_reminder'`, [id])).rows[0].n;
    expect(await asked(renewed)).toBe(0);
    expect(await asked(quiet)).toBe(1);
    const { rows } = await client.query(`select updated_at < now() - interval '44 days' as still_quiet from public.listings where id = $1`, [quiet]);
    expect(rows[0].still_quiet).toBe(true);
  } finally {
    await client.query('rollback').catch(() => {});
    await client.end();
  }
});

test('Item214 a tick left in one listing does not stand in the next listing opened to edit @checklist', async ({ page }) => {
  const add = async (readiness) => (await query(
    `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, specification, status, reference_number, poster_role, principal_kind, readiness)
     values ($1, 'sell', 'Copper', 100, 'Metric tons', 'FOB', 'Chile', 'Grade A', 'available', public.next_reference('sell'), 'principal', 'producer', $2) returning id`,
    [member.profileId, readiness])).rows[0].id;
  const ticked = await add(['own_available']);
  const plain = await add(null);
  await signIn(page, member, 'app.html');
  const edit = async (id) => {
    await openScreen(page, 'my-listings');
    await page.locator('.my-row', { has: page.locator(`[data-edit="${id}"]`) }).locator('.row-menu-btn').click();
    await page.locator(`[data-edit="${id}"]`).click();
    await expect.poll(() => page.evaluate(() => EDITING_LISTING_ID)).toBe(id);
    await expect(page.locator('#readiness-row')).toBeVisible();
  };
  const box = page.locator('#readiness-row input[value="own_available"]');
  await edit(ticked);
  await expect(box, 'CONTROL: the first listing shows its own tick').toBeChecked();
  await edit(plain);
  await expect(page.locator('#readiness-row input:checked'), 'the tick came along to another listing').toHaveCount(0);
  await edit(ticked);
  await expect(box, 'and its own tick is still there').toBeChecked();
});

test('Item215 when the document ticks cannot be read, the edit form stays shut and says so, and the ticks are kept @checklist', async ({ page }) => {
  const id = (await query(
    `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, specification, status, reference_number)
     values ($1, 'sell', 'Copper', 100, 'Metric tons', 'FOB', 'Chile', 'Grade A', 'available', public.next_reference('sell')) returning id`, [member.profileId])).rows[0].id;
  await query(`insert into public.document_checklist (listing_id, doc_type, indicated) values ($1, 'Photographs', true)
               on conflict (listing_id, doc_type) do update set indicated = true`, [id]);
  await signIn(page, member, 'app.html');
  const edit = async () => {
    await openScreen(page, 'my-listings');
    await page.locator('.my-row', { has: page.locator(`[data-edit="${id}"]`) }).locator('.row-menu-btn').click();
    await page.locator(`[data-edit="${id}"]`).click();
  };
  await openScreen(page, 'my-listings');
  await expect(page.locator(`[data-edit="${id}"]`)).toHaveCount(1);
  // Only the form's own read fails (it asks for one listing: listing_id=eq.); the list on My Listings asks for many (in.) and still works.
  const broken = (url) => url.pathname.endsWith('/document_checklist') && (url.searchParams.get('listing_id') || '').startsWith('eq.');
  await page.route(broken, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"broken on purpose"}' }));
  await edit();
  await expect(page.locator('.toast-error').last()).toContainText('Could not load listing.', { timeout: 20_000 });
  await expect(page.locator('#screen-new-listing')).toBeHidden();
  expect(await page.evaluate(() => EDITING_LISTING_ID)).toBeNull();

  await page.unroute(broken);
  await edit();
  await expect(page.locator('#doc-checklist input[value="Photographs"]'), 'the tick is back once the read works').toBeChecked();
  const { rows } = await query(`select indicated from public.document_checklist where listing_id = $1 and doc_type = 'Photographs'`, [id]);
  expect(rows[0].indicated).toBe(true);
});

test('Item216 when the document ticks cannot be saved, the form says so and stays filled in, and pressing Save Listing again keeps one listing with its ticks @checklist', async ({ page }) => {
  const mine = async () => (await query(
    `select l.id, exists (select 1 from public.document_checklist d where d.listing_id = l.id and d.doc_type = 'Photographs' and d.indicated) ticked
       from public.listings l where l.user_id = $1 and l.quantity = 2160`, [member.profileId])).rows;
  await signIn(page, member, 'app.html');
  await openScreen(page, 'new-listing');
  await page.check('input[name="type"][value="sell"]');
  await pickCommodity(page, 'Iron Ore — Fines');
  await page.fill('#specification', '62% Fe');
  await page.fill('#quantity', '2160');
  await page.selectOption('#unit', 'Metric tons');
  await page.selectOption('#incoterm', 'FOB');
  await page.selectOption('#location', 'Chile');
  await page.selectOption('#poster_role', 'principal');
  await page.selectOption('#principal_kind', 'producer');
  await page.check('#doc-checklist input[value="Photographs"]');
  await page.selectOption('#docs_held', 'held');
  await page.check('#truth-confirm');

  const saving = (url) => url.pathname.endsWith('/document_checklist');
  const broken = (route) => (route.request().method() === 'POST'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"broken on purpose"}' }) : route.continue());
  await page.route(saving, broken);
  await page.click('#listing-submit-btn');
  await expect(page.locator('.toast-error').last()).toContainText('Your document selection was not saved. Please press Save Listing again.', { timeout: 20_000 });
  await expect(page.locator('.toast-success')).toHaveCount(0);
  await expect(page.locator('#screen-new-listing')).toBeVisible();
  await expect(page.locator('#doc-checklist input[value="Photographs"]')).toBeChecked();
  const first = await mine();
  expect(first, 'CONTROL: the listing is in, its tick is not').toEqual([{ id: expect.any(String), ticked: false }]);

  await page.unroute(saving, broken);
  await page.click('#listing-submit-btn');
  await expect(page.locator('#screen-my-listings')).toBeVisible({ timeout: 20_000 });
  expect(await mine(), 'the same one listing, now with its tick').toEqual([{ id: first[0].id, ticked: true }]);
});

test('Item217 a price typed as 9.500 is shown as 9.500 and never as 9.5 @checklist', async ({ page }) => {
  const { rows: [l] } = await query(
    `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, specification, price_type, price_conditions, currency, price_unit, status, reference_number)
     values ($1, 'sell', 'Copper', 217, 'Metric tons', 'FOB', 'Chile', 'Grade A', 'fixed', '9.500', 'USD', 'Metric tons', 'available', public.next_reference('sell')) returning reference_number`, [member.profileId]);
  await signIn(page, member, 'app.html');
  await openScreen(page, 'browse');
  for (const lang of ['en', 'es']) {
    await page.evaluate((x) => setLang(x), lang);
    await openScreen(page, 'browse');
    await page.locator(`#browse-list .trade-row[data-ref="${l.reference_number}"]`).click({ timeout: 15_000 });
    await expect(page.locator('#listing-modal [data-text-field="price_conditions"]')).toContainText('9.500 USD');
    await page.keyboard.press('Escape');
  }
  await page.evaluate(() => setLang('en'));
  expect(await page.evaluate(() => ['9500', '9500.5', '0.125', '12.5'].map(formatPrice)), 'other prices look as before').toEqual(['9,500', '9,500.5', '0.125', '12.5']);
  // The language of the last press is still on its way to the profile when the test ends; the next test would open in Spanish.
  await restoreEnglish(page, member.profileId);
});

test('Item221 a buyer is asked about a request, never an offer, also after a language change @checklist', async ({ page }) => {
  await signIn(page, member, 'app.html');
  await openScreen(page, 'new-listing');
  const question = page.locator('#listing-form legend span[data-i18n^="stmt.role.q"]');
  const label = page.locator('label[for="poster_role"]');
  await page.check('input[name="type"][value="sell"]');
  await expect(question).toHaveText('What is your role in this offer?');
  await page.check('input[name="type"][value="buy"]');
  await expect(question).toHaveText('What is your role in this request?');
  await expect(label).toHaveText('What is your role in this request?');
  await page.evaluate(() => setLang('es'));
  await expect(question).toHaveText('¿Cuál es su función en esta solicitud?');
  await page.evaluate(() => setLang('en'));
  await expect(question).toHaveText('What is your role in this request?');
  const said = () => page.evaluate(() => t(readListingStatements().errorKey));
  expect(await said()).toBe('Please say what your role is in this request.');
  await page.selectOption('#poster_role', 'broker');
  await page.selectOption('#broker_via', 'further');
  expect(await said()).toBe('MyPlatform accepts requests no more than two steps from the principal. Please post only requests within that distance.');
  await page.selectOption('#broker_via', 'principal');
  expect(await said()).toBe('Please confirm that this request is genuine before publishing it.');
  await page.check('input[name="type"][value="sell"]');
  await expect(question, 'a seller still makes an offer').toHaveText('What is your role in this offer?');
  await restoreEnglish(page, member.profileId);
});

test('Item222 the button says Post Listing for a new listing and Save Listing for a change to one @checklist', async ({ page }) => {
  const { rows: [l] } = await query(
    `insert into public.listings (user_id, type, commodity, incoterm, origin, reference_number, status)
     values ($1, 'sell', 'Copper', 'FOB', 'Chile', public.next_reference('sell'), 'available') returning reference_number`, [member.profileId]);
  await signIn(page, member, 'app.html');
  await openScreen(page, 'new-listing');
  const button = page.locator('#listing-submit-btn');
  await expect(button).toHaveText('Post Listing');
  await page.evaluate(() => setLang('es'));
  await expect(button).toHaveText('Publicar');
  await page.evaluate(() => setLang('en'));
  await page.evaluate(() => { document.getElementById('listing-form').noValidate = true; });
  await button.click();
  await expect(page.locator('.toast-error').last()).toBeVisible();
  await expect(button, 'after a refused try it still posts').toHaveText('Post Listing');
  await openScreen(page, 'my-listings');
  const row = page.locator('#my-listings-list tbody.my-row', { hasText: l.reference_number });
  await row.locator('.row-menu-btn').click({ timeout: 20_000 });
  await row.locator('[data-edit]').click();
  await expect(button).toHaveText('Save Listing');
  await page.evaluate(() => setLang('es'));
  await expect(button).toHaveText('Guardar publicación');
  await page.evaluate(() => setLang('en'));
  await expect(button).toHaveText('Save Listing');
  await page.click('nav.tabs button[data-screen="my-listings"]');
  await page.click('nav.tabs button[data-screen="new-listing"]');
  await expect(button, 'a new listing again').toHaveText('Post Listing');
  await restoreEnglish(page, member.profileId);
});
