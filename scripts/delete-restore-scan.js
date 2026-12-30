// Deleting a member and bringing one back, for real (docs/AGREED-2026-12-29-delete-restore-test.md; coders' list of 28 Dec 2026, point 25).
//
// Items 156, 162, 164, 167 to 171 and 180 are proven in sql/tests and on the console's page. The two programs in between,
// supabase/functions/delete-member and restore-member, had never been run by anything. This runs them: the files of THIS commit, in the
// runtime Supabase uses (Deno), against the STAGING project, with made-up members, through the same calls the console makes.
//
//   SUPABASE_URL=https://<staging>.supabase.co SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/delete-restore-scan.js
//   ... node scripts/delete-restore-scan.js --deployed     the same, against the copies deployed on staging instead of this commit's files
//
// It refuses the live project (security-grid.js, guardNotLive) and removes everything it made.

'use strict';

const path = require('path');
const { spawn } = require('child_process');
const { TAG, account, cleanup, http, asUser, must, sendMessage, releaseListing, guardNotLive } = require('./security-grid');

const DEPLOYED = process.argv.includes('--deployed');
const URL_ = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const ANON = process.env.SUPABASE_ANON_KEY;
const DENO = process.env.DENO_BIN ? [process.env.DENO_BIN] : ['npx', '--yes', 'deno@2.9.10'];
const PORTS = { 'delete-member': 8971, 'restore-member': 8972 };
const base = (fn) => (DEPLOYED ? `${URL_}/functions/v1/${fn}` : `http://127.0.0.1:${PORTS[fn]}`);
const DOMAIN = 'grid.invalid';   // reserved, can never receive mail; not one of the addresses the email triggers skip

