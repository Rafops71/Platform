// Language-aware notification emails, driven through the real UI.
//
// sql/tests/02_email_language.sql already proves the database composes the
// right words once profiles.language says 'es'. What it cannot prove is that
// the browser ever PUTS 'es' there — that path runs through the EN/ES toggle
// in js/app.js and the signUp metadata in js/auth.js. This spec covers the
// join between the two: toggle the interface, then read what the trigger
// actually queued.
//
// Nothing is sent. These are email_outbox rows; scripts/send-listing-emails.js
// is never invoked, and teardown deletes the rows.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured, RUN_PREFIX } = require('./helpers/fixtures');
const { openScreen, signIn, submitListing, pickCommodity } = require('./helpers/session');
const { query } = require('../../scripts/db');

const LISTING = {
  commodity: 'Antimony — Ingots',
  quantity: '640',
  unit: 'Metric tons',
  specification: 'Sb 99.65% ingot',
  incoterm: 'FOB',
  origin: 'Peru',
};

let operator, poster, hablante, speaker, quiet, listingRef;

test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  // The operator deliberately gets language 'es' on their profile further
  // down, to prove operator mail ignores it.
  operator = await createAccount({ label: 'lgop', role: 'operator', status: 'approved' });
  poster   = await createAccount({ label: 'lgpost', role: 'participant', status: 'approved' });
  hablante = await createAccount({ label: 'lges', role: 'participant', status: 'approved' });
  speaker  = await createAccount({ label: 'lgen', role: 'participant', status: 'approved' });
  quiet    = await createAccount({ label: 'lgno', role: 'participant', status: 'approved' });
  // sql/099: a member is mailed about a listing only for an alert of their own. `quiet` has none.
  await query('insert into public.saved_searches (user_id, commodity) values ($1, $3), ($2, $3)', [hablante.profileId, speaker.profileId, LISTING.commodity]);
});

test.afterAll(async () => { await cleanup(); });

async function languageOf(email) {
  const { rows } = await query('select language from public.profiles where email = $1', [email]);
  return rows[0] && rows[0].language;
}

/** The one outbox row for this recipient about this listing. */
async function listingMail(email) {
  const { rows } = await query(
    `select subject, body_text from public.email_outbox
      where to_email = $1 and related_listing_id =
            (select id from public.listings where reference_number = $2)`,
    [email, listingRef]
  );
  return rows[0];
}

