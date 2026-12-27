// The member's menu, the bell and the unread count on Mailbox (owner, 1 Dec 2026;
// docs/AGREED-2026-11-30-listing-documents-lines.md, items 24, 25, 26, 41, 42, 45; sql/078).
//
//   Item110 The menu bar reads Home, Trade Board, My Listings, Post a Listing, Mailbox, Help, and has no Notifications or Profile
//           button; the bell and the member's name sit together in the header; the name opens the Profile, the bell opens
//           Notifications
//   Item111 The number beside Mailbox is the messages forwarded to the member that they have not opened (a denied message
//           never counts, nor does a message the member sent); opening a message records that one as read
//   Item112 The Notifications page shows the four kinds (a match, a reminder, a status change, an approved registration) and
//           never mail; the bell's red number counts only those, and only the unread ones (MUST NOT)
//
// Rows are found by text that carries this run's tag, never by position: other specs run at the same time on the other worker.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured, RUN_TAG } = require('./helpers/fixtures');
const { signIn, openScreen, waitForListSettled, openMailboxMessage } = require('./helpers/session');
const { query } = require('../../scripts/db');

let member, sender, operator, lonely;

/** The unread notices of the four kinds the bell counts, as the database holds them. */
const unreadOfTheFour = async (who) => (await query(
  `select count(*)::int as n from public.notifications where user_id = $1 and is_read = false
      and type in ('saved_search_match', 'listing_reminder', 'listing_status_changed', 'registration_approved')`,
  [who.profileId])).rows[0].n;
const TAG = `bell ${RUN_TAG}`;

