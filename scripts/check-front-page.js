#!/usr/bin/env node
'use strict';
// Checks the front page's film before it is published (owner, 28 Dec 2026: the new film replaces the trailer).
//
// The front page (www/) is deployed on its own to the Cloudflare project platform-www, which serves only the www/ folder. So the film's
// player, hls.js and still pictures must sit inside www/film/, and be the very same files as js/film/, which the app and the demo use.
// The film itself is on the films host (films-host/README.md). Cloudflare Pages refuses any single file over 25 MiB.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const LIMIT = 25 * 1024 * 1024;
const problems = [];

const html = fs.readFileSync(path.join(ROOT, 'www', 'index.html'), 'utf8');
if (/<video\b/.test(html)) problems.push('www/index.html must not carry a <video> of its own: film/player.js makes it.');
if (/\bautoplay\b/.test(html)) problems.push('the film must not autoplay.');
if (!/<script src="film\/player\.js"><\/script>/.test(html)) problems.push('the page does not load film/player.js.');
if (!/mountFilm\(document\.getElementById\('film'\)\)/.test(html)) problems.push('the page never shows the film.');

// The film must sit right under the MyPlatform title, at the top of the page.
const title = html.indexOf('<p class="title">');
const at = html.indexOf('id="film"');
const headline = html.indexOf('<h1');
if (title === -1 || at === -1 || !(title < at && at < headline)) problems.push('the film must sit under the MyPlatform title, above the headline.');

const original = path.join(ROOT, 'js', 'film');
const copy = path.join(ROOT, 'www', 'film');
const names = fs.readdirSync(original).sort();
const there = fs.existsSync(copy) ? fs.readdirSync(copy).sort() : [];
if (names.join() !== there.join()) problems.push(`www/film/ holds [${there}], js/film/ holds [${names}].`);
for (const name of names.filter((n) => there.includes(n))) {
  const bytes = fs.readFileSync(path.join(copy, name));
  if (!bytes.equals(fs.readFileSync(path.join(original, name)))) problems.push(`www/film/${name} differs from js/film/${name}. Copy it again.`);
  if (bytes.length > LIMIT) problems.push(`www/film/${name} is over the 25 MiB Cloudflare Pages limit.`);
}

if (problems.length) {
  console.error('Front page check: FAIL\n' + problems.map((p) => '  - ' + p).join('\n'));
  process.exit(1);
}
console.log('Front page check: OK. The film is under the title, does not autoplay, and www/film/ is the same as js/film/.');