test.describe.serial('notification emails follow the recipient language', () => {

  test('everyone starts in English', async () => {
    expect(await languageOf(hablante.email)).toBe('en');
    expect(await languageOf(speaker.email)).toBe('en');
  });

  test('using the ES toggle stores the choice on the profile', async ({ page }) => {
    await signIn(page, hablante, 'app.html');
    await page.click('#lang-toggle .lang-btn >> nth=1');
    // The interface really did switch …
    await expect(page.locator('button[data-screen="new-listing"]')).toContainText('Crear');

    // … and the choice reached the database, which is the part that decides
    // what language their email gets composed in. Written fire-and-forget, so
    // poll rather than assuming it landed before the click returned.
    await expect.poll(() => languageOf(hablante.email), { timeout: 15_000 }).toBe('es');
  });

  test('an operator can have a Spanish preference on their profile', async () => {
    // Written directly: operator.html has no toggle by design (it is the one
    // page that never loads js/i18n.js), so there is no UI path to set this.
    // The row is what trg_queue_listing_emails() reads, and the point of the
    // next-but-one test is that it reads it and overrides it.
    await query('update public.profiles set language = $2 where email = $1', [operator.email, 'es']);
    expect(await languageOf(operator.email)).toBe('es');
  });

  test('a new listing is posted', async ({ page }) => {
    await signIn(page, poster, 'app.html');
    await openScreen(page, 'new-listing');

    await page.check('input[name="type"][value="sell"]');
    await pickCommodity(page, LISTING.commodity);
    await page.fill('#quantity', LISTING.quantity);
    await page.selectOption('#unit', LISTING.unit);
    await page.fill('#specification', LISTING.specification);
    await page.selectOption('#incoterm', LISTING.incoterm);
    await page.selectOption('#location', LISTING.origin);
    await submitListing(page);

    await expect.poll(async () => {
      const r = await query(
        'select count(*)::int n from public.listings where user_id = (select id from public.profiles where email = $1)',
        [poster.email]
      );
      return r.rows[0].n;
    }, { timeout: 20_000 }).toBe(1);

    const { rows } = await query(
      'select reference_number from public.listings where user_id = (select id from public.profiles where email = $1)',
      [poster.email]
    );
    listingRef = rows[0].reference_number;
  });

  test('the Spanish participant receives a Spanish email', async () => {
    const mail = await listingMail(hablante.email);
    expect(mail, 'no email was queued for the Spanish participant').toBeTruthy();

    expect(mail.subject).toBe('Nueva publicación para su alerta en MyPlatform');
    expect(mail.body_text).toContain(listingRef);
    expect(mail.body_text).toContain('Inicie sesión en MyPlatform');
    for (const english of ['A new listing', 'Sign in', 'Stop emails']) {
      expect(mail.body_text, `Spanish email still contains "${english}"`).not.toContain(english);
    }
  });

  test('the English participant receives an English email', async () => {
    const mail = await listingMail(speaker.email);
    expect(mail, 'no email was queued for the English participant').toBeTruthy();

    expect(mail.subject).toBe('New listing for your alert on MyPlatform');
    expect(mail.body_text).toContain(`A new listing matches one of your alerts: ${listingRef}.`);
    expect(`${mail.subject} ${mail.body_text}`, 'nothing about the deal is in it').not.toMatch(/Antimony|640|Peru|FOB|99\.65/);
  });

  test('Item174 a member with no alert for it gets no email about a new listing', async () => {
    expect(await listingMail(quiet.email)).toBeUndefined();
  });

  test('the operator receives English despite preferring Spanish', async () => {
    expect(await languageOf(operator.email)).toBe('es');

    const mail = await listingMail(operator.email);
    expect(mail, 'no email was queued for the operator').toBeTruthy();
    expect(mail.subject).toBe(`A listing is waiting for your approval: ${listingRef}, Antimony — Ingots`);   // sql/109: sent when it starts to wait
    expect(mail.body_text).toContain('Sign in to the Operator console');
  });

  test('the poster is not emailed about their own listing', async () => {
    expect(await listingMail(poster.email)).toBeUndefined();
  });

  test('the operator can send an invitation in Spanish', async ({ page }) => {
    const invited = `${RUN_PREFIX}invited-es-${Date.now()}@example.invalid`;

    await signIn(page, operator, 'operator.html');
    await openScreen(page, 'invitations');
    await page.fill('#invite-email', invited);
    await page.selectOption('#invite-language', 'es');
    await page.click('#create-invite-btn');

    await expect.poll(async () => {
      const r = await query('select count(*)::int n from public.email_outbox where to_email = $1', [invited]);
      return r.rows[0].n;
    }, { timeout: 20_000 }).toBe(1);

    const { rows } = await query(
      'select subject, body_text from public.email_outbox where to_email = $1', [invited]
    );
    expect(rows[0].subject).toBe('Le han invitado a MyPlatform');
    expect(rows[0].body_text).toContain('Utilice este enlace para crear su cuenta');
    expect(rows[0].body_text).toContain('register.html?token=');

    // And it was recorded against the invitation itself, so the choice is not
    // lost the moment the email is queued.
    const { rows: inv } = await query('select language from public.invitations where email = $1', [invited]);
    expect(inv[0].language).toBe('es');

    // The operator dashboard itself stays English throughout.
    const body = await page.locator('body').innerText();
    expect(body).not.toContain('Invitaciones');
    expect(body).toContain('Create Invitation');
  });

  test('nothing in this spec was actually sent', async () => {
    const { rows } = await query(
      'select count(*)::int n from public.email_outbox where sent_at is not null and to_email like $1',
      [`${RUN_PREFIX}%`]
    );
    expect(rows[0].n).toBe(0);
  });
});
