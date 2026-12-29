// Signing in, signing out, and switching screens — the three things almost
// every spec does before it can test anything.
//
// These had been copy-pasted into ten spec files. That is fine until the
// copies drift, and they had already started to: five different signatures
// for the same four lines, and the `#user-name` wait below was added to some
// copies and not others as each suite hit the race separately. A shared
// version means the next fix lands everywhere at once.
//
// Fixtures (accounts, listings, teardown) stay in ./fixtures — this module is
// only about driving a browser session.

'use strict';

const { expect } = require('@playwright/test');
const { query } = require('../../../scripts/db');

// Long enough to absorb a cold Supabase Auth round-trip on a slow connection;
// short enough that a genuinely stuck test still fails inside the 60s
// per-test timeout in playwright.config.js.
const NAV_TIMEOUT = 20_000;

/**
 * The site's own root path, from the same address the suite is pointed at
 * (playwright.config.js: E2E_BASE_URL, else http://localhost:8000). '/' on
 * localhost and on Cloudflare (a site served from a sub-path would work too).
 */
const SITE_ROOT = (() => {
  const p = new URL(process.env.E2E_BASE_URL || 'http://localhost:8000').pathname;
  return p.endsWith('/') ? p : p + '/';
})();

/**
 * The address of one of the site's own pages, with or without its ".html".
 *
 * A plain static host serves app.html at /app.html. Cloudflare Pages answers that
 * with a 308 to /app, and index.html to /. A test that waits for the literal
 * ".html" times out there although the member is on the right page. This
 * matches the page either way - and is exactly as strict as the check it
 * replaced, or stricter:
 *
 *   pagePattern('app.html')                      exact: nothing after the page
 *                                                (was the glob `**` + `/app.html`)
 *   pagePattern('index.html', { query: '?x=1' }) exact, including that query
 *   pagePattern('index.html', { after: 'any' })  a ?query or #fragment may follow
 *                                                (was `**` + `/index.html` + `**`,
 *                                                or a substring test)
 *
 * The page must sit directly under the site's own root (SITE_ROOT): 'app.html'
 * never matches /operator or /x/app, and 'index.html' matches only the root
 * itself or root + index(.html) - never /operator/ or any other folder.
 *
 * @param {string} file e.g. 'app.html'
 * @param {{query?: string, after?: 'any'}} [opts]
 */
function pagePattern(file, opts = {}) {
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const base = file.replace(/\.html$/, '');
  const stem = base === 'index' ? '(?:index(?:\\.html)?)?' : `${base}(?:\\.html)?`;
  let tail = '$';
  if (opts.query) tail = esc(opts.query) + '$';
  else if (opts.after === 'any') tail = '(?:[?#].*)?$';
  return new RegExp('^[a-z][a-z0-9+.-]*://[^/]+' + esc(SITE_ROOT) + stem + tail);
}
const SCREEN_TIMEOUT = 15_000;

/**
 * Sign in and wait until the dashboard is actually usable.
 *
 * @param {import('@playwright/test').Page} page
 * @param {{email: string, password: string}} account
 * @param {string} [expectedPath] - 'app.html' (default) or 'operator.html'.
 * @param {{landing?: boolean}} [options] - A member now lands on Home (docs/AGREED-2026-11-30-listing-documents-lines.md item 45).
 *   Every spec written before Home existed expects to find its member on My Listings, so unless `landing` is true the member's
 *   My Listings tab is opened once the page is ready. A spec that is ABOUT the landing page passes `landing: true`.
 */
