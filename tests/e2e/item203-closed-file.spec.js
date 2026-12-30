// Item203: the Deals page shows the closed file of a deleted member (sql/118; owner, 30 Dec 2026). Who may read the files is proven in the
// database (sql/tests/91_closed_file.sql). The one admin seat belongs to a standing account, so the answer is given here by the test.
'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen } = require('./helpers/session');

let operator;
test.beforeAll(async () => { assertConfigured(); await cleanup(); operator = await createAccount({ label: 'i203op', role: 'operator', status: 'approved' }); });
test.afterAll(async () => { await cleanup(); });

const FILE = {
  profile_id: '20300000-0000-4000-8000-000000000001', name: 'Grid <b>Name</b>', company: 'Firm 203', email: 'item203@example.invalid', country: 'Chile',
  role: 'participant', registered_at: '2026-11-01T10:00:00Z', reason: 'Sent false documents\nEarlier, when put on hold: Rude', deleted_by: null,
  deleted_at: '2026-12-30T10:00:00Z', kept_at: '2026-12-30T10:00:00Z',
  listings: [{ reference_number: 'SELL-T203', type: 'sell', commodity: 'Zinc Ingots', quantity: 100, unit: 'MT', incoterm: 'FOB', origin: 'Chile',
    specification: 'Grade 203', notes: '<img src=x onerror="window.i203 = 1">', created_at: '2026-12-01T10:00:00Z', poster_role: 'principal' }],
  messages: [{ listing_ref: 'BUY-T203', commodity: 'Copper Cathodes', subject: 'Price?', body: 'Never forwarded 203', status: 'pending_review', written_at: '2026-12-02T10:00:00Z' }],
  deals: [{ listing_ref: 'BUY-T203', side: 'other side', opened_at: '2026-12-03T10:00:00Z' }],
};

test('Item203 the closed file shows who, the reason, the listing and the message never forwarded; an Operator without the admin seat sees none', async ({ page }) => {
  const card = page.locator('#closed-files-card');
  await signIn(page, operator, 'operator.html');
  const answered = page.waitForResponse((r) => r.url().includes('/rest/v1/closed_files'));
  await openScreen(page, 'deals');
  expect(await (await answered).json(), 'the database gives this Operator nothing').toEqual([]);
  await expect(card).toBeHidden();

  await page.route('**/rest/v1/closed_files*', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: [FILE], headers: { 'access-control-allow-origin': '*' } }) : r.continue()));
  await page.reload();
  await expect(page.locator('#user-name'), 'the buttons work only once the name is shown (helpers/session.js, signIn)').not.toBeEmpty({ timeout: 15_000 });
  await openScreen(page, 'deals');
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText('Grid <b>Name</b> (Firm 203)');
  await expect(card).toContainText('Sent false documents');
  await expect(card).toContainText('Earlier, when put on hold: Rude');
  for (const [part, text] of [['Listings (1)', 'Grade 203'], ['Messages never forwarded (1)', 'Never forwarded 203'], ['Deal files (1)', 'BUY-T203']]) {
    const box = card.locator('details', { has: page.locator('summary', { hasText: part }) });
    await box.locator('summary').click();
    await expect(box).toContainText(text);
  }
  expect(await page.evaluate(() => window.i203), 'what a member wrote never runs as code').toBeUndefined();
});
