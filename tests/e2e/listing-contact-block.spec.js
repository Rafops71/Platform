// Item136 A listing's specification, price conditions and notes may not carry an email address, a web address or a phone number (a prohibition).
// The database half (every kind, every field, insert and update, the exact sentence, no email queued) is sql/tests/58. This is the half a member meets:
// the Post a Listing form shows the red line, nothing is saved, and the other member is sent no email carrying the text.

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen, pickCommodity } = require('./helpers/session');
const { query } = require('../../scripts/db');

const OFFER = { commodity: 'Iron Ore — Fines', quantity: '310', unit: 'Metric tons', incoterm: 'FOB', origin: 'Chile' };
const RED_LINE = 'Contact details are not allowed. The Operator connects you.';
const FIELDS = [
  ['specification', 'Grade 62, write to zq-spec-7731@example.com'],
  ['price_conditions', 'FOB price, see www.zq-price-7731.example/offer'],
  ['notes', 'ring me on +32 475 12 77 31 after five'],
];

let poster, reader;

test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  poster = await createAccount({ label: 'cdposter', role: 'participant', status: 'approved' });
  reader = await createAccount({ label: 'cdreader', role: 'participant', status: 'approved' });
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
  await page.selectOption('#poster_role', 'principal');
  await page.selectOption('#principal_kind', 'producer');
  await page.selectOption('#docs_held', 'held');
  await page.check('#truth-confirm');
}

async function rowsFor(account) {
  const l = await query(`select count(*)::int n from public.listings where user_id = (select id from public.profiles where email = $1)`, [account.email]);
  return l.rows[0].n;
}

test.describe.serial('contact details in a listing', () => {
  for (const [field, text] of FIELDS) {
    test(`Item136 ${field} with a contact detail is refused with the red line, nothing is saved, and no email carries it`, async ({ page }) => {
      await signIn(page, poster, 'app.html');
      await fillOffer(page);
      await page.fill('#' + field, text);
      await page.click('#listing-submit-btn');

      await expect(page.locator('.toast-error').last()).toContainText(RED_LINE);
      expect(await rowsFor(poster), 'a listing with contact details was saved').toBe(0);
      const mail = await query(`select count(*)::int n from public.email_outbox where to_email = $1 and body_text like $2`, [reader.email, '%zq-%7731%']);
      expect(mail.rows[0].n, 'an email carried the refused text').toBe(0);
    });
  }

  test('Item136 the same offer without a contact detail is saved', async ({ page }) => {
    await signIn(page, poster, 'app.html');
    await fillOffer(page);
    await page.fill('#specification', 'Grade 62, shipment 2026-11-04, 1 000 000 kg in all');
    await page.click('#listing-submit-btn');
    await expect(page.locator('#screen-my-listings')).toBeVisible();
    expect(await rowsFor(poster)).toBe(1);
  });

  test('Item213 a phone number next to an amount is refused; the same offer with only the amount and the dates is saved @checklist', async ({ page }) => {
    const before = await rowsFor(poster);
    await signIn(page, poster, 'app.html');
    await fillOffer(page);
    await page.fill('#specification', 'Grade 62, 10000-15000 MT per month');
    await page.fill('#notes', '10000-15000 MT, ring 0475 12 77 31 56');
    await page.click('#listing-submit-btn');
    await expect(page.locator('.toast-error').last()).toContainText(RED_LINE);
    expect(await rowsFor(poster), 'a listing with a phone number was saved').toBe(before);

    await page.fill('#notes', 'Shipment 15.01.2027 - 28.02.2027');
    await page.click('#listing-submit-btn');
    await expect(page.locator('#screen-my-listings')).toBeVisible();
    expect(await rowsFor(poster)).toBe(before + 1);
  });
});