async function signIn(page, account, expectedPath = 'app.html', options = {}) {
  await page.goto('/index.html');
  await page.fill('#email', account.email);
  await page.fill('#password', account.password);
  await page.click('#login-btn');
  await page.waitForURL(pagePattern(expectedPath), { timeout: NAV_TIMEOUT });

  // waitForURL resolves on navigation, but both dashboards wire their tab
  // handlers inside an async DOMContentLoaded callback, after requireAuth()
  // has awaited. A nav click landing in that window hits an unwired button and
  // is silently dropped — the test then fails somewhere further down, on a
  // screen that never opened. It is load-order dependent, so it shows up as a
  // suite that passes alone and fails after the slower specs.
  //
  // #user-name is filled in the same synchronous block as wireTabs(), so a
  // non-empty name means the handlers are attached. Do not remove this without
  // reading js/app.js and js/operator.js first.
  //
  // A member signing in for the first time meets the welcome page (sql/044)
  // before any of that wiring happens. Pressing its button is part of that
  // first sign-in, so it is done here; the test that is ABOUT the welcome page
  // signs in by hand instead (tests/e2e/welcome.spec.js).
  await page.waitForFunction(() => {
    const name = document.getElementById('user-name');
    const gate = document.getElementById('welcome-gate');
    return (name && name.textContent.trim()) || (gate && !gate.classList.contains('hidden'));
  }, null, { timeout: NAV_TIMEOUT });
  if (await page.locator('#welcome-gate:not(.hidden)').count()) await page.click('#welcome-continue');
  await expect(page.locator('#user-name')).not.toBeEmpty({ timeout: NAV_TIMEOUT });
  if (expectedPath === 'app.html' && !options.landing) {
    await page.click('nav.tabs button[data-screen="my-listings"]');
    await expect(page.locator('#screen-my-listings')).toBeVisible({ timeout: SCREEN_TIMEOUT });
  }
}

/**
 * Sign out and wait for the login page.
 *
 * Specs that sign in as a second account must call this first: Supabase keeps
 * the session in localStorage and requireAuth() bounces an already-
 * authenticated visitor off index.html, so the second signIn would never find
 * the login form.
 */
async function signOut(page) {
  await closeListingWindowIfOpen(page);   // a member closes the listing's window before leaving; it would block the click
  await page.click('#logout-link');
  await page.waitForURL(pagePattern('index.html'), { timeout: NAV_TIMEOUT });
}

/** Switch screens and confirm the switch actually took. */
async function openScreen(page, name) {
  await closeListingWindowIfOpen(page);   // the Trade Board's listing window covers the page's buttons until it is closed
  await page.click(`button[data-screen="${name}"]`);
  await expect(page.locator(`#screen-${name}`)).toBeVisible({ timeout: SCREEN_TIMEOUT });
}

/** Put a signed-in member's language back to English, in the DATABASE, after the page has gone quiet.
 *  Pressing a language button as a signed-in member also writes profiles.language (js/app.js onLanguageChange: one update
 *  per press, fire and forget, not awaited and not ordered), and the next page that member signs in on loads in that
 *  language. A test that presses ES and is followed by another test for the same account would otherwise leave that
 *  account Spanish (CI run 45743617051: the next test read 'Mostrar más' where it expected 'Show more').
 *  The first fix pressed EN and polled the profile for 'en'; it failed once (run 45756301030) because two un-awaited
 *  updates raced and the older one (es) landed last. So nothing here races the page: wait until the page has no request
 *  in flight (so every update it sent has been answered), then set the row directly. */
async function restoreEnglish(page, profileId) {
  await page.waitForLoadState('networkidle');
  await query(`update public.profiles set language = 'en' where id = $1`, [profileId]);
}

/** Wait until a list has stopped being redrawn: no change inside `selector` for `quietMs` (at most `maxMs` in all).
 *  The Operator lists are drawn by a loader that writes "Loading..." and then the rows; a save draws them again
 *  (js/operator.js: saveDeal -> loadDeals). A click on a row that is thrown away a moment later does nothing the
 *  test can see. Used before the first click on a row of such a list. It asserts nothing. */
