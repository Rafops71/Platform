// Items 139-142: the AI listing check (owner, 8 Dec 2026; docs/AGREED-2026-12-08-ai-listing-check.md).
// The database half is sql/tests/61. This is the half a member and the Operator meet. The model itself is never called here:
// the check-listing function is stubbed (503 = "no answer"), and the verdicts are recorded straight in the database.
// Written, not yet run: needs CI.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen, pickCommodity } = require('./helpers/session');
const { query } = require('../../scripts/db');

const WAIT_LINE = 'Your listing is pending approval.';
const RED_LINE = 'Contact details are not allowed. The Operator connects you.';
const OFFER = { commodity: 'Iron Ore — Fines', quantity: '310', unit: 'Metric tons', incoterm: 'FOB', origin: 'Chile' };
let poster, reader, operator;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  assertConfigured();
  await cleanup();
  poster = await createAccount({ label: 'aichk', role: 'participant', status: 'approved' });
  reader = await createAccount({ label: 'aircd', role: 'participant', status: 'approved' });
  operator = await createAccount({ label: 'aiop', role: 'operator', status: 'approved' });
});
test.afterAll(async () => { await cleanup(); });

async function post(page, spec) {
  await openScreen(page, 'new-listing');
  await page.check('input[name="type"][value="sell"]');
  await pickCommodity(page, OFFER.commodity);
  await page.fill('#quantity', OFFER.quantity);
  await page.selectOption('#unit', OFFER.unit);
  await page.selectOption('#incoterm', OFFER.incoterm);
  await page.selectOption('#location', OFFER.origin);
  await page.selectOption('#poster_role', 'principal');
  await page.selectOption('#principal_kind', 'producer');
  await page.selectOption('#docs_held', 'held');
  await page.fill('#specification', spec);
  await page.check('#truth-confirm');
  await page.click('#listing-submit-btn');
  await expect(page.locator('#screen-my-listings')).toBeVisible();
}
const noAnswer = (page) => page.route('**/functions/v1/check-listing', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"unavailable"}' }));
const readerSees = async (text) => (await query(`select count(*)::int n from public.get_public_listings() where specification = $1`, [text])).rows[0].n;
const heldRow = async (text) => (await query(`select id, held from public.listings where specification = $1`, [text])).rows[0];

