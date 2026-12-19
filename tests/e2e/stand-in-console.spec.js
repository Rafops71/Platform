// Items 168-171: the Operator console's Users tab shows the Delete box and the
// Restore button only to the ranks that may use them; the Delete box refuses an
// empty reason before anything is sent.
//
// Written in the same change as the feature. It has NOT been run: the browser
// suite needs .env and the live Supabase project. Until it passes, the rows
// stay unproven in docs/CHECKLIST.md.
//
// What these tests PROVE: what the PAGE shows for each rank. The database
// answers caller_operator_rank itself, and the database only lets an admin seat
// (one, the owner's) restore and a senior or admin delete. The database refusing
// the others is proven by sql/tests 66, 69 and 70, not here.
//
// Why the rank is mocked: the database allows only one admin seat and that seat
// belongs to the owner, so a fixture cannot be made admin. Each test therefore
// signs in a fixture Operator and answers caller_operator_rank with a fixed rank
// (3 admin, 2 senior, 1 other Operator, 0 none) before the Users tab loads.
// A plain member cannot open the console at all, so rank 0 is not tested here.
//
// Why the held member is added to the list by the test: the database hides a member on hold from everybody but the admin
// (row level security uses the REAL rank, sql/093), and a fixture cannot be the admin. So the test takes the real answer of the
// Users list and adds one copy of the member with status 'removed' (see withHeldRow). That proves how the page draws a held row
// for each rank. That the database itself hides it from the others is proven by sql/tests 66 and 67.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen } = require('./helpers/session');

let operator, member;
const HELD_NAME = 'Item171HeldCopy';

test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  operator = await createAccount({ label: 'i171op', role: 'operator', status: 'approved' });
  member   = await createAccount({ label: 'i171mb', role: 'participant', status: 'approved',
                                   meta: { first_name: 'Item171', last_name: 'Member', company: 'Member Metals' } });
});

test.afterAll(async () => {
  await cleanup();
});

/**
 * Answer the page's caller_operator_rank call with a fixed rank. Set up BEFORE
 * the console loads the Users tab. The OPTIONS preflight is answered too, so the
 * browser accepts the fake answer across origins.
 */
async function mockRank(page, rank) {
  await page.route('**/rest/v1/rpc/caller_operator_rank', (route) => {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors, body: '' });
    return route.fulfill({
      status: 200,
      headers: cors,
      contentType: 'application/json',
      body: JSON.stringify(rank),
    });
  });
}

/**
 * Take the real answer of the Users list and add one copy of the fixture member with status 'removed' (a held member), named
 * HELD_NAME so the row can be found. The real database would not show it to this Operator (see the header).
 */
async function withHeldRow(page) {
  await page.route('**/rest/v1/profiles?*', async (route) => {
    const url = route.request().url();
    // only the Users list: select=* with no filter on status
    if (route.request().method() !== 'GET' || !/select=(\*|%2A)/i.test(url) || /status=/.test(url)) return route.continue();
    const res = await route.fetch();
    let rows;
    try { rows = await res.json(); } catch { return route.fulfill({ response: res }); }
    if (!Array.isArray(rows)) return route.fulfill({ response: res });
    const real = rows.find((r) => r.email === member.email);
    if (!real) return route.fulfill({ response: res });
    const copy = { ...real, id: '00000000-0000-4000-8000-000000000171', email: 'item171-held@example.invalid',
                   first_name: HELD_NAME, last_name: 'Copy', status: 'removed', removed_reason: 'Item 171 test reason' };
    return route.fulfill({ response: res, json: [...rows, copy] });
  });
}

/** Sign in as the fixture Operator and open the Users tab. */
async function openUsers(page) {
  await signIn(page, operator, 'operator.html');
  await openScreen(page, 'users');
}

/** The Users-tab row of one fixture account, found by its unique email. */
function rowFor(page, account) {
  return page.locator('#users-list .list-row', { hasText: account.email });
}

/** The row of the held copy added by withHeldRow(). */
function heldRow(page) {
  return page.locator('#users-list .list-row', { hasText: HELD_NAME });
}

test('Item168 Item170 the Delete box refuses an empty reason', async ({ page }) => {
  await mockRank(page, 3);

  // Any call to delete-member is a failure: an empty reason must never reach the server.
  let deleteCalls = 0;
  await page.route('**/functions/v1/delete-member', (route) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors, body: '' });
    deleteCalls++;
    return route.fulfill({ status: 500, headers: cors, contentType: 'application/json', body: JSON.stringify({ error: 'should not be called' }) });
  });

  await openUsers(page);
  const row = rowFor(page, member);
  await expect(row).toBeVisible({ timeout: 15_000 });

  await row.locator('[data-delete]').click();
  const box = row.locator('.delete-box');
  await expect(box).toBeVisible();
  await expect(box.locator('label')).toHaveText('Reason (sent to the member)');

  // Empty reason.
  await box.locator('textarea').fill('');
  await box.locator('button', { hasText: 'Delete member' }).click();
  await expect(page.locator('.toast-error').last()).toContainText('A reason is required.');

  // Spaces only.
  await box.locator('textarea').fill('     ');
  await box.locator('button', { hasText: 'Delete member' }).click();
  await expect(page.locator('.toast-error').last()).toContainText('A reason is required.');

  expect(deleteCalls).toBe(0);
});

test('Item171 admin (rank 3) sees Delete on a member and not on a removed member', async ({ page }) => {
  await mockRank(page, 3);
  await withHeldRow(page);
  await openUsers(page);

  await expect(rowFor(page, member)).toBeVisible({ timeout: 15_000 });
  await expect(rowFor(page, member).locator('[data-delete]')).toHaveCount(1);

  await expect(heldRow(page)).toBeVisible({ timeout: 15_000 });
  await expect(heldRow(page).locator('[data-delete]')).toHaveCount(0);
});

test('Item171 senior (rank 2) sees Delete on a member and not on a removed member', async ({ page }) => {
  await mockRank(page, 2);
  await withHeldRow(page);
  await openUsers(page);

  await expect(rowFor(page, member)).toBeVisible({ timeout: 15_000 });
  await expect(rowFor(page, member).locator('[data-delete]')).toHaveCount(1);

  await expect(heldRow(page)).toBeVisible({ timeout: 15_000 });
  await expect(heldRow(page).locator('[data-delete]')).toHaveCount(0);
});

test('Item171 a rank-1 Operator does not see Delete anywhere in the list', async ({ page }) => {
  // A plain member (rank 0) cannot open the console at all, so only an other Operator (rank 1) is shown here.
  await mockRank(page, 1);
  await openUsers(page);

  await expect(rowFor(page, member)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#users-list [data-delete]')).toHaveCount(0);
});

test('Item171 Restore member is shown to the admin only', async ({ page }) => {
  await mockRank(page, 3);
  await withHeldRow(page);
  await openUsers(page);

  await expect(heldRow(page)).toBeVisible({ timeout: 15_000 });
  const restore = heldRow(page).locator('[data-restore]');
  await expect(restore).toHaveCount(1);
  await expect(restore).toHaveText('Restore member');
});

test('Item171 Restore member is not shown to a senior (rank 2)', async ({ page }) => {
  await mockRank(page, 2);
  await withHeldRow(page);
  await openUsers(page);

  await expect(heldRow(page)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#users-list [data-restore]')).toHaveCount(0);
});

test('Item171 Restore member is not shown to a rank-1 Operator', async ({ page }) => {
  await mockRank(page, 1);
  await withHeldRow(page);
  await openUsers(page);

  await expect(heldRow(page)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#users-list [data-restore]')).toHaveCount(0);
});
