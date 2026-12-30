// Item202: a member who is suspended or on hold while their page is still open is shut out from that moment (owner, 30 Dec 2026; sql/117).
'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen } = require('./helpers/session');
const { query } = require('../../scripts/db');

let operator, member, other, listing;

test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  operator = await createAccount({ label: 'i202op', role: 'operator', status: 'approved' });
  member = await createAccount({ label: 'i202me', role: 'participant', status: 'approved' });
  other = await createAccount({ label: 'i202ot', role: 'participant', status: 'approved' });
  listing = (await query(
    `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number)
     values ($1, 'sell', 'Copper Cathodes', 100, 'Metric tons', 'FOB', 'Chile', 'available', public.next_reference('sell')) returning id, reference_number`, [member.profileId])).rows[0];
  const { rows } = await query(`insert into public.messages (sender_id, listing_id, body) values ($1, $2, 'E2E item202 received') returning id`, [other.profileId, listing.id]);
  await query(`insert into public.message_forward_log (message_id, operator_id, to_user_id) values ($1, $2, $3)`, [rows[0].id, operator.profileId, member.profileId]);
});

test.afterAll(async () => { await cleanup(); });

/** What the member's own open page gets, through its own connection and session. */
const tries = (page) => page.evaluate(async ({ id, me }) => {
  const n = async (q) => ((await q).data || []).length;
  return {
    listings: await n(myplatform.from('listings').select('id')),
    messages: await n(myplatform.from('messages').select('id')),
    company: await n(myplatform.from('profiles').update({ company: 'Changed by an open page' }).eq('id', me).select('id')),
    removed: await n(myplatform.from('listings').delete().eq('id', id).select('id')),
  };
}, { id: listing.id, me: member.profileId });
const setStatus = (status) => query('update public.profiles set status = $2 where id = $1', [member.profileId, status]);

test('Item202 an open page is locked the moment its member is suspended or put on hold, and nothing of theirs is lost', async ({ page }) => {
  await signIn(page, member);
  await openScreen(page, 'my-listings');
  await expect(page.locator('#screen-my-listings'), 'CONTROL: the page is open on their own listing').toContainText(listing.reference_number, { timeout: 15_000 });
  const before = (await query('select to_jsonb(l) as l from public.listings l where id = $1', [listing.id])).rows[0].l;

  for (const status of ['suspended', 'removed']) {
    await setStatus(status);
    expect(await tries(page), status).toEqual({ listings: 0, messages: 0, company: 0, removed: 0 });
  }
  await setStatus('suspended');
  await page.reload();
  await expect(page, 'using the page again signs them out, with the reason').toHaveURL(/blocked=suspended/, { timeout: 20_000 });

  await setStatus('approved');
  expect((await query('select to_jsonb(l) as l from public.listings l where id = $1', [listing.id])).rows[0].l, 'the listing is untouched').toEqual(before);
  await signIn(page, member);
  await openScreen(page, 'my-listings');
  await expect(page.locator('#screen-my-listings')).toContainText(listing.reference_number, { timeout: 15_000 });
});
