// Item205: a member is never sent the code of the member who wrote to them (owner, 30 Dec 2026; sql/120).
'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen } = require('./helpers/session');
const { query } = require('../../scripts/db');

const QUESTION = 'E2E item205 a question from another member.';
let operator, writer, receiver;

test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  operator = await createAccount({ label: 'i205op', role: 'operator', status: 'approved' });
  writer = await createAccount({ label: 'i205wr', role: 'participant', status: 'approved' });
  receiver = await createAccount({ label: 'i205re', role: 'participant', status: 'approved' });
  const id = (await query(`insert into public.messages (sender_id, body, status) values ($1, $2, 'forwarded') returning id`, [writer.profileId, QUESTION])).rows[0].id;
  await query('insert into public.message_forward_log (message_id, operator_id, to_user_id) values ($1, $2, $3)', [id, operator.profileId, receiver.profileId]);
});

test.afterAll(async () => { await cleanup(); });

test('Item205 the receiver of a message is refused the code of its writer, and the Mailbox still works', async ({ page }) => {
  await signIn(page, receiver);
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
