// The Home page (owner, 1 Dec 2026; docs/AGREED-2026-11-30-listing-documents-lines.md, items 43, 44, 45; docs/style-ref/dashboard-chatgpt.jpg).
//
//   Item113 A member lands on Home after signing in: the banner "Welcome, Member" with the tagline, five icon buttons that open
//           Trade Board, My Listings, New Listing, Mailbox and Help, and the "Your Activity" box; and nothing else (no Quick Links,
//           Platform Info, Key Features or Market Snapshot) (MUST NOT)
//   Item114 "Your Activity" is right: Active Listings counts only the member's listings that are available, under review or in
//           negotiation (never closed or archived); Unread Messages is what was forwarded to the member and not yet opened; Last
//           Login is the sign-in BEFORE this one, never the one in progress; a member with no earlier sign-in sees "First login"
//           (owner decision 49), and only a failed read shows an em dash
//
// Rows are found by this run's tag, never by position: other specs run at the same time on the other worker.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured, RUN_TAG } = require('./helpers/fixtures');
const { signIn, openScreen, openMailboxMessage } = require('./helpers/session');
const { query } = require('../../scripts/db');

let member, sender, operator;
const TAG = `home ${RUN_TAG}`;
const PREVIOUS = '2026-01-10T09:30:00Z';

