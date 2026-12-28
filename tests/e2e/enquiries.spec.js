// My enquiries (owner, 8 Dec 2026; docs/AGREED-2026-12-08-my-enquiries.md).
//
//   Item137 My enquiries lists every listing the member pressed Contact on, with its reference number and commodity, and exactly one of
//           two states: "Sent to the Operator" or "The Operator replied"; it shows no counterparty, no refusal and no other Operator
//           decision, and a member sees only their own (MUST NOT)
//
// The messages are written straight into the database in every status the Operator can give; the point is what the member is shown.
// The database half is sql/tests/59.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured, RUN_WORD } = require('./helpers/fixtures');
const { signIn } = require('./helpers/session');
const { query } = require('../../scripts/db');

const COMMODITY = `Enqmetal ${RUN_WORD}`;
const STATUSES = ['pending_review', 'forwarded', 'ignored', 'denied', 'on_hold', 'replied'];
let poster, member, other;
const refs = {};

test.describe('my enquiries', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    assertConfigured();
    await cleanup();
    poster = await createAccount({ label: 'enqpost', role: 'participant', status: 'approved' });
    member = await createAccount({ label: 'enqmem', role: 'participant', status: 'approved' });
    other = await createAccount({ label: 'enqoth', role: 'participant', status: 'approved' });
    for (const status of STATUSES) {
      const l = (await query(
        `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number,
           poster_role, principal_kind, docs_seen, truth_confirmed_at)
         values ($1, 'sell', $2, 120, 'Metric tons', 'CIF', 'Chile', 'available', public.next_reference('sell'), 'principal', 'producer', 'held', now())
         returning id, reference_number`, [poster.profileId, COMMODITY])).rows[0];
      refs[status] = l.reference_number;
      await query(`insert into public.messages (sender_id, listing_id, body, status) values ($1, $2, 'Is this still open?', $3)`, [member.profileId, l.id, status]);
    }
    // Another member's enquiry on one of the same listings: it must never appear for this member.
    const any = (await query(`select id from public.listings where reference_number = $1`, [refs.replied])).rows[0].id;
    await query(`insert into public.messages (sender_id, listing_id, body, status) values ($1, $2, 'Me too', 'ignored')`, [other.profileId, any]);
  });

  test.afterAll(async () => { await cleanup(); });

  test('Item137 each listing shows one of two states; no refusal, hold or other decision, and nobody else\'s enquiry', async ({ page }) => {
    await signIn(page, member, 'app.html');
    await page.click('nav.tabs button[data-screen="mailbox"]');
    await page.click('#screen-mailbox [data-goto="enquiries"]');
    const rows = page.locator('#enquiries-list .enquiry-row');
    await expect(rows).toHaveCount(STATUSES.length, { timeout: 15_000 });
    for (const status of STATUSES) {
      const row = rows.filter({ hasText: refs[status] });
      await expect(row).toHaveCount(1);
      await expect(row).toContainText(COMMODITY);
      await expect(row.locator('.badge')).toHaveText(new RegExp(status === 'replied' ? '^The Operator replied$' : '^Sent to the Operator$', 'i'));
    }
    const all = await page.locator('#enquiries-list').innerText();
    expect(all).not.toMatch(/Ignored|On hold|Denied|Pending Review|Forwarded|rewrite/i);
  });
});