const servers = [];
let failed = 0, passed = 0;
function check(name, ok, detail) {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `\n        ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
}

async function start(fn) {
  const file = path.join(__dirname, '..', 'supabase', 'functions', fn, 'index.ts');
  const p = spawn(DENO[0], [...DENO.slice(1), 'run', '--no-lock', '--node-modules-dir=none', '--allow-net', '--allow-env', file],
    { cwd: path.dirname(file), detached: true, env: { ...process.env, DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${PORTS[fn]}` }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  servers.push(p);
  for (let i = 0; i < 240; i++) {
    if (p.exitCode !== null) break;
    try { if ((await fetch(base(fn), { method: 'OPTIONS' })).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${fn} did not start:\n${out.slice(-1500)}`);
}
function stop() { for (const p of servers) { try { process.kill(-p.pid); } catch { /* gone */ } } }

/** One call, as the console makes it. `who` null: nobody signed in. */
async function call(fn, who, body, { method = 'POST', token } = {}) {
  const bearer = token || (who && who.token);
  const res = await fetch(base(fn), {
    method, headers: { apikey: ANON, 'Content-Type': 'application/json', ...(bearer && { Authorization: `Bearer ${bearer}` }) },
    ...(method === 'POST' && { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text };
}

/** Staging has one standing Operator, who holds the one admin seat (scripts/staging-operator.js). A one-time link signs in as them;
 *  no password and nothing else of that account changes. */
async function signInAsAdmin() {
  const [p] = await must('admin seat', http('/rest/v1/profiles?select=id,user_id,email&operator_tier=eq.admin'));
  if (!p) throw new Error('Staging has no admin seat: run the "Staging Operator" workflow first.');
  const link = await must('admin link', http('/auth/v1/admin/generate_link', { method: 'POST', body: { type: 'magiclink', email: p.email } }));
  const s = await must('admin session', http('/auth/v1/verify', { method: 'POST', key: ANON, body: { type: 'magiclink', token_hash: link.hashed_token } }));
  return { label: 'admin', profileId: p.id, userId: p.user_id, token: s.access_token };
}

const canSignIn = async (m) => (await http('/auth/v1/token?grant_type=password', { method: 'POST', key: ANON, body: { email: m.email, password: m.password } })).ok;
const profileOf = async (m) => (await must('profile', http(`/rest/v1/profiles?select=*&id=eq.${m.profileId}`)))[0];
const mails = async (m) => must('mail', http(`/rest/v1/email_outbox?select=subject,body_text,reply_to&to_email=eq.${encodeURIComponent(m.email)}&order=created_at`));
const logged = async (m, action) => (await must('log', http(`/rest/v1/activity_log?select=user_id&action=eq.${action}&details->>profile=eq.${m.profileId}`))).map((r) => r.user_id);
const listingsSeenBy = async (who) => (await must('trade board', asUser(who, '/rest/v1/rpc/get_public_listings', { method: 'POST', body: {} }))).map((l) => l.id);
const rowsSeenBy = async (who, q) => { const r = await asUser(who, q); return r.ok && Array.isArray(r.json) ? r.json.length : 0; };

async function giveWork(m, other, operator, commodity) {
  const ref = await must('reference', asUser(m, '/rest/v1/rpc/next_reference', { method: 'POST', body: { p_type: 'sell' } }));
  const [listing] = await must('listing', asUser(m, '/rest/v1/listings', { method: 'POST', prefer: 'return=representation',
    body: { user_id: m.profileId, reference_number: ref, type: 'sell', commodity, specification: 'as agreed', incoterm: 'FOB', origin: 'Grid',
            poster_role: 'principal', principal_kind: 'producer', docs_seen: 'held', truth_confirmed: true, quantity: 100, unit: 'MT' } }));
  await releaseListing(listing.id);
  const forwarded = `${TAG} forwarded to ${m.label}`, own = `${TAG} forwarded from ${m.label}`, waiting = `${TAG} never forwarded from ${m.label}`;
  for (const [from, to, body] of [[other, m, forwarded], [m, other, own], [m, null, waiting]]) {
    const row = await sendMessage(from, { listing_id: listing.id, body });
    if (to) await must('forward', asUser(operator, '/rest/v1/message_forward_log', { method: 'POST', prefer: 'return=minimal',
      body: { message_id: row.id, operator_id: operator.profileId, to_user_id: to.profileId } }));
  }
  return { listing: listing.id, kept: [forwarded, own].sort() };
}

const people = [];
async function main() {
  guardNotLive();
  if (!DEPLOYED) await Promise.all(Object.keys(PORTS).map(start));

  const admin = await signInAsAdmin();
  const make = async (label, o) => { const a = await account(label, { inviter: admin.profileId, domain: DOMAIN, ...o }); people.push(a); return a; };
  const senior = await make('senior', { role: 'operator' });
  const junior = await make('junior', { role: 'operator' });
  for (const [o, tier] of [[senior, 'senior'], [junior, 'junior']]) {
    await must(`seat ${tier}`, http(`/rest/v1/profiles?id=eq.${o.profileId}`, { method: 'PATCH', body: { operator_tier: tier } }));
  }
  const M = await make('member'), N = await make('other'), D = await make('second');
  const commodity = (await must('commodity', http('/rest/v1/commodities?select=name&limit=1')))[0].name;
  const work = await giveWork(M, N, senior, commodity);
  const workD = await giveWork(D, N, senior, commodity);
  const before = await profileOf(M);
  check('CONTROL: the member signs in, and the other member sees their listing', await canSignIn(M) && (await listingsSeenBy(N)).includes(work.listing));
  const mailBefore = (await mails(M)).length;
  const open = await must('open window', http('/auth/v1/token?grant_type=password', { method: 'POST', key: ANON, body: { email: M.email, password: M.password } }));

  // ---------------------------------------------------------------- who may not
  const reason = `${TAG} reason: false documents`;
  const ask = { profile_id: M.profileId, reason };
  const nobody = '00000000-0000-4000-8000-000000000000';
  for (const [name, who, body, want, opts] of [
    ['nobody signed in', null, ask, 401], ['a made-up token', null, ask, 401, { token: 'made.up.token' }], ['the public key as a token', null, ask, 401, { token: ANON }],
    ['another member', N, ask, 403], ['the member themselves', M, ask, 403], ['a junior stand-in', junior, ask, 403],
    ['a senior stand-in, of the admin', senior, { ...ask, profile_id: admin.profileId }, 403], ['a senior stand-in, of themselves', senior, { ...ask, profile_id: senior.profileId }, 403],
    ['a senior stand-in, of a junior they did not appoint', senior, { ...ask, profile_id: junior.profileId }, 403],
    ['the admin, of themselves', admin, { ...ask, profile_id: admin.profileId }, 403],
    ['a senior stand-in without a reason', senior, { profile_id: M.profileId }, 400], ['a senior stand-in with an empty reason', senior, { ...ask, reason: '   ' }, 400],
    ['the admin without a reason', admin, { profile_id: M.profileId }, 400], ['nobody named', admin, { reason }, 400], ['a member who does not exist', admin, { ...ask, profile_id: nobody }, 404],
  ]) {
    const r = await call('delete-member', who, body, opts);
    check(`delete refused (${want}): ${name}`, r.status === want && !(r.json || {}).deleted, `${r.status} ${r.text}`);
  }
  check('after every refusal nothing moved: same profile, same emails, no log line, the member signs in',
    JSON.stringify({ ...(await profileOf(M)), updated_at: 0 }) === JSON.stringify({ ...before, updated_at: 0 }) && (await mails(M)).length === mailBefore
    && (await logged(M, 'member_deleted')).length === 0 && await canSignIn(M));

  // --------------------------------------------- a senior stand-in deletes: on hold
  const soft = await call('delete-member', senior, ask);
  check('a senior stand-in deletes the member', soft.status === 200 && soft.text === '{"deleted":true}', `${soft.status} ${soft.text}`);
  const held = await profileOf(M);
  check('the member is kept, on hold, with the reason and who did it', held && held.status === 'removed' && held.removed_reason === reason && held.removed_by === senior.profileId, held);
  check('they cannot sign in', !(await canSignIn(M)));
  // A window that was open keeps its token until it runs out (an hour at most). Since sql/117 it opens nothing (Item 202).
  const board = await asUser(M, '/rest/v1/rpc/get_public_listings', { method: 'POST', body: {} });
  const send = await asUser(M, '/rest/v1/messages', { method: 'POST', prefer: 'return=minimal', body: { sender_id: M.profileId, listing_id: workD.listing, body: `${TAG} from an open window` } });
  const renew = await http('/auth/v1/token?grant_type=refresh_token', { method: 'POST', key: ANON, body: { refresh_token: open.refresh_token } });
  check('a window they still had open shows no Trade Board, sends no message and cannot renew its session', board.status === 403 && send.status === 403 && !renew.ok, [board.status, send.status, renew.status]);
  const own = {};
  for (const t of ['listings', 'messages', 'message_forward_log', 'notifications', 'saved_searches', 'document_checklist', 'terms_acceptances']) own[t] = await rowsSeenBy(M, `/rest/v1/${t}?select=*`);
  const wipe = await asUser(M, `/rest/v1/listings?id=eq.${work.listing}`, { method: 'DELETE', prefer: 'return=representation' });
  check('Item202 that window reads nothing of their own any more, and cannot remove their listing', Object.values(own).every((n) => n === 0) && wipe.text === '[]'
    && (await must('listing', http(`/rest/v1/listings?select=id&id=eq.${work.listing}`))).length === 1, { ...own, wipe: wipe.text });
  check('their listing is off the Trade Board, the other member\'s sight unharmed', !(await listingsSeenBy(N)).includes(work.listing) && (await listingsSeenBy(N)).includes(workD.listing));
  check('no stand-in sees them any more; the admin does', await rowsSeenBy(senior, `/rest/v1/profiles?select=id&id=eq.${M.profileId}`) === 0
    && await rowsSeenBy(junior, `/rest/v1/profiles?select=id&id=eq.${M.profileId}`) === 0 && await rowsSeenBy(admin, `/rest/v1/profiles?select=id&id=eq.${M.profileId}`) === 1);
  const m1 = (await mails(M)).slice(mailBefore);
  check('one email, with the reason, answers go to the owner\'s address', m1.length === 1 && m1[0].body_text.includes(reason) && /^operator@/.test(m1[0].reply_to || ''), m1);
  check('one log line, in the senior\'s name', JSON.stringify(await logged(M, 'member_deleted')) === JSON.stringify([senior.profileId]));
  const again = await call('delete-member', senior, ask);
  check('for the senior the member no longer exists (404)', again.status === 404, `${again.status} ${again.text}`);

  // ------------------------------------------------------------------- restore
  for (const [name, who, body, want, opts] of [
    ['nobody signed in', null, ask, 401], ['a made-up token', null, ask, 401, { token: 'made.up.token' }], ['another member', N, ask, 403], ['the member themselves', M, ask, 'refused'],
    ['a junior stand-in', junior, ask, 403], ['the senior who deleted them', senior, ask, 403], ['nobody named', admin, {}, 400],
    ['a member who does not exist', admin, { profile_id: nobody }, 404], ['a member who is not on hold', admin, { profile_id: N.profileId }, 404],
  ]) {
    const r = await call('restore-member', who, body, opts);
    check(`restore refused (${want}): ${name}`, (want === 'refused' ? [401, 403].includes(r.status) : r.status === want) && !(r.json || {}).restored, `${r.status} ${r.text}`);
  }
  check('after every refusal the member is still on hold and cannot sign in', (await profileOf(M)).status === 'removed' && !(await canSignIn(M)));

  const back = await call('restore-member', admin, { profile_id: M.profileId });
  check('the admin restores the member', back.status === 200 && back.text === '{"restored":true}', `${back.status} ${back.text}`);
  check('the profile is exactly as it was before the delete', JSON.stringify({ ...(await profileOf(M)), updated_at: 0 }) === JSON.stringify({ ...before, updated_at: 0 }), await profileOf(M));
  check('they sign in again with the same password', await canSignIn(M));
  check('their listing is back on the Trade Board', (await listingsSeenBy(N)).includes(work.listing));
  const m2 = (await mails(M)).slice(mailBefore + 1);
  check('one more email, that access is restored, and no second "approved" email', m2.length === 1 && /restored/i.test(m2[0].subject), m2);
  check('one log line for the restore, in the admin\'s name', JSON.stringify(await logged(M, 'member_restored')) === JSON.stringify([admin.profileId]));

  // ---------------------------------------------------- the admin deletes: final
  const dMails = (await mails(D)).length;
  const hard = await call('delete-member', admin, { profile_id: D.profileId, reason });
  check('the admin deletes a member; the answer is the same as the senior\'s', hard.status === 200 && hard.text === soft.text, `${hard.status} ${hard.text}`);
  const gone = await http(`/auth/v1/admin/users/${D.userId}`);
  check('the sign-in account and the profile are gone, and they cannot sign in', gone.status === 404 && !(await profileOf(D)) && !(await canSignIn(D)), gone.status);
  const left = {};
  for (const [t, c] of [['listings', 'user_id'], ['messages', 'sender_id'], ['notifications', 'user_id'], ['saved_searches', 'user_id'], ['message_forward_log', 'to_user_id']]) {
    left[t] = (await must(t, http(`/rest/v1/${t}?select=${c}&${c}=eq.${D.profileId}`))).length;
  }
  check('nothing of theirs is left: listings, messages, notices, alerts, forwards', Object.values(left).every((n) => n === 0), left);
  const kept = (await must('kept', http(`/rest/v1/kept_messages?select=body&or=(sender_id.eq.${D.profileId},receiver_id.eq.${D.profileId})`))).map((k) => k.body).sort();
  check('the two forwarded messages are kept, the one never forwarded is not', JSON.stringify(kept) === JSON.stringify(workD.kept), kept);
  const [file] = await must('closed file', http(`/rest/v1/closed_files?select=*&profile_id=eq.${D.profileId}`));
  check('Item203 the closed file has the reason, who deleted them, their listing in full and the message never forwarded',
    file && file.reason === reason && file.deleted_by === admin.profileId && file.email === D.email && file.listings.length === 1 && file.listings[0].id === workD.listing
    && file.listings[0].specification === 'as agreed' && file.messages.length === 1 && file.messages[0].body === `${TAG} never forwarded from ${D.label}`, file);
  check('Item203 the admin reads the file; no stand-in and no member does', await rowsSeenBy(admin, `/rest/v1/closed_files?select=profile_id&profile_id=eq.${D.profileId}`) === 1
    && await rowsSeenBy(senior, '/rest/v1/closed_files?select=profile_id') === 0 && await rowsSeenBy(N, '/rest/v1/closed_files?select=profile_id') === 0);
  const m3 = (await mails(D)).slice(dMails);
  check('one email, with the reason, was queued before the address was gone', m3.length === 1 && m3[0].body_text.includes(reason), m3);
  check('one log line, in the admin\'s name', JSON.stringify(await logged(D, 'member_deleted')) === JSON.stringify([admin.profileId]), await logged(D, 'member_deleted'));
  check('the token they still had opens nothing', await rowsSeenBy(D, '/rest/v1/listings?select=id') === 0 && await rowsSeenBy(D, '/rest/v1/profiles?select=id') === 0);
  check('the other members are untouched', await canSignIn(N) && await canSignIn(M) && (await listingsSeenBy(N)).includes(work.listing));
  const restoreGone = await call('restore-member', admin, { profile_id: D.profileId });
  check('a member the admin deleted cannot be brought back (404)', restoreGone.status === 404, `${restoreGone.status} ${restoreGone.text}`);
  await http('/auth/v1/logout?scope=local', { method: 'POST', key: ANON, token: admin.token });
}

/** What the account clean-up does not reach: the copies, log lines and queued emails that outlive a member on purpose. */
async function sweep() {
  for (const p of people) {
    await http(`/rest/v1/kept_messages?or=(sender_id.eq.${p.profileId},receiver_id.eq.${p.profileId})`, { method: 'DELETE' });
    await http(`/rest/v1/closed_files?profile_id=eq.${p.profileId}`, { method: 'DELETE' });
    await http(`/rest/v1/activity_log?details->>profile=eq.${p.profileId}`, { method: 'DELETE' });
  }
  await cleanup();
  for (const p of people) await http(`/rest/v1/kept_messages?or=(sender_id.eq.${p.profileId},receiver_id.eq.${p.profileId})`, { method: 'DELETE' });
  await http(`/rest/v1/closed_files?email=like.${TAG}*`, { method: 'DELETE' });
  await http(`/rest/v1/email_outbox?to_email=like.${TAG}*`, { method: 'DELETE' });
  const rest = [];
  for (const [t, q] of [['profiles', `email=like.${TAG}*`], ['email_outbox', `to_email=like.${TAG}*`], ['kept_messages', `body=like.${TAG}*`], ['closed_files', `email=like.${TAG}*`], ['invitations', `email=like.${TAG}*`]]) {
    const n = (await must(t, http(`/rest/v1/${t}?select=*&${q}`))).length;
    if (n) rest.push(`${t}: ${n}`);
  }
  check('everything this run made is removed again', rest.length === 0, rest.join(', '));
}

(async () => {
  let crash = null;
  try { await main(); } catch (e) { crash = e; }
  stop();
  try { guardNotLive(); await sweep(); } catch (e) { crash = crash || e; }
  if (crash) { console.error(`\nStopped: ${crash.message}`); process.exit(1); }
  console.log(`\n${passed} passed, ${failed} failed (${DEPLOYED ? 'the deployed copies' : "this commit's files"}).`);
  process.exit(failed ? 1 : 0);
})();
