// Tests for the DEMO build. No .env, no live database, no network to Supabase.
//
//   npm run test:demo
//
// The demo is for members only (owner's correction, 3 Nov): there is no
// Operator entry and no Operator console in it. Since 23 Nov 2026 it has ONE example member and
// ONE entry button, "Enter the demo", and no trailer in the entry panel
// (docs/AGREED-2026-11-23-demo-one-member.md).
//
// What these prove:
//   1. Every demo page carries the "example data, nothing is saved" ribbon.
//   2. Every request the demo makes goes to its own host or to Google Fonts,
//      which the live site also uses. Anything else fails the test.
//   3. The demo files contain no real Supabase address or key.
//   4. Every member tab renders without an uncaught script error and without
//      an error message on screen.
//   5. A member cannot see another member's listings or messages.
//   6. The Operator console is absent: no files, no page, no sign-in entry,
//      and the Operator's e-mail address does not sign in on the form.

'use strict';

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

const RIBBON = 'DEMO — example data, nothing is saved';
const DIST = path.resolve(__dirname, '..', '..', 'dist-demo');
const REAL_CONFIG = path.resolve(__dirname, '..', '..', 'js', 'supabase-config.js');
const OPERATOR_EMAIL = 'operator@example.com';

// The only hosts the demo may contact: its own, and Google Fonts (the live site
// loads the same fonts). Matched against the host part of each request.
const ALLOWED_EXTRA_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

// Text the app shows when a database call fails. Seeing any of it on screen
// means a tab is broken, even though no script threw.
const ERROR_TEXT = [
  'Could not find the function',
  'does not exist',
  'permission denied',
  'JSON object requested',
  'Your account is not active',
  'violates',
  'Failed to fetch',
];

function listFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? listFiles(p) : [p];
  });
}

