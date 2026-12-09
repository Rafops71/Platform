// Item143 (MUST NOT): a member is emailed only when the Operator replies or forwards, with no content, and a test account is never emailed
// (owner, 8 Dec 2026, Block 4). The positive email (Item144) cannot reach a test account by design; it is proven in sql/tests/62 against real-looking
// addresses in the throwaway database. Written, not yet run: needs CI.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured, RUN_TAG } = require('./helpers/fixtures');
const { query } = require('../../scripts/db');

let operator, member;
const SENTENCE = /^(You have a new message on MyPlatform\.|Tiene un mensaje nuevo en MyPlatform\.)/;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  assertConfigured();
  await cleanup();
  operator = await createAccount({ label: 'mmop', role: 'operator', status: 'approved' });
  member = await createAccount({ label: 'mmmember', role: 'participant', status: 'approved' });
});
test.afterAll(async () => { await cleanup(); });

const sentToMember = async () => (await query(`select count(*)::int n from public.email_outbox where to_email = $1 and body_text ~ '^(You have a new message|Tiene un mensaje nuevo)'`, [member.email])).rows[0].n;

test('Item143 the Operator forwarding or replying to a test account queues no email for it, and the member\'s own message mails the member nothing', async () => {
  const own = await query(`insert into public.messages (sender_id, body, status) values ($1, $2, 'pending_review') returning id`, [member.profileId, `Own ${RUN_TAG}`]);
  expect(own.rows.length).toBe(1);
  const fwd = await query(`insert into public.messages (sender_id, body, status) values ($1, $2, 'forwarded') returning id`, [operator.profileId, `Fwd ${RUN_TAG}`]);
  await query(`insert into public.message_forward_log (message_id, operator_id, to_user_id) values ($1, $2, $3)`, [fwd.rows[0].id, operator.profileId, member.profileId]);
  expect(await sentToMember(), 'a test account was emailed').toBe(0);
  const all = await query(`select body_text from public.email_outbox where body_text ~ '^(You have a new message|Tiene un mensaje nuevo)' and to_email like '%' || $1 || '%'`, [RUN_TAG.toLowerCase()]);
  for (const r of all.rows) expect(r.body_text).toMatch(SENTENCE);
});
