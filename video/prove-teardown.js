#!/usr/bin/env node
'use strict';

// PROVE THE DELETE PATH BEFORE ANYTHING IS FILMED ON THE LIVE SITE (owner, 7 Dec 2026: "teardown before setup").
//
//   node video/prove-teardown.js --film member-walkthrough
//       builds the film's whole world on the live project (the same fixtures record.js films with), tears it down with
//       the same cleanup() the film uses, then asks the database whether ANY row the world made is still there. A single
//       leftover fails the run, the film is not recorded, and the leftover is named by table (never by content).
//
//   node video/prove-teardown.js --film member-walkthrough --after
//       builds nothing. Run after the film (also when the film failed or was cancelled): it removes this run's own accounts
//       if any are still there (cleanup() only ever matches this run's tag), says so, and then no account of this run and no
//       listing, message or notification the film's fixtures could have made may remain.
//
// Everything made here is made up (a fixed pair of names, example.invalid addresses, FILM references). Nothing of a real
// member is read or written. It prints counts of leftovers (zero is the only passing number) and no data.

const { cleanup, assertConfigured, RUN_PREFIX } = require('../tests/e2e/helpers/fixtures');
const { query } = require('../scripts/db');
const { buildWorld } = require('./record');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Activity lines about something that is gone, counted exactly as scripts/verify-live.js counts them. The live project already
// holds a few of these from before the film (found 7 Dec 2026: 3 rows, all dated 6 Dec), and nothing here may delete them ("delete
// nothing on live"). So the proof does not ask for zero: it takes the count BEFORE anything is made and asks that the film add none.
const BASELINE_FILE = path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'film-activity-baseline.json');
async function orphanActivity() {
  const { rows } = await query(`
    select count(*)::int n from public.activity_log a
     where a.user_id is null
       and ((jsonb_exists(a.details, 'profile_id') and not exists (select 1 from public.profiles p where p.id = (a.details->>'profile_id')::uuid))
         or (jsonb_exists(a.details, 'listing_id') and not exists (select 1 from public.listings l where l.id = (a.details->>'listing_id')::uuid)))`);
  return rows[0].n;
}

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
};

/** How many rows of each kind are left. `ids` is what the world wrote down; `null` means "after the film": then only what
 *  the run's own tag and the film's reference pattern can name. */
async function residue(ids) {
  const found = {};
  const count = async (name, sql, params = []) => {
    const { rows } = await query(sql, params);
    found[name] = rows[0].n;
  };

  await count('accounts of this run', `select count(*)::int n from public.profiles where email like $1`, [`${RUN_PREFIX}%`]);
  await count('film listings by reference', `select count(*)::int n from public.listings where reference_number ~ '^(SELL|BUY)-FILM-'`);

  if (ids) {
    const all = [...ids.profiles, ...ids.listings, ...ids.messages];
    await count('profiles', `select count(*)::int n from public.profiles where id = any($1)`, [ids.profiles]);
    await count('listings', `select count(*)::int n from public.listings where id = any($1)`, [ids.listings]);
    await count('messages', `select count(*)::int n from public.messages where id = any($1) or sender_id = any($2) or listing_id = any($3)`,
      [ids.messages, ids.profiles, ids.listings]);
    await count('forward log', `select count(*)::int n from public.message_forward_log
                                 where message_id = any($1) or operator_id = any($2) or to_user_id = any($2)`, [ids.messages, ids.profiles]);
    await count('notifications', `select count(*)::int n from public.notifications where user_id = any($1) or related_id = any($2)`,
      [ids.profiles, all]);
    await count('activity lines', `select count(*)::int n from public.activity_log
                                    where user_id = any($1) or details::text ilike any($2)`,
      [ids.profiles, all.map((id) => `%${id}%`)]);
    await count('queued email', `select count(*)::int n from public.email_outbox where related_listing_id = any($1)`, [ids.listings]);
  }
  return found;
}

async function main() {
  assertConfigured();
  const film = arg('film', 'member-walkthrough');
  const after = process.argv.includes('--after');

  let ids = null;
  let baseline = 0;
  if (after) {
    if (fs.existsSync(BASELINE_FILE)) baseline = JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8')).orphanActivity;
    else console.log('No baseline was taken before the film; comparing against 0.');
    const { rows } = await query('select count(*)::int n from public.profiles where email like $1', [`${RUN_PREFIX}%`]);
    if (rows[0].n) console.log(`${rows[0].n} account(s) of this run were still there (the film did not finish its own teardown); removing them now.`);
    await cleanup();
  } else {
    // Start from a clean slate, so a leftover can only be this run's. The count of old orphan activity lines is taken first.
    baseline = await orphanActivity();
    fs.writeFileSync(BASELINE_FILE, JSON.stringify({ orphanActivity: baseline }));
    console.log(`Activity lines about something gone, before anything is made: ${baseline} (left alone).`);
    await cleanup();
    const world = await buildWorld(film);
    ids = world.track;
    if (!ids) throw new Error(`the world of "${film}" does not write down what it made (world.track), so its removal cannot be proven`);
    const made = {
      profiles: ids.profiles.length, listings: ids.listings.length, messages: ids.messages.length,
    };
    console.log('Made:', JSON.stringify(made));
    if (!made.profiles || !made.listings || !made.messages) {
      throw new Error('the proof needs a world with accounts, listings and a message in it; an empty world proves nothing');
    }
    // Everything a film run adds on top of the fixtures: a message sent by the member, a listing posted through the form.
    const member = ids.profiles[0];
    const sent = await query(`insert into public.messages (sender_id, body, status) values ($1, 'teardown proof message', 'pending_review') returning id`, [member]);
    ids.messages.push(sent.rows[0].id);
    const posted = await query(
      `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number)
       values ($1, 'sell', 'copper cathodes', 1, 'Metric tons', 'CIF', 'Chile', 'available', $2) returning id`,
      [member, `SELL-FILM-${Date.now().toString().slice(-7)}`]);
    ids.listings.push(posted.rows[0].id);

    const before = await residue(ids);
    console.log('Before teardown (non-zero is expected):', JSON.stringify(before));
    if (!Object.values(before).some((n) => n > 0)) {
      throw new Error('nothing was found before teardown, so the check cannot see anything - the proof would be empty');
    }
    await cleanup();
  }

  const left = await residue(ids);
  console.log('After teardown:', JSON.stringify(left));
  const bad = Object.entries(left).filter(([, n]) => n !== 0);
  const orphans = await orphanActivity();
  console.log(`Activity lines about something gone: ${orphans} (before the film: ${baseline}).`);
  if (orphans > baseline) bad.push(['activity lines about something gone, added by the film', orphans - baseline]);
  if (bad.length) {
    console.error(`\nTEARDOWN NOT PROVEN. Left behind: ${bad.map(([name, n]) => `${name} (${n})`).join(', ')}.\nNothing will be filmed.`);
    process.exit(1);
  }
  console.log(after ? '\nNothing of the film is left.' : '\nTeardown proven: the world was built, removed, and not one row is left.');
}

if (require.main === module) {
  main().catch(async (err) => {
    console.error('\nThe proof failed:', err.message);
    try { await cleanup(); } catch (e) { console.error('and the cleanup failed too:', e.message); }
    process.exit(1);
  });
}
