// Item206: a member closes their own account, at once; nobody approves it (owner, 30 Dec 2026; sql/124). Item207's words in the closed file
// are proven in full in sql/tests/96; here: the file made by the member's own press begins with them.
'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn } = require('./helpers/session');
const { query } = require('../../scripts/db');

let member, other;
test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  member = await createAccount({ label: 'i206me', role: 'participant', status: 'approved' });
  other = await createAccount({ label: 'i206ot', role: 'participant', status: 'approved' });
});
test.afterAll(async () => {
  if (member) await query('delete from public.closed_files where profile_id = $1', [member.profileId]);
  await cleanup();
});

const there = async (who) => (await query('select 1 from auth.users u join public.profiles p on p.user_id = u.id where p.id = $1', [who.profileId])).rows.length;

test('Item206 a member closes the account alone and at once, and Cancel closes nothing', async ({ page }) => {
  await signIn(page, member, 'app.html');
  await page.evaluate(() => showScreen('profile'));
  const modal = page.locator('#close-account-modal');
  await page.click('#close-account-btn');
  await expect(modal).toContainText('Your account is closed immediately. This cannot be undone.');
  await expect(modal).toContainText('Commission obligations under section 8 of the Terms continue.');
  await page.click('#close-account-cancel');
  await expect(modal).toBeHidden();
  expect(await there(member), 'Cancel closes nothing').toBe(1);

  await page.click('#close-account-btn');
  await page.fill('#close-account-reason', 'Item206 retiring');
  await page.click('#close-account-send');
  await expect(page.locator('#notice')).toContainText('Your account is closed', { timeout: 20_000 });
  await expect(page.locator('#login-form')).toBeVisible();
  expect(await there(member), 'the account is gone').toBe(0);
  expect(await there(other), 'the other member is untouched').toBe(1);
  const file = (await query('select reason from public.closed_files where profile_id = $1', [member.profileId])).rows[0];
  expect(file.reason).toMatch(/^Closed at the member's own request of \d\d\/\d\d\/\d{4}\.\nTheir reason: Item206 retiring\n/);

  await page.fill('#email', member.email);
  await page.fill('#password', member.password);
  await page.click('#login-btn');
  await expect(page.locator('.toast, [role="alert"]').first()).toBeVisible({ timeout: 15_000 });
  await expect(page).not.toHaveURL(/app/);
});

test('Item206 a visitor cannot call it, and it takes no other member as an argument', async ({ page }) => {
  await signIn(page, other, 'app.html');
  const out = await page.evaluate(async (id) => {
    const named = await myplatform.rpc('close_my_account', { p_reason: 'x', p_profile: id });
    await myplatform.auth.signOut({ scope: 'local' });
    const visitor = await myplatform.rpc('close_my_account', { p_reason: 'x' });
    return { named: named.error && named.error.code, visitor: visitor.error && visitor.error.code };
  }, other.profileId);
  expect(out.named, 'no such function with a member named in it').toBe('PGRST202');
  expect(out.visitor).toBe('42501');
  expect(await there(other)).toBe(1);
});
