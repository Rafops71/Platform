// The OPERATOR demo (dist-demo-operator/), item 42. Offline, on fake data.
//
// Proves: one sign-in button, which opens the Operator console; the console
// contacts no Supabase host; every Operator tab renders without an error; no
// console errors; no member page is served. The member demo is tested apart,
// in tests/demo.

'use strict';

const { test, expect } = require('@playwright/test');

const SUPABASE = /supabase\.(co|com|io)|cdn\.jsdelivr\.net\/npm\/@supabase/;

// Record every request and every console error, from the first page load.
function watch(page) {
  const contacted = [];
  const errors = [];
  page.on('request', (r) => { if (SUPABASE.test(r.url())) contacted.push(r.url()); });
  page.on('pageerror', (e) => errors.push('page error: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  return { contacted, errors };
}

test('the sign-in page offers one button, and it is the Operator', async ({ page }) => {
  await page.goto('/index.html');
  await expect(page.locator('#lang-toggle .lang-btn'), 'English only: no language switch').toHaveCount(0);
  const buttons = page.locator('#demo-enter button');
  await expect(buttons).toHaveCount(1);
  await expect(buttons).toHaveText('Enter as Operator');
  await expect(page.locator('#demo-enter')).not.toContainText('Member');
  await expect(page.locator('#demo-ribbon')).toContainText('example data, nothing is saved');
});

test('the start page has no login: no email box, no password box, no forgotten-password link, no Sign In, no film', async ({ page }) => {
  await page.goto('/index.html');
  await expect(page.locator('input[type="password"]'), 'no password box').toHaveCount(0);
  await expect(page.locator('input[type="email"]'), 'no email box').toHaveCount(0);
  await expect(page.locator('input:not([type="hidden"])'), 'no input of any kind on the start page').toHaveCount(0);
  await expect(page.locator('#forgot-link, #forgot-panel, #forgot-form'), 'no forgotten-password link or panel').toHaveCount(0);
  await expect(page.getByText(/forgotten/i), 'no forgotten-password words').toHaveCount(0);
  await expect(page.locator('#login-form, #login-btn'), 'no login form or Sign In button').toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Sign In$/ }), 'no Sign In button').toHaveCount(0);
  await expect(page.locator('video'), 'no film on the Operator start page').toHaveCount(0);
  await expect(page.locator('main button'), 'the only button is the enter button').toHaveText(['Enter as Operator']);
});

test('entering as the Operator opens the console, with no Supabase contact and no errors', async ({ page }) => {
  const seen = watch(page);
  await page.goto('/index.html');
  await page.locator('#demo-enter button', { hasText: 'Enter as Operator' }).click();
  await page.waitForURL(/operator\.html$/);
  await expect(page.locator('#user-name')).not.toBeEmpty({ timeout: 15_000 });
  await expect(page.locator('#screen-overview')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.lang-btn'), 'English only: no language buttons on the console').toHaveCount(0);
  await page.waitForTimeout(500);
  expect(seen.contacted, 'the Operator demo must not contact Supabase').toEqual([]);
  expect(seen.errors, 'no console or page errors').toEqual([]);
});

// Text the app writes into a page when a database call fails. Seeing any of it means a tab is broken even though no script threw.
const ERROR_TEXT = [
  'Could not find the function', 'does not exist', 'permission denied', 'JSON object requested',
  'Your account is not active', 'violates', 'Failed to fetch',
];

test('every Operator tab renders, with no error shown', async ({ page }) => {
  const seen = watch(page);
  await page.goto('/index.html');
  await page.locator('#demo-enter button', { hasText: 'Enter as Operator' }).click();
  await page.waitForURL(/operator\.html$/);
  await expect(page.locator('#user-name')).not.toBeEmpty({ timeout: 15_000 });

  const screens = await page.locator('nav.tabs button[data-screen]')
    .evaluateAll((bs) => bs.map((b) => b.getAttribute('data-screen')));
  expect(screens.length, 'the Operator console has its tabs').toBeGreaterThanOrEqual(10);

  for (const name of screens) {
    await page.click(`nav.tabs button[data-screen="${name}"]`);
    await expect(page.locator(`#screen-${name}`), `tab ${name} opens its screen`).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.toast-error'), `tab ${name} shows no error`).toHaveCount(0);
    // An error a tab writes INTO the page (not as a toast) is just as much a broken tab: the Invitations tab showed
    // 'Could not find the function public.operator_list_candidate_recommendations' inside its table for as long as the
    // demo mock lacked that call, and nothing looked for it. Same words the member demo's test looks for.
    await page.waitForTimeout(500);
    const bodyText = await page.locator('body').innerText();
    expect(ERROR_TEXT.filter((x) => bodyText.includes(x)), `tab ${name} shows an error line on the page`).toEqual([]);
  }
  expect(seen.contacted, 'the tabs must not contact Supabase').toEqual([]);
  expect(seen.errors, 'no console or page errors while going through the tabs').toEqual([]);
});

test('no member page is served by the Operator demo', async ({ request, baseURL }) => {
  // The member app is simply not there.
  const app = await request.get(new URL('app.html', baseURL).href, { maxRedirects: 0 });
  expect(app.status(), 'app.html is not in the Operator demo').toBe(404);
});

test('the login, sign-up and password pages are not in the Operator demo: no file, and opened by hand they send you to the start page', async ({ page, request, baseURL }) => {
  const fs = require('fs');
  const path = require('path');
  const DIST = path.resolve(__dirname, '..', '..', 'dist-demo-operator');
  for (const p of ['terms', 'register', 'reset']) {
    expect(fs.existsSync(path.join(DIST, `${p}.html`)), `${p}.html must not be in dist-demo-operator`).toBe(false);
    for (const src of [`/${p}.html`, `/${p}`, `/${p}.html?token=abc`]) {
      const r = await request.get(new URL(src, baseURL).href, { maxRedirects: 0 });
      expect(r.status(), `${src} is a redirect, not a 404 or a page`).toBe(302);
      expect(r.headers().location, `${src} goes to the start page`).toBe('/index.html');
    }
    await page.goto(`/${p}.html`);
    await expect(page, `${p}.html lands on the start page`).toHaveURL(/\/index\.html$/);
    await expect(page.getByRole('button', { name: 'Enter as Operator', exact: true })).toBeVisible();
  }
});
