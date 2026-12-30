// Item130 Teardown leaves none of ITS OWN run's audit trail behind, and takes nothing that is not its own (a prohibition on the checklist,
// so the tick/cross table shows it and a missing or failing proof fails the build)
// (hygiene job, 2 Dec 2026; docs/AGREED-2026-11-30-cancel-leaves-nothing.md; the daily check is scripts/verify-live.js, "HYGIENE").
//
// The check counts "activity rows about something gone": activity_log rows with no actor (user_id null) whose details name a listing or a
// profile that no longer exists. Over this suite's direct SQL connection every audit row is written with NO actor (the triggers record
// current_profile_id(), null here), so the ONLY key such a row has is details.listing_id. A spec that deleted its own listing before
// teardown left those rows where nothing could find them again.
//
// What this proves, with the check's own predicate and no browser:
//   1. a listing seeded by SQL and removed mid-run through removeTestListing() leaves no audit row and no notification behind;
//   2. after cleanup(), none of the run's rows remain: not by user, not by profile, not by listing, not by message;
//   3. what is NOT this run's survives: an audit row about a gone listing that no run of this suite made, and an old notification about
//      something gone addressed to a real account. Teardown does not sweep "everything orphaned";
//   4. a raw delete DOES leave rows (so scripts/check-test-deletes.js, which forbids it in a spec, is not a precaution against nothing).
// This file is the ONE spec the lint (scripts/check-test-deletes.js) allows to delete a listing raw, by name, because showing the leak is its job.

'use strict';

const crypto = require('crypto');
const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, removeTestListing, forgetRemovedListing, assertConfigured, E2E_PREFIX, RUN_TAG } = require('./helpers/fixtures');
const { query } = require('../../scripts/db');

test.describe.configure({ mode: 'serial' });

// The decoys belong to an account of ANOTHER worker slot of this same run (tag ...w99): this worker's cleanup() does not match it, the
// whole-run clean-up step (scripts/cleanup-run-fixtures.js, which runs even when the run is cancelled) and the orphan sweep do. It is a
// fixture address (.invalid, never routed), not a real member or Operator, so nothing real is notified or touched.
const DECOY_TAG = `${RUN_TAG.replace(/w\d+$/, '')}w99`;
const DECOY = `teardown-audit-decoy-${crypto.randomBytes(4).toString('hex')}`;
let seller, buyer, decoyOwner;

const insertListing = async (owner, commodity) => (await query(
  `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number)
   values ($1, 'sell', $2, 10, 'Metric tons', 'FOB', 'Peru', 'available', public.next_reference('sell')) returning id`,
  [owner.profileId, commodity])).rows[0].id;

/** The check's predicate, for the listing ids given: audit rows with no actor about a listing that is gone. */
const goneRows = async (ids) => (await query(
  `select count(*)::int n from public.activity_log a
    where a.user_id is null and jsonb_exists(a.details, 'listing_id') and (a.details->>'listing_id')::uuid = any($1)
      and not exists (select 1 from public.listings l where l.id = (a.details->>'listing_id')::uuid)`, [ids])).rows[0].n;
const rowsAbout = async (ids) => (await query(
  `select count(*)::int n from public.activity_log
    where jsonb_exists(details, 'listing_id') and (details->>'listing_id')::uuid = any($1)`, [ids])).rows[0].n;
const notesAbout = async (ids) => (await query(
  `select count(*)::int n from public.notifications where related_id = any($1)`, [ids])).rows[0].n;

test.beforeAll(async () => {
  test.setTimeout(240_000);
  assertConfigured();
  await cleanup();
  seller = await createAccount({ label: 'tdasell', role: 'participant', status: 'approved' });
  buyer = await createAccount({ label: 'tdabuy', role: 'participant', status: 'approved' });
  decoyOwner = await createAccount({ label: 'tdadecoy', role: 'participant', status: 'approved', tag: DECOY_TAG });
});

test.afterAll(async () => {
  // Always, even when a test above failed: the decoy account and everything of its is removed by ITS tag (cleanup with prefixes touches
  // only that tag and sweeps no orphans), then this worker's own accounts.
  try {
    await query(`delete from public.activity_log where details->>'decoy' = $1`, [DECOY]);
    await cleanup({ prefixes: [`${E2E_PREFIX}${DECOY_TAG}-%`], label: DECOY_TAG });
  } finally {
    await cleanup();
  }
});

test('Item130 a raw delete of a SQL-seeded listing leaves audit rows nobody can name any more (why a spec may not do it)', async () => {
  const id = await insertListing(seller, 'Zinc Ingots');
  expect(await rowsAbout([id]), 'the seed wrote audit rows keyed by the listing').toBeGreaterThan(0);
  await query('delete from public.listings where id = $1', [id]);
  expect(await goneRows([id]), 'the rows are now "about something gone" and carry no actor').toBeGreaterThan(0);
  // This test's own mess, removed by the one key it has: the id in hand.
  await query(`delete from public.activity_log where jsonb_exists(details, 'listing_id') and details->>'listing_id' = $1::text`, [id]);
  expect(await rowsAbout([id])).toBe(0);
});

