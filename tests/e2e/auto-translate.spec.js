// Automatic translation of listings (owner, 1 Dec 2026; docs/AGREED-2026-11-30-listing-documents-lines.md item 36, part 2; the engine
// and its limits are those of docs/AGREED-2026-11-19-translate.md and the glossary).
//
//   Item125 When a poster saves a new listing or an edit, the page asks for that listing to be translated and stored: ONE call per
//           save, naming only the listing and the mode; the listing is saved whatever the answer (a failure, a refusal or a
//           dropped connection changes nothing the poster sees); only the owner may ask, and the language comes from the poster's
//           profile, never from the page
//   Item126 (in translate.spec.js, the screens) A reader whose language differs sees the stored translation by itself with "Show
//           original"; with none stored the original is shown as typed and nothing is said
//   Item128 The read-only mode (a reader opening a listing) can never be used to read what the reader may not see, takes no
//           hourly slot, spends no units, makes no call to the translation service, returns only the three text fields' stored
//           translations that match the CURRENT text; and the function never takes text from the page, only a listing id (MUST NOT)
//
// WHAT THIS CAN PROVE WITHOUT A CLOUDFLARE TOKEN: see translate.spec.js. Every refusal and the read-only mode are proved here with
// none; a request that passes every check ends in 503 while the secret is missing and in 200 once it exists, so those are accepted
// as either. The Edge Function must be deployed to the project the suite runs against (staging for a pull request).

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen, submitListing, pickCommodity, myRow, pressRowAction } = require('./helpers/session');
const { query } = require('../../scripts/db');

const ROOT = path.join(__dirname, '..', '..');
const KEY = process.env.SUPABASE_PUBLISHABLE_KEY || fs.readFileSync(path.join(ROOT, 'js', 'supabase-config.js'), 'utf8')
  .match(/SUPABASE_PUBLISHABLE_KEY\s*=\s*'([^']+)'/)[1];
const FN = `${process.env.SUPABASE_URL}/functions/v1/translate-listing`;
const GLOSSARY_VERSION = fs.readFileSync(path.join(ROOT, 'supabase', 'functions', 'translate-listing', 'index.ts'), 'utf8')
  .match(/const GLOSSARY_VERSION = '([^']+)'/)[1];
const hash = (s) => crypto.createHash('sha256').update(`${GLOSSARY_VERSION}\n${s}`).digest('hex');

const NOTES = 'Shipment in March from the port of Callao';
const SPEC = 'Copper concentrate, 28% Cu minimum';
const SENTINEL = 'AUTO-TRANSLATE-SENTINEL';

test.describe.configure({ mode: 'serial' });

let poster, other, pending, unsigned;
let openId, closedId, archivedId, ownClosedId;

