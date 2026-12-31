// Item78: the Operator cannot edit a message. A message with contact details is
// shown with them in red, cannot be forwarded, and the member is asked to
// rewrite it; the original is never delivered and stays in the Operator-only
// log. A message that breaks the rule on respectful communication (Terms, section 7; owner, 29 Dec 2026) is sent back the
// same way with its own reason, in the member's language. A clean message is forwarded unchanged.
//
// Written in the same change as the feature. It has NOT been run against the
// live project yet: the browser suite needs .env. Until it passes, the checklist
// row stays unproven.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen } = require('./helpers/session');
const { query } = require('../../scripts/db');

const OWNER = { first_name: 'Item78', last_name: 'Ownerson', company: 'Ownerson Metals', phone: '+32471578001' };
const BUYER = { first_name: 'Item78', last_name: 'Buyerly', company: 'Buyerly Trading', phone: '+32471578002' };

const ORIGINAL = 'E2E item78 enquiry: call me on +32 471 578 999 or write to buyer78@example.com about the copper.';
const CLEAN = 'E2E item78 clean enquiry: is the copper available for March delivery?';
const REWRITE = 'Your message could not be forwarded because it contains contact details. Please send it again without them. All communication stays within MyPlatform until an introduction is made.';

const INSULT = 'E2E item78 insult: you are a liar and a thief, that price is a joke.';
const INSULT_ES = 'E2E item78 insulto: usted es un mentiroso y un ladron.';
const RESPECT = 'Your message could not be forwarded because it does not meet the respectful communication requirements in section 7 of the Terms. Please submit a revised message in a professional and businesslike manner.';
const RESPECT_ES = 'Su mensaje no se ha podido transmitir porque no cumple los requisitos de comunicación respetuosa de la sección 7 de los Términos.';

let operator, owner, buyer, buyerEs, listingRef;

test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  operator = await createAccount({ label: 'i78op', role: 'operator', status: 'approved' });
  owner    = await createAccount({ label: 'i78ow', role: 'participant', status: 'approved', meta: OWNER });
  buyer    = await createAccount({ label: 'i78by', role: 'participant', status: 'approved', meta: BUYER });

  buyerEs  = await createAccount({ label: 'i78es', role: 'participant', status: 'approved',
    meta: { first_name: 'Item78', last_name: 'Compradora', company: 'Compradora SA', phone: '+32471578003' } });
  await query(`update public.profiles set language = 'es' where id = $1`, [buyerEs.profileId]);

  const { rows } = await query(
    `insert into public.listings
       (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number)
     values ($1, 'sell', 'Copper Cathodes', 100, 'Metric tons', 'FOB', 'Chile', 'available',
             public.next_reference('sell'))
     returning reference_number`,
    [owner.profileId]
  );
  listingRef = rows[0].reference_number;
  for (const [body, from] of [[ORIGINAL, buyer], [CLEAN, buyer], [INSULT, buyer], [INSULT_ES, buyerEs]]) {
    await query(
      `insert into public.messages (sender_id, listing_id, body, status)
       values ($1, (select id from public.listings where reference_number = $2), $3, 'pending_review')`,
      [from.profileId, listingRef, body]
    );
  }
});

test.afterAll(async () => { await cleanup(); });

test('Item78 a message with contact details is red, cannot be forwarded, and the member is asked to rewrite it', async ({ page }) => {
  await signIn(page, operator, 'operator.html');
  await openScreen(page, 'mailbox');

  const row = page.locator('#operator-mailbox-list .list-row', { hasText: ORIGINAL });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.locator('[data-forward]').click();
  await expect(page.locator('#forward-modal')).toBeVisible();

  // The Operator cannot edit the message.
  await expect(page.locator('#forward-edit')).toHaveAttribute('readonly', '');

  // The contact details are shown in red; Forward is disabled; the rewrite button is ready with its reason.
  await expect(page.locator('#forward-preview mark.contact-flag')).toHaveCount(2);
  await expect(page.locator('#forward-confirm-btn')).toBeDisabled();
  await expect(page.locator('#forward-rewrite-reason')).toHaveValue('contact');
  await expect(page.locator('#forward-rewrite-btn')).toBeEnabled();

  await page.click('#forward-rewrite-btn');
  await expect(page.locator('#forward-modal')).toBeHidden({ timeout: 15_000 });

  // The member receives exactly the fixed text, as a reply to the original.
  await expect.poll(async () => {
    const r = await query(
      `select count(*)::int n from public.messages m
         join public.message_forward_log mfl on mfl.message_id = m.id
        where m.body = $1 and mfl.to_user_id = $2
          and m.in_reply_to = (select id from public.messages where body = $3)`,
      [REWRITE, buyer.profileId, ORIGINAL]
    );
    return r.rows[0].n;
  }, { timeout: 20_000 }).toBe(1);

  // The original was never delivered to anyone, and is marked so it stays out.
  const { rows: delivered } = await query(
    `select count(*)::int n from public.message_forward_log mfl
       join public.messages m on m.id = mfl.message_id
      where m.body = $1`,
    [ORIGINAL]
  );
  expect(delivered[0].n).toBe(0);
  const { rows: status } = await query(
    `select status from public.messages where body = $1`, [ORIGINAL]
  );
  expect(status[0].status).toBe('denied');
  await page.reload();
  // After a reload the tab buttons are wired only once the console has finished
  // starting (the same race signIn() waits out: js/operator.js fills #user-name
  // in the block that calls wireTabs()). A click before that is dropped, and the
  // Mailbox never opens - which is what failed here, not the feature.
  await expect(page.locator('#user-name')).not.toBeEmpty({ timeout: 20_000 });
  await openScreen(page, 'mailbox');
  const denied = page.locator('#operator-mailbox-list .list-row', { hasText: ORIGINAL });
  await expect(denied.locator('.badge')).toHaveText('Denied');
  await expect(denied.locator('[data-forward], [data-reply]')).toHaveCount(0);

  // The Operator-only log holds the original body.
  const { rows: logged } = await query(
    `select count(*)::int n from public.activity_log
      where action = 'message_rewrite_requested' and details->>'original_body' = $1`,
    [ORIGINAL]
  );
  expect(logged[0].n).toBe(1);
});

