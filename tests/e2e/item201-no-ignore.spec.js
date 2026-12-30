// Item201: no message is put away unanswered; Item205: a member is never sent the writer's code (owner, 30 Dec 2026; sql/119).
'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen } = require('./helpers/session');
const { query } = require('../../scripts/db');

const TO_MEMBER = 'E2E item201 for the owner of the listing.';
const QUESTION = 'E2E item201 a question from the Operator.';
const ANSWER = 'E2E item201 the answer to the Operator.';
let operator, owner, sender;

test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  operator = await createAccount({ label: 'i201op', role: 'operator', status: 'approved' });
  owner = await createAccount({ label: 'i201ow', role: 'participant', status: 'approved' });
  sender = await createAccount({ label: 'i201se', role: 'participant', status: 'approved' });
  const listing = (await query(
    `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number)
     values ($1, 'sell', 'Copper Cathodes', 100, 'Metric tons', 'FOB', 'Chile', 'available', public.next_reference('sell')) returning id`, [owner.profileId])).rows[0].id;
  const say = async (who, body, status, replyTo = null) => (await query(
    `insert into public.messages (sender_id, listing_id, in_reply_to, body, status) values ($1, $2, $3, $4, $5) returning id`, [who.profileId, listing, replyTo, body, status])).rows[0].id;
  const first = await say(sender, TO_MEMBER, 'pending_review');
  const asked = await say(operator, QUESTION, 'forwarded', first);
  await query('insert into public.message_forward_log (message_id, operator_id, to_user_id) values ($1, $2, $3)', [asked, operator.profileId, sender.profileId]);
  await say(sender, ANSWER, 'pending_review', asked);
});

test.afterAll(async () => { await cleanup(); });

test('Item201 a message for another member offers Forward and Reply; an answer to the Operator offers Reply alone and does not wait', async ({ page }) => {
  await signIn(page, operator, 'operator.html');
  await openScreen(page, 'mailbox');
  const row = (body) => page.locator('#operator-mailbox-list .list-row', { hasText: body });
  await expect(row(TO_MEMBER).locator('.row button')).toHaveText(['Translate', 'Forward to Owner', 'Reply'], { timeout: 15_000 });
  await expect(row(TO_MEMBER).locator('.badge')).toHaveText(/^Pending Review$/i);
  await expect(row(ANSWER).locator('.row button')).toHaveText(['Translate', 'Reply']);
  await expect(row(ANSWER).locator('.badge')).toHaveText(/^Answer to you$/i);
  await expect(row(ANSWER).locator('[data-parties]')).toContainText('To: the Operator');
  await expect(page.locator('[data-ignore], #ignore-modal')).toHaveCount(0);

  const counted = (await query(
    `select count(*) filter (where m.body = $1)::int as member, count(*) filter (where m.body = $2)::int as answer from public.messages m
      where m.status = 'pending_review' and not exists (select 1 from public.messages q join public.profiles p on p.id = q.sender_id where q.id = m.in_reply_to and p.role = 'operator')`,
    [TO_MEMBER, ANSWER])).rows[0];
  expect(counted, 'the rule itself').toEqual({ member: 1, answer: 0 });
  const waiting = await page.evaluate(async () => (await myplatform.rpc('operator_messages_waiting')));
  expect(waiting.error).toBeNull();
  expect(waiting.data).toBeGreaterThan(0);
});

test('Item205 the receiver of a message is refused the code of its writer, and the Mailbox still works', async ({ page }) => {
  await signIn(page, sender);
  await openScreen(page, 'mailbox');
  await expect(page.locator('#mailbox-list'), 'the received message is there').toContainText(QUESTION, { timeout: 15_000 });
  const out = await page.evaluate(async () => ({
    message: await myplatform.from('messages').select('id,body'),
    writer: await myplatform.from('messages').select('sender_id'),
    everything: await myplatform.from('messages').select('*'),
    operators: await myplatform.rpc('operator_messages'),
  }));
  expect(out.message.data.map((m) => m.body)).toContain(QUESTION);
  for (const refused of [out.writer, out.everything]) { expect(refused.data).toBeNull(); expect(refused.error.code).toBe('42501'); }
  expect(out.operators.data, 'the Operator\'s own way gives a member nothing').toEqual([]);
});
