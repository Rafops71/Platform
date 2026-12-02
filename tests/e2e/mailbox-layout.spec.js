// The Mailbox: list on the left, the opened message on the right, search, unread marking, phone view
// (owner, 1 Dec 2026; docs/AGREED-2026-11-30-listing-documents-lines.md, items 30, 31, 38; look: docs/STYLE-CHOSEN-2026-12-01.md).
//
//   Item121 The list is on the left and the opened message on the right (full text, translation, Reply); the search box narrows
//           the list, and says so when nothing matches
//   Item122 Unread rows are pale blue with a filled dot, read rows white with an empty circle; opening a message makes it read,
//           lowers the number by the Mailbox title and the one in the menu by one, and it stays read after a reload; a message
//           the member wrote is never unread
//   Item123 On a phone the list fills the screen, a tap opens the message full screen, "← Back" returns, nothing scrolls sideways
//   Item124 The two removed lines appear nowhere on the member's screens (MUST NOT)
//
// Rows are found by text that carries this run's tag, never by position: other specs run at the same time on the other worker.

'use strict';

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured, RUN_TAG } = require('./helpers/fixtures');
const { signIn, openScreen, waitForListSettled, openMailboxMessage } = require('./helpers/session');
const { query } = require('../../scripts/db');

const TAG = `mbxl ${RUN_TAG}`;
const ROOT = path.join(__dirname, '..', '..');
let member, sender, operator;