test('Item78 a clean message is forwarded unchanged to the owner', async ({ page }) => {
  await signIn(page, operator, 'operator.html');
  await openScreen(page, 'mailbox');

  const row = page.locator('#operator-mailbox-list .list-row', { hasText: CLEAN });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.locator('[data-forward]').click();
  await expect(page.locator('#forward-modal')).toBeVisible();

  await expect(page.locator('#forward-preview mark.contact-flag')).toHaveCount(0);
  await expect(page.locator('#forward-confirm-btn')).toBeEnabled();
  // No reason chosen: the member cannot be asked to rewrite. And the "Please reconcile" button is gone (owner, 29 Dec 2026).
  await expect(page.locator('#forward-rewrite-reason')).toHaveValue('');
  await expect(page.locator('#forward-rewrite-btn')).toBeDisabled();
  await expect(page.locator('#forward-modal')).not.toContainText(/reconcile/i);
  await page.click('#forward-confirm-btn');
  await expect(page.locator('#forward-modal')).toBeHidden({ timeout: 15_000 });

  await expect.poll(async () => {
    const r = await query(
      `select count(*)::int n from public.message_forward_log mfl
         join public.messages m on m.id = mfl.message_id
        where m.body = $1 and mfl.to_user_id = $2`,
      [CLEAN, owner.profileId]
    );
    return r.rows[0].n;
  }, { timeout: 20_000 }).toBe(1);
});

test('Item78 a message that breaks the rule on respectful communication is sent back with that reason, in the member\'s language', async ({ page }) => {
  await signIn(page, operator, 'operator.html');
  await openScreen(page, 'mailbox');
  for (const [body, sender, reply] of [[INSULT, buyer, RESPECT], [INSULT_ES, buyerEs, RESPECT_ES]]) {
    const row = page.locator('#operator-mailbox-list .list-row', { hasText: body });
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.locator('[data-forward]').click();
    await expect(page.locator('#forward-rewrite-btn')).toBeDisabled();
    await page.selectOption('#forward-rewrite-reason', 'respect');
    await page.click('#forward-rewrite-btn');
    await expect(page.locator('#forward-modal')).toBeHidden({ timeout: 15_000 });
    await expect.poll(async () => (await query(
      `select m.body from public.messages m join public.message_forward_log mfl on mfl.message_id = m.id
        where mfl.to_user_id = $1 and m.in_reply_to = (select id from public.messages where body = $2)`,
      [sender.profileId, body])).rows.map((r) => r.body.startsWith(reply)), { timeout: 20_000 }).toEqual([true]);
    const { rows } = await query(
      `select m.status, (select count(*)::int from public.message_forward_log f where f.message_id = m.id) as delivered,
              (select details->>'reason' from public.activity_log where action = 'message_rewrite_requested' and details->>'original_body' = m.body) as reason
         from public.messages m where m.body = $1`, [body]);
    expect(rows[0]).toEqual({ status: 'denied', delivered: 0, reason: 'respect' });
  }
});

test('Item213 a message with an amount and dates can be forwarded; with a phone number next to them it cannot @checklist', async ({ page }) => {
  const honest = 'E2E item213: we can take 10000-15000 MT per month, shipment 15.01.2027 - 28.02.2027.';
  const hidden = 'E2E item213: we can take 10000-15000 MT per month, ring 0471 578 99 92.';
  for (const body of [honest, hidden]) {
    await query(
      `insert into public.messages (sender_id, listing_id, body, status)
       values ($1, (select id from public.listings where reference_number = $2), $3, 'pending_review')`,
      [buyer.profileId, listingRef, body]
    );
  }
  await signIn(page, operator, 'operator.html');
  await openScreen(page, 'mailbox');

  await page.locator('#operator-mailbox-list .list-row', { hasText: hidden }).locator('[data-forward]').click();
  await expect(page.locator('#forward-preview mark.contact-flag')).toHaveText(['0471 578 99 92']);
  await expect(page.locator('#forward-confirm-btn')).toBeDisabled();
  await page.click('#forward-cancel-btn');

  await page.locator('#operator-mailbox-list .list-row', { hasText: honest }).locator('[data-forward]').click();
  await expect(page.locator('#forward-preview mark.contact-flag')).toHaveCount(0);
  await expect(page.locator('#forward-confirm-btn')).toBeEnabled();
});
