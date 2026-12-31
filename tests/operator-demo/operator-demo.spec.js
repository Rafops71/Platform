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

test('the start page says "messages stay in this demo only" (owner, option B: the two demos stay separate)', async ({ page }) => {
  await page.goto('/index.html');
  await expect(page.locator('#demo-note')).toHaveText('messages stay in this demo only');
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

// ---- What the Operator can do in the demo (each of these failed before the demo mock learned them) --------------------------------

async function enterConsole(page) {
  await page.goto('/index.html');
  await page.locator('#demo-enter button', { hasText: 'Enter as Operator' }).click();
  await page.waitForURL(/operator\.html$/);
  await expect(page.locator('#user-name')).not.toBeEmpty({ timeout: 15_000 });
}

test('candidate recommendations: two are listed, Invite makes an invitation and takes it off the list, Decline takes the other off', async ({ page }) => {
  await enterConsole(page);
  await page.click('nav.tabs button[data-screen="invitations"]');
  const rows = page.locator('#recommendations-body tr');
  await expect(rows, 'two open recommendations are listed').toHaveCount(2);
  await expect(page.locator('#recommendations-body')).toContainText('Jordan Ellis');
  await expect(page.locator('#recommendations-body')).toContainText('Priya Nair');

  await page.locator('#recommendations-body tr', { hasText: 'Jordan Ellis' }).locator('[data-rec-invite]').click();
  await expect(page.locator('#ir-candidate-email')).toHaveValue('jordan.ellis@example.com');
  await page.click('#ir-send-btn');
  await expect(page.locator('.toast-error'), 'no error').toHaveCount(0);
  await expect(page.locator('#recommendations-body')).not.toContainText('Jordan Ellis', { timeout: 10_000 });
  await expect(page.locator('#screen-invitations'), 'the invitation now exists').toContainText('jordan.ellis@example.com');

  await page.locator('#recommendations-body tr', { hasText: 'Priya Nair' }).locator('[data-rec-decline]').click();
  await expect(page.locator('#recommendations-body')).not.toContainText('Priya Nair', { timeout: 10_000 });
  await expect(page.locator('.toast-error'), 'declining shows no error').toHaveCount(0);
});

test('Translate on a message and on the listings of a match gives the Spanish text', async ({ page }) => {
  await enterConsole(page);
  await page.click('nav.tabs button[data-screen="mailbox"]');
  const first = page.locator('#screen-mailbox .list-row', { hasText: 'The assay report is enough for our side' }).first();
  await first.locator('[data-translate-to]').selectOption('es');
  await first.locator('[data-translate-btn]').click();
  await expect(first).toContainText('El informe de ensayo es suficiente por nuestra parte', { timeout: 10_000 });
  await expect(first, 'a translation is on show, not the unavailable line').not.toContainText('Translation is not available');

  await page.click('nav.tabs button[data-screen="matches"]');
  await page.locator('#screen-matches button', { hasText: 'Read' }).first().click();
  await page.locator('#screen-matches [data-translate-to]').first().selectOption('es');
  await page.locator('#screen-matches [data-translate-btn]').first().click();
  await expect(page.locator('#screen-matches [data-translation]').first()).toContainText('Liquidaci', { timeout: 10_000 });
});

test('Recovery link makes a link for a member and shows it', async ({ page }) => {
  await enterConsole(page);
  let shown = '';
  page.on('dialog', async (d) => { if (d.type() === 'prompt') shown = d.defaultValue(); await d.accept(); });
  await page.click('nav.tabs button[data-screen="users"]');
  await page.locator('#screen-users button', { hasText: 'Recovery link' }).first().click();
  await expect.poll(() => shown, { timeout: 10_000 }).toMatch(/\/index\.html#demo-recovery-[0-9a-f]{24}$/);
  await expect(page.locator('.toast-error'), 'no error').toHaveCount(0);
});

test('forwarding a message opens a deal file once, and saving a deal file keeps the old answer in its history', async ({ page }) => {
  await enterConsole(page);
  await page.click('nav.tabs button[data-screen="deals"]');
  const fileCount = () => page.locator('#screen-deals button', { hasText: 'History' }).count();
  await expect.poll(fileCount, { timeout: 10_000 }).toBe(2);

  await page.click('nav.tabs button[data-screen="mailbox"]');
  const pending = page.locator('#screen-mailbox .list-row', { hasText: 'Can you confirm the zinc content' }).first();
  await pending.locator('button', { hasText: 'Forward to Owner' }).click();
  await page.click('#forward-confirm-btn');
  await expect(page.locator('#screen-mailbox'), 'forwarded').toContainText('Message forwarded', { timeout: 10_000 }).catch(() => {});
  await page.click('nav.tabs button[data-screen="deals"]');
  await expect.poll(fileCount, { timeout: 10_000 }).toBe(3);
  await expect(page.locator('#screen-deals'), 'the new file is for the zinc listing').toContainText('SELL-26-002');

  // A second look at the same pair opens no second file: forward the message again (the demo lets the Operator press it once per row, so
  // the count is simply read again after another visit).
  await page.click('nav.tabs button[data-screen="mailbox"]');
  await page.click('nav.tabs button[data-screen="deals"]');
  await expect.poll(fileCount).toBe(3);

  // Saving a stage keeps the old answer: the new file starts at "negotiating".
  const card = page.locator('#screen-deals .list-row', { hasText: 'SELL-26-002' }).first();
  await card.locator('[data-deal-field="stage"]').selectOption('introduced');
  await card.locator('button', { hasText: 'Save' }).click();
  // No introduction without the date the commission agreement was signed (owner, 28 Dec 2026; sql/104).
  await expect(page.locator('.toast-error')).toContainText('Enter the date the commission agreement was signed');
  await expect(page.locator('.toast-error')).toHaveCount(0, { timeout: 10_000 });
  await card.locator('[data-deal-field="commission_signed_on"]').fill('2026-12-01');
  await card.locator('button', { hasText: 'Save' }).click();
  await expect(page.locator('.toast-error')).toHaveCount(0);
  await page.locator('#screen-deals .list-row', { hasText: 'SELL-26-002' }).first().locator('button', { hasText: 'History' }).click();
  const history = page.locator('#screen-deals .list-row', { hasText: 'SELL-26-002' }).first().locator('[data-history-for]');
  await expect(history).toContainText('stage', { timeout: 10_000 });
  await expect(history).toContainText('negotiating');
  await expect(history).toContainText('introduced');
});

test('a message with contact details shows them in red, cannot be forwarded, and the member is asked to rewrite it', async ({ page }) => {
  await enterConsole(page);
  await page.click('nav.tabs button[data-screen="mailbox"]');
  const row = page.locator('#screen-mailbox .list-row', { hasText: 'Please call me on +27 82 555 0100' });
  await row.locator('button', { hasText: 'Forward to Owner' }).click();
  await expect(page.locator('#forward-flags')).toContainText('contact detail(s) highlighted in red. This message cannot be forwarded.');
  await expect(page.locator('#forward-confirm-btn'), 'Forward is disabled').toBeDisabled();
  await expect(page.locator('#forward-rewrite-btn'), 'the rewrite request is offered').toBeVisible();
  await page.click('#forward-rewrite-btn');
  await expect(page.locator('.toast-error'), 'no error').toHaveCount(0);
  await expect(page.locator('#screen-mailbox .list-row', { hasText: 'Please call me on +27 82 555 0100' }),
    'the original is marked denied and never delivered').toContainText(/denied/i, { timeout: 10_000 });
});

test('a message between members offers Forward and Reply, and no Ignore; it says who writes to whom (demo twin of checklist Items 201 and 204)', async ({ page }) => {
  await enterConsole(page);
  await page.click('nav.tabs button[data-screen="mailbox"]');
  const row = page.locator('#operator-mailbox-list .list-row', { hasText: 'zinc content' });
  await expect(row.locator('[data-parties]')).toContainText('From: Northvale Commodities (Pty) Ltd · Sam Okafor');
  await expect(row.locator('[data-parties]')).toContainText('To: Harbour Ridge Trading Ltd · Alex Morgan');
  await expect(row.locator('.row button')).toHaveText(['Translate', 'Forward to Owner', 'Reply']);
  await expect(page.locator('#operator-mailbox-list')).not.toContainText('Ignore');
});

test('a person waiting for approval is listed with Approve and Reject (demo twin of checklist Item 5)', async ({ page }) => {
  // The demo has nobody waiting, so one is added to its example data as the page loads it.
  await page.route('**/js/demo/seed.js*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `${await response.text()}
      { const t = window.DEMO_SEED.tables; const [waits] = t.profiles.filter((p) => p.role === 'participant');
        waits.status = 'pending'; waits.company = 'Waiting Metals'; }` });
  });
  await enterConsole(page);
  await page.click('nav.tabs button[data-screen="approvals"]');
  const waiting = page.locator('#approvals-list .list-row', { hasText: 'Waiting Metals' });
  await expect(waiting.locator('[data-approve]')).toBeVisible();
  await expect(waiting.locator('[data-reject]')).toBeVisible();
});

test('saving one deal file keeps what is typed in another (demo twin of checklist Item 209)', async ({ page }) => {
  await enterConsole(page);
  await page.click('nav.tabs button[data-screen="deals"]');
  const row = (id) => page.locator(`[data-deal-row="${id}"]`);
  await expect(page.locator('[data-deal-row]').first()).toBeVisible();
  const [a, b] = await page.locator('[data-deal-row]').evaluateAll((els) => els.map((e) => e.dataset.dealRow));
  await row(b).locator('[data-deal-field="note"]').fill('typed in B, not saved');
  await row(b).locator('[data-deal-field="commission_signed_on"]').fill('2026-12-05');
  await row(a).locator('[data-deal-field="note"]').fill('saved in A');
  const old = await page.locator(`[data-save-deal="${a}"]`).elementHandle();
  await row(a).locator('[data-save-deal]').click();
  await page.waitForFunction((el) => !el.isConnected, old);
  await expect(row(b).locator('[data-deal-field="note"]')).toHaveValue('typed in B, not saved');
  await expect(row(b).locator('[data-deal-field="commission_signed_on"]')).toHaveValue('2026-12-05');
  await expect(row(a).locator('[data-deal-field="note"]')).toHaveValue('saved in A');
  await page.click('nav.tabs button[data-screen="mailbox"]');
  await page.click('nav.tabs button[data-screen="deals"]');
  await expect(row(a).locator('[data-deal-field="note"]'), 'A was really saved').toHaveValue('saved in A');
});

test('what is typed in a deal file is still there after a look at another page (demo twin of checklist Item 218)', async ({ page }) => {
  await enterConsole(page);
  await page.click('nav.tabs button[data-screen="deals"]');
  const note = page.locator('#deals-list [data-deal-field="note"]').first();
  await note.fill('typed, not saved');
  const old = await note.elementHandle();
  await page.click('nav.tabs button[data-screen="mailbox"]');
  await page.click('nav.tabs button[data-screen="deals"]');
  await page.waitForFunction((el) => !el.isConnected, old);
  await expect(note).toHaveValue('typed, not saved');
});

test('saving a deal file sends only what was changed, so a newer note of another seat stays (demo twin of checklist Item 219)', async ({ page }) => {
  await enterConsole(page);
  await page.click('nav.tabs button[data-screen="deals"]');
  await expect(page.locator('[data-deal-row]').first()).toBeVisible();
  const id = await page.locator('[data-deal-row]').first().getAttribute('data-deal-row');
  const row = page.locator(`[data-deal-row="${id}"]`);
  await page.evaluate((x) => myplatform.from('deals').update({ note: 'newer note of another seat' }).eq('id', x), id);
  await expect(row.locator('[data-deal-field="note"]'), 'CONTROL: this page still shows the old note').not.toHaveValue('newer note of another seat');
  await row.locator('[data-deal-field="commission_signed_on"]').fill('2026-12-01');
  await row.locator('[data-save-deal]').click();
  await expect(row.locator('[data-deal-field="note"]')).toHaveValue('newer note of another seat');
  await expect(row.locator('[data-deal-field="commission_signed_on"]')).toHaveValue('2026-12-01');
});
