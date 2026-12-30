// Item206: a member asks to close their account; nothing closes by itself. Item207's words in the closed file are proven in sql/tests/94;
// here: the Delete box of a member who asked has the reason filled in, that of another member is empty (owner, 30 Dec 2026; sql/121).
'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen } = require('./helpers/session');
const { query } = require('../../scripts/db');

let operator, member, other;
test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  operator = await createAccount({ label: 'i206op', role: 'operator', status: 'approved' });
  member = await createAccount({ label: 'i206me', role: 'participant', status: 'approved' });
  other = await createAccount({ label: 'i206ot', role: 'participant', status: 'approved' });
});
test.afterAll(async () => { await cleanup(); });

const openProfile = async (page) => { await page.evaluate(() => showScreen('profile')); await expect(page.locator('#close-account-card')).toBeVisible(); };

test('Item206 a member asks to close the account, may withdraw it, and stays a member until the Operator acts', async ({ page, browser }) => {
  await signIn(page, member, 'app.html');
  await openProfile(page);
  const button = page.locator('#close-account-btn');
  const modal = page.locator('#close-account-modal');
  await expect(button).toHaveText('Close my account');
  await button.click();
  await expect(modal).toContainText('Commission obligations under section 8 of the Terms continue.');
  await page.click('#close-account-cancel');
  await expect(modal).toBeHidden();
  const rows = async () => (await query('select reason, withdrawn_at from public.account_closure_requests where profile_id = $1', [member.profileId])).rows;
  expect(await rows(), 'Cancel sends nothing').toEqual([]);

  await button.click();
  await page.fill('#close-account-reason', 'Item206 <b>retiring</b>');
  await page.click('#close-account-send');
  await expect(button).toHaveText('Withdraw Request', { timeout: 15_000 });
  await expect(page.locator('#close-account-text')).toContainText(/Request sent on \d\d\/\d\d\/\d{4}\./);
  expect((await query('select status from public.profiles where id = $1', [member.profileId])).rows[0].status, 'nothing closed').toBe('approved');

  const context = await browser.newContext();
  try {
    const console_ = await context.newPage();
    await signIn(console_, operator, 'operator.html');
    await openScreen(console_, 'users');
    const row = (who) => console_.locator('#users-list .list-row', { hasText: who.email });
    await expect(row(member).locator('[data-closure]')).toContainText('Asked to close the account', { timeout: 15_000 });
    await expect(row(member).locator('[data-closure]')).toContainText('no open deals');
    await expect(row(member).locator('[data-closure]')).toContainText('Item206 <b>retiring</b>');
    await expect(row(other)).toHaveCount(1);
    await expect(row(other).locator('[data-closure]')).toHaveCount(0);
  } finally { await context.close(); }

  await button.click();
  await expect(button).toHaveText('Close my account', { timeout: 15_000 });
  expect((await rows())[0].withdrawn_at, 'the request is withdrawn').not.toBeNull();
});

test('Item206 another member neither sees a request nor writes one for somebody else', async ({ page }) => {
  await query('insert into public.account_closure_requests (profile_id) values ($1) on conflict (profile_id) do update set withdrawn_at = null', [member.profileId]);
  await signIn(page, other, 'app.html');
  const out = await page.evaluate(async (id) => ({
    seen: await myplatform.from('account_closure_requests').select('*'),
    written: await myplatform.from('account_closure_requests').insert({ profile_id: id }),
    changed: await myplatform.from('account_closure_requests').update({ withdrawn_at: new Date().toISOString() }).eq('profile_id', id),
  }), member.profileId);
  expect(out.seen.data).toEqual([]);
  expect(out.written.error.code).toBe('42501');
  expect(out.changed.error.code).toBe('42501');
});

test('Item207 the Delete box has the reason filled in only for the member who asked', async ({ page }) => {
  await query('insert into public.account_closure_requests (profile_id) values ($1) on conflict (profile_id) do update set withdrawn_at = null', [member.profileId]);
  await page.route('**/rest/v1/rpc/caller_operator_rank', (r) => (r.request().method() === 'POST' ? r.fulfill({ json: 3, headers: { 'access-control-allow-origin': '*' } }) : r.continue()));
  await signIn(page, operator, 'operator.html');
  await openScreen(page, 'users');
  for (const [who, words] of [[member, 'you asked us to close your account'], [other, '']]) {
    const row = page.locator('#users-list .list-row', { hasText: who.email });
    await row.locator('[data-delete]').click({ timeout: 15_000 });
    await expect(row.locator('.delete-box textarea')).toHaveValue(words);
  }
});
