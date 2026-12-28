// Tests for the FRONT PAGE (www/), served on its own by playwright.demo.config.js.
// The film (owner, 28 Dec 2026: it replaces the trailer) sits under the MyPlatform title, follows the language, and plays on press only.

'use strict';

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

const FRONT = `http://127.0.0.1:${process.env.FRONT_PORT || 8210}`;
const FILMS_HOST = 'https://myplatform-films.pages.dev/';

test('the front page shows the film under the title: English by default, Spanish after ES, on press only', async ({ page }) => {
  // The small stand-in film of demo.spec.js; the real one is not in the repository.
  const asked = [];
  await page.route(`${FILMS_HOST}**`, (r) => {
    const name = r.request().url().slice(FILMS_HOST.length);
    asked.push(name);
    const file = path.join(__dirname, 'fixtures', 'film', name.replace(/^(en|es)\//, '').replace(/^phone\.m3u8$/, 'film.m3u8'));
    return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: name.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp4', body: fs.readFileSync(file) });
  });
  await page.goto(`${FRONT}/index.html`);
  const video = page.locator('#film video');
  const play = page.locator('#film-play');
  await expect(page.locator('video'), 'one film on the front page').toHaveCount(1);
  expect(await video.evaluate((v) => ({ auto: v.autoplay, preload: v.preload }))).toEqual({ auto: false, preload: 'none' });

  // Under the MyPlatform title, above the headline.
  const [title, film, headline] = await Promise.all(['p.title', '#film', 'h1'].map((s) => page.locator(s).boundingBox()));
  expect(film.y).toBeGreaterThanOrEqual(title.y + title.height);
  expect(headline.y).toBeGreaterThanOrEqual(film.y + film.height);

  for (const lang of ['en', 'es']) {
    await page.getByRole('button', { name: lang.toUpperCase(), exact: true }).click();
    await expect(video).toHaveAttribute('poster', new RegExp(`/film/film-${lang}-poster\\.jpg$`));
    expect((await page.request.get(await video.getAttribute('poster'))).status(), `${lang} still picture`).toBe(200);
    expect(asked, 'nothing is fetched before the press').toEqual([]);
    await play.click();
    await expect.poll(() => video.evaluate((v) => !v.paused && v.currentTime), { message: `the ${lang} film runs` }).toBeGreaterThan(0.3);
    expect(asked[0]).toBe(`${lang}/film.m3u8`);
    await page.getByRole('button', { name: lang === 'en' ? 'ES' : 'EN', exact: true }).click();
    await expect(play, 'a language switch goes back to the still picture').toBeVisible();
    asked.length = 0;
  }
});