async function tokenFor(account) {
  const res = await fetch(`${process.env.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: account.email, password: account.password }),
  });
  if (!res.ok) throw new Error(`could not sign in as ${account.email}: ${res.status}`);
  return (await res.json()).access_token;
}
async function call(token, body) {
  const headers = { apikey: KEY, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(FN, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
const usage = async (profileId) => (await query(
  `select coalesce(sum(listings), 0)::int n from public.member_translate_usage where profile_id = $1`, [profileId])).rows[0].n;
const budget = async () => (await query(
  `select coalesce(sum(member_units), 0)::float m, coalesce(sum(operator_units), 0)::float o from public.translate_daily_budget`)).rows[0];
const cachedRows = async (id) => (await query(
  `select field, target_lang, source_hash from public.listing_translations where listing_id = $1 order by field, target_lang`, [id])).rows;

test.beforeAll(async () => {
  test.setTimeout(240_000);
  assertConfigured();
  await cleanup();
  poster   = await createAccount({ label: 'atpost', role: 'participant', status: 'approved', meta: { first_name: 'Aura', last_name: 'Autopost', company: 'Autopost Metals', phone: '+32471559101' } });
  other    = await createAccount({ label: 'atother', role: 'participant', status: 'approved', meta: { first_name: 'Otto', last_name: 'Autoother', company: 'Autoother Trading', phone: '+32471559102' } });
  pending  = await createAccount({ label: 'atpend', role: 'participant', status: 'pending' });
  unsigned = await createAccount({ label: 'atunsig', role: 'participant', status: 'approved', meta: { first_name: 'Una', last_name: 'Autounsigned', company: 'Autounsigned SA', phone: '+32471559103' } });
  await query('delete from public.terms_acceptances where profile_id = $1', [unsigned.profileId]);
  const mk = async (status, extra = {}) => (await query(
    `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number, specification, notes,
       poster_role, principal_kind, docs_seen, truth_confirmed_at)
     values ($1, 'sell', 'Copper Concentrate', 100, 'Metric tons', 'FOB', 'Peru', $2, public.next_reference('sell'), $3, $4, 'principal', 'producer', 'held', now())
     returning id`, [extra.owner || poster.profileId, status, SPEC, NOTES])).rows[0].id;
  openId = await mk('available');
  closedId = await mk('closed');
  archivedId = await mk('archived');
  ownClosedId = await mk('closed', { owner: other.profileId });   // a closed listing of the member who asks for it below
});

test.afterAll(async () => { await cleanup(); });

// Saves the open listing form and checks the success toast. The toast lives about four seconds, so it is looked for the moment My Listings
// shows; the helper's release of the held listing (sql/090) is awaited only afterwards. The assertion itself is unchanged.
async function saveAndSeeToast(page) {
  const release = await submitListing(page, undefined, { toastFirst: true });
  await expect(page.locator('.toast-success').last()).toBeVisible({ timeout: 20_000 });
  await release.finish();
}

test.describe('the page asks once per save, and the save never depends on it', () => {

  test('Item125 a new listing and an edit each send ONE request naming only the listing and the mode, and the listing is saved either way', async ({ page }) => {
    test.setTimeout(150_000);
    const asked = [];
    let answer = { status: 200, body: { saved: 1, target_lang: 'es' } };
    await page.route('**/functions/v1/translate-listing', (route) => {
      asked.push(JSON.parse(route.request().postData() || '{}'));
      if (answer === 'abort') return route.abort('connectionfailed');
      return route.fulfill({ status: answer.status, contentType: 'application/json', body: JSON.stringify(answer.body) });
    });
    await signIn(page, poster, 'app.html');
    await openScreen(page, 'new-listing');
    await page.check('input[name="type"][value="sell"]');
    await pickCommodity(page, 'Iron Ore — Fines');
    await page.fill('#quantity', '77');
    await page.selectOption('#unit', 'Metric tons');
    await page.selectOption('#incoterm', 'FOB');
    await page.selectOption('#location', 'Chile');
    await page.fill('#specification', SPEC);
    await page.fill('#notes', NOTES);
    await saveAndSeeToast(page);
    const { rows } = await query(`select id, reference_number from public.listings where user_id = $1 and quantity = 77`, [poster.profileId]);
    expect(rows.length, 'the listing was saved').toBe(1);
    await expect.poll(() => asked.length, { timeout: 15_000 }).toBe(1);
    expect(asked[0], 'only the listing and the mode are sent: never text, never a language').toEqual({ listing_id: rows[0].id, mode: 'save' });

    // An edit asks again, for the same listing.
    await openScreen(page, 'my-listings');
    await pressRowAction(myRow(page, rows[0].reference_number), 'edit');
    await page.fill('#notes', NOTES + ' - edited');
    await saveAndSeeToast(page);
    await expect.poll(() => asked.length, { timeout: 15_000 }).toBe(2);
    expect(asked[1]).toEqual({ listing_id: rows[0].id, mode: 'save' });
    expect((await query('select notes from public.listings where id = $1', [rows[0].id])).rows[0].notes).toBe(NOTES + ' - edited');

    // A refusal, a failure and a dropped connection: the listing is saved, the poster sees the same success and no complaint.
    for (const failing of [{ status: 503, body: { error: 'unavailable' } }, { status: 429, body: { error: 'unavailable' } }, 'abort']) {
      answer = failing;
      await openScreen(page, 'my-listings');
      await pressRowAction(myRow(page, rows[0].reference_number), 'edit');
      await page.fill('#notes', `${NOTES} - ${typeof failing === 'string' ? failing : failing.status}`);
      const errorsBefore = await page.locator('.toast-error').count();
      await saveAndSeeToast(page);
      expect((await query('select notes from public.listings where id = $1', [rows[0].id])).rows[0].notes).toContain(typeof failing === 'string' ? failing : String(failing.status));
      expect(await page.locator('.toast-error').count(), 'a failed translation is never shown to the poster').toBe(errorsBefore);
    }
  });

  test('Item125 a listing with no words in its free text (a bare number) sends nothing', async ({ page }) => {
    const asked = [];
    await page.route('**/functions/v1/translate-listing', (route) => { asked.push(route.request().postData()); return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); });
    await signIn(page, poster, 'app.html');
    await openScreen(page, 'new-listing');
    await page.check('input[name="type"][value="sell"]');
    await pickCommodity(page, 'Zinc Ingots');
    await page.fill('#quantity', '78');
    await page.selectOption('#unit', 'Metric tons');
    await page.selectOption('#incoterm', 'FOB');
    await page.selectOption('#location', 'Chile');
    await page.fill('#specification', '99.99%');   // the grade is required (Item 173); this one is a bare number
    await saveAndSeeToast(page);
    await page.waitForLoadState('networkidle');
    expect(asked, 'nothing to translate, so nothing is asked').toEqual([]);
  });
});

test.describe('the function: who may save, and what may be asked', () => {

  test('Item125 only the owner can ask for a listing to be saved translated; anyone else is refused before anything is counted', async () => {
    const before = { usage: await usage(other.profileId), budget: await budget(), cache: await cachedRows(openId) };
    const refused = await call(await tokenFor(other), { listing_id: openId, mode: 'save' });
    expect(refused.status).toBe(403);
    expect(await usage(other.profileId)).toBe(before.usage);
    expect(await budget()).toEqual(before.budget);
    expect(await cachedRows(openId)).toEqual(before.cache);
    expect((await call(null, { listing_id: openId, mode: 'save' })).status).toBe(401);
    expect((await call(await tokenFor(pending), { listing_id: openId, mode: 'save' })).status).toBe(403);
    expect((await call(await tokenFor(unsigned), { listing_id: openId, mode: 'save' })).status).toBe(403);
    const mine = await call(await tokenFor(poster), { listing_id: openId, mode: 'save' });
    expect([200, 503], 'the owner passes every check; 503 while the Cloudflare secret is missing').toContain(mine.status);
    expect(Object.keys(mine.body).filter((k) => !['saved', 'target_lang', 'error'].includes(k)), 'nothing but a count comes back: no text').toEqual([]);
    // A stored row exists only for the OTHER language than the one the text is in: the fixture text is English (and the poster's page
    // language is English), so it is Spanish either way the language is worked out.
    for (const r of await cachedRows(openId)) expect(r.target_lang).toBe('es');
  });

  test('Item125 the save mode takes no language and no text; nothing else can be sent either', async () => {
    const token = await tokenFor(poster);
    for (const body of [
      { listing_id: openId, mode: 'save', target_lang: 'en' },
      { listing_id: openId, mode: 'save', text: 'translate this for me' },
      { listing_id: openId, mode: 'save', source_lang: 'es' },
      { listing_id: openId, mode: 'nonsense' },
      { listing_id: 'not-a-uuid', mode: 'save' },
      { mode: 'save' },
    ]) {
      expect((await call(token, body)).status, JSON.stringify(body)).toBe(400);
    }
  });
});

test.describe('the read-only mode', () => {

  test('Item128 a stranger gets 401, a pending member and one who has not signed the Terms get 403, and a hidden listing is 404', async () => {
    expect((await call(null, { listing_id: openId, target_lang: 'en', mode: 'cached' })).status).toBe(401);
    expect((await call(await tokenFor(pending), { listing_id: openId, target_lang: 'en', mode: 'cached' })).status).toBe(403);
    expect((await call(await tokenFor(unsigned), { listing_id: openId, target_lang: 'en', mode: 'cached' })).status).toBe(403);
    // Another member's closed or archived listing is never shown, exactly as in the public view; nor is an unknown one.
    const token = await tokenFor(other);
    for (const id of [closedId, archivedId, '00000000-0000-4000-8000-000000000000']) {
      const r = await call(token, { listing_id: id, target_lang: 'en', mode: 'cached' });
      expect(r.status, `listing ${id}`).toBe(404);
      expect(r.body.translations, 'no text for a listing the member may not see').toBeUndefined();
    }
    // Their OWN closed listing, they may ask about.
    expect((await call(token, { listing_id: ownClosedId, target_lang: 'en', mode: 'cached' })).status).toBe(200);
  });

  test('Item128 it returns only stored translations made from the CURRENT text, costs no slot and no units, and calls nothing', async () => {
    await query(
      `insert into public.listing_translations (listing_id, field, target_lang, source_hash, translated_text) values
         ($1, 'notes', 'es', $2, $4), ($1, 'specification', 'es', $3, $5)
       on conflict (listing_id, field, target_lang) do update set source_hash = excluded.source_hash, translated_text = excluded.translated_text`,
      [openId, hash(NOTES), hash(SPEC), SENTINEL + ' notes', SENTINEL + ' spec']);
    const before = { usage: await usage(other.profileId), budget: await budget(), cache: await cachedRows(openId) };
    const r = await call(await tokenFor(other), { listing_id: openId, target_lang: 'es', mode: 'cached' });
    expect(r.status).toBe(200);
    expect(r.body.translations).toEqual({ notes: SENTINEL + ' notes', specification: SENTINEL + ' spec' });
    expect(Object.keys(r.body).sort(), 'the answer holds the language and the translations and nothing else').toEqual(['target_lang', 'translations']);
    expect(await usage(other.profileId)).toBe(before.usage);
    expect(await budget()).toEqual(before.budget);
    expect(await cachedRows(openId)).toEqual(before.cache);

    // The poster edits the notes: that old translation is stale and is not served; nothing is translated to replace it.
    await query(`update public.listings set notes = 'Shipment in April from the port of Callao' where id = $1`, [openId]);
    const stale = await call(await tokenFor(other), { listing_id: openId, target_lang: 'es', mode: 'cached' });
    expect(stale.status).toBe(200);
    expect(stale.body.translations, 'only the still-current field is served').toEqual({ specification: SENTINEL + ' spec' });
    expect(await usage(other.profileId)).toBe(before.usage);
    expect(await budget()).toEqual(before.budget);
    expect(await cachedRows(openId)).toEqual(before.cache);
    // Nothing stored for a language: an empty answer, not an error and not a translation made on the spot.
    const none = await call(await tokenFor(other), { listing_id: openId, target_lang: 'en', mode: 'cached' });
    expect(none.status).toBe(200);
    expect(none.body.translations).toEqual({});
  });

  test('Item128 the read-only mode needs a supported language, and no mode takes text from the caller', async () => {
    const token = await tokenFor(other);
    for (const body of [
      { listing_id: openId, mode: 'cached' },
      { listing_id: openId, target_lang: 'fr', mode: 'cached' },
      { listing_id: openId, target_lang: 'en', mode: 'cached', text: 'free text please' },
      { listing_id: openId, target_lang: 'en', mode: 'cached', source_lang: 'es' },
    ]) {
      expect((await call(token, body)).status, JSON.stringify(body)).toBe(400);
    }
  });
});