test.describe('mailbox layout', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    assertConfigured();
    await cleanup();
    member = await createAccount({ label: 'mbxmem', role: 'participant', status: 'approved',
      meta: { first_name: 'Maren', last_name: 'Mailfield', company: 'Mailfield Metals', phone: '+32471559061' } });
    sender = await createAccount({ label: 'mbxsnd', role: 'participant', status: 'approved',
      meta: { first_name: 'Sasha', last_name: 'Sendmore', company: 'Sendmore Trading', phone: '+32471559062' } });
    operator = await createAccount({ label: 'mbxop', role: 'operator', status: 'approved' });
    const msg = async (from, body, status) => (await query(
      `insert into public.messages (sender_id, body, status) values ($1, $2, $3) returning id`, [from, body, status])).rows[0].id;
    const m1 = await msg(sender.profileId, `${TAG} alpha copper offer`, 'forwarded');
    const m2 = await msg(sender.profileId, `${TAG} beta zinc offer`, 'forwarded');
    for (const id of [m1, m2]) {
      await query(`insert into public.message_forward_log (message_id, operator_id, to_user_id) values ($1, $2, $3)`,
        [id, operator.profileId, member.profileId]);
    }
    await query(`update public.message_forward_log set translation = $2, translation_lang = 'en' where message_id = $1`,
      [m1, `${TAG} alpha translated below`]);
    await msg(member.profileId, `${TAG} gamma written by the member`, 'pending_review');
  });

  test.afterAll(async () => { await cleanup(); });

  const rows = (page) => page.locator('#mailbox-list .mail-row');

  test('Item121 the list is on the left, the opened message on the right, and the search narrows the list', async ({ page }) => {
    await signIn(page, member, 'app.html');
    await openScreen(page, 'mailbox');
    await expect(rows(page).filter({ hasText: TAG })).toHaveCount(3, { timeout: 20_000 });
    await waitForListSettled(page, '#mailbox-list');
    const box = async (sel) => page.locator(sel).evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.x, w: r.width, y: r.y }; });
    const list = await box('#mailbox-list');
    const reader = await box('#mailbox-reader');
    expect(list.x + list.w, 'the list is to the left of the message pane').toBeLessThanOrEqual(reader.x + 1);
    await expect(page.locator('#mailbox-reader'), 'nothing is opened until the member opens it').toHaveText('');

    const opened = await openMailboxMessage(page, `${TAG} alpha copper offer`);
    await expect(opened).toContainText(`${TAG} alpha copper offer`);
    await expect(opened.locator('[data-forward-translation]')).toHaveText(`${TAG} alpha translated below`);
    await expect(opened.locator('[data-reply]'), 'a received message can be answered').toBeVisible();
    const after = await box('#mailbox-reader');
    expect(after.x, 'the message is on the right').toBeGreaterThan(list.x + list.w - 2);

    await page.fill('#mailbox-search', 'zinc');
    await expect(rows(page).filter({ hasText: TAG })).toHaveCount(1);
    await expect(rows(page).filter({ hasText: 'zinc' })).toHaveCount(1);
    await page.fill('#mailbox-search', `${TAG} nothing like this`);
    await expect(page.locator('#mailbox-list')).toContainText('No message matches.');
    await page.fill('#mailbox-search', '');
    await expect(rows(page).filter({ hasText: TAG })).toHaveCount(3);

    // A message the member wrote opens too, and has no Reply.
    const own = await openMailboxMessage(page, `${TAG} gamma written by the member`);
    await expect(own.locator('[data-reply]')).toHaveCount(0);
  });

  test('Item122 unread is blue with a filled dot, opening makes it read, the numbers drop by one, and it stays read after a reload', async ({ page }) => {
    // The first test opened a message of this member's: start from nothing read, so the numbers are the seeded ones.
    await query(`delete from public.message_reads where user_id = $1`, [member.profileId]);
    await signIn(page, member, 'app.html');
    await expect(page.locator('#mail-count')).toHaveText('2', { timeout: 20_000 });
    await openScreen(page, 'mailbox');
    await expect(rows(page).filter({ hasText: TAG })).toHaveCount(3, { timeout: 20_000 });
    await waitForListSettled(page, '#mailbox-list');
    await expect(page.locator('#mailbox-unread')).toHaveText('2');
    const alpha = rows(page).filter({ hasText: 'alpha copper' });
    const gamma = rows(page).filter({ hasText: 'gamma written' });
    await expect(alpha, 'unread').toHaveClass(/unread/);
    await expect(gamma, 'a message the member wrote is never unread').not.toHaveClass(/unread/);
    const look = (loc) => loc.evaluate((el) => {
      const cs = getComputedStyle(el); const dot = getComputedStyle(el.querySelector('.mail-dot'));
      return { bg: cs.backgroundColor, edge: cs.borderLeftColor, dot: dot.backgroundColor };
    });
    const unread = await look(alpha);
    const read = await look(gamma);
    expect(unread.bg, 'unread rows are tinted, read rows white').not.toBe(read.bg);
    expect(read.bg).toBe('rgb(255, 255, 255)');
    expect(unread.dot, 'unread: the dot is filled').not.toBe('rgba(0, 0, 0, 0)');
    expect(read.dot, 'read: the circle is empty').toBe('rgba(0, 0, 0, 0)');

    await openMailboxMessage(page, `${TAG} alpha copper offer`);
    await expect(alpha).not.toHaveClass(/unread/);
    await expect(page.locator('#mailbox-unread')).toBeVisible();   // shown-by: one message is still unread, so the badge is drawn
    await expect(page.locator('#mailbox-unread')).toHaveText('1');
    await expect(page.locator('#mail-count')).toBeVisible();   // shown-by: the menu's number is drawn while one is unread
    await expect(page.locator('#mail-count')).toHaveText('1', { timeout: 20_000 });
    const reads = await query(`select count(*)::int as n from public.message_reads where user_id = $1`, [member.profileId]);
    expect(reads.rows[0].n, 'one read record, for the one opened').toBe(1);

    await page.reload();
    await expect(page.locator('#user-name')).not.toBeEmpty({ timeout: 20_000 });
    await openScreen(page, 'mailbox');
    await expect(rows(page).filter({ hasText: TAG })).toHaveCount(3, { timeout: 20_000 });
    await waitForListSettled(page, '#mailbox-list');
    await expect(rows(page).filter({ hasText: 'alpha copper' })).not.toHaveClass(/unread/);
    await expect(rows(page).filter({ hasText: 'beta zinc' })).toHaveClass(/unread/);
    await expect(page.locator('#mailbox-unread')).toHaveText('1');
  });

  test('Item123 on a phone the list fills the screen, a tap opens the message full screen, and Back returns', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await signIn(page, member, 'app.html');
    await openScreen(page, 'mailbox');
    await expect(rows(page).filter({ hasText: TAG })).toHaveCount(3, { timeout: 20_000 });
    await waitForListSettled(page, '#mailbox-list');
    const width = () => page.evaluate(() => ({ vw: document.documentElement.clientWidth, sw: document.documentElement.scrollWidth }));
    const listBox = await page.locator('#mailbox-list').boundingBox();
    expect(listBox.width, 'the list takes the width of the screen').toBeGreaterThan(390 * 0.8);
    await expect(page.locator('#mailbox-reader'), 'the message pane is not shown beside the list').toBeHidden();
    let w = await width();
    expect(w.sw, 'no sideways scroll on the list').toBeLessThanOrEqual(w.vw + 1);

    await rows(page).filter({ hasText: 'beta zinc' }).click();
    const reader = page.locator('#mailbox-reader');
    await expect(reader).toBeVisible();
    await expect(reader).toContainText(`${TAG} beta zinc offer`);
    await expect(page.locator('#mailbox-list'), 'the list gives way to the message').toBeHidden();
    const readerBox = await reader.boundingBox();
    expect(readerBox.width, 'the message takes the width of the screen').toBeGreaterThan(390 * 0.8);
    w = await width();
    expect(w.sw, 'no sideways scroll on the message').toBeLessThanOrEqual(w.vw + 1);
    const back = page.locator('[data-mailbox-back]');
    await expect(back).toHaveText('← Back');
    const bb = await back.boundingBox();
    expect(bb.height, 'a thumb can hit it').toBeGreaterThanOrEqual(40);
    await back.click();
    await expect(page.locator('#mailbox-list')).toBeVisible();
    await expect(reader).toBeHidden();
  });

  test('Item124 the two removed lines appear nowhere on the member\'s screens', async ({ page }) => {
    const gone = ['All messages go through the Operator', 'no direct contact between participants',
      'Your message goes to the Operator', 'who will forward it anonymously'];
    for (const f of ['app.html', 'js/i18n.js']) {
      const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
      for (const line of gone) expect(text, `${f} still carries: ${line}`).not.toContain(line);
      expect(text, `${f} still carries a key for them`).not.toMatch(/mailbox\.intro|contact\.intro/);
    }
    await signIn(page, member, 'app.html');
    await openScreen(page, 'mailbox');
    await expect(rows(page).filter({ hasText: TAG })).toHaveCount(3, { timeout: 20_000 });
    await (await openMailboxMessage(page, `${TAG} alpha copper offer`)).locator('[data-reply]').click();
    await expect(page.locator('#contact-modal')).toBeVisible();
    const shown = await page.locator('body').innerText();
    for (const line of gone) expect(shown, `a screen shows: ${line}`).not.toContain(line);
  });
});