async function waitForListSettled(page, selector, { quietMs = 500, maxMs = 8000 } = {}) {
  await page.evaluate(({ selector, quietMs, maxMs }) => new Promise((resolve) => {
    const el = document.querySelector(selector);
    if (!el) return resolve();
    let quiet = setTimeout(done, quietMs);
    const cap = setTimeout(done, maxMs);
    const obs = new MutationObserver(() => { clearTimeout(quiet); quiet = setTimeout(done, quietMs); });
    obs.observe(el, { childList: true, subtree: true, characterData: true });
    function done() { obs.disconnect(); clearTimeout(quiet); clearTimeout(cap); resolve(); }
  }), { selector, quietMs, maxMs });
}

/** Press a button until the panel it opens is visible. If the panel is already open nothing is pressed (the buttons
 *  TOGGLE, so a second press would close it). Each round: panel visible -> done; else wait for the button to be enabled
 *  (a Read button is disabled while its panel is being built), look again, press, and give the panel a short time to show.
 *  A press that lands on a row the page then redraws opens nothing; the next round presses the new row. The assertion the
 *  test makes afterwards is unchanged: this only gets the panel open. */
async function clickUntilPanel(button, panel, { roundMs = 8000, totalMs = 40_000 } = {}) {
  // What the page said while we waited, so that a failure carries its own cause (the CI runs keep no traces: --trace off).
  const page = button.page();
  const said = [];
  const onConsole = (m) => { if (['error', 'warning'].includes(m.type())) said.push(`${m.type()}: ${m.text()}`.slice(0, 300)); };
  const onPageError = (e) => said.push(`pageerror: ${String(e.message || e)}`.slice(0, 300));
  // The requests the platform's own services were asked for while we waited: which are STILL waiting for an answer when we
  // give up (a hung request), which failed or answered with an error, which were slow. That separates "the request never
  // came back" from "it came back and the page did nothing with it" (a logic fault), which the box state alone cannot.
  const watched = (u) => /\/(rest|auth|functions)\/v1\//.test(u);
  const short = (u) => u.replace(/^https?:\/\/[^/]+/, '').slice(0, 110);
  const inflight = new Map();
  const onRequest = (r) => { if (watched(r.url())) inflight.set(r, Date.now()); };
  const onFinished = (r) => { inflight.delete(r); };
  const onFailed = (r) => {
    if (!watched(r.url())) return;
    inflight.delete(r);
    said.push(`request failed: ${r.method()} ${short(r.url())} (${(r.failure() || {}).errorText || 'no reason'})`);
  };
  const onResponse = (res) => {
    const r = res.request();
    if (!watched(r.url())) return;
    const took = Date.now() - (inflight.get(r) || Date.now());
    if (res.status() >= 400) said.push(`response ${res.status()}: ${r.method()} ${short(r.url())}`);
    else if (took > 3000) said.push(`slow response (${Math.round(took / 1000)} s): ${r.method()} ${short(r.url())}`);
  };
  page.on('console', onConsole);
  page.on('pageerror', onPageError);
  page.on('request', onRequest);
  page.on('requestfinished', onFinished);
  page.on('requestfailed', onFailed);
  page.on('response', onResponse);
  try {
    await expect(async () => {
      if (await panel.first().isVisible()) return;
      await expect(button).toBeEnabled({ timeout: roundMs });
      if (await panel.first().isVisible()) return;
      await button.click({ timeout: roundMs });
      await expect(panel.first()).toBeVisible({ timeout: roundMs });
    }).toPass({ timeout: totalMs });
  } catch (e) {
    let seen = 'the panel could not be read';
    try {
      seen = await panel.first().evaluate((el) => `class="${el.className}" text="${(el.textContent || '').trim().slice(0, 120)}"`);
    } catch { /* the element is gone */ }
    let btn = 'the button could not be read';
    try { btn = await button.evaluate((el) => `text="${el.textContent}" disabled=${el.disabled}`); } catch { /* gone */ }
    const waiting = [...inflight].map(([r, since]) => `${r.method()} ${short(r.url())} for ${Math.round((Date.now() - since) / 1000)} s`);
    throw new Error(`${e.message}\nclickUntilPanel: panel ${seen}; button ${btn}; the page said: ${said.length ? said.join(' | ') : 'nothing'}; still waiting for an answer: ${waiting.length ? waiting.join(' | ') : 'no request'}`);
  } finally {
    page.off('console', onConsole);
    page.off('pageerror', onPageError);
    page.off('request', onRequest);
    page.off('requestfinished', onFinished);
    page.off('requestfailed', onFailed);
    page.off('response', onResponse);
  }
}