test('Item130 removeTestListing leaves no audit row and no notification about the listing or its messages', async () => {
  const id = await insertListing(seller, 'Lead Ingots');
  const message = (await query(
    `insert into public.messages (sender_id, listing_id, body, status) values ($1, $2, 'teardown audit message', 'pending_review') returning id`,
    [buyer.profileId, id])).rows[0].id;
  expect(await rowsAbout([id])).toBeGreaterThan(0);
  await removeTestListing(id);
  expect(await rowsAbout([id]), 'no audit row names the listing').toBe(0);
  expect(await goneRows([id])).toBe(0);
  expect(await notesAbout([id, message]), 'no notification names the listing or its message').toBe(0);
  expect((await query('select count(*)::int n from public.messages where id = $1', [message])).rows[0].n, 'its message went with it').toBe(0);
  expect((await query('select count(*)::int n from public.listings where id = $1', [id])).rows[0].n).toBe(0);
});

test('Item130 forgetRemovedListing removes the rows of a listing the page removed, and refuses while the listing exists', async () => {
  const id = await insertListing(seller, 'Tin Ingots');
  const other = await insertListing(seller, 'Nickel Ingots');
  await expect(forgetRemovedListing(id), 'a listing that still exists is refused').rejects.toThrow(/still exists/);
  expect(await rowsAbout([id]), 'nothing was deleted by the refusal').toBeGreaterThan(0);
  await query('delete from public.listings where id = $1', [id]);   // what the page's Remove button does (this is the one raw delete of the why-test above)
  expect(await goneRows([id])).toBeGreaterThan(0);
  await forgetRemovedListing(id);
  expect(await rowsAbout([id]), 'no audit row names the removed listing').toBe(0);
  expect(await rowsAbout([other]), "another listing's rows are untouched").toBeGreaterThan(0);
  await removeTestListing(other);
});

test('Item130 cleanup() removes every row of this run, and nothing that is not this run\'s', async () => {
  test.setTimeout(180_000);
  const stays = await insertListing(seller, 'Copper Concentrate');   // still there when teardown starts
  const removed = await insertListing(buyer, 'Silver — Bullion');
  await removeTestListing(removed);
  const message = (await query(
    `insert into public.messages (sender_id, listing_id, body, status) values ($1, $2, 'teardown audit message two', 'pending_review') returning id`,
    [buyer.profileId, stays])).rows[0].id;
  const runProfiles = [seller.profileId, buyer.profileId];

  // The decoys, all belonging to the decoy account (another worker slot's tag; see DECOY_TAG). (1) An audit row about a listing that is
  // gone, written by that account's tag, not by this run. (2) A notification about something gone addressed to it, OLDER than this run:
  // not this run's to remove. (3) A notification about something gone, addressed to someone who is not a run account (as the Operators
  // are: a member pressing Remove leaves one for them), made a moment ago: the net's window removes it, which is what the old global
  // delete did for the Operators' feed.
  const ghost = crypto.randomUUID();
  await query(`insert into public.activity_log (user_id, action, details) values ($1, 'decoy_teardown_audit', $2::jsonb)`,
    [decoyOwner.profileId, JSON.stringify({ listing_id: ghost, decoy: DECOY })]);
  await query(`insert into public.notifications (user_id, type, message, related_id, created_at) values ($1, 'decoy', $2, $3, now() - interval '3 days')`,
    [decoyOwner.profileId, DECOY, crypto.randomUUID()]);
  const mine = crypto.randomUUID();
  await query(`insert into public.notifications (user_id, type, message, related_id) values ($1, 'decoy_own', $2, $3)`,
    [decoyOwner.profileId, DECOY + '-own', mine]);

  await cleanup();

  // 1. This run's rows: none.
  const left = await query(
    `select (select count(*) from public.profiles where id = any($1))::int profiles,
            (select count(*) from public.activity_log where user_id = any($1)
               or (jsonb_exists(details, 'profile_id') and (details->>'profile_id')::uuid = any($1))
               or (jsonb_exists(details, 'listing_id') and (details->>'listing_id')::uuid = any($2)))::int activity,
            (select count(*) from public.notifications where user_id = any($1) or related_id = any($3))::int notifications,
            (select count(*) from public.messages where id = $4)::int messages`,
    [runProfiles, [stays, removed], [stays, removed, message, ...runProfiles], message]);
  expect(left.rows[0]).toEqual({ profiles: 0, activity: 0, notifications: 0, messages: 0 });
  expect(await goneRows([stays, removed]), 'the check\'s own predicate finds nothing of this run').toBe(0);
  // 3 (own, fresh): removed by the scoped net.
  expect((await query('select count(*)::int n from public.notifications where related_id = $1', [mine])).rows[0].n,
    'an orphan notification this run made is removed').toBe(0);
  // 2. What is not this run's survives.
  expect((await query(`select count(*)::int n from public.activity_log where details->>'decoy' = $1`, [DECOY])).rows[0].n,
    'an audit row about a gone listing that no run of this suite made is left alone').toBe(1);
  expect((await query('select count(*)::int n from public.notifications where message = $1', [DECOY])).rows[0].n,
    'an old notification about something gone, addressed to a real account, is left alone').toBe(1);
});
