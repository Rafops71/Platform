// A member is told when a new listing matches one of their saved searches (owner decision 47, 1 Dec 2026;
// docs/AGREED-2026-11-30-listing-documents-lines.md items 26 and 47; sql/080).
//
//   Item115 A new listing that matches a saved search gives that member ONE notice on the bell's Notifications page, worded
//           exactly: line 1 New listing matches your saved search "{name}", line 2 {ref} · {commodity} · {quantity} {unit} ·
//           {incoterm}; never the poster of the listing, never a member whose search does not match, never for a closed
//           listing, and never twice for one member and one listing (MUST NOT)
//
// The listing is written straight into the database, as the app's own insert would write it: the notice comes from the trigger.
// The commodity carries this run's tag, so no other spec's saved searches or listings can match it.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured, RUN_TAG } = require('./helpers/fixtures');
const { signIn } = require('./helpers/session');
const { query } = require('../../scripts/db');

let poster, matcher, bystander;
const COMMODITY = `Matchmetal ${RUN_TAG}`;
let ref;

test.describe('match notification', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    assertConfigured();
    await cleanup();
    poster = await createAccount({ label: 'matpost', role: 'participant', status: 'approved',
      meta: { first_name: 'Pascal', last_name: 'Matchposter', company: 'Matchposter Metals', phone: '+32471559071' } });
    matcher = await createAccount({ label: 'matmatch', role: 'participant', status: 'approved',
      meta: { first_name: 'Marta', last_name: 'Matchfinder', company: 'Matchfinder Trading', phone: '+32471559072' } });
    bystander = await createAccount({ label: 'matbyst', role: 'participant', status: 'approved',
      meta: { first_name: 'Boris', last_name: 'Matchbystander', company: 'Bystander Trading', phone: '+32471559073' } });

    const search = (who, commodity, type) => query(
      `insert into public.saved_searches (user_id, commodity, listing_type) values ($1, $2, $3)`, [who.profileId, commodity, type]);
    await search(matcher, COMMODITY, 'sell');          // matches
    await search(matcher, COMMODITY, null);            // also matches: still one notice
    await search(poster, COMMODITY, 'sell');           // matches, but it is the poster's own listing
    await search(bystander, COMMODITY, 'buy');         // asks for a Buy request: does not match

    const insert = async (status) => (await query(
      `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number,
         poster_role, principal_kind, docs_seen, truth_confirmed_at)
       values ($1, 'sell', $2, 120, 'Metric tons', 'CIF', 'Chile', $3, public.next_reference('sell'), 'principal', 'producer', 'held', now())
       returning reference_number`, [poster.profileId, COMMODITY, status])).rows[0].reference_number;
    ref = await insert('available');
    await insert('closed');                            // a closed listing notifies nobody
  });

  test.afterAll(async () => { await cleanup(); });

  test('Item115 the member is told once, in the decided words, and nobody else is', async ({ page }) => {
    const notices = async (who) => (await query(
      `select count(*)::int as n from public.notifications where user_id = $1 and type = 'saved_search_match'
          and payload->'listing'->>'commodity' = $2`, [who.profileId, COMMODITY])).rows[0].n;
    expect(await notices(matcher), 'two matching searches, one notice, and not for the closed listing').toBe(1);
    expect(await notices(poster), 'never the poster of the listing').toBe(0);
    expect(await notices(bystander), 'a search for a Buy request does not match a Sell offer').toBe(0);

    await signIn(page, matcher, 'app.html', { landing: true });
    // The bell counts every unread notice of the four kinds: this match, plus the 'registration_approved' notice the database wrote
    // when the fixture approved the account (sql/002). The number is the database's own count, and it includes the match.
    const unread = (await query(
      `select count(*)::int as n from public.notifications where user_id = $1 and is_read = false
          and type in ('saved_search_match', 'listing_reminder', 'listing_status_changed', 'registration_approved')`,
      [matcher.profileId])).rows[0].n;
    expect(unread, 'the match and the fixture\'s own registration notice').toBe(2);
    await expect(page.locator('#notif-count'), 'the bell counts the match among the unread notices').toHaveText(String(unread), { timeout: 20_000 });
    await page.click('#bell');
    const row = page.locator('#notifications-list .list-row', { hasText: ref });
    await expect(row).toHaveCount(1, { timeout: 20_000 });
    // line 1 and line 2, exactly
    await expect(row.locator('.list-row-title')).toHaveText(`● New listing matches your saved search "${COMMODITY} · Sell Offer"`);
    await expect(row).toContainText(`${ref} · ${COMMODITY} · 120 Metric tons · CIF`);

    // the poster's own page lists nothing of the kind
    await page.click('#logout-link');
    await signIn(page, poster, 'app.html', { landing: true });
    await page.click('#bell');
    await expect(page.locator('#screen-notifications')).toBeVisible();
    await expect(page.locator('#notifications-list')).not.toContainText(ref);
  });
});