// Attach to a page: remember every request host and every uncaught error.
function watch(page) {
  const hosts = new Set();
  const errors = [];
  page.on('request', (r) => {
    try { hosts.add(new URL(r.url()).host); } catch (e) { /* data: and similar */ }
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return { hosts, errors };
}

// Every request host must be the demo's own host or an allowed font host.
function unexpectedHosts(hosts, baseURL) {
  const own = new URL(baseURL).host;
  return [...hosts].filter((h) => h !== own && !ALLOWED_EXTRA_HOSTS.includes(h));
}

async function errorTextOn(page) {
  const text = await page.locator('body').innerText();
  return ERROR_TEXT.filter((t) => text.includes(t));
}

const ENTER = 'Enter the demo';
/** The one entry button of the member demo. */
async function enter(page) {
  await page.goto('/index.html');
  await page.getByRole('button', { name: ENTER, exact: true }).click();
  await page.waitForURL('**/app.html');
  await page.waitForTimeout(800);
}

async function clickNav(page, label) {
  await page.locator('nav').getByText(label, { exact: true }).first().click();
  // Wait for the tab's own content to settle, rather than a fixed pause.
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(500);
}

async function navLabels(page) {
  // A number beside a label (the red count on Mailbox) is not part of the label.
  return page.$$eval('nav a, nav button', (els) =>
    [...new Set(els.map((e) => [...e.childNodes]
      .filter((n) => !(n.nodeType === 1 && n.classList.contains('count-badge')))
      .map((n) => n.textContent).join('').trim()).filter(Boolean))]);
}

test.describe('demo build', () => {
  test('the demo files hold no real Supabase address or key', () => {
    expect(fs.existsSync(DIST), 'dist-demo/ must exist (npm run build:demo)').toBe(true);
    const real = fs.readFileSync(REAL_CONFIG, 'utf8');
    const url = (real.match(/https:\/\/[a-z0-9-]+\.supabase\.co/) || [])[0];
    const key = (real.match(/sb_publishable_[A-Za-z0-9_-]+/) || [])[0];
    expect(url && key, 'the real URL and key must be readable to be checked').toBeTruthy();

    // Every file, whatever its extension: a key hidden in a video or a map
    // file would still be a key shipped to the public.
    const offenders = [];
    for (const file of listFiles(DIST)) {
      const text = fs.readFileSync(file).toString('latin1');
      for (const bad of ['supabase.co', 'sb_publishable_', 'sb_secret_', url, key]) {
        if (text.includes(bad)) offenders.push(`${path.relative(DIST, file)} contains "${bad}"`);
      }
    }
    expect(offenders).toEqual([]);
  });

  test('the demo has no Operator console in its files', () => {
    expect(fs.existsSync(DIST), 'dist-demo/ must exist (npm run build:demo)').toBe(true);
    expect(fs.existsSync(path.join(DIST, 'operator.html')), 'operator.html must not be in the demo').toBe(false);
    expect(fs.existsSync(path.join(DIST, 'js', 'operator.js')), 'js/operator.js must not be in the demo').toBe(false);
  });

  test('every member page shows the example-data ribbon, signed in or not', async ({ page }) => {
    for (const p of ['index.html']) {
      await page.goto('/' + p);
      await expect(page.locator('#demo-ribbon'), p).toHaveText(RIBBON);
      await expect(page.locator('#demo-ribbon'), p).toBeVisible();
    }
    // The signed-in member page needs a signed-in tab.
    await enter(page);
    await expect(page.locator('#demo-ribbon')).toHaveText(RIBBON);
  });

  test('the start page says "messages stay in this demo only" (owner, option B: the two demos stay separate)', async ({ page }) => {
    await page.goto('/index.html');
    await expect(page.locator('#demo-note')).toHaveText('messages stay in this demo only');
    await expect(page.locator('#demo-enter #demo-note'), 'the note is in the entry panel').toHaveCount(1);
  });

  test('the demo opens straight on Home: no welcome page (owner, 4 Dec 2026)', async ({ page }) => {
    await page.goto('/index.html');
    await page.getByRole('button', { name: ENTER, exact: true }).click();
    await page.waitForURL('**/app.html');
    await expect(page.locator('#welcome-gate')).toBeHidden();
    await expect(page.locator('#welcome-continue')).toBeHidden();
    await expect(page.locator('nav').getByText('Mailbox', { exact: true }).first()).toBeVisible();
    await page.reload();
    await expect(page.locator('#welcome-gate')).toBeHidden();
  });

  test('the sign-in page offers ONE entry button, "Enter the demo", no second member and no Operator entry', async ({ page }) => {
    await page.goto('/index.html');
    await expect(page.getByRole('button', { name: ENTER, exact: true })).toHaveCount(1);
    await expect(page.locator('#demo-enter button'), 'one button in the entry panel').toHaveCount(1);
    await expect(page.getByRole('button', { name: /Member A|Member B|Enter as/ }), 'no member letters, no old wording').toHaveCount(0);
    await expect(page.getByRole('button', { name: /Operator/ }), 'no Operator button').toHaveCount(0);
    await expect(page.locator('#lang-toggle .lang-btn'), 'the EN / ES switch stays').toHaveCount(2);
    await expect(page.locator('#demo-ribbon')).toHaveText(RIBBON);
  });

  test('the line "Access is by invitation only." is gone from the demo\'s first page, in both languages', async ({ page }) => {
    await page.goto('/index.html');
    await expect(page.locator('body')).not.toContainText('Access is by invitation only');
    await page.getByRole('button', { name: 'ES', exact: true }).click();
    await page.waitForTimeout(500);
    await expect(page.locator('body')).not.toContainText('Solo se accede por invitación');
    await expect(page.locator('[data-i18n="login.noAccount"]')).toHaveCount(0);
    await expect(page.locator('body'), 'the real page is untouched: its own file still has the line').toBeVisible();
    expect(fs.readFileSync(path.resolve(__dirname, '..', '..', 'index.html'), 'utf8')).toContain('data-i18n="login.noAccount"');
  });

  test('the entry panel has no trailer: no video in it, nothing above the button, no trailer file asked for', async ({ page }) => {
    const requested = [];
    page.on('request', (r) => { if (/trailer-/.test(r.url())) requested.push(r.url()); });
    await page.goto('/index.html');
    await expect(page.locator('#demo-enter video'), 'no trailer in the entry panel').toHaveCount(0);
    const first = await page.locator('#demo-enter').evaluate((el) => el.firstElementChild && el.firstElementChild.tagName);
    expect(first, 'the button is the first thing in the panel').toBe('BUTTON');
    await page.getByRole('button', { name: 'ES', exact: true }).click();
    await page.waitForTimeout(500);
    await expect(page.locator('#demo-enter video')).toHaveCount(0);
    expect(requested, 'no trailer file was requested, in either language').toEqual([]);
  });

  // A stand-in for the films host: a small test picture in the same shape (a list, two qualities, pieces). The real film is
  // not in the repository.
  const FILMS_HOST = 'https://myplatform-films.pages.dev/';
  async function standInFilms(page, { broken = () => false } = {}) {
    const asked = [];
    const root = path.join(__dirname, 'fixtures', 'film');
    await page.route(`${FILMS_HOST}**`, (r) => {
      const name = r.request().url().slice(FILMS_HOST.length);
      asked.push(name);
      if (broken(name)) return r.abort();
      const file = path.join(root, name.replace(/^(en|es)\//, '').replace(/^phone\.m3u8$/, 'film.m3u8'));
      return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: name.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp4', body: fs.readFileSync(file) });
    });
    return asked;
  }
  const playing = (video) => expect.poll(() => video.evaluate((v) => !v.paused && v.currentTime), { message: 'the film is running' }).toBeGreaterThan(0.3);

  test('the start page shows the film under the button: English on the English page, Spanish on the Spanish page, on press only (owner, 27 Dec 2026)', async ({ page }) => {
    const asked = await standInFilms(page);
    const player = [];
    page.on('request', (r) => { if (/hls\.min\.js/.test(r.url())) player.push(r.url()); });
    await page.goto('/index.html');
    const video = page.locator('#demo-film video');
    const play = page.locator('#film-play');
    await expect(page.locator('video'), 'one film on the page').toHaveCount(1);
    await expect(video).toHaveAttribute('poster', /\/js\/film\/film-en-poster\.jpg$/);
    await expect(play).toHaveAccessibleName('Play the film');
    expect(await video.evaluate((v) => ({ auto: v.autoplay, preload: v.preload, inline: v.playsInline }))).toEqual({ auto: false, preload: 'none', inline: true });
    const button = await page.getByRole('button', { name: ENTER, exact: true }).boundingBox();
    const film = await video.boundingBox();
    expect(film.y, 'the button stays above the film').toBeGreaterThan(button.y + button.height);
    expect([...asked, ...player], 'neither film nor player is fetched before the press').toEqual([]);

    await play.click();
    await playing(video);
    expect(asked[0], 'the English film').toBe('en/film.m3u8');
    expect(asked.filter((n) => n.startsWith('es/')), 'nothing Spanish').toEqual([]);
    await expect(play, 'the play button is out of the way').toBeHidden();
    expect(await video.evaluate((v) => v.controls), 'pause, sound and full screen are there').toBe(true);

    // Switching language stops the film and goes back to the still picture, now in Spanish.
    await page.getByRole('button', { name: 'ES', exact: true }).click();
    await expect(video).toHaveAttribute('poster', /\/js\/film\/film-es-poster\.jpg$/);
    await expect(play).toBeVisible();
    expect(await video.evaluate((v) => v.paused), 'the English film has stopped').toBe(true);
    asked.length = 0;
    await play.click();
    await playing(video);
    expect(asked[0], 'the Spanish film').toBe('es/film.m3u8');
    expect(asked.filter((n) => n.startsWith('en/')), 'nothing English').toEqual([]);
  });

  test('the film can be moved forward and plays to its end', async ({ page }) => {
    await standInFilms(page);
    await page.goto('/index.html');
    const video = page.locator('#demo-film video');
    await page.locator('#film-play').click();
    await playing(video);
    await video.evaluate((v) => { v.currentTime = 6.5; });
    await expect.poll(() => video.evaluate((v) => v.ended)).toBe(true);
  });

  test('when the film cannot be fetched the play button comes back, and pressing it again works', async ({ page }) => {
    let down = true;
    await standInFilms(page, { broken: () => down });
    await page.goto('/index.html');
    const play = page.locator('#film-play');
    await play.click();
    await expect(play).toBeHidden();
    await expect(play, 'the play button is back').toBeVisible({ timeout: 30_000 });
    down = false;
    await play.click();
    await playing(page.locator('#demo-film video'));
  });

  test('a phone gets the lighter list, and the page does not become wider than the screen', async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const asked = await standInFilms(page);
    await page.goto('/index.html');
    expect(await page.evaluate(() => document.documentElement.scrollWidth), 'no sideways scrolling').toBeLessThanOrEqual(390);
    await page.locator('#film-play').click();
    await playing(page.locator('#demo-film video'));
    expect(asked[0]).toBe('en/phone.m3u8');
    await ctx.close();
  });

  test('the Operator console is absent: its page is missing and there is no form to sign it in', async ({ page, baseURL }) => {
    // The page itself: a direct visit must not show the console.
    const response = await page.goto('/operator.html');
    expect(response.status(), 'a direct visit to /operator.html').toBe(404);

    // There is no sign-in form to type the Operator's address into: the start page has none (owner, 29 Nov 2026).
    await page.goto('/index.html');
    await expect(page.locator('#email'), 'no email box on the start page').toHaveCount(0);
    expect(page.url(), 'the start page stays the start page').toMatch(/index\.html$/);
  });

  test('the start page has no login: no email box, no password box, no sign-in form, no forgotten-password link, only the one enter button', async ({ page }) => {
    await page.goto('/index.html');
    await expect(page.locator('input[type="password"]'), 'no password box').toHaveCount(0);
    await expect(page.locator('input[type="email"]'), 'no email box').toHaveCount(0);
    await expect(page.locator('input:not([type="hidden"])'), 'no input of any kind on the start page').toHaveCount(0);
    await expect(page.locator('form'), 'no form at all on the start page').toHaveCount(0);
    await expect(page.locator('#forgot-link, #forgot-panel, #forgot-form'), 'no forgotten-password link or panel').toHaveCount(0);
    await expect(page.getByText(/forgotten/i), 'no forgotten-password words').toHaveCount(0);
    await expect(page.locator('#login-form, #login-btn'), 'no login form or Sign In button').toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Sign In$/ }), 'no Sign In button').toHaveCount(0);
    await expect(page.locator('#walkthrough-video'), 'the live sign-in page\'s walkthrough film is not here').toHaveCount(0);
    const buttons = await page.locator('main button:not(#film-play)').allInnerTexts();
    expect(buttons.filter((b) => !/^(EN|ES)$/.test(b.trim())), 'the only button besides the language switch and the film is the enter button')
      .toEqual(['Enter the demo']);
  });

  test('the login, sign-up and password pages are not in the demo: no file, and opened by hand they send you to the start page', async ({ page, request, baseURL }) => {
    for (const p of ['terms', 'register', 'reset', 'confirm-email']) {
      expect(fs.existsSync(path.join(DIST, `${p}.html`)), `${p}.html must not be in dist-demo`).toBe(false);
      for (const src of [`/${p}.html`, `/${p}`, `/${p}.html?token=abc`]) {
        const r = await request.get(new URL(src, baseURL).href, { maxRedirects: 0 });
        expect(r.status(), `${src} is a redirect, not a 404 or a page`).toBe(302);
        expect(r.headers().location, `${src} goes to the start page`).toBe('/index.html');
      }
      // In a browser: the visitor ends on the start page and sees the enter button.
      await page.goto(`/${p}.html`);
      await expect(page, `${p}.html lands on the start page`).toHaveURL(/\/index\.html$/);
      await expect(page.getByRole('button', { name: 'Enter the demo', exact: true })).toBeVisible();
    }
    // No page of the demo points at one of them: the start page, and the signed-in app with its footer and Terms gate.
    await enter(page);
    await page.waitForURL('**/app.html');
    for (const html of [fs.readFileSync(path.join(DIST, 'index.html'), 'utf8'), fs.readFileSync(path.join(DIST, 'app.html'), 'utf8')]) {
      expect(html).not.toMatch(/(?:href|src|action)="[^"]*(?:terms|register|reset|confirm-email)\.html/);
    }
    await expect(page.locator('a[href*="terms.html"], a[href*="register.html"], a[href*="reset.html"]'), 'no link to a removed page on the live page').toHaveCount(0);
  });

  test('the whole walk through the demo contacts no host but its own and the fonts', async ({ page, baseURL }) => {
    const w = watch(page);

    // The one member: every tab, then sign out.
    await enter(page);
    for (const label of await navLabels(page)) {
      if (label === 'Sign out') continue;
      await clickNav(page, label);
    }
    // The Trade Board shows the other side's offers and requests: the requests are one choice of its All · Sell · Buy filter.
    await clickNav(page, 'Trade Board');
    await page.selectOption('#browse-filter-side', 'buy');
    await expect(page.getByText('BUY-26-001').first(), 'the Trade Board shows the other side\'s copper request').toBeVisible();
    await page.getByText('Sign out', { exact: true }).first().click();
    await page.waitForURL('**/index.html');

    expect(unexpectedHosts(w.hosts, baseURL), 'hosts the demo contacted').toEqual([]);
  });

  test('click-through: a member sends a message, the message is in the sender\'s mailbox, no console errors', async ({ page, baseURL }) => {
    const w = watch(page);
    const consoleErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });

    // Member A cannot contact its own copper sell offer, so it contacts the
    // copper request posted by Member B (BUY-26-001).
    const body = 'Demo click-through: is the copper cathode request still open for CIF Rotterdam?';
    await enter(page);
    await clickNav(page, 'Trade Board');
    await page.selectOption('#browse-filter-side', 'buy');
    const copper = page.locator('#browse-list .trade-row', { hasText: 'BUY-26-001' });
    await expect(copper, 'the copper request is on the Trade Board').toBeVisible();
    await copper.click();
    await page.locator('#listing-detail').getByRole('button', { name: 'Contact buyer', exact: true }).click();
    await page.locator('#contact-body').fill(body);
    await page.locator('#contact-send-btn').click();
    await expect(page.locator('#contact-body'), 'the contact dialog closes after sending').toBeHidden();
    await clickNav(page, 'Mailbox');
    await expect(page.getByText(body), 'the message is in the sender\'s mailbox').toBeVisible();

    for (const label of await navLabels(page)) {
      if (label === 'Sign out') continue;
      await clickNav(page, label);
      expect(await errorTextOn(page), `error text on the ${label} tab`).toEqual([]);
    }

    expect(consoleErrors, 'console errors').toEqual([]);
    expect(w.errors, 'uncaught script errors').toEqual([]);
    expect(unexpectedHosts(w.hosts, baseURL), 'hosts the demo contacted').toEqual([]);
  });

  test('every member tab renders without a script error or an error message', async ({ page }) => {
    const w = watch(page);
    const failures = [];

    await enter(page);
    for (const label of await navLabels(page)) {
      if (label === 'Sign out') continue;
      const before = w.errors.length;
      await clickNav(page, label);
      if (w.errors.length > before) failures.push(`${label}: ${w.errors.slice(before).join(' | ')}`);
      const shown = await errorTextOn(page);
      if (shown.length) failures.push(`${label}: shows "${shown.join('", "')}"`);
    }
    await page.getByText('Sign out', { exact: true }).first().click();
    await page.waitForURL('**/index.html');

    expect(failures).toEqual([]);
  });

  test('the member menu, the bell and the member\'s name work in the demo', async ({ page }) => {
    await enter(page);
    expect(await navLabels(page)).toEqual(['Home', 'Trade Board', 'My Listings', 'Post a Listing', 'Mailbox', 'Help']);
    await expect(page.locator('nav.tabs button[data-screen="notifications"], nav.tabs button[data-screen="profile"]')).toHaveCount(0);
    await expect(page.locator('#notif-count'), 'two unread notifications of the four kinds').toHaveText('2');
    await page.click('#bell');
    await expect(page.locator('#screen-notifications')).toBeVisible();
    await expect(page.locator('#notifications-list .list-row')).toHaveCount(4);
    await expect(page.locator('#notifications-list')).not.toContainText('forwarded');
    await page.click('#user-name');
    await expect(page.locator('#screen-profile')).toBeVisible();
  });

  test('Home is the landing page: banner, five icon buttons, Your Activity, and no tagline in the demo', async ({ page }) => {
    await enter(page);
    await expect(page.locator('#screen-home')).toBeVisible();
    await expect(page.locator('.home-banner h2')).toHaveText('Your desk');
    await expect(page.locator('.home-tagline'), 'the tagline is for the live site only').toHaveCount(0);
    await expect(page.getByText('Where opportunity meets discretion')).toHaveCount(0);
    await expect(page.locator('.home-button')).toHaveCount(5);
    await expect(page.locator('.home-button', { hasText: 'Notifications' })).toHaveCount(0);
    await expect(page.locator('#screen-home h3')).toHaveText('Your Activity');
    await expect(page.locator('#home-active-listings')).not.toHaveText('\u00a0');
    await page.locator('.home-button', { hasText: 'Trade Board' }).click();
    await expect(page.locator('#screen-browse')).toBeVisible();
  });

  test('a member sees only their own listings and mailbox', async ({ page }) => {
    // The one member posted SELL-26-001 (copper offer) and the zinc concentrate sell offer; the other member's copper
    // request (BUY-26-001) is theirs to browse, not to see among their own.
    await enter(page);
    await clickNav(page, 'My Listings');
    // Match the reference cells of the table, not any text: the Help copy on this page gives SELL-26-001 as an example.
    const refs = page.locator('#my-listings-list td[data-label="Ref. No."]');
    await expect(refs.filter({ hasText: /^SELL-26-001$/ })).toHaveCount(1);
    await expect(refs.filter({ hasText: /^BUY-26-001$/ }), 'the member must not see the other member\'s copper request among their own').toHaveCount(0);
    await clickNav(page, 'Mailbox');
    await expect(page.getByText('Can you confirm the zinc content for the zinc concentrate'),
      'the member must not see the other member\'s private message').toHaveCount(0);
  });

  test('the posting form offers the role choices for a Sell offer and for a Buy request', async ({ page }) => {
    await enter(page);
    await clickNav(page, 'Post a Listing');
    await page.check('input[name="type"][value="sell"]');
    const roles = await page.locator('#poster_role option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
    expect(roles.sort(), 'principal, mandated and broker are all offered').toEqual(['broker', 'mandated', 'principal']);
    await page.selectOption('#poster_role', 'principal');
    await expect(page.locator('#kind-row'), 'a principal on a Sell offer says producer or trader').toBeVisible();
    const kinds = await page.locator('#principal_kind option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
    expect(kinds.sort()).toEqual(['producer', 'trader']);
    await page.selectOption('#poster_role', 'mandated');
    await expect(page.locator('#mandate-row')).toBeVisible();
    await page.selectOption('#poster_role', 'broker');
    await expect(page.locator('#broker-row')).toBeVisible();
    await page.check('input[name="type"][value="buy"]');
    await page.selectOption('#poster_role', 'principal');
    await expect(page.locator('#kind-row'), 'a Buy request is not asked producer or trader').toBeHidden();
  });

  /** Every row of the side shown, opened one after another: the text of each listing's own window. */
  async function windowTexts(page) {
    const rows = page.locator('#browse-list .trade-row');
    const n = await rows.count();
    const texts = [];
    for (let i = 0; i < n; i++) {
      await rows.nth(i).click();
      const win = page.locator('#listing-detail');
      await expect(win).toBeVisible();
      // The Contact button is hidden on the member's own listings and shown a moment after the window opens on the others (Item 135),
      // so what it SAYS is read from the button itself, not from what is visible at this instant.
      texts.push((await win.innerText()) + '\n' + (await win.locator('[data-contact]').textContent()));
      await page.click('#listing-detail [data-close-listing]');
      await expect(page.locator('#listing-modal')).toBeHidden();
    }
    return texts;
  }

  test('The Trade Board in the demo reads as the real site does: documents status once, no Translate button, no closed listing, role first, the new document list', async ({ page }) => {
    // docs/AGREED-2026-11-30-listing-documents-lines.md items 1, 2, 3, 5, 6, 7, 8, 14, 34, 35, 39: the demo runs the same app code.
    await enter(page);
    await clickNav(page, 'Trade Board');
    await expect(page.locator('#browse-list .trade-row').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByLabel('All · Sell · Buy', { exact: true }), 'one list with both sides, filter on All').toHaveValue('all');
    await expect(page.locator('#browse-filter-region'), 'no origin or destination filter').toHaveCount(0);
    await expect(page.locator('#browse-filter-incoterm')).toHaveCount(1);
    await expect(page.locator('#browse-filter-status option[value="closed"]')).toHaveCount(0);
    const sellTable = await page.locator('#browse-list').innerText();
    expect(sellTable, 'the table has no Origin or Destination column').not.toMatch(/Origin|Destination/);
    const sellWindows = await windowTexts(page);
    const sellAll = sellWindows.join('\n');
    expect(sellAll, 'the fixed Document exchange line is gone').not.toContain('Document exchange');
    expect(sellAll, 'the old sentences are gone').not.toMatch(/No documents indicated|Documents indicated/);
    expect(sellAll, 'a listing with no claim says so').toContain('No supporting documentation stated');
    await expect(page.locator('#browse-list .trade-row', { hasText: 'Thermal Coal' }), 'the closed listing is not on the Trade Board').toHaveCount(0);
    for (const text of sellWindows.filter((x) => x.includes('Supporting documentation'))) {
      expect(text, 'a listing with a claim does not also say there is none').not.toContain('No supporting documentation stated');
    }
    // A Buy request shows no documents line at all (item 15): every request in the demo, whatever its answers.
    await page.selectOption('#browse-filter-side', 'buy');
    expect(await page.locator('#browse-list .trade-row').count(), 'the demo has Buy requests to check').toBeGreaterThan(0);
    for (const text of await windowTexts(page)) {
      expect(text).not.toContain('No supporting documentation stated');
      expect(text).not.toContain('Supporting documentation');
      expect(text, 'a request is contacted as the buyer').toContain('Contact buyer');
    }
    // A window of the Offers side has no Translate button (the translation is automatic), and Contact is on its own line.
    await page.selectOption('#browse-filter-side', 'sell');
    const rows = page.locator('#browse-list .trade-row');
    await rows.first().click();
    const win = page.locator('#listing-detail');
    await expect(win.locator('[data-translate-btn]'), 'no Translate button').toHaveCount(0);
    await expect(win.locator('[data-contact]')).toHaveText('Contact seller');
    await page.click('#listing-detail [data-close-listing]');
    await clickNav(page, 'Post a Listing');
    const y = (sel) => page.evaluate((q) => document.querySelector(q).getBoundingClientRect().top, sel);
    expect(await y('#poster_role')).toBeGreaterThan(await y('input[name="type"]'));
    expect(await y('#poster_role')).toBeLessThan(await y('#commodity-select'));
    await page.check('input[name="type"][value="sell"]');
    await expect(page.locator('#poster_role option[value="principal"]')).toHaveText('Principal - I produce the goods or hold legal title to them');
    await expect(page.locator('#listing-form legend[data-i18n="form.documentsYouHave"]')).toHaveText('Documentation Available');
    await expect(page.locator('#doc-checklist input[type="checkbox"]')).toHaveCount(14);
  });

  test('a Sell offer\'s window names the documents the seller ticked, in one line; a Buy request has no such line (demo twin of checklist Items 146 and 147)', async ({ page }) => {
    // docs/AGREED-2026-12-11-documents-in-window.md. The existing yes/no statement line stays (the test above reads it).
    await enter(page);
    await clickNav(page, 'Trade Board');
    await expect(page.locator('#browse-list .trade-row').first()).toBeVisible({ timeout: 10_000 });
    const lines = async () => {
      const rows = page.locator('#browse-list .trade-row');
      const n = await rows.count();
      const out = [];
      for (let i = 0; i < n; i++) {
        await rows.nth(i).click();
        const win = page.locator('#listing-detail');
        await expect(win).toBeVisible();
        out.push({ line: await win.locator('[data-documents-line]').allInnerTexts(), statement: await win.locator('[data-statements]').count() });
        await page.click('#listing-detail [data-close-listing]');
        await expect(page.locator('#listing-modal')).toBeHidden();
      }
      return out;
    };
    await page.selectOption('#browse-filter-side', 'sell');
    const sell = await lines();
    const named = sell.filter((x) => x.line.length > 0);
    expect(named.length, 'at least one demo offer has ticked documents').toBeGreaterThan(0);
    for (const x of sell) {
      expect(x.line.length, 'one line at most').toBeLessThanOrEqual(1);
      expect(x.statement, 'the yes/no statement line stays').toBe(1);
    }
    for (const x of named) expect(x.line[0]).toMatch(/^Documents: [A-Z].*/);
    await page.selectOption('#browse-filter-side', 'buy');
    for (const x of await lines()) expect(x.line, 'a Buy request has no documents line').toHaveLength(0);
  });

  test('the Trade Board marks Sell offers with stated documents under the commodity, never a Buy request, and the filter only narrows (demo twin of checklist Items 148 to 151)', async ({ page }) => {
    // docs/AGREED-2026-12-12-documents-on-board.md
    await enter(page);
    await clickNav(page, 'Trade Board');
    await expect(page.locator('#browse-list .trade-row').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#browse-filter-documents')).toHaveValue('all');
    const rows = page.locator('#browse-list .trade-row');
    const BANNED = /verif|check|trust|comprob|confia|fiabl/i;
    const read = async () => rows.evaluateAll((trs) => trs.map((tr) => ({
      ref: tr.dataset.ref,
      side: tr.querySelector('.trade-tag-sell') ? 'sell' : 'buy',
      mark: Array.from(tr.querySelectorAll('[data-board-documents]')).map((m) => m.textContent.trim()),
    })));
    const all = await read();
    const marked = all.filter((r) => r.mark.length);
    expect(marked.length, 'at least one demo offer shows the mark').toBeGreaterThan(0);
    expect(all.some((r) => r.side === 'sell' && !r.mark.length), 'a Sell offer with nothing ticked has none').toBe(true);
    for (const r of all.filter((x) => x.side === 'buy')) expect(r.mark, `Buy request ${r.ref} has no mark`).toHaveLength(0);
    for (const r of marked) {
      expect(r.side).toBe('sell');
      expect(r.mark).toHaveLength(1);
      expect(r.mark[0]).toMatch(/^\u{1F4C4} Documents stated by seller · \d{1,2} [A-Z][a-z]{2,4}$/u);
      expect(r.mark[0]).not.toMatch(BANNED);
    }
    const options = await page.locator('#browse-filter-documents option').allInnerTexts();
    expect(options).toEqual(['All offers', 'Only offers with documents stated']);
    await page.selectOption('#browse-filter-documents', 'with');
    await expect(async () => {
      const narrowed = await read();
      expect(narrowed.map((r) => r.ref)).toEqual(marked.map((r) => r.ref));
    }).toPass({ timeout: 10_000 });
    await page.selectOption('#browse-filter-documents', 'all');
    await expect(async () => { expect((await read()).map((r) => r.ref)).toEqual(all.map((r) => r.ref)); }).toPass({ timeout: 10_000 });
  });

  test('on a phone a Trade Board row keeps its words whole: the label and the commodity on one line, the documents line under them (demo twin of checklist Item 148)', async ({ page }) => {
    // docs/AGREED-2026-12-12-documents-on-board.md, point 8
    await page.setViewportSize({ width: 390, height: 844 });
    await enter(page);
    await clickNav(page, 'Trade Board');
    await expect(page.locator('#browse-list [data-board-documents]').first()).toBeVisible({ timeout: 10_000 });
    const rows = await page.locator('#browse-list .trade-row').evaluateAll((trs) => trs.map((tr) => {
      const name = tr.querySelector('[data-commodity-name]');
      const cell = name.closest('td');
      const mark = cell.querySelector('[data-board-documents]');
      const label = document.createElement('span');   // the label is drawn by CSS; its natural width is measured with a copy
      const drawn = getComputedStyle(cell, '::before');
      label.style.cssText = `position:absolute;white-space:nowrap;font:${drawn.font}`;
      label.textContent = cell.dataset.label;
      document.body.append(label);
      const labelWidth = label.getBoundingClientRect().width;
      label.remove();
      const n = name.getBoundingClientRect();
      const m = mark && mark.getBoundingClientRect();
      return { text: name.textContent, lines: name.getClientRects().length > 1 ? 2 : Math.round(n.height / parseFloat(getComputedStyle(name).lineHeight)),
        labelWidth, labelDrawn: parseFloat(drawn.width), nameBottom: n.bottom, markTop: m && m.top, markLines: m && Math.round(m.height / parseFloat(getComputedStyle(mark).lineHeight)) };
    }));
    expect(rows.some((r) => r.markTop), 'at least one row has the documents line').toBe(true);
    for (const r of rows) {
      expect(r.labelDrawn, `the label beside ${r.text} is not squeezed`).toBeGreaterThanOrEqual(r.labelWidth - 1);
      expect(r.lines, `${r.text} stays on one line`).toBe(1);
      if (r.markTop) {
        expect(r.markTop, `the documents line is under ${r.text}`).toBeGreaterThanOrEqual(r.nameBottom - 1);
        expect(r.markLines, 'the documents line stays on one line').toBe(1);
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth), 'no sideways scrolling').toBeLessThanOrEqual(390);
  });

  test('the demo prices, commodities and units follow the real site: reference prices worded as fixed, four metals added, no food, no Bushels', async ({ page }) => {
    // docs/AGREED-2026-11-30-listing-documents-lines.md items 9 to 13.
    await enter(page);
    await clickNav(page, 'Trade Board');
    await expect(page.locator('#browse-list .trade-row').first()).toBeVisible({ timeout: 10_000 });
    // Both sides: the offers (copper, diesel) and the requests (gold). The table's Price column holds the words without the label.
    let all = await page.locator('#browse-list').innerText();
    await page.selectOption('#browse-filter-side', 'buy');
    await expect(page.locator('#browse-filter-side')).toHaveValue('buy');
    all += '\n' + await page.locator('#browse-list').innerText();
    await page.selectOption('#browse-filter-side', 'sell');
    expect(all).toContain('LME + 120 USD per metric ton');
    expect(all).toContain('Platts + 15 USD per metric ton');
    expect(all).toContain('LBMA (gold) - 1%');
    expect(all, 'no unit word of the old plural form in a price').not.toMatch(/per Metric tons/);
    for (const food of ['Wheat', 'Sugar', 'Soybeans']) {
      expect(all, `${food} is not in the demo's listings`).not.toContain(food);
    }
    await clickNav(page, 'Post a Listing');
    await page.check('input[name="type"][value="sell"]');
    const commodities = await page.locator('#commodity-select option').evaluateAll((os) => os.map((o) => o.value));
    for (const name of ['Gold — Bullion', 'Gold — Doré', 'Silver — Bullion', 'Platinum', 'Palladium']) expect(commodities, name).toContain(name);
    for (const food of ['Wheat', 'Sugar', 'Soybeans']) expect(commodities, `${food} is not offered`).not.toContain(food);
    for (const id of ['unit', 'price_unit']) {
      expect(await page.locator(`#${id} option`).evaluateAll((os) => os.map((o) => o.value)), `#${id}`).not.toContain('Bushels');
    }
    await page.check('input[name="price_type"][value="reference"]');
    await expect(page.locator('#price_reference')).toHaveValue('');
    expect(await page.locator('#price_reference option').evaluateAll((os) => os.map((o) => o.value)))
      .toEqual(['', 'LME', 'LBMA (gold)', 'Brent', 'WTI', 'Shanghai exchange (SHFE)', 'Platts', '__other__']);
    // A reference-priced listing can be posted in the demo and reads the same way among the member's own listings and in Browse.
    await page.selectOption('#commodity-select', 'Gold — Bullion');
    await page.selectOption('#purity', '99.99%');
    await page.fill('#quantity', '5');
    await page.selectOption('#unit', 'Kilograms');
    await page.selectOption('#incoterm', 'CIF');
    await page.selectOption('#location', { index: 1 });
    await page.selectOption('#price_reference', 'Brent');
    await page.selectOption('#price_direction', 'discount');
    await page.check('input[name="price_adjust_kind"][value="percent"]');
    await page.fill('#price_adjust', '3');
    await page.selectOption('#poster_role', 'principal');
    await page.selectOption('#principal_kind', 'producer');
    await page.selectOption('#docs_held', 'held');
    await page.check('#truth-confirm');
    await page.click('#listing-submit-btn');
    await clickNav(page, 'Trade Board');
    await expect(page.locator('#browse-list')).toContainText('Brent - 3%', { timeout: 10_000 });
  });

  test('the member can post a buy request and then finds it among their own listings', async ({ page }) => {
    await enter(page);
    await clickNav(page, 'Post a Listing');
    await page.check('input[name="type"][value="buy"]');
    await page.selectOption('#commodity-select', { index: 1 });
    await page.fill('#specification', 'Standard grade');
    await page.fill('#quantity', '250');
    await page.selectOption('#unit', { index: 1 });
    await page.selectOption('#incoterm', 'CIF');
    await page.selectOption('#location', { index: 1 });
    await page.selectOption('#poster_role', 'principal');
    await page.check('#truth-confirm');
    await page.click('#listing-submit-btn');
    await clickNav(page, 'My Listings');
    await expect(page.locator('#my-listings-list td[data-label="Ref. No."]').filter({ hasText: /^BUY-\d\d-\d+$/ }).first(), 'the new buy request is listed').toBeVisible({ timeout: 10_000 });
  });

  test('the demo in Spanish shows the fixed Spanish commodity names on the Trade Board and in the filter', async ({ page }) => {
    await enter(page);
    await page.locator('.lang-btn', { hasText: 'ES' }).first().click();
    await page.evaluate(() => document.querySelector('nav.tabs button[data-screen="browse"]').click());
    await expect(page.locator('#browse-list .trade-row').first()).toBeVisible({ timeout: 10_000 });
    const table = await page.locator('#browse-list').innerText();
    expect(table, 'the fixed Spanish name').toContain('Cátodos de cobre — Grado A');
    expect(table, 'not the English one').not.toContain('Copper Cathodes');
    await expect(page.locator('#browse-filter-commodity option[value="Zinc Concentrate"]')).toHaveText('Concentrado de zinc');
    await page.selectOption('#browse-filter-side', 'buy');
    expect(await page.locator('#browse-list').innerText()).toContain('Concentrado de zinc');
  });
  test('a Spanish reader sees the stored Spanish text of a listing with "Mostrar original" to switch, an English reader and an untranslated listing see none', async ({ page }) => {
    await enter(page);
    await page.evaluate(() => document.querySelector('nav.tabs button[data-screen="browse"]').click());
    await page.selectOption('#browse-filter-side', 'buy');
    // English reader: the seed text, no link.
    await page.locator('#browse-list .trade-row', { hasText: 'BUY-26-001' }).click();
    const detail = page.locator('#listing-detail');
    await expect(detail).toContainText('LME Grade A');
    await expect(detail.locator('[data-original-toggle]')).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(detail).toBeHidden();

    await page.locator('.lang-btn', { hasText: 'ES' }).first().click();
    await page.locator('#browse-list .trade-row', { hasText: 'BUY-26-001' }).click();
    await expect(detail).toContainText('Grado A de la LME', { timeout: 10_000 });
    await expect(detail).toContainText('Liquidación al contado LME más prima');
    const toggle = detail.locator('[data-original-toggle]');
    await expect(toggle).toHaveText('Mostrar original');
    await toggle.click();
    await expect(detail).toContainText('LME Grade A');
    await expect(detail).not.toContainText('Grado A de la LME');
    await expect(toggle, 'the way back reads Show translation (decision 61)').toHaveText('Mostrar traducción');
    await toggle.click();
    await expect(detail).toContainText('Grado A de la LME');
    await page.keyboard.press('Escape');

    // A listing with no stored translation shows its own text and no link.
    await page.selectOption('#browse-filter-side', 'sell');
    await page.locator('#browse-list .trade-row', { hasText: 'SELL-26-001' }).click();
    await expect(detail).toContainText('LME Grade A, minimum 99.99% copper');
    await expect(detail.locator('[data-original-toggle]')).toBeHidden();
  });
  test('the Trade Board is one list with both sides and an All · Sell · Buy filter that starts on All (owner, 4 Dec 2026)', async ({ page }) => {
    await enter(page);
    await clickNav(page, 'Trade Board');
    const rows = page.locator('#browse-list .trade-row');
    await expect(rows.first()).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#trade-offers, #trade-requests, .trade-switch-btn'), 'no two buttons any more').toHaveCount(0);
    const side = page.getByLabel('All · Sell · Buy', { exact: true });
    await expect(side).toHaveValue('all');
    await expect(rows.locator('.trade-tag-sell').first(), 'an offer on All').toBeVisible();
    await expect(rows.locator('.trade-tag-buy').first(), 'a request on All').toBeVisible();
    const all = await rows.count();
    await side.selectOption('sell');
    await expect(rows.locator('.trade-tag-buy')).toHaveCount(0);
    const sells = await rows.count();
    await side.selectOption('buy');
    await expect(rows.locator('.trade-tag-sell')).toHaveCount(0);
    const buys = await rows.count();
    expect(sells, 'offers on Sell').toBeGreaterThan(0);
    expect(buys, 'requests on Buy').toBeGreaterThan(0);
    expect(sells + buys, 'the two sides add up to All').toBe(all);
    await side.selectOption('all');
    await expect(rows).toHaveCount(all);
  });

  test('My alerts sits under the bell: add one with an exact quality, flip its email, remove it; My Listings has no saved-searches tab', async ({ page }) => {
    await enter(page);
    await clickNav(page, 'My Listings');
    await expect(page.locator('.my-tab')).toHaveText([/^All/, /^Available/, /^Negotiation/, /^Closed/]);
    await page.click('#bell');
    const rows = page.locator('#alerts-list .list-row');
    await expect(rows).toHaveCount(3);
    await expect(rows.filter({ hasText: 'Aluminum Ingots — A7 · New Sell Offers · CIF' })).toHaveCount(1);
    await expect(page.locator('.alert-fixed')).toHaveText(/Messages from the Operator\s*Always on/);
    await page.selectOption('#alert-side', 'buy');
    await page.selectOption('#alert-commodity', 'Gold — Doré');
    await expect(page.locator('#alert-quality-text')).toBeHidden();
    const choices = await page.locator('#alert-quality option').allTextContents();
    expect(choices).toEqual(['Any quality', ...Array.from({ length: 26 }, (_, i) => `${95 - i}%`)]);
    await page.selectOption('#alert-quality', '90%');
    await page.click('#alert-add-btn');
    await expect(page.locator('.toast-success').last()).toHaveText('Alert added. To stop email notifications, untick "Email me too".');
    const gold = rows.filter({ hasText: 'Gold — Doré · 90% · New Buy Requests' });
    await expect(gold.getByLabel('Email me too'), 'the email is on without another press').toBeChecked();
    await gold.getByLabel('Email me too').uncheck();
    await clickNav(page, 'Home');
    await page.click('#bell');
    await expect(gold.getByLabel('Email me too'), 'the choice is kept').not.toBeChecked();
    await gold.getByRole('button', { name: 'Remove' }).click();
    await expect(gold).toHaveCount(0);
    await expect(rows).toHaveCount(3);
  });

  test('Add alert on the Trade Board keeps the side, commodity and incoterm on screen, and asks for a commodity when none is chosen', async ({ page }) => {
    await enter(page);
    await clickNav(page, 'Trade Board');
    await expect(page.locator('#browse-save-search-btn')).toHaveText('Add alert');
    await page.click('#browse-save-search-btn');
    await expect(page.locator('.toast-error').last()).toHaveText('Choose or specify a commodity.');
    await page.selectOption('#browse-filter-side', 'sell');
    await page.selectOption('#browse-filter-commodity', 'Zinc Ingots');
    await page.selectOption('#browse-filter-incoterm', 'FOB');
    await page.click('#browse-save-search-btn');
    await expect(page.locator('.toast-success').last()).toContainText('Alert added.');
    await page.click('#browse-save-search-btn');
    await expect(page.locator('.toast-error').last()).toHaveText('This alert already exists.');
    await page.click('#bell');
    const row = page.locator('#alerts-list .list-row', { hasText: 'Zinc Ingots · New Sell Offers · FOB' });
    await expect(row.getByLabel('Email me too')).toBeChecked();
  });
  test('the demo Mailbox holds two received messages, the older read and the newer unread, and opening the newer one makes it read', async ({ page }) => {
    await enter(page);
    await clickNav(page, 'Mailbox');
    const older = page.locator('#mailbox-list .mail-row', { hasText: 'one lot of 500 metric tons' });
    const newer = page.locator('#mailbox-list .mail-row', { hasText: 'The assay report is enough for our side' });
    await expect(older).toBeVisible({ timeout: 10_000 });
    await expect(newer).toBeVisible();
    await expect(older, 'the older message was opened').not.toHaveClass(/unread/);
    await expect(newer, 'the newer message is unread').toHaveClass(/unread/);
    await expect(page.locator('#mailbox-list .mail-row.unread')).toHaveCount(1);
    await newer.click();
    await expect(page.locator('#mailbox-reader')).toContainText('Our buyer would like to know the earliest loading window.');
    await expect(newer).not.toHaveClass(/unread/);
    await expect(page.locator('#mailbox-list .mail-row.unread')).toHaveCount(0);
  });
});

test('a member can recommend a candidate, and the sixth open one is refused with the five-open limit', async ({ page }) => {
  await enter(page);
  const send = async (n) => {
    await page.click('button[data-screen="profile"]');
    await page.click('#recommend-open-btn');
    await page.fill('#r_name', `Candidate ${n}`);
    await page.fill('#r_company', `Company ${n} Ltd`);
    await page.fill('#r_email', `candidate${n}@example.com`);
    await page.fill('#r_how', 'We have traded together.');
    await page.fill('#r_commodities', 'Copper');
    await page.check('input[name="r_agreed"][value="yes"]');
    await page.fill('#r_experience', 'Two lots, no problems.');
    await page.click('#recommend-btn');
  };
  // The example member already has one open recommendation in the seed, so four more fit under the limit of five.
  for (let n = 1; n <= 4; n++) {
    await send(n);
    await expect(page.locator('.toast-success').last(), `recommendation ${n} is sent`).toContainText('Message sent', { timeout: 10_000 });
    await expect(page.locator('.toast-error')).toHaveCount(0);
  }
  await send(5);
  await expect(page.locator('.toast-error').last(), 'the next one is refused with the limit words').toContainText('You can have up to 5 open recommendations at a time.', { timeout: 10_000 });
});

// A Buy request filled in as far as the form needs, ready for the role and the truth tick to be chosen by the test.
async function fillBuyRequest(page) {
  await page.click('nav.tabs button[data-screen="new-listing"]');
  await page.check('input[name="type"][value="buy"]');
  await page.selectOption('#commodity-select', { index: 1 });
  await page.fill('#specification', 'Standard grade');
  await page.fill('#quantity', '250');
  await page.selectOption('#unit', { index: 1 });
  await page.selectOption('#incoterm', 'CIF');
  await page.selectOption('#location', { index: 1 });
}

test('the listing form refuses an offer more than two steps from the principal, and a listing without the truth tick', async ({ page }) => {
  await enter(page);
  await fillBuyRequest(page);
  await page.selectOption('#poster_role', 'broker');
  await page.selectOption('#broker_via', 'further');
  await page.check('#truth-confirm');
  await page.click('#listing-submit-btn');
  await expect(page.locator('.toast-error').last()).toContainText('no more than two steps from the principal', { timeout: 10_000 });
  await expect(page.locator('#screen-new-listing'), 'nothing was saved: the form is still open').toBeVisible();

  await page.selectOption('#poster_role', 'principal');
  await page.uncheck('#truth-confirm');
  await page.click('#listing-submit-btn');
  await expect(page.locator('.toast-error').last()).toContainText('Please confirm that this request is genuine', { timeout: 10_000 });
  await expect(page.locator('#screen-new-listing')).toBeVisible();
});

test('the listing form refuses a contact detail in the specification, price conditions or notes and says why; ordinary text saves (demo twin of checklist Item 136)', async ({ page }) => {
  await enter(page);
  await fillBuyRequest(page);
  await page.selectOption('#poster_role', 'principal');
  await page.check('#truth-confirm');
  for (const [field, text] of [['specification', 'mail me at buyer@example.com'], ['price_conditions', 'see www.example.com/offer'], ['notes', 'call +32 475 12 34 56']]) {
    await page.fill('#' + field, text);
    await page.click('#listing-submit-btn');
    await expect(page.locator('.toast-error').last()).toContainText('Contact details are not allowed. The Operator connects you.', { timeout: 10_000 });
    await expect(page.locator('#screen-new-listing'), 'nothing was saved: the form is still open').toBeVisible();
    await page.fill('#' + field, field === 'specification' ? 'Standard grade' : '');
  }
  await page.fill('#notes', 'Shipment 2026-11-04, 1 000 000 kg in all');
  await page.click('#listing-submit-btn');
  await expect(page.locator('#screen-my-listings')).toBeVisible({ timeout: 10_000 });
});

test('an amount and dates are not taken for a phone number, and a phone number next to one is still refused (demo twin of checklist Item 213)', async ({ page }) => {
  await enter(page);
  await fillBuyRequest(page);
  await page.selectOption('#poster_role', 'principal');
  await page.check('#truth-confirm');
  await page.fill('#specification', '10000-15000 MT per month');
  await page.fill('#notes', '10000-15000 MT, ring 0475 12 34 56 78');
  await page.click('#listing-submit-btn');
  await expect(page.locator('.toast-error').last()).toContainText('Contact details are not allowed. The Operator connects you.', { timeout: 10_000 });
  await page.fill('#notes', 'Shipment 15.01.2027 - 28.02.2027');
  await page.click('#listing-submit-btn');
  await expect(page.locator('#screen-my-listings')).toBeVisible({ timeout: 10_000 });
});

test('My enquiries lists each listing the member contacted with one of two states, and no Operator decision (demo twin of checklist Item 137)', async ({ page }) => {
  await enter(page);
  await page.click('nav.tabs button[data-screen="mailbox"]');
  await page.click('#screen-mailbox [data-goto="enquiries"]');
  const rows = page.locator('#enquiries-list .enquiry-row');
  await expect(rows).toHaveCount(2, { timeout: 10_000 });
  for (const text of await rows.allInnerTexts()) {
    expect(text.toLowerCase()).toContain('sent to the operator');
    expect(text).not.toMatch(/Ignored|On hold|Denied|Pending Review|Forwarded/i);
  }
});

test('a member\'s own sent messages in the Mailbox show only a neutral state (demo twin of checklist Item 138)', async ({ page }) => {
  await enter(page);
  await page.click('nav.tabs button[data-screen="mailbox"]');
  const rows = page.locator('#mailbox-list .mail-row');
  await expect(rows.first()).toBeVisible({ timeout: 10_000 });
  const own = rows.filter({ hasText: /You → the Operator/ });
  await expect(own).not.toHaveCount(0);
  for (const text of await own.allInnerTexts()) {
    expect(text).toMatch(/sent to the operator|the operator replied/i);
    expect(text).not.toMatch(/Ignored|On hold|Denied|Pending Review|Forwarded/i);
  }
});

test('a listing saved with the truth tick carries the stamp, and Trade Board shows "Stated by the listing member on" for it', async ({ page }) => {
  await enter(page);
  await fillBuyRequest(page);
  await page.selectOption('#poster_role', 'principal');
  await page.check('#truth-confirm');
  await page.click('#listing-submit-btn');
  await expect(page.locator('#screen-my-listings')).toBeVisible({ timeout: 10_000 });
  const ref = (await page.locator('#my-listings-list td[data-label="Ref. No."]').filter({ hasText: /^BUY-\d\d-\d+$/ }).first().innerText()).trim();
  await page.click('nav.tabs button[data-screen="browse"]');
  await page.selectOption('#browse-filter-side', 'buy');
  await page.locator('#browse-list .trade-row', { hasText: ref }).click();
  await expect(page.locator('#listing-detail')).toContainText('Stated by the listing member on', { timeout: 10_000 });
});

test('a tap on a notice opens the listing it is about; a closed listing or a notice with no listing is only marked read (demo twin of checklist Item 134)', async ({ page }) => {
  await enter(page);
  await page.click('#bell');
  const rows = page.locator('#notifications-list .list-row');
  await expect(rows).toHaveCount(4);
  const modal = page.locator('#listing-modal');
  // The saved-search match is unread and about an open listing: the listing opens, the notice is read, the bell drops.
  await expect(page.locator('#notif-count')).toHaveText('2');
  await rows.filter({ hasText: 'Diesel' }).click();
  await expect(modal).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#listing-detail')).toContainText('SELL-26-004');
  await expect(page.locator('#notif-count')).toHaveText('1');
  await page.click('[data-close-listing]');
  await expect(modal).toBeHidden();
  // The same notice, now read, still opens it.
  await rows.filter({ hasText: 'Diesel' }).click();
  await expect(modal).toBeVisible({ timeout: 10_000 });
  await page.click('[data-close-listing]');
  // A closed listing and the registration notice: nothing opens, same page, no error.
  for (const text of ['SELL-26-006', 'registration has been approved']) {
    await rows.filter({ hasText: text }).click();
    await page.waitForTimeout(800);
    await expect(modal, text).toBeHidden();
    await expect(page.locator('#screen-notifications'), text).toBeVisible();
    await expect(page.locator('.toast-error'), text).toHaveCount(0);
  }
  // The unread reminder (open listing SELL-26-001) opens its listing and is marked read.
  await rows.filter({ hasText: 'SELL-26-001' }).click();
  await expect(modal).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#listing-detail')).toContainText('SELL-26-001');
  await expect(page.locator('#notif-count')).toBeHidden();
});

test('Contact is hidden on the member\'s own listings (Trade Board window and the window a notice opens) and shown on the others (demo twin of checklist Item 135)', async ({ page }) => {
  await enter(page);
  const win = page.locator('#listing-detail');
  const contact = win.locator('[data-contact]');
  // Own listing SELL-26-001 (the member\'s reminder): through the Trade Board.
  await clickNav(page, 'Trade Board');
  await expect(page.locator('#browse-list .trade-row').first()).toBeVisible({ timeout: 10_000 });
  await page.locator('#browse-list .trade-row', { hasText: 'SELL-26-001' }).click();
  await expect(win).toContainText('SELL-26-001');
  await page.waitForTimeout(1500);
  await expect(contact, 'no Contact button on the member\'s own listing').toBeHidden();
  await page.click('#listing-detail [data-close-listing]');
  // Someone else\'s listing, SELL-26-004 (the Diesel match): Contact appears.
  await page.locator('#browse-list .trade-row', { hasText: 'SELL-26-004' }).click();
  await expect(contact, 'Contact on another member\'s listing').toBeVisible({ timeout: 10_000 });
  await page.click('#listing-detail [data-close-listing]');
  // Through a notice: the reminder is about the member\'s own listing, the match is about someone else\'s.
  await page.click('#bell');
  await page.locator('#notifications-list .list-row', { hasText: 'SELL-26-001' }).click();
  await expect(win).toContainText('SELL-26-001');
  await page.waitForTimeout(1500);
  await expect(contact, 'a notice about the member\'s own listing opens it without Contact').toBeHidden();
  await page.click('#listing-detail [data-close-listing]');
  await page.locator('#notifications-list .list-row', { hasText: 'Diesel' }).click();
  await expect(contact, 'a notice about another member\'s listing opens it with Contact').toBeVisible({ timeout: 10_000 });
});

test('an offer or a request cannot be posted without its Specification / Grade, except Aluminum A7 and A8, and gold has a list of purities (demo twin of checklist Items 172 and 173)', async ({ page }) => {
  await enter(page);
  await fillBuyRequest(page);
  await page.selectOption('#poster_role', 'principal');
  await page.selectOption('#commodity-select', 'Iron Ore — Fines');
  await page.check('#truth-confirm');
  const box = page.locator('#specification');
  await expect(page.locator('#specification-label')).toHaveText('Specification / Grade *');
  for (const type of ['buy', 'sell']) {
    await page.check(`input[name="type"][value="${type}"]`);
    if (type === 'sell') { await page.selectOption('#principal_kind', 'producer'); await page.selectOption('#docs_held', 'held'); }
    await page.check('#truth-confirm');   // Sell or Buy changes the words of the tick box, so it starts empty again (Item199)
    for (const empty of ['', '   ']) {
      await box.fill(empty);
      await page.click('#listing-submit-btn');
      expect(await box.evaluate((e) => e.validity.valueMissing), `${type}: "${empty}" is not a grade`).toBe(true);
      await page.waitForTimeout(500);
      await expect(page.locator('#screen-new-listing'), 'nothing was saved: the form is still open').toBeVisible();
    }
  }
  const purity = page.locator('#purity');
  const purities = () => purity.locator('option').evaluateAll((os) => os.map((o) => o.value));
  const pick = (name) => page.selectOption('#commodity-select', name);
  await pick('Gold — Doré');
  await expect(box, 'gold has a list, not a text box').toBeHidden();
  expect(await purities()).toEqual(['', ...Array.from({ length: 26 }, (_, i) => `${95 - i}%`)]);
  await page.click('#listing-submit-btn');
  expect(await purity.evaluate((e) => e.validity.valueMissing), 'gold without a purity').toBe(true);
  await page.waitForTimeout(500);
  await expect(page.locator('#screen-new-listing'), 'nothing was saved: the form is still open').toBeVisible();
  await purity.selectOption('88%');
  await expect(box).toHaveValue('88%');
  await pick('Gold — Bullion');
  await expect(box, 'the doré purity does not stay behind').toHaveValue('');
  expect(await purities()).toEqual(['', '99.5%', '99.9%', '99.99%', '__other__']);
  await purity.selectOption('__other__');
  await expect(box).toBeVisible();
  await expect(box).toHaveAttribute('placeholder', 'Write the purity, for example: 99.5% or 99.99%');
  expect(await box.evaluate((e) => e.validity.valueMissing), 'another purity must be written').toBe(true);
  await pick('Silver — Bullion');
  await expect(purity).toBeHidden();
  await expect(box, 'an example of what to write, in grey; nothing is filled in').toHaveAttribute('placeholder', 'For example: 99.9%');
  await expect(box).toHaveValue('');
  await pick('Iron Ore — Fines');
  await expect(box).toHaveAttribute('placeholder', 'For example: 62% Fe');
  await page.click('#lang-toggle .lang-btn >> nth=1');
  await expect(box, 'the example follows the language').toHaveAttribute('placeholder', 'Por ejemplo: 62 % Fe');
  await page.click('#lang-toggle .lang-btn >> nth=0');
  await pick('Urea');
  expect((await box.getAttribute('placeholder')) || '', 'no example where there is none').toBe('');
  await pick('Silver — Bullion');
  const names = await page.locator('#commodity-select option').evaluateAll((os) => os.map((o) => o.value));
  for (const old of ['Aluminum Ingots — A7/A8', 'Gold', 'Petroleum Coke', 'Ferrochrome', 'Silver', 'Antimony', 'Iron Ore']) expect(names, `${old} is split`).not.toContain(old);
  await box.fill('99.99%');
  await page.click('#listing-submit-btn');
  await expect(page.locator('#screen-my-listings'), 'with a grade it is posted').toBeVisible({ timeout: 10_000 });
});

test('Aluminum A7 is posted with an empty grade, and gold keeps its purity when it is opened again to edit (demo twin of checklist Item 173)', async ({ page }) => {
  await enter(page);
  const post = async (commodity, purity) => {
    await fillBuyRequest(page);
    await page.selectOption('#poster_role', 'principal');
    await page.check('#truth-confirm');
    await page.selectOption('#commodity-select', commodity);
    if (purity) await page.selectOption('#purity', purity); else await page.fill('#specification', '');
    await expect(page.locator('#specification-star')).toBeVisible({ visible: !!purity });
    await page.click('#listing-submit-btn');
    await expect(page.locator('#screen-my-listings')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#screen-my-listings')).toContainText(commodity);
  };
  await post('Aluminum Ingots — A8', null);
  await post('Gold — Doré', '88%');
  await page.evaluate(() => editListing(MY_LISTINGS.find((l) => l.commodity === 'Gold — Doré').id));
  await expect(page.locator('#purity'), 'the edit shows the purity that was saved').toHaveValue('88%');
  await expect(page.locator('#specification')).toBeHidden();
});

test('a member closes the account: Cancel closes nothing, then it is gone at once (demo twin of checklist Item 206)', async ({ page }) => {
  await enter(page);
  await page.evaluate(() => showScreen('profile'));
  const modal = page.locator('#close-account-modal');
  await page.click('#close-account-btn');
  await expect(modal).toContainText('Your account is closed immediately. This cannot be undone.');
  await page.click('#close-account-cancel');
  await expect(modal).toBeHidden();
  await expect(page.locator('#close-account-btn')).toBeVisible();
  await page.evaluate(() => setLang('es'));
  await page.click('#close-account-btn');
  await expect(modal).toContainText('Su cuenta se cerrará de inmediato.');
  await page.click('#close-account-send');
  await page.waitForURL(/closed=1/);
});

test('a language change keeps the commodity chosen on the Trade Board, and Escape closes the message window without losing the text (demo twin of checklist Items 211 and 212)', async ({ page }) => {
  await enter(page);
  await page.evaluate(() => showScreen('browse'));
  const filter = page.locator('#browse-filter-commodity');
  const row = page.locator('#browse-list .trade-row');
  await expect(row.first()).toBeVisible();
  const name = await page.evaluate(() => { const names = [...document.querySelectorAll('#browse-list .trade-row [data-commodity-name]')].map((e) => e.textContent); return names.find((n) => COMMODITIES.some((c) => c.name === n)); });
  await filter.selectOption(name);
  await page.evaluate(() => setLang('es'));
  await expect(filter.locator('option').first()).toContainText('Todas');
  await expect(filter).toHaveValue(name);
  await page.evaluate(() => setLang('en'));
  await expect(filter.locator('option').first()).toContainText('All');
  await filter.selectOption('');
  await page.click('#browse-refresh-btn');
  await expect.poll(() => row.count(), 'the whole board is back').toBeGreaterThan(2);
  const refs = await page.evaluate(async () => { const mine = new Set((await myplatform.from('listings').select('*').eq('user_id', CURRENT_PROFILE.id)).data.map((l) => l.reference_number)); return [...document.querySelectorAll('#browse-list .trade-row')].map((r) => r.dataset.ref).filter((r) => !mine.has(r)); });
  const box = page.locator('#contact-body');
  const open = async (ref) => { await page.locator(`#browse-list .trade-row[data-ref="${ref}"]`).click(); await page.locator('#listing-modal [data-contact]').click(); await expect(box).toBeVisible(); };
  await open(refs[0]);
  await box.fill('half a message');
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await open(refs[0]);
  await expect(box).toHaveValue('half a message');
  await page.keyboard.press('Escape');
  await open(refs[1]);
  await expect(box, 'never carried over to another listing').toHaveValue('');
});

test('a tick left in one listing does not stand in the next listing opened to edit, nor in what is saved (demo twin of checklist Item 214)', async ({ page }) => {
  await enter(page);
  const [ticked, plain] = await page.evaluate(async () => {
    const own = (await myplatform.from('listings').select('*').eq('user_id', CURRENT_PROFILE.id).eq('type', 'sell')).data.filter((l) => l.status === 'available').slice(0, 2);
    for (const [i, l] of own.entries()) await myplatform.from('listings').update({ poster_role: 'principal', principal_kind: 'producer', docs_seen: 'held', readiness: i ? null : ['own_available'] }).eq('id', l.id);
    return own.map((l) => l.id);
  });
  expect(plain, 'the demo member has two offers').toBeTruthy();
  const box = page.locator('#readiness-row input[value="own_available"]');
  const edit = async (id) => {
    await page.click('nav.tabs button[data-screen="my-listings"]');
    await page.evaluate((x) => editListing(x), id);
    await expect(box).toBeVisible();
  };
  await edit(ticked);
  await expect(box, 'CONTROL: the first listing shows its own tick').toBeChecked();
  await edit(plain);
  await expect(page.locator('#readiness-row input:checked')).toHaveCount(0);
  await page.check('#truth-confirm');
  await page.click('#listing-submit-btn');
  await expect(page.locator('#screen-my-listings')).toBeVisible({ timeout: 10_000 });
  const saved = await page.evaluate(async (id) => (await myplatform.from('listings').select('readiness').eq('id', id).maybeSingle()).data.readiness, plain);
  expect(saved, 'nothing was said about the second listing').toBeNull();
  await edit(ticked);
  await expect(box).toBeChecked();
});

test('when the document ticks cannot be read, the edit form stays shut and says so (demo twin of checklist Item 215)', async ({ page }) => {
  await enter(page);
  await page.click('nav.tabs button[data-screen="my-listings"]');
  const id = await page.evaluate(async () => {
    const own = (await myplatform.from('listings').select('id').eq('user_id', CURRENT_PROFILE.id).eq('status', 'available')).data[0].id;
    await myplatform.from('document_checklist').upsert([{ listing_id: own, doc_type: 'Photographs', indicated: true }], { onConflict: 'listing_id,doc_type' });
    window.realFrom = myplatform.from;
    myplatform.from = (table) => table === 'document_checklist'
      ? { select: () => ({ eq: async () => ({ data: null, error: { message: 'broken on purpose' } }) }) } : window.realFrom.call(myplatform, table);
    await editListing(own);
    return own;
  });
  await expect(page.locator('.toast-error').last()).toContainText('Could not load listing.');
  await expect(page.locator('#screen-new-listing')).toBeHidden();
  await page.evaluate(async (x) => { myplatform.from = window.realFrom; await editListing(x); }, id);
  await expect(page.locator('#doc-checklist input[value="Photographs"]')).toBeChecked();
});

test('when the document ticks cannot be saved, the form says so and stays filled in; saving again keeps one listing with its ticks (demo twin of checklist Item 216)', async ({ page }) => {
  await enter(page);
  await fillBuyRequest(page);
  await page.check('input[name="type"][value="sell"]');
  await page.fill('#quantity', '2160');
  await page.selectOption('#incoterm', 'FOB');
  await page.selectOption('#poster_role', 'principal');
  await page.selectOption('#principal_kind', 'producer');
  await page.check('#doc-checklist input[value="Photographs"]');
  await page.selectOption('#docs_held', 'held');
  await page.check('#truth-confirm');
  const mine = () => page.evaluate(async () => {
    const own = (await window.realFrom.call(myplatform, 'listings').select('*').eq('user_id', CURRENT_PROFILE.id)).data.filter((l) => Number(l.quantity) === 2160);
    const ticks = own.length ? (await window.realFrom.call(myplatform, 'document_checklist').select('*').eq('listing_id', own[0].id)).data : [];
    return { listings: own.length, ticked: ticks.some((d) => d.doc_type === 'Photographs' && d.indicated) };
  });
  await page.evaluate(() => {
    window.realFrom = myplatform.from;
    myplatform.from = (table) => table === 'document_checklist' ? { upsert: async () => ({ error: { message: 'broken on purpose' } }) } : window.realFrom.call(myplatform, table);
  });
  await page.click('#listing-submit-btn');
  await expect(page.locator('.toast-error').last()).toContainText('Your document selection was not saved. Please press Save Listing again.');
  await expect(page.locator('#screen-new-listing')).toBeVisible();
  await expect(page.locator('#doc-checklist input[value="Photographs"]')).toBeChecked();
  expect(await mine()).toEqual({ listings: 1, ticked: false });
  await page.evaluate(() => { myplatform.from = window.realFrom; });
  await page.click('#listing-submit-btn');
  await expect(page.locator('#screen-my-listings')).toBeVisible({ timeout: 10_000 });
  expect(await mine()).toEqual({ listings: 1, ticked: true });
});

test('a price typed as 9.500 is shown as 9.500 and never as 9.5 (demo twin of checklist Item 217)', async ({ page }) => {
  await enter(page);
  const line = (price, lang) => page.evaluate(([p, l]) => { setLang(l); return priceLine({ price_type: 'fixed', price_conditions: p, currency: 'USD' }); }, [price, lang]);
  for (const lang of ['es', 'en']) expect(await line('9.500', lang)).toBe('9.500 USD');
  expect(await line('9500', 'en'), 'other prices look as before').toBe('9,500 USD');
  expect(await line('12.5', 'en')).toBe('12.5 USD');
  expect(await line('0.125', 'en')).toBe('0.125 USD');
});

test('Close and Remove ask first; without a yes nothing changes, and a closed listing has no way back (demo twin of checklist Item 220)', async ({ page }) => {
  await enter(page);
  await page.click('nav.tabs button[data-screen="my-listings"]');
  const open = page.locator('#my-listings-list .my-row', { has: page.locator('[data-menu-close]') }).first();
  await expect(open).toBeVisible();
  const row = page.locator(`#my-listings-list .my-row[data-ref="${await open.getAttribute('data-ref')}"]`);
  const before = await row.locator('td[data-label="Status"]').textContent();
  const asked = [];
  let answer = false;
  page.on('dialog', async (d) => { asked.push(d.message()); if (answer) await d.accept(); else await d.dismiss(); });
  const press = async (item) => {
    await page.click('nav.tabs button[data-screen="browse"]');
    await page.click('nav.tabs button[data-screen="my-listings"]');
    await expect(row.locator('.row-menu-list')).toBeHidden();
    await row.locator('.row-menu-btn').click();
    await row.locator(item).click();
  };
  await press('[data-menu-close]');
  await press('[data-remove]');
  expect(asked).toEqual(['Please confirm that you want to close this listing permanently.', 'Please confirm that you want to remove this listing permanently.']);
  await expect(row.locator('td[data-label="Status"]')).toHaveText(before);
  answer = true;
  await press('[data-menu-close]');
  await expect(row.locator('td[data-label="Status"]')).toHaveText('Closed');
  await row.locator('.row-menu-btn').click();
  expect(await row.locator('.row-menu-list button').allTextContents(), 'no way back').toEqual(['Edit', 'Remove']);
});

test('a buyer is asked about a request, never an offer, also after a language change (demo twin of checklist Item 221)', async ({ page }) => {
  await enter(page);
  await page.click('nav.tabs button[data-screen="new-listing"]');
  const question = page.locator('#listing-form legend span[data-i18n^="stmt.role.q"]');
  const label = page.locator('label[for="poster_role"]');
  await page.check('input[name="type"][value="sell"]');
  await expect(question).toHaveText('What is your role in this offer?');
  await page.check('input[name="type"][value="buy"]');
  await expect(question).toHaveText('What is your role in this request?');
  await expect(label).toHaveText('What is your role in this request?');
  await page.evaluate(() => setLang('es'));
  await expect(question).toHaveText('¿Cuál es su función en esta solicitud?');
  await page.evaluate(() => setLang('en'));
  await expect(question).toHaveText('What is your role in this request?');
  const said = () => page.evaluate(() => t(readListingStatements().errorKey));
  expect(await said()).toBe('Please say what your role is in this request.');
  await page.selectOption('#poster_role', 'broker');
  await page.selectOption('#broker_via', 'further');
  expect(await said()).toBe('MyPlatform accepts requests no more than two steps from the principal. Please post only requests within that distance.');
  await page.selectOption('#broker_via', 'principal');
  expect(await said()).toBe('Please confirm that this request is genuine before publishing it.');
  await page.check('input[name="type"][value="sell"]');
  await expect(question, 'a seller still makes an offer').toHaveText('What is your role in this offer?');
});

test('the button says Post Listing for a new listing and Save Listing for a change to one (demo twin of checklist Item 222)', async ({ page }) => {
  await enter(page);
  await page.click('nav.tabs button[data-screen="new-listing"]');
  const button = page.locator('#listing-submit-btn');
  await expect(button).toHaveText('Post Listing');
  await page.evaluate(() => setLang('es'));
  await expect(button).toHaveText('Publicar');
  await page.evaluate(() => setLang('en'));
  await page.evaluate(() => { document.getElementById('listing-form').noValidate = true; });
  await button.click();
  await expect(page.locator('.toast-error').last()).toBeVisible();
  await expect(button, 'after a refused try it still posts').toHaveText('Post Listing');
  await page.click('nav.tabs button[data-screen="my-listings"]');
  const row = page.locator('#my-listings-list .my-row', { has: page.locator('[data-edit]') }).first();
  await row.locator('.row-menu-btn').click();
  await row.locator('[data-edit]').click();
  await expect(button).toHaveText('Save Listing');
  await page.evaluate(() => setLang('es'));
  await expect(button).toHaveText('Guardar publicación');
  await page.evaluate(() => setLang('en'));
  await expect(button).toHaveText('Save Listing');
  await page.click('nav.tabs button[data-screen="my-listings"]');
  await page.click('nav.tabs button[data-screen="new-listing"]');
  await expect(button, 'a new listing again').toHaveText('Post Listing');
});
