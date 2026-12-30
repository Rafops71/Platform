// My alerts (docs/AGREED-2026-12-26-alerts.md): what a member asks to hear about. They are rows of saved_searches, added on the page the
// bell opens or with "Add alert" on the Trade Board. What an alert then sends is proven in sql/tests/72_alerts.sql and
// match-notification.spec.js; this is the half a member sees and presses.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { openScreen, signIn, showTradeSide } = require('./helpers/session');
const { query } = require('../../scripts/db');

const COMMODITY = 'Antimony — Ingots';
let watcher, other;

test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  watcher = await createAccount({ label: 'svwatch', role: 'participant', status: 'approved' });
  other = await createAccount({ label: 'svother', role: 'participant', status: 'approved' });
});
test.afterAll(async () => { await cleanup(); });

async function stored() {
  return (await query('select * from public.saved_searches where user_id = $1 order by created_at', [watcher.profileId])).rows;
}
async function openAlerts(page) {
  await page.click('#bell');
  await expect(page.locator('#screen-notifications')).toBeVisible();
}
const ADDED = 'Alert added. To stop email notifications, untick "Email me too".';

test.describe.serial('my alerts', () => {
  test('Item22 a member adds an alert under the bell with an exact quality, and its email is on', async ({ page }) => {
    await signIn(page, watcher, 'app.html');
    await openAlerts(page);
    await expect(page.locator('#alerts-list .list-row')).toHaveCount(0);
    await page.selectOption('#alert-side', 'sell');
    await page.selectOption('#alert-commodity', 'Gold — Doré');
    await page.selectOption('#alert-quality', '90%');
    await page.click('#alert-add-btn');
    await expect(page.locator('.toast-success').last()).toHaveText(ADDED, { timeout: 15_000 });
    const [row] = await stored();
    expect(row).toMatchObject({ commodity: 'Gold — Doré', quality: '90%', listing_type: 'sell', email: true, incoterm: null, region: null, listing_status: null });
    const shown = page.locator('#alerts-list .list-row');
    await expect(shown).toHaveCount(1);
    await expect(shown.locator('.list-row-title')).toHaveText('Gold — Doré · 90% · New Sell Offers');
    await expect(shown.getByLabel('Email me too')).toBeChecked();
  });

  test('Item175 the tick switches the email of that alert off and on, and the choice is stored', async ({ page }) => {
    await signIn(page, watcher, 'app.html');
    await openAlerts(page);
    const tick = page.locator('#alerts-list .list-row').getByLabel('Email me too');
    await tick.uncheck();
    await expect.poll(async () => (await stored())[0].email, { timeout: 15_000 }).toBe(false);
    await page.reload();
    // The bell is wired only once the page has finished starting; the member's name is filled in that same step (see signIn()).
    await expect(page.locator('#user-name')).not.toBeEmpty({ timeout: 20_000 });
    await openAlerts(page);
    await expect(tick).not.toBeChecked({ timeout: 15_000 });
    await tick.check();
    await expect.poll(async () => (await stored())[0].email, { timeout: 15_000 }).toBe(true);
  });

  test('Item175 the link in the email switches that alert off without signing in', async ({ page }) => {
    const [row] = await stored();
    await page.goto(`/index.html?stop-alert=${row.stop_token}`);
    await expect(page.locator('#notice')).toHaveText('Emails for this alert have been stopped. Notices will continue to appear on MyPlatform.', { timeout: 15_000 });
    expect((await stored())[0].email).toBe(false);
    expect(await stored(), 'the alert itself is kept').toHaveLength(1);
  });

  test('Item131 Add alert on the Trade Board keeps the side and the incoterm, and one that differs only by incoterm is its own alert', async ({ page }) => {
    await signIn(page, watcher, 'app.html');
    await openScreen(page, 'browse');
    await showTradeSide(page, 'buy');
    await page.selectOption('#browse-filter-commodity', { label: COMMODITY });
    await page.selectOption('#browse-filter-incoterm', 'FOB');
    await page.click('#browse-save-search-btn');
    await expect(page.locator('.toast-success').last()).toHaveText(ADDED, { timeout: 15_000 });
    await page.click('#browse-save-search-btn');
    await expect(page.locator('.toast-error').last(), 'the same alert twice').toHaveText('This alert already exists.', { timeout: 15_000 });
    await page.selectOption('#browse-filter-incoterm', 'CIF');
    await page.click('#browse-save-search-btn');
    const mine = async () => (await stored()).filter((r) => r.commodity === COMMODITY);
    await expect.poll(async () => (await mine()).length, { timeout: 15_000 }).toBe(2);
    expect((await mine()).map((r) => r.listing_type)).toEqual(['buy', 'buy']);
    expect((await mine()).map((r) => r.incoterm).sort()).toEqual(['CIF', 'FOB']);
    await openAlerts(page);
    await expect(page.locator('#alerts-list .list-row', { hasText: `${COMMODITY} · New Buy Requests · FOB` })).toHaveCount(1, { timeout: 15_000 });
  });

  test('the labels follow the interface language', async ({ page }) => {
    await signIn(page, watcher, 'app.html');
    await openAlerts(page);
    await page.locator('.lang-btn', { hasText: 'ES' }).click();
    await expect(page.locator('#alerts-list .list-row', { hasText: 'FOB' })).toContainText('Nuevas solicitudes de compra', { timeout: 15_000 });
    await expect(page.locator('#screen-notifications h2').first()).toHaveText('Mis alertas');
    await page.locator('.lang-btn', { hasText: 'EN' }).click();
    await expect(page.locator('#alerts-list .list-row', { hasText: 'FOB' })).toContainText('New Buy Requests', { timeout: 15_000 });
    // The choices are saved one after the other. Leaving before the second is stored would open the next test in Spanish.
    await expect.poll(async () => (await query('select language from public.profiles where id = $1', [watcher.profileId])).rows[0].language, { timeout: 15_000 }).toBe('en');
  });

  test('an alert can be removed', async ({ page }) => {
    await signIn(page, watcher, 'app.html');
    await openAlerts(page);
    await page.locator('#alerts-list .list-row', { hasText: 'FOB' }).getByRole('button', { name: 'Remove' }).click();
    await expect.poll(async () => (await stored()).length, { timeout: 15_000 }).toBe(2);
    await expect(page.locator('#alerts-list .list-row')).toHaveCount(2);
  });

  test('Item24 one member never sees another member\'s alerts', async ({ page }) => {
    await signIn(page, other, 'app.html');
    await openAlerts(page);
    // Asked of the database directly, as a tampered page would: row-level security is what makes this true, not the page's query.
    const visible = await page.evaluate(async () => ((await myplatform.from('saved_searches').select('*')).data || []).length);
    expect(visible).toBe(0);
    await expect(page.locator('#alerts-list .list-row')).toHaveCount(0);
  });
});
