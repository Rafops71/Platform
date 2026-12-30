// Deal files in the Operator console (sql/035). The database half - who can
// see, what cannot be deleted, how history is kept - is sql/tests/21.

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen, waitForListSettled, clickUntilPanel } = require('./helpers/session');
const { query } = require('../../scripts/db');

// Item74 reads what Item70 recorded, so the two run in order.
test.describe.configure({ mode: 'serial' });

let operator, owner, buyer, listingRef;

test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  operator = await createAccount({ label: 'dealop', role: 'operator', status: 'approved' });
  owner    = await createAccount({ label: 'dealowner', role: 'participant', status: 'approved' });
  buyer    = await createAccount({ label: 'dealbuyer', role: 'participant', status: 'approved' });

  // A listing, an enquiry about it, and the Operator's forward - the step
  // that opens the file. Written directly: the forwarding screen is covered
  // by Item27, and this test is about what happens after.
  listingRef = `SELL-E2E-DEAL-${Date.now()}`;
  const { rows: [l] } = await query(
    `insert into public.listings (user_id, type, commodity, incoterm, origin, reference_number)
     values ($1, 'sell', 'Iron Ore — Fines', 'FOB', 'Chile', $2) returning id`, [owner.profileId, listingRef]);
  const { rows: [m] } = await query(
    `insert into public.messages (sender_id, listing_id, subject, body)
     values ($1, $2, 'Price?', 'E2E deal enquiry') returning id`, [buyer.profileId, l.id]);
  await query(
    `insert into public.message_forward_log (message_id, operator_id, to_user_id) values ($1, $2, $3)`,
    [m.id, operator.profileId, owner.profileId]);
});

test.afterAll(async () => { await cleanup(); });

test('Item70 a forwarded negotiation appears as a deal file the Operator can move on and record', async ({ page }) => {
  const { rows: [deal] } = await query('select id, stage from public.deals where listing_ref = $1', [listingRef]);
  expect(deal, 'forwarding the enquiry opened no deal file').toBeTruthy();
  expect(deal.stage).toBe('negotiating');

  await signIn(page, operator, 'operator.html');
  await openScreen(page, 'deals');
  const row = page.locator(`[data-deal-row="${deal.id}"]`);
  await expect(row).toContainText(listingRef, { timeout: 15_000 });

  await row.locator('select[data-deal-field="stage"]').selectOption('agreed');
  await row.locator('select[data-deal-field="offer_real"]').selectOption('did_not_happen');
  await row.locator('textarea[data-deal-field="note"]').fill('B/L promised, not sent');
  await row.locator('[data-save-deal]').click();

  await expect.poll(async () => {
    const { rows: [d] } = await query('select stage, agreed_at, offer_real, note from public.deals where id = $1', [deal.id]);
    return d && d.stage === 'agreed' && d.agreed_at !== null && d.offer_real === 'did_not_happen' && d.note === 'B/L promised, not sent';
  }, { timeout: 20_000 }).toBe(true);

  // saveDeal() reloads the whole list after the save returns (js/operator.js: loadDeals), which throws away every row and
  // draws new ones, each with a fresh EMPTY history box. A History click that lands on the old row fills a box that is then
  // discarded, and the new box stays empty (CI runs 45689579681 and #149's, 25 Nov 2026). The stage badge says "Negotiating"
  // until that redraw and "Agreed" after it, so wait for it; the select the test changed does not prove the redraw.
  await expect(page.locator(`[data-deal-stage="${deal.id}"]`)).toHaveText('Agreed', { timeout: 15_000 });
  await waitForListSettled(page, '#deals-list');
  const fresh = page.locator(`[data-deal-row="${deal.id}"]`);
  const history = page.locator(`[data-history-for="${deal.id}"]`);
  await clickUntilPanel(fresh.locator('[data-deal-history]'), history);
  await expect(history).toContainText('offer_real — → did_not_happen');
});

test('Item181 the deal file refuses "Introduced" without the date the commission agreement was signed, and takes it with the date', async ({ page }) => {
  // A file of its own, so what Item74 and Item75 count is not touched.
  const { rows: [own] } = await query(
    `insert into public.deals (listing_ref, counterparty_id) values ($1, $2) returning id`, [`${listingRef}-SIGN`, buyer.profileId]);
  const stored = async () => (await query('select stage, commission_signed_on::text as signed from public.deals where id = $1', [own.id])).rows[0];
  try {
    await signIn(page, operator, 'operator.html');
    await openScreen(page, 'deals');
    await waitForListSettled(page, '#deals-list');
    const row = page.locator(`[data-deal-row="${own.id}"]`);
    await row.locator('select[data-deal-field="stage"]').selectOption('introduced');
    await row.locator('[data-save-deal]').click();
    await expect(page.locator('.toast-error')).toContainText('Enter the date the commission agreement was signed before recording the introduction.', { timeout: 15_000 });
    expect(await stored(), 'nothing was saved').toEqual({ stage: 'negotiating', signed: null });

    await row.locator('input[data-deal-field="commission_signed_on"]').fill('2026-12-01');
    await row.locator('[data-save-deal]').click();
    await expect.poll(stored, { timeout: 20_000 }).toEqual({ stage: 'introduced', signed: '2026-12-01' });
    await expect(page.locator(`[data-deal-stage="${own.id}"]`)).toHaveText('Introduced', { timeout: 15_000 });
    await expect(page.locator('input[data-deal-field="commission_signed_on"]').and(page.locator(`[data-deal="${own.id}"]`))).toHaveValue('2026-12-01');
  } finally {
    await query('delete from public.deals where id = $1', [own.id]);
  }
});

test('Item74 the scorecard shows the counts recorded in the deal file, by side', async ({ page }) => {
  await signIn(page, operator, 'operator.html');
  await openScreen(page, 'scorecard');
  // The Item70 test above recorded one file with Owner as poster and
  // "never arrived" for its documents.
  const row = page.locator(`[data-scorecard-for="${owner.profileId}"]`);
  await expect(row.locator('[data-label="Deals"]')).toHaveText('1 / 0', { timeout: 15_000 });
  // Item 36: the Docs column went with the document requests. The scorecard
  // carries no document column at all; the offer answer is what the Item70
  // test recorded (did not happen), so it reads "0 / 1 / 0".
  await expect(row.locator('[data-label="Docs"]')).toHaveCount(0);
  await expect(page.locator('#screen-scorecard th', { hasText: /Docs|Documentos/ })).toHaveCount(0);
  await expect(row.locator('[data-label="Offer"]')).toHaveText('0 / 1 / 0');
});

test('Item75 Analytics counts deal files by stage, beside the message counts', async ({ page }) => {
  await signIn(page, operator, 'operator.html');
  await openScreen(page, 'analytics');
  // The Item70 test moved this run's file to "agreed".
  const agreed = page.locator('#deal-analytics-table [data-deal-total="agreed"]');
  await expect(agreed).not.toHaveText('0', { timeout: 15_000 });
  await expect(page.locator('#analytics-table thead')).toContainText('Messages forwarded');
});