/** Submit the listing form, and say what it refused rather than what followed.
 *
 *  A refused submit shows an error toast (js/utils.js showToast) which removes
 *  itself after about four seconds. Nothing reads it, so the only evidence a
 *  test ever saw was a later "expected 1 listing, got 0" — the symptom, with
 *  the cause already gone from the page. Catching the toast here turns that
 *  into the database's or the form's own words.
 */
/** The statements sql/033 requires on every listing, answered as a principal
 *  who has seen documents - unless the test already answered them itself.
 *  The truth box is always ticked here: a test about refusing an unticked
 *  listing clicks the button directly instead of calling submitListing. */
async function answerListingStatements(page) {
  if (!(await page.inputValue('#poster_role'))) await page.selectOption('#poster_role', 'principal');
  // A principal on a Sell offer also says Producer or Trader (sql/043).
  if (await page.locator('#kind-row:not(.hidden)').count() && !(await page.inputValue('#principal_kind'))) await page.selectOption('#principal_kind', 'producer');
  // The question is asked on a Sell offer only (a Buy request skips it).
  // Which question depends on the role (sql/075): a principal says whether it holds the supporting documentation, a broker
  // or mandated intermediary whether it has viewed it (asked only once a document is ticked, Item200).
  if (await page.locator('#docs-seen-row:not(.hidden)').count()) {
    if (await page.locator('#docs-held-block:not(.hidden)').count()) {
      if (!(await page.inputValue('#docs_held'))) await page.selectOption('#docs_held', 'held');
    } else if (!(await page.inputValue('#docs_seen'))) await page.selectOption('#docs_seen', 'yes');
  }
  // The Specification / Grade is required (owner, 26 Dec 2026; Item 173). A spec that cares about it fills it itself.
  // A bare number, so that these listings ask for no translation, exactly as when the box could stay empty.
  // Gold has a list of purities instead of the text box.
  if (await page.locator('#purity:not(.hidden)').count()) {
    if (!(await page.inputValue('#purity'))) await page.selectOption('#purity', { index: 1 });
  } else if (!(await page.inputValue('#specification')).trim()) await page.fill('#specification', '99.5%');
  await page.check('#truth-confirm');
}

