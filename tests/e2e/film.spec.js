// Item 80 (owner, 28 Dec 2026: "No more walkthroughs because the intro has a walkthrough as well in there"): the film is on the registration
// page, for somebody holding a valid invitation, in the page's language and on press only; the sign-in page has none. How it plays is
// proven by tests/demo/demo.spec.js, with the same player (js/film/player.js).

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured, testEmail } = require('./helpers/fixtures');
const { query } = require('../../scripts/db');

const FILMS_HOST = 'https://myplatform-films.pages.dev/';
let operator;

test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  operator = await createAccount({ label: 'filmop', role: 'operator', status: 'approved' });
});
test.afterAll(async () => { await cleanup(); });

test('Item80 the sign-in page has no film; the registration page has it only with a valid invitation, in the page\'s language, fetched on press only', async ({ page }) => {
  const asked = [];
  await page.route(`${FILMS_HOST}**`, (r) => { asked.push(r.request().url().slice(FILMS_HOST.length)); return r.abort(); });

  await page.goto('/index.html');
  await expect(page.locator('#login-form')).toBeVisible();
  await expect(page.locator('video'), 'no film on the sign-in page').toHaveCount(0);

  await page.goto('/register.html?token=not-an-invitation');
  await expect(page.locator('#invitation-invalid')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('video'), 'no film without a valid invitation').toHaveCount(0);

  const token = `myplatform-e2e-film-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await query(
    `insert into public.invitations (token, email, created_by, expires_at, language) values ($1, $2, $3, now() + interval '5 days', 'en')`,
    [token, testEmail('film-invite'), operator.profileId]);
  await page.goto(`/register.html?token=${token}`);
  await expect(page.locator('#register-card')).toBeVisible({ timeout: 15_000 });
  await page.locator('#lang-toggle .lang-btn', { hasText: 'EN' }).click();

  const video = page.locator('#intro-film video');
  const play = page.locator('#film-play');
  await expect(page.locator('video'), 'one film').toHaveCount(1);
  await expect(page.locator('#intro-video-card')).toContainText('A short film about MyPlatform. Nothing is downloaded until you press play.');
  await expect(video).toHaveAttribute('poster', /\/js\/film\/film-en-poster\.jpg$/);
  expect(await video.evaluate((v) => ({ auto: v.autoplay, preload: v.preload }))).toEqual({ auto: false, preload: 'none' });
  await page.locator('#lang-toggle .lang-btn', { hasText: 'ES' }).click();
  await expect(video).toHaveAttribute('poster', /\/js\/film\/film-es-poster\.jpg$/);
  expect((await page.request.get(await video.getAttribute('poster'))).status(), 'the still picture is served').toBe(200);
  expect(asked, 'nothing of the film before the press').toEqual([]);

  await play.click();
  await expect.poll(() => asked[0], { message: 'the Spanish film is asked for' }).toBe('es/film.m3u8');
  await expect(play, 'a film that cannot be reached goes back to its picture and button').toBeVisible({ timeout: 30_000 });
});