test.describe('menu and bell', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    assertConfigured();
    await cleanup();
    member = await createAccount({ label: 'bellmem', role: 'participant', status: 'approved',
      meta: { first_name: 'Beatrix', last_name: 'Bellfield', company: 'Bellfield Metals', phone: '+32471559051' } });
    sender = await createAccount({ label: 'bellsnd', role: 'participant', status: 'approved',
      meta: { first_name: 'Sorley', last_name: 'Sendwick', company: 'Sendwick Trading', phone: '+32471559052' } });
    operator = await createAccount({ label: 'bellop', role: 'operator', status: 'approved' });
    lonely = await createAccount({ label: 'belllone', role: 'participant', status: 'approved',
      meta: { first_name: 'Linus', last_name: 'Loneford', company: 'Loneford Metals', phone: '+32471559053' } });

    // Three messages from the sender: the Operator forwards two to the member, and one that was denied. A fourth, written BY the
    // member, is not "received" and never counts.
    const msg = async (from, body, status) => (await query(
      `insert into public.messages (sender_id, body, status) values ($1, $2, $3) returning id`, [from, body, status])).rows[0].id;
    const forward = (id, to) => query(
      `insert into public.message_forward_log (message_id, operator_id, to_user_id) values ($1, $2, $3)`, [id, operator.profileId, to]);
    const m1 = await msg(sender.profileId, `${TAG} first`, 'forwarded');
    const m2 = await msg(sender.profileId, `${TAG} second`, 'forwarded');
    const m3 = await msg(sender.profileId, `${TAG} denied`, 'denied');
    await forward(m1, member.profileId);
    await forward(m2, member.profileId);
    await forward(m3, member.profileId);
    await msg(member.profileId, `${TAG} written by the member`, 'pending_review');

    // Notifications: the four kinds (two of them unread), one read, and two kinds of MAIL (the Operator's forward and reply notices), which are not among the four.
    const note = (type, text, read) => query(
      `insert into public.notifications (user_id, type, message, is_read) values ($1, $2, $3, $4)`,
      [member.profileId, type, `${TAG} ${text}`, read]);
    await note('saved_search_match', 'match unread', false);
    await note('listing_reminder', 'reminder unread', false);
    await note('listing_status_changed', 'status read', true);
    await note('registration_approved', 'approved read', true);
    await note('message_forwarded', 'mail unread', false);
    await note('message_reply', 'reply unread', false);
  });

  test.afterAll(async () => { await cleanup(); });

  test('Item110 the menu, the bell and the name', async ({ page }) => {
    await signIn(page, lonely, 'app.html');
    const labels = await page.$$eval('nav.tabs button', (els) => els.map((e) => {
      const own = [...e.childNodes].filter((n) => !(n.nodeType === 1 && n.classList.contains('count-badge')));
      return own.map((n) => n.textContent).join('').trim();
    }));
    expect(labels, 'the menu bar, in order').toEqual(['Home', 'Trade Board', 'My Listings', 'Post a Listing', 'Mailbox', 'Help']);
    await expect(page.locator('nav.tabs button[data-screen="notifications"]'), 'no Notifications button in the bar').toHaveCount(0);
    await expect(page.locator('nav.tabs button[data-screen="profile"]'), 'no Profile button in the bar').toHaveCount(0);

    // The bell and the name are side by side in the header, the bell first. The header is right-aligned and fills in late (the name,
    // then the EN / ES buttons), so everything to its left moves while it fills: wait until it has settled, then read BOTH
    // rectangles in one call, from the same moment (a read of one, an await, then a read of the other compares two layouts).
    await expect(page.locator('#user-name')).toHaveText('Linus Loneford');
    await expect(page.locator('#lang-toggle .lang-btn')).toHaveCount(2);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const { bell, name } = await page.evaluate(() => {
      const box = (id) => { const r = document.querySelector(`header.site-header ${id}`).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
      return { bell: box('#bell'), name: box('#user-name') };
    });
    expect(bell.width > 0 && name.width > 0, 'the bell and the name are both shown').toBe(true);
    expect(bell.x, 'the bell is to the left of the name').toBeLessThan(name.x);
    expect(Math.abs((bell.y + bell.height / 2) - (name.y + name.height / 2)), 'on the same line').toBeLessThan(20);
    expect(name.x - (bell.x + bell.width), 'right next to each other').toBeLessThan(40);

    await page.click('#user-name');
    await expect(page.locator('#screen-profile')).toBeVisible();
    await page.click('#bell');
    await expect(page.locator('#screen-notifications')).toBeVisible();
    await page.click('nav.tabs button[data-screen="home"]');
    await expect(page.locator('#screen-home')).toBeVisible();
    // Every fixture account is approved by an UPDATE, and the database writes one unread 'registration_approved' notice for that
    // (sql/002), so this member's bell honestly shows 1. The number is what the database says, never a guess; the mail is none.
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#mail-count'), 'no unread mail, no number').toBeHidden();
    await expect(page.locator('#notif-count'), 'the bell counts the one unread notice the database wrote').toHaveText(String(await unreadOfTheFour(lonely)));
  });

  test('Item111 the number beside Mailbox counts what was forwarded and not yet opened, and opening a message clears it', async ({ page }) => {
    await signIn(page, member, 'app.html');
    await expect(page.locator('#mail-count'), 'two forwarded messages are unread; the denied one and the one the member wrote are not')
      .toHaveText('2', { timeout: 20_000 });
    await openScreen(page, 'mailbox');
    await expect(page.locator('#mailbox-list')).toContainText(`${TAG} first`, { timeout: 20_000 });
    await waitForListSettled(page, '#mailbox-list');
    await expect(page.locator('#mail-count'), 'looking at the list reads nothing: a message counts only when it is opened').toHaveText('2');
    await openMailboxMessage(page, `${TAG} first`);
    await expect(page.locator('#mail-count'), 'opening one message clears one').toHaveText('1', { timeout: 20_000 });
    await openMailboxMessage(page, `${TAG} second`);
    await expect(page.locator('#mail-count'), 'opening the other clears the last').toBeHidden({ timeout: 20_000 });
    const reads = await query(`select count(*)::int as n from public.message_reads where user_id = $1`, [member.profileId]);
    expect(reads.rows[0].n, 'two read records, none for the denied message').toBe(2);

    // A reload asks the database again, and the number stays cleared.
    await page.reload();
    await expect(page.locator('#user-name')).not.toBeEmpty({ timeout: 20_000 });
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#mail-count'), 'it stays cleared after a reload').toBeHidden();
  });

  test('Item112 Notifications shows the four kinds and never mail, and the bell counts only those', async ({ page }) => {
    // The member's unread notices of the four kinds: the two seeded above, plus the 'registration_approved' notice the database
    // wrote when the fixture approved the account (sql/002). The two unread mail notices are NOT among them.
    const unread = await unreadOfTheFour(member);
    expect(unread, 'the two seeded notices and the fixture\'s own registration notice').toBe(3);
    const mailUnread = (await query(
      `select count(*)::int as n from public.notifications where user_id = $1 and is_read = false and type in ('message_forwarded', 'message_reply')`,
      [member.profileId])).rows[0].n;
    expect(mailUnread, 'two unread mail notices exist, so leaving them out of the number means something').toBe(2);
    await signIn(page, member, 'app.html');
    await expect(page.locator('#notif-count'), 'only the unread notices of the four kinds count; the two mail notices do not')
      .toHaveText(String(unread), { timeout: 20_000 });
    await page.click('#bell');
    const list = page.locator('#notifications-list');
    for (const shown of ['match unread', 'reminder unread', 'status read', 'approved read']) {
      await expect(list, `the page shows: ${shown}`).toContainText(`${TAG} ${shown}`, { timeout: 20_000 });
    }
    await expect(list, 'no mail on the Notifications page').not.toContainText(`${TAG} mail unread`);
    await expect(list, 'nor the notice that the Operator replied').not.toContainText(`${TAG} reply unread`);
  });
});