async function submitListing(page, selector = '#listing-submit-btn', { toastFirst = false } = {}) {
  // Counted before and after, not merely looked for. An error toast lives about
  // four seconds, so a leftover one from an earlier step was enough to make
  // this report a refusal that never happened - a flake introduced by the very
  // helper meant to explain flakes. Only a NEW toast counts.
  const toasts = page.locator('.toast-error');
  const before = await toasts.count();

  if (selector === '#listing-submit-btn') await answerListingStatements(page);
  // The held listing is released in the background, WHILE this helper waits (sql/090).
  const release = startReleasingHeldListings(page);
  await page.click(selector);

  // Whichever comes first: a NEW error toast (the form refused) or My Listings showing (js/app.js submitListingForm shows the success
  // toast and My Listings together, after the document checklist, and keeps the button on "Saving..." until then). The save's success
  // toast lives only about four seconds (js/utils.js showToast) and a spec asserts it the moment this helper returns, so nothing here
  // may wait AFTER My Listings shows: not a fixed look for a refusal (it used to wait 2.5 s), and not the release, which is why
  // callers that assert the toast pass toastFirst and call release.finish() themselves, once they have seen it. Main went red on
  // 9 Dec 2026 (Item 125, then Item 128 skipped behind it) when the release was added after the toast.
  const refusedP = page
    .waitForFunction((n) => document.querySelectorAll('.toast-error').length > n, before, { timeout: 20_000 })
    .then(() => 'refused', () => 'none');
  const savedP = page.locator('#screen-my-listings').waitFor({ state: 'visible', timeout: 20_000 })
    .then(() => 'saved', () => 'none');
  const first = await Promise.race([refusedP, savedP]);

  if (first !== 'saved') {
    release.stop();
    if (first === 'refused' || (await toasts.count()) > before) {
      const said = (await toasts.last().textContent().catch(() => null)) || '(the toast vanished before it could be read)';
      throw new Error(`The listing form refused the submit: "${said.trim()}"`);
    }
    throw new Error('The listing was neither refused nor saved within 20 s (My Listings never showed).');
  }

  if (toastFirst) return release;   // the caller asserts the toast, then awaits release.finish()
  await release.finish();
}

/** Since the AI listing check (sql/090) a member's new listing is held until the check clears it, and the check function is not
 *  deployed in the test project. A spec that posts a listing in order to look at it as another member therefore stands in for the
 *  AI's "clear" verdict, through the same function the real verdict goes through (listing_check_record, service role) - the hold
 *  itself is never bypassed in the app, and the specs that test the hold (ai-listing-check.spec.js) do not use submitListing.
 *  Only the signed-in member's own open checks (new listings and edits) are cleared. */
async function authUserId(page) {
  return page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (!/^sb-.*-auth-token$/.test(key)) continue;
      try { return JSON.parse(localStorage.getItem(key)).user.id; } catch { /* not a session */ }
    }
    return null;
  });
}

/** One pass, one connection: clear the member's open checks. listings.user_id is the PROFILE id; the session carries the auth user
 *  id, which is profiles.user_id. A new listing is held (listings.held); an edit of a published one waits in an open listing_checks
 *  row (kind 'edit'). Either is an open check, so the open checks of the member's own listings are what is cleared. */
async function releaseOnce(userId) {
  const { rows } = await query(
    `select count(*)::int as n from (
       select public.listing_check_record(c.listing_id, 'clear')
         from public.listing_checks c join public.listings l on l.id = c.listing_id
        where c.decided_at is null and l.user_id = (select id from public.profiles where user_id = $1)) x`, [userId]);
  return rows[0].n;
}

async function releaseHeldListings(page) {
  const userId = await authUserId(page);
  if (!userId) throw new Error('releaseHeldListings: no signed-in member in this page');
  const n = await releaseOnce(userId);
  console.log(`releaseHeldListings: ${n} open check(s) cleared for ${userId}`);
  return n;
}

/** Starts polling for the member's open checks right away and clears them as they appear, without touching the page after the
 *  first read. finish() stops the polling and makes one last pass, so a check that appeared after the last poll is cleared before
 *  the caller goes on. */
function startReleasingHeldListings(page) {
  let stopped = false;
  let cleared = 0;
  const loop = (async () => {
    const userId = await authUserId(page);
    if (!userId) return null;
    while (!stopped) {
      cleared += await releaseOnce(userId).catch(() => 0);
      await new Promise((r) => setTimeout(r, 300));
    }
    return userId;
  })().catch(() => null);
  return {
    stop() { stopped = true; },
    async finish() {
      stopped = true;
      const userId = await loop;
      if (!userId) throw new Error('releaseHeldListings: no signed-in member in this page');
      cleared += await releaseOnce(userId);
      console.log(`releaseHeldListings: ${cleared} open check(s) cleared for ${userId}`);
      return cleared;
    },
  };
}


