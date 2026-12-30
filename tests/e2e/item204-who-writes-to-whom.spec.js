// Item204: the Operator sees who writes to whom, in the Mailbox, in the Forward window and on a match (owner, 30 Dec 2026).
'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen } = require('./helpers/session');
const { query } = require('../../scripts/db');

const ASK = 'E2E item204 the question.';
const ANSWER = 'E2E item204 the answer.';
let operator, owner, sender, sellRef, buyRef, ownerLabel, senderLabel;

test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  operator = await createAccount({ label: 'i204op', role: 'operator', status: 'approved' });
  owner = await createAccount({ label: 'i204ow', role: 'participant', status: 'approved' });
  sender = await createAccount({ label: 'i204se', role: 'participant', status: 'approved' });
  // A company with HTML in it: what a member typed must be shown, never run.
  await query(`update public.profiles set first_name = 'Olga', last_name = 'Owner', company = 'Owner <b>Metals</b>' where id = $1`, [owner.profileId]);
  await query(`update public.profiles set first_name = 'Sven', last_name = 'Sender', company = 'Sender Trading', job_title = 'Head of Trading' where id = $1`, [sender.profileId]);
  ownerLabel = 'Owner <b>Metals</b> · Olga Owner · Seller';
  senderLabel = 'Sender Trading · Sven Sender · Buyer';
  const listing = async (who, type, role) => (await query(
    `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, destination, status, reference_number, poster_role)
     values ($1, $2, 'Copper Cathodes', 100, 'Metric tons', 'FOB', 'Chile', 'Rotterdam', 'available', public.next_reference($2), $3) returning id, reference_number`,
    [who.profileId, type, role])).rows[0];
  const sell = await listing(owner, 'sell', 'broker');
  const buy = await listing(sender, 'buy', 'mandated');
  sellRef = sell.reference_number; buyRef = buy.reference_number;
  const { rows } = await query(`insert into public.messages (sender_id, listing_id, body, status, created_at) values ($1, $2, $3, 'pending_review', now() - interval '1 minute') returning id`, [sender.profileId, sell.id, ASK]);
  await query(`insert into public.messages (sender_id, listing_id, in_reply_to, body, status) values ($1, $2, $3, $4, 'pending_review')`, [owner.profileId, sell.id, rows[0].id, ANSWER]);
  await query(`insert into public.matches (listing_a_id, listing_b_id, score) select $1, $2, 'high'
                where not exists (select 1 from public.matches where listing_a_id in ($1, $2) and listing_b_id in ($1, $2))`, [sell.id, buy.id]);
});

test.afterAll(async () => { await cleanup(); });

test('Item204 the Operator sees who writes to whom, and the members do not', async ({ page, browser }) => {
  await signIn(page, operator, 'operator.html');
  await openScreen(page, 'mailbox');
  const row = (body) => page.locator('#operator-mailbox-list .list-row', { hasText: body });
  await expect(row(ASK).locator('[data-parties]')).toHaveText(`From: ${senderLabel} · Head of TradingTo: ${ownerLabel} · Broker`, { timeout: 15_000 });
  await expect(row(ANSWER).locator('[data-parties]'), 'the answer goes the other way').toHaveText(`From: ${ownerLabel} · BrokerTo: ${senderLabel} · Head of Trading`);

  await row(ANSWER).locator('[data-forward]').click();
  await expect(page.locator('#forward-target-info')).toContainText(`From: ${ownerLabel} · Broker`);
  await expect(page.locator('#forward-target-info')).toContainText(`To: ${senderLabel} · Head of Trading`);
  await page.click('#forward-cancel-btn');

  await openScreen(page, 'matches');
  const match = page.locator('#matches-list .list-row', { hasText: sellRef }).filter({ hasText: buyRef }).first();
  await expect(match.locator('[data-parties]')).toContainText(`${sellRef}: ${ownerLabel} · Broker`, { timeout: 15_000 });
  await expect(match.locator('[data-parties]')).toContainText(`${buyRef}: ${senderLabel} · Mandated intermediary`);

  // The other side of the same rule: forward the question, and its receiver learns nothing about the writer.
  await openScreen(page, 'mailbox');
  await row(ASK).locator('[data-forward]').click();
  await page.click('#forward-confirm-btn');
  await expect(page.locator('#forward-modal')).toBeHidden({ timeout: 15_000 });
  const member = await browser.newContext();
  const theirs = await member.newPage();
  // Not only the screen: nothing the database sends to the receiver's browser may carry the writer's name, company or address.
  const received = [];
  theirs.on('response', (r) => { if (r.url().includes('/rest/v1/')) received.push(r.text().catch(() => '')); });
  await signIn(theirs, owner);
  await openScreen(theirs, 'mailbox');
  await expect(theirs.locator('#screen-mailbox')).toContainText(ASK, { timeout: 15_000 });
  await expect(theirs.locator('#screen-mailbox')).not.toContainText(/Sven|Sender Trading/);
  const wire = (await Promise.all(received)).join('\n');
  expect(wire, 'the message itself did arrive').toContain(ASK);
  for (const secret of ['Sven', 'Sender Trading', 'Head of Trading', sender.email]) expect(wire).not.toContain(secret);
  await member.close();
});