test.describe.serial('the AI listing check', () => {
  const SPEC1 = 'AI check grade 62 lot one';
  const SPEC2 = 'AI check grade 62 lot two';

  test('Item139 a new listing waits: the poster is told, and no other member can read it', async ({ page }) => {
    await signIn(page, poster, 'app.html');
    await noAnswer(page);
    await post(page, SPEC1);
    await expect(page.locator('#my-listings-list [data-check-state="checking"]')).toHaveText(WAIT_LINE, { timeout: 15_000 });
    expect((await heldRow(SPEC1)).held).toBe(true);
    expect(await readerSees(SPEC1)).toBe(0);
  });

  test('Item140 with no answer from the AI the listing stays held, however often the page asks', async ({ page }) => {
    await signIn(page, poster, 'app.html');
    await noAnswer(page);
    await openScreen(page, 'my-listings');
    await expect(page.locator('[data-check-state="checking"]')).toBeVisible();
    expect((await heldRow(SPEC1)).held).toBe(true);
    expect(await readerSees(SPEC1)).toBe(0);
  });

  test('Item189 the Operator is mailed once that it waits, sees the red dot, and finds it on the list at once', async ({ page }) => {
    const { rows } = await query(`select o.subject, o.body_text, l.reference_number from public.email_outbox o
        join public.listings l on l.id = o.related_listing_id where l.specification = $1 and o.to_email = $2`, [SPEC1, operator.email]);
    expect(rows).toHaveLength(1);
    expect(rows[0].subject).toBe(`A listing is waiting for your approval: ${rows[0].reference_number}, ${OFFER.commodity}`);
    expect(`${rows[0].subject} ${rows[0].body_text}`).not.toContain(poster.email);

    // CONTROL: with nothing waiting the dot is off.
    await page.route('**/rest/v1/rpc/operator_checks_waiting', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    const asked = page.waitForResponse('**/rest/v1/rpc/operator_checks_waiting');
    await signIn(page, operator, 'operator.html');
    await asked;
    await expect(page.locator('#listings-dot')).toBeHidden();
    await page.unroute('**/rest/v1/rpc/operator_checks_waiting');
    await page.reload();
    await expect(page.locator('#listings-dot')).toBeVisible({ timeout: 20_000 });
    await page.click('nav.tabs button[data-screen="listings"]');
    await expect(page.locator('#listing-checks-body tr', { hasText: SPEC1 })).toBeVisible({ timeout: 20_000 });
  });

  test('Item195 the opinion of the AI decides nothing: the listing goes on waiting, the Operator reads it, its owner does not', async ({ page, browser }) => {
    const row = await heldRow(SPEC1);
    const { rows: taken } = await query(
      `select t.text_hash from public.profiles p, public.listing_opinion_take($1::uuid, p.user_id, 1000000) t where p.id = $2`, [row.id, poster.profileId]);
    expect(taken).toHaveLength(1);
    await signIn(page, operator, 'operator.html');
    await page.click('nav.tabs button[data-screen="listings"]');
    const queued = page.locator('#listing-checks-body tr', { hasText: SPEC1 });
    await expect(queued).toHaveCount(1, { timeout: 15_000 });
    await expect(queued.locator('[data-ai-opinion]')).toHaveCount(0);   // CONTROL: no opinion, no line
    await query(`select public.listing_opinion_record($1::uuid, 'clear', $2)`, [row.id, taken[0].text_hash]);
    expect((await heldRow(SPEC1)).held).toBe(true);
    expect(await readerSees(SPEC1)).toBe(0);
    await openScreen(page, 'overview');   // away and back draws the list again; a reload would take the click before the page listens
    await openScreen(page, 'listings');
    await expect(queued.locator('[data-ai-opinion]')).toHaveText('AI opinion: no contact details seen', { timeout: 15_000 });
    const own = await (await browser.newContext()).newPage();
    await signIn(own, poster, 'app.html');
    await noAnswer(own);
    await openScreen(own, 'my-listings');
    await expect(own.locator('#my-listings-list [data-check-state="checking"]')).toHaveText(WAIT_LINE, { timeout: 15_000 });
    expect(await own.locator('body').innerText()).not.toContain('AI opinion');
    await own.context().close();
  });

  test('Item142 a doubtful listing reaches the Operator; Approve publishes it', async ({ page }) => {
    const row = await heldRow(SPEC1);
    await query(`select public.listing_check_record($1::uuid, 'doubtful')`, [row.id]);
    await signIn(page, operator, 'operator.html');
    await page.click('nav.tabs button[data-screen="listings"]');
    const queued = page.locator('#listing-checks-body tr', { hasText: SPEC1 });
    await expect(queued).toHaveCount(1, { timeout: 15_000 });
    await queued.locator('[data-check-decide="approve"]').click();
    await expect(queued).toHaveCount(0, { timeout: 15_000 });
    expect((await heldRow(SPEC1)).held).toBe(false);
    expect(await readerSees(SPEC1)).toBe(1);
  });

  test('Item139 an edit waits too: others keep seeing the old approved text', async ({ page }) => {
    await signIn(page, poster, 'app.html');
    await noAnswer(page);
    await openScreen(page, 'my-listings');
    await page.locator('.my-row', { hasText: 'Iron Ore — Fines' }).first().locator('.row-menu-btn').click();
    await page.locator('[data-edit]').first().click();
    await page.fill('#specification', SPEC2);
    await page.check('#truth-confirm');
    await page.click('#listing-submit-btn');
    await expect(page.locator('#my-listings-list [data-check-state="checking"]')).toHaveText(WAIT_LINE, { timeout: 15_000 });
    expect(await readerSees(SPEC2)).toBe(0);
    expect(await readerSees(SPEC1)).toBe(1);
  });

  test('Item190 the whole edit waits: others see the old price, the form opens with the new one, and one approval shows all of it', async ({ page, browser }) => {
    const { id } = await heldRow(SPEC1);
    const live = async () => (await query(
      `select price_conditions || ' ' || currency || ' ' || quantity as line from public.get_public_listings() where id = $1`, [id])).rows[0].line;
    const openEdit = async () => {
      await openScreen(page, 'my-listings');
      await page.locator('.my-row', { hasText: 'Iron Ore — Fines' }).first().locator('.row-menu-btn').click();
      await page.locator('[data-edit]').first().click();
      await expect(page.locator('#screen-new-listing')).toBeVisible();
    };
    const save = async () => {
      await page.check('#truth-confirm');
      await page.click('#listing-submit-btn');
      await expect(page.locator('#screen-my-listings')).toBeVisible();
    };
    // the offer everybody sees: 9500 USD per metric ton, 310 of them
    await query(`update public.listings set price_conditions = '9500', currency = 'USD', price_unit = 'Metric tons' where id = $1`, [id]);
    await query(`delete from public.listing_checks where listing_id = $1`, [id]);

    await signIn(page, poster, 'app.html');
    await noAnswer(page);
    await openEdit();
    await page.fill('#price_conditions', '8700');
    await page.selectOption('#currency', 'EUR');
    await page.fill('#quantity', '50');
    await save();
    await expect(page.locator('#my-listings-list [data-check-state="checking"]')).toHaveText(WAIT_LINE, { timeout: 15_000 });
    expect(await live()).toBe('9500 USD 310');
    await openEdit();
    await expect(page.locator('#price_conditions')).toHaveValue('8700');
    await expect(page.locator('#currency')).toHaveValue('EUR');
    await expect(page.locator('#quantity')).toHaveValue('50');
    await page.fill('#specification', SPEC2);
    await save();
    await expect.poll(async () => (await query(`select pending_specification s from public.listing_checks where listing_id = $1`, [id])).rows[0].s).toBe(SPEC2);

    const other = await browser.newContext();
    const desk = await other.newPage();
    await signIn(desk, operator, 'operator.html');
    await desk.click('nav.tabs button[data-screen="listings"]');
    const queued = desk.locator('#listing-checks-body tr', { hasText: SPEC2 });
    await expect(queued.locator('td[data-label="Price and conditions"]')).toHaveText('8,700 EUR per metric ton', { timeout: 20_000 });
    await expect(queued.locator('[data-check-change]', { hasText: 'Quantity' })).toHaveText('Quantity: 310 → 50');
    await expect(queued.locator('[data-check-change]', { hasText: 'Price' })).toHaveText('Price: 9,500 USD per metric ton → 8,700 EUR per metric ton');
    expect(await live()).toBe('9500 USD 310');
    await queued.locator('[data-check-decide="approve"]').click();
    await expect(queued).toHaveCount(0, { timeout: 15_000 });
    await other.close();
    expect(await live()).toBe('8700 EUR 50');
    expect(await readerSees(SPEC2)).toBe(1);

    // the next test refuses an edit of its own
    await query(`update public.listings set specification = $2 where id = $1`, [id, SPEC1]);
    await query(`insert into public.listing_checks (listing_id, kind, pending_specification) values ($1, 'edit', $2)
                   on conflict (listing_id) do update set kind = 'edit', pending_specification = excluded.pending_specification, verdict = null, decided_at = null`, [id, SPEC2]);
  });

  test('Item141 a refused edit is never shown to others, and its poster sees the red line without a reason', async ({ page }) => {
    const row = await heldRow(SPEC1);
    await query(`select public.listing_check_record($1::uuid, 'contact')`, [row.id]);
    await signIn(page, poster, 'app.html');
    await noAnswer(page);
    await openScreen(page, 'my-listings');
    const note = page.locator('#my-listings-list [data-check-state="refused"]');
    await expect(note).toHaveText(RED_LINE, { timeout: 15_000 });
    expect(await readerSees(SPEC2)).toBe(0);
    expect(await page.locator('#my-listings-list').innerText()).not.toMatch(/contact detail.*(email|phone|web)|because/i);
  });
});