/** Choose a commodity, and make sure the choice actually stuck.
 *
 *  Two different failures live here, both already seen.
 *
 *  The list arrives after the screen opens, so reading the options once and
 *  asserting immediately fails on a dropdown that is merely still loading.
 *  Hence the poll.
 *
 *  And the select is REBUILT when that fetch lands, which silently discards a
 *  choice made a moment earlier. bilingual.spec.js hit exactly that: it picked
 *  the commodity first, filled eight more fields, and the form then refused
 *  the submit with "Seleccione o especifique una materia prima" - the only
 *  field it lost was the first one set. So the choice is read back and made
 *  again if it did not hold.
 */
async function pickCommodity(page, name) {
  const select = page.locator('#commodity-select');

  // Values, not labels: selectOption is given the canonical English value and
  // the labels can be translated, so matching on what is displayed would break
  // the moment this runs in Spanish.
  await expect
    .poll(async () => select.locator('option').evaluateAll((os) => os.map((o) => o.value)), {
      timeout: 20_000,
      message:
        `"${name}" never appeared in the commodity dropdown. The list comes from ` +
        'sql/seed_commodities.sql and these tests pick from it, so either the ' +
        'seed changed, or this test names something the platform does not trade, ' +
        'or the screen never loaded the list at all.',
    })
    .toContain(name);

  await select.selectOption(name);

  // Not belt and braces: a redraw between the two lines above is the whole
  // reason this function exists.
  await expect
    .poll(async () => select.inputValue(), {
      timeout: 10_000,
      message: `The commodity dropdown would not hold "${name}" - it is being redrawn after the choice.`,
    })
    .toBe(name);
}

/** Open one message in the Mailbox (the list is on the left, the message on the right) and give back the opened message's pane.
 *  Messages are found by their text, never by position: other specs write mail at the same time on the other worker. */
async function openMailboxMessage(page, text) {
  const row = page.locator('#mailbox-list .mail-row', { hasText: text });
  await row.first().waitFor({ state: 'visible', timeout: 20_000 });
  await waitForListSettled(page, '#mailbox-list');
  await row.first().click();
  const reader = page.locator('#mailbox-reader');
  await reader.getByText(text).first().waitFor({ state: 'visible', timeout: 10_000 });
  return reader;
}


// ------------------------------------------------------------- MY LISTINGS ----
// My Listings (docs/AGREED-2026-11-30-listing-documents-lines.md items 27, 28, 29) is a table under tabs, and every row has a
// ••• menu. These helpers are the one place that knows that.

/** One listing's rows in the table, found by reference number (the stale prompt, when there is one, is inside the same group). */
const myRow = (page, ref) => page.locator('#my-listings-list tbody.my-row', { hasText: ref });

/** Choose a tab of My Listings: all, available, negotiation, closed or saved. */
async function showMyTab(page, tab) {
  const button = page.locator(`.my-tab[data-my-tab="${tab}"]`);
  await button.click();
  await expect(button).toHaveAttribute('aria-selected', 'true', { timeout: SCREEN_TIMEOUT });
}

/** Open a row's ••• menu and press one of its items: 'edit', 'renew', 'close' or 'remove'. `row` is a locator for the row's group. */
async function pressRowAction(row, action) {
  const attribute = { edit: 'data-edit', remove: 'data-remove', renew: 'data-menu-renew', close: 'data-menu-close' }[action];
  await row.locator('.row-menu-btn').click();
  await row.locator(`[${attribute}]`).click();
}

// ------------------------------------------------------------ TRADE BOARD ----
// The Trade Board (docs/AGREED-2026-11-30-listing-documents-lines.md items 34, 35, 39) is ONE list with both sides (narrowed by the All · Sell · Buy filter), as a table, and
// a row opens the listing's own window. These helpers are the one place that knows that, so a spec says what it means.

