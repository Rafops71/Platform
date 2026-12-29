// Item201: ignoring a member's message asks for a reason, keeps it in the Operator-only log, and tells the sender nothing
// (Terms, section 7; owner, 29 Dec 2026).
'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen } = require('./helpers/session');
const { query } = require('../../scripts/db');

const TO_MEMBER = 'E2E item201 to a member: you are a crook.';
const TO_OPERATOR = 'E2E item201 to the Operator: thank you, all is clear.';
const UNLOGGED = 'E2E item201 whose reason cannot be saved.';
let operator, owner, sender;

test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  operator = await createAccount({ label: 'i201op', role: 'operator', status: 'approved' });
  owner = await createAccount({ label: 'i201ow', role: 'participant', status: 'approved' });
  sender = await createAccount({ label: 'i201se', role: 'participant', status: 'approved' });
  const { rows } = await query(
    `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number)
     values ($1, 'sell', 'Copper Cathodes', 100, 'Metric tons', 'FOB', 'Chile', 'available', public.next_reference('sell')) returning id`, [owner.profileId]);
  for (const [body, listing] of [[TO_MEMBER, rows[0].id], [TO_OPERATOR, null], [UNLOGGED, rows[0].id]]) {
    await query(`insert into public.messages (sender_id, listing_id, body, status) values ($1, $2, $3, 'pending_review')`, [sender.profileId, listing, body]);
  }
});

test.afterAll(async () => { await cleanup(); });

const state = async (body) => (await query(
  `select m.status, (select count(*)::int from public.message_forward_log f where f.message_id = m.id) as delivered,
          (select json_agg(details->>'reason') from public.activity_log where action = 'message_ignored' and details->>'message_id' = m.id::text) as reasons,
          (select count(*)::int from public.messages r where r.in_reply_to = m.id) as replies
     from public.messages m where m.body = $1`, [body])).rows[0];

test('Item201 a message is ignored only with a reason, which is logged, and the sender is told nothing', async ({ page, browser }) => {
  await signIn(page, operator, 'operator.html');
  await openScreen(page, 'mailbox');
  const row = (body) => page.locator('#operator-mailbox-list .list-row', { hasText: body });
  const modal = page.locator('#ignore-modal');

  await expect(row(TO_MEMBER)).toBeVisible({ timeout: 15_000 });
  await row(TO_MEMBER).locator('[data-ignore]').click();
  await expect(modal).toContainText(TO_MEMBER);
  await expect(page.locator('#ignore-confirm-btn'), 'no reason yet').toBeDisabled();
  await expect(page.locator('#ignore-reason option:not([disabled])'), 'a message for a member has the three reasons of section 7').toHaveCount(4);
  await page.click('#ignore-cancel-btn');
  await expect(modal).toBeHidden();
  expect(await state(TO_MEMBER), 'pressing Ignore and then Cancel changes nothing').toEqual({ status: 'pending_review', delivered: 0, reasons: null, replies: 0 });

  for (const [body, reason] of [[TO_MEMBER, 'respect'], [TO_OPERATOR, 'operator_only']]) {
    await row(body).locator('[data-ignore]').click();
    await page.selectOption('#ignore-reason', reason);
    await page.click('#ignore-confirm-btn');
    await expect(modal).toBeHidden({ timeout: 15_000 });
    expect(await state(body)).toEqual({ status: 'ignored', delivered: 0, reasons: [reason], replies: 0 });
  }

  const member = await browser.newContext();
  const theirs = await member.newPage();
  await signIn(theirs, sender);
  await openScreen(theirs, 'mailbox');
  await expect(theirs.locator('#screen-mailbox')).toContainText(TO_MEMBER, { timeout: 15_000 });
  await expect(theirs.locator('#screen-mailbox')).not.toContainText(/ignored/i);
  await member.close();
});

test('Item201 when the reason cannot be saved, the message is not ignored', async ({ page }) => {
  await signIn(page, operator, 'operator.html');
  await openScreen(page, 'mailbox');
  await page.route('**/rest/v1/rpc/record_activity', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"no"}' }));
  await page.locator('#operator-mailbox-list .list-row', { hasText: UNLOGGED }).locator('[data-ignore]').click();
  await page.selectOption('#ignore-reason', 'contact');
  await page.click('#ignore-confirm-btn');
  await expect(page.locator('.toast-error').last()).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => state(UNLOGGED), { timeout: 15_000 }).toEqual({ status: 'pending_review', delivered: 0, reasons: null, replies: 0 });
});