test.describe('home', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    assertConfigured();
    await cleanup();
    member = await createAccount({ label: 'homemem', role: 'participant', status: 'approved',
      meta: { first_name: 'Hester', last_name: 'Homefield', company: 'Homefield Metals', phone: '+32471559061' } });
    sender = await createAccount({ label: 'homesnd', role: 'participant', status: 'approved',
      meta: { first_name: 'Soren', last_name: 'Homesend', company: 'Homesend Trading', phone: '+32471559062' } });
    operator = await createAccount({ label: 'homeop', role: 'operator', status: 'approved' });

    // five listings of the member, one in each status: three are live
    for (const status of ['available', 'under_review', 'negotiation', 'closed', 'archived']) {
      await query(
        `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number,
           poster_role, principal_kind, docs_seen, truth_confirmed_at)
         values ($1, 'sell', $2, 10, 'Metric tons', 'FOB', 'Peru', $3, public.next_reference('sell'), 'principal', 'producer', 'held', now())`,
        [member.profileId, `${TAG} ${status}`, status]);
    }
    // two messages forwarded to the member and not opened, one denied
    const msg = async (body, status) => (await query(
      `insert into public.messages (sender_id, body, status) values ($1, $2, $3) returning id`, [sender.profileId, `${TAG} ${body}`, status])).rows[0].id;
    for (const [body, status] of [['one', 'forwarded'], ['two', 'forwarded'], ['denied', 'denied']]) {
      await query(`insert into public.message_forward_log (message_id, operator_id, to_user_id) values ($1, $2, $3)`,
        [await msg(body, status), operator.profileId, member.profileId]);
    }
    // an earlier sign-in at a known time; the sign-in this test makes is newer
    await query(`insert into public.activity_log (user_id, action, created_at) values ($1, 'login', $2)`, [member.profileId, PREVIOUS]);
  });

  test.afterAll(async () => { await cleanup(); });

  test('Item113 a member lands on Home: banner, five icon buttons, Your Activity, and nothing else', async ({ page }) => {
    await signIn(page, member, 'app.html', { landing: true });
    await expect(page.locator('#screen-home')).toBeVisible();
    await expect(page.locator('nav.tabs button[data-screen="home"]')).toHaveClass(/active/);
    const home = page.locator('#screen-home');
    await expect(home.locator('.home-banner h2')).toHaveText('Welcome, Member');
    await expect(home.locator('.home-tagline'), 'the tagline is on the live site').toHaveText('Where opportunity meets discretion');
    await expect(home.locator('h3')).toHaveText('Your Activity');
    for (const label of ['Active Listings', 'Unread Messages', 'Last Login']) {
      await expect(home.locator('.home-activity-rows dt', { hasText: label })).toHaveCount(1);
    }
    // five icon buttons, each opens its page; the bell (not a button here) covers Notifications
    const targets = [['Trade Board', 'browse'], ['My Listings', 'my-listings'], ['New Listing', 'new-listing'], ['Mailbox', 'mailbox'], ['Help', 'help']];
    await expect(home.locator('.home-button')).toHaveCount(targets.length);
    for (const [label, screen] of targets) {
      await openScreen(page, 'home');
      await home.locator('.home-button', { hasText: label }).click();
      await expect(page.locator(`#screen-${screen}`), `the ${label} button opens its page`).toBeVisible();
    }
    await expect(home.locator('.home-button', { hasText: 'Notifications' }), 'no Notifications button: the bell covers it').toHaveCount(0);
    // nothing else is on Home
    await openScreen(page, 'home');
    const text = await home.innerText();
    for (const banned of ['Quick Links', 'Platform Info', 'Key Features', 'Market Snapshot', 'Platform Overview', 'Trade with confidence']) {
      expect(text, `Home must not carry: ${banned}`).not.toContain(banned);
    }
  });

  // The member signed in during the earlier test, so a real sign-in newer than the seeded one is already recorded. The expected
  // "previous" must not depend on how many times earlier tests signed in: start each test from exactly the rows it names.
  const setLogins = async (...times) => {
    await query(`delete from public.activity_log where user_id = $1 and action = 'login'`, [member.profileId]);
    for (const at of times) await query(`insert into public.activity_log (user_id, action, created_at) values ($1, 'login', $2)`, [member.profileId, at]);
  };

  test('Item114 Your Activity: live listings only, what was forwarded and not opened, and the previous sign-in', async ({ page }) => {
    await setLogins(PREVIOUS);   // the sign-in below is recorded by the page and is the only one newer than this
    await signIn(page, member, 'app.html', { landing: true });
    await expect(page.locator('#home-active-listings'), 'available, under review and in negotiation count; closed and archived do not')
      .toHaveText('3', { timeout: 20_000 });
    await expect(page.locator('#home-unread-messages'), 'two forwarded and unopened; the denied one does not count')
      .toHaveText('2', { timeout: 20_000 });
    const expected = await page.evaluate((iso) => formatDateTime(iso), PREVIOUS);
    await expect(page.locator('#home-last-login'), 'the previous sign-in, not the one in progress').toHaveText(expected, { timeout: 20_000 });
    // A message counts as read when it is opened, one by one: looking at the Mailbox's list reads nothing, and Home says so.
    await openScreen(page, 'mailbox');
    await expect(page.locator('#mailbox-list')).toContainText(`${TAG} one`, { timeout: 20_000 });
    await openScreen(page, 'home');
    await expect(page.locator('#home-unread-messages'), 'the list alone read nothing').toHaveText('2', { timeout: 20_000 });
    await openScreen(page, 'mailbox');
    await openMailboxMessage(page, `${TAG} one`);
    await expect(page.locator('#mail-count')).toHaveText('1', { timeout: 20_000 });
    await openScreen(page, 'home');
    await expect(page.locator('#home-unread-messages'), 'one opened, one left').toHaveText('1', { timeout: 20_000 });
    await openScreen(page, 'mailbox');
    await openMailboxMessage(page, `${TAG} two`);
    // Wait for the read to be saved before opening Home: loadHome fetches the unread count once, when Home opens, so a Home
    // opened before the save stays at 1 (CI: "both opened" saw 1 for 20 s). The Mailbox badge is refreshed after the save and,
    // at zero, setCountBadge writes an empty text and hides it, so "0" is never its text: empty is the zero.
    await expect(page.locator('#mail-count'), 'the second read was saved: the Mailbox badge is empty at zero').toHaveText('', { timeout: 20_000 });
    await openScreen(page, 'home');
    await expect(page.locator('#home-unread-messages'), 'both opened').toHaveText('0', { timeout: 20_000 });
  });

  test('Item114 a member with no earlier sign-in sees "First login", and only a failed read shows an em dash', async ({ page }) => {
    await setLogins();   // none: the sign-in below is this member's first
    await signIn(page, member, 'app.html', { landing: true });
    await expect(page.locator('#home-last-login'), 'no earlier sign-in is said in words').toHaveText('First login', { timeout: 20_000 });
    await expect(page.locator('#home-active-listings')).toHaveText('3', { timeout: 20_000 });

    // A read that fails is not "first login": the cell shows the em dash. The one call is made to fail, in this page only.
    const failing = await page.context().newPage();
    let stubbed = 0;
    await failing.route(/\/rest\/v1\/rpc\/my_previous_login/, (route) => { stubbed += 1; return route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"stub"}' }); });
    await failing.goto(page.url());
    await expect(failing.locator('#home-last-login')).toHaveText('\u2014', { timeout: 20_000 });
    expect(stubbed, 'the em dash is from the stubbed failure, not from something else').toBeGreaterThan(0);
    await failing.close();
  });
});
