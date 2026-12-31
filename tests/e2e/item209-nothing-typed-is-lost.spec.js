// Items 209, 211, 212, 218 and 219 (owner, 31 Dec 2026): what somebody has typed or chosen is not lost. Item 210 is in password-reset.spec.js.
'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen } = require('./helpers/session');
const { query } = require('../../scripts/db');

const COMMODITY = 'Iron Ore — Fines';
let operator, owner, buyer;
const refs = [`SELL-E2E-TYPED-A-${Date.now()}`, `SELL-E2E-TYPED-B-${Date.now()}`];
const deals = [];

test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  operator = await createAccount({ label: 'i209op', role: 'operator', status: 'approved' });
  owner = await createAccount({ label: 'i209own', role: 'participant', status: 'approved' });
  buyer = await createAccount({ label: 'i209buy', role: 'participant', status: 'approved' });
  for (const ref of refs) {
    const { rows: [l] } = await query(
      `insert into public.listings (user_id, type, commodity, incoterm, origin, reference_number, status)
       values ($1, 'sell', $2, 'FOB', 'Chile', $3, 'available') returning id`, [owner.profileId, COMMODITY, ref]);
    const { rows: [m] } = await query(`insert into public.messages (sender_id, listing_id, body) values ($1, $2, 'E2E typed') returning id`, [buyer.profileId, l.id]);
    await query('insert into public.message_forward_log (message_id, operator_id, to_user_id) values ($1, $2, $3)', [m.id, operator.profileId, owner.profileId]);
    deals.push((await query('select id from public.deals where listing_ref = $1', [ref])).rows[0].id);
  }
});
test.afterAll(async () => { await cleanup(); });

test('Item209 saving one deal file keeps what is typed in another', async ({ page }) => {
  await signIn(page, operator, 'operator.html');
  await openScreen(page, 'deals');
  const [a, b] = deals.map((id) => page.locator(`[data-deal-row="${id}"]`));
  await b.locator('[data-deal-field="note"]').fill('typed in B, not saved');
  await b.locator('[data-deal-field="stage"]').selectOption('agreed');
  await a.locator('[data-deal-field="note"]').fill('saved in A');
  await a.locator('[data-deal-field="stage"]').selectOption('agreed');
  await a.locator('[data-save-deal]').click();
  await expect(page.locator(`[data-deal-stage="${deals[0]}"]`)).toHaveText('Agreed', { timeout: 15_000 });   // the list was drawn again
  await expect(b.locator('[data-deal-field="note"]')).toHaveValue('typed in B, not saved');
  await expect(b.locator('[data-deal-field="stage"]')).toHaveValue('agreed');
  await expect(a.locator('[data-deal-field="note"]')).toHaveValue('saved in A');
  expect((await query('select note, stage from public.deals where id = $1', [deals[1]])).rows[0], 'B itself was not saved').toEqual({ note: null, stage: 'negotiating' });
});

test('Item211 the commodity chosen on the Trade Board survives a language change', async ({ page }) => {
  await signIn(page, buyer, 'app.html');
  await openScreen(page, 'browse');
  const filter = page.locator('#browse-filter-commodity');
  await filter.selectOption(COMMODITY);
  for (const [lang, all] of [['es', 'Todas'], ['en', 'All']]) {
    await page.evaluate((l) => setLang(l), lang);
    await expect(filter.locator('option').first()).toContainText(all, { timeout: 15_000 });
    await expect(filter).toHaveValue(COMMODITY);
  }
});

test('Item212 Escape closes the message window, sends nothing, and keeps the text for that listing only', async ({ page }) => {
  await signIn(page, buyer, 'app.html');
  await openScreen(page, 'browse');
  const modal = page.locator('#contact-modal');
  const box = page.locator('#contact-body');
  const open = async (ref) => {
    await page.locator(`#browse-list .trade-row[data-ref="${ref}"]`).click({ timeout: 15_000 });
    await page.locator('#listing-modal [data-contact]').click();
    await expect(modal).toBeVisible();
  };
  const sent = async () => Number((await query('select count(*) n from public.messages where sender_id = $1', [buyer.profileId])).rows[0].n);
  const before = await sent();
  await open(refs[0]);
  await box.fill('half a message');
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await open(refs[0]);
  await expect(box).toHaveValue('half a message');
  await page.keyboard.press('Escape');
  await open(refs[1]);
  await expect(box, 'never carried over to another listing').toHaveValue('');
  await box.fill('cancelled');
  await page.click('#contact-cancel-btn');
  await open(refs[1]);
  await expect(box, 'Cancel leaves nothing behind').toHaveValue('');
  expect(await sent(), 'nothing was sent').toBe(before);
});

test('Item218 what is typed in a deal file is still there after a look at another page', async ({ page }) => {
  await signIn(page, operator, 'operator.html');
  await openScreen(page, 'deals');
  const note = page.locator(`[data-deal-row="${deals[1]}"] [data-deal-field="note"]`);
  await note.fill('typed, then away');
  const old = await note.elementHandle();
  await openScreen(page, 'mailbox');
  await openScreen(page, 'deals');
  await page.waitForFunction((el) => !el.isConnected, old);   // the list was drawn again
  await expect(note).toHaveValue('typed, then away', { timeout: 15_000 });
  expect((await query('select note from public.deals where id = $1', [deals[1]])).rows[0].note, 'nothing was saved by leaving').toBeNull();
});

test('Item219 saving a deal file sends only what was changed: a newer note of another seat is not overwritten', async ({ page }) => {
  await signIn(page, operator, 'operator.html');
  await openScreen(page, 'deals');
  const row = page.locator(`[data-deal-row="${deals[1]}"]`);
  await expect(row).toBeVisible({ timeout: 15_000 });
  await query('update public.deals set note = $1 where id = $2', ['newer note of another seat', deals[1]]);
  await expect(row.locator('[data-deal-field="note"]'), 'CONTROL: this page still shows the old note').toHaveValue('');
  await row.locator('[data-deal-field="stage"]').selectOption('agreed');
  await row.locator('[data-save-deal]').click();
  await expect(page.locator(`[data-deal-stage="${deals[1]}"]`)).toHaveText('Agreed', { timeout: 15_000 });
  await expect(row.locator('[data-deal-field="note"]')).toHaveValue('newer note of another seat');
  expect((await query('select note, stage from public.deals where id = $1', [deals[1]])).rows[0]).toEqual({ note: 'newer note of another seat', stage: 'agreed' });
});
