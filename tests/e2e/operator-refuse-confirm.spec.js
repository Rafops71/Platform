// Item145: Refuse on the Operator's "Listings to check" asks "Refuse this listing?" first; Approve does not
// (owner, 9 Dec 2026; docs/AGREED-2026-12-09-operator-refuse-confirm.md). Written, not yet run: needs CI.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen, pickCommodity } = require('./helpers/session');
const { query } = require('../../scripts/db');

const OFFER = { commodity: 'Iron Ore — Fines', quantity: '280', unit: 'Metric tons', incoterm: 'FOB', origin: 'Chile' };
const SPEC_A = 'Refuse confirm lot A';
const SPEC_B = 'Refuse confirm lot B';
let poster, operator;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  assertConfigured();
  await cleanup();
  poster = await createAccount({ label: 'rcpost', role: 'participant', status: 'approved' });
  operator = await createAccount({ label: 'rcop', role: 'operator', status: 'approved' });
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
const heldRow = async (text) => (await query(`select l.id, l.held, c.verdict, c.decided_at from public.listings l left join public.listing_checks c on c.listing_id = l.id where l.specification = $1`, [text])).rows[0];

test('Item145 Refuse asks "Refuse this listing?" and No changes nothing; Yes refuses; Approve asks nothing', async ({ page, browser }) => {
  // Two doubtful listings wait in the queue.
  const pctx = await browser.newContext();
  const ppage = await pctx.newPage();
  await ppage.route('**/functions/v1/check-listing', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"unavailable"}' }));
  await signIn(ppage, poster, 'app.html');
  await post(ppage, SPEC_A);
  await post(ppage, SPEC_B);
  await pctx.close();
  for (const spec of [SPEC_A, SPEC_B]) {
    const row = await heldRow(spec);
    await query(`select public.listing_check_record($1::uuid, 'doubtful')`, [row.id]);
  }

  await signIn(page, operator, 'operator.html');
  await page.click('nav.tabs button[data-screen="listings"]');
  const rowA = page.locator('#listing-checks-body tr', { hasText: SPEC_A });
  const rowB = page.locator('#listing-checks-body tr', { hasText: SPEC_B });
  await expect(rowA).toHaveCount(1, { timeout: 15_000 });

  const asked = [];
  let answer = 'dismiss';
  page.on('dialog', (d) => { asked.push(d.message()); return answer === 'accept' ? d.accept() : d.dismiss(); });

  // No: the question is asked, nothing changes.
  await rowA.locator('[data-check-decide="refuse"]').click();
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0]).toBe('Refuse this listing?');
  await page.waitForTimeout(1500);
  expect((await heldRow(SPEC_A)).decided_at).toBeNull();
  await expect(rowA).toHaveCount(1);

  // Yes: it is refused.
  answer = 'accept';
  await rowA.locator('[data-check-decide="refuse"]').click();
  await expect(rowA).toHaveCount(0, { timeout: 15_000 });
  const refused = await heldRow(SPEC_A);
  expect(refused.verdict).toBe('contact');
  expect(refused.held).toBe(true);
  expect(asked.length).toBe(2);

  // Approve: one tap, no question.
  await rowB.locator('[data-check-decide="approve"]').click();
  await expect(rowB).toHaveCount(0, { timeout: 15_000 });
  expect((await heldRow(SPEC_B)).held).toBe(false);
  expect(asked.length).toBe(2);
});