/** The rows of the Trade Board's table. */
const tradeRows = (page) => page.locator('#browse-list .trade-row');

/** One row, found by reference number (never by position: other specs post listings at the same time). */
const tradeRow = (page, ref) => page.locator('#browse-list .trade-row', { hasText: ref });

/** Narrow the one list with the "All · Sell · Buy" filter: 'all', 'sell' or 'buy'. Waits until the filter shows it AND the list has been
 *  drawn again for it: the filter's change handler (js/app.js) blanks the list to "Loading...", fetches get_public_listings, then draws
 *  the table (or the "No listings match." line), so the value of the drop-down alone says nothing about what the table holds. A caller
 *  that counts rows right after this reads the list for THIS side. */
async function showTradeSide(page, side) {
  const filter = page.locator('#browse-filter-side');
  if ((await filter.inputValue()) !== side) await filter.selectOption(side);
  await expect(filter).toHaveValue(side, { timeout: SCREEN_TIMEOUT });
  const other = side === 'sell' ? 'buy' : side === 'buy' ? 'sell' : null;
  await expect.poll(() => page.evaluate((otherTag) => {
    const list = document.querySelector('#browse-list');
    if (!list) return 'no list';
    if (list.querySelector('table.trade-table')) return otherTag && list.querySelector('.trade-tag-' + otherTag) ? 'a row of the other side is still shown' : 'drawn';
    const line = list.querySelector('.empty-state');
    // The empty line that is not the loading line: drawn, with nothing to show.
    return line && !/^(Loading|Cargando)/.test(line.textContent.trim()) ? 'drawn' : 'still loading';
  }, other), { timeout: SCREEN_TIMEOUT, message: `the Trade Board has not been drawn again for the ${side} filter` }).toBe('drawn');
}

/** How many SELL and BUY rows the list shows now, read from the rows' own tags: { sell, buy }. On All (where the filter starts) that is
 *  what each side holds under the other filters; with the filter on one side the other reads 0. */
async function tradeCounts(page) {
  return {
    sell: await page.locator('#browse-list .trade-row .trade-tag-sell').count(),
    buy: await page.locator('#browse-list .trade-row .trade-tag-buy').count(),
  };
}

/** Open a listing's window from its row and return the window. The row may be on either side: the side that holds it is shown. */
async function openTradeRow(page, ref) {
  const detail = page.locator('#listing-detail');
  await expect(async () => {
    if (await detail.isVisible()) return;
    await showTradeSide(page, 'all');
    if (await tradeRow(page, ref).count()) return;
    throw new Error(`${ref} is not on the Trade Board yet`);
  }).toPass({ timeout: SCREEN_TIMEOUT });
  // A press on a row the page then redraws opens nothing (the same hazard clickUntilPanel describes): press again until it opens.
  await expect(async () => {
    if (!(await detail.isVisible())) await tradeRow(page, ref).click();
    await expect(detail).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: SCREEN_TIMEOUT });
  await expect(detail).toContainText(ref);
  return detail;
}

/** Close the listing window if one is open (a member would press its ×). Nothing happens when none is. */
async function closeListingWindowIfOpen(page) {
  if (await page.locator('#listing-modal').isVisible().catch(() => false)) await closeTradeDetail(page);
}

/** Close the listing window. */
async function closeTradeDetail(page) {
  await page.click('#listing-detail [data-close-listing]');
  await expect(page.locator('#listing-modal')).toBeHidden({ timeout: SCREEN_TIMEOUT });
}

module.exports = {
  signIn, signOut, openScreen, restoreEnglish, waitForListSettled, clickUntilPanel, submitListing, releaseHeldListings, pickCommodity, pagePattern,
  myRow, showMyTab, pressRowAction,
  tradeRows, tradeRow, showTradeSide, tradeCounts, openTradeRow, closeTradeDetail, openMailboxMessage,
  NAV_TIMEOUT, SCREEN_TIMEOUT,
};
