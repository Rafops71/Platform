#!/usr/bin/env node
'use strict';
// The protections of the pages (docs/AGREED-2026-12-29-page-protections.md, Item 198). Fails the build when a page runs a script that is not a
// file of our own, when the kept library is not the published one, or when _headers stops saying so to browsers.
//   npm run check:protections        (--self-test proves that it can fail)
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
// supabase-js 2.112.4, dist/umd/supabase.js: compared with the npm package on 29 Dec 2026.
const LIBRARY = { file: 'js/vendor/supabase.js', sha256: 'f8ce7fab799af1916019cbd0b485b39bb80dbdbc6dc062909a751c9e5198e04c' };

function headersIn(text) {
  const lines = text.split('\n').filter((l) => l.trim() && !l.startsWith('#'));
  if (lines[0] !== '/*' || lines.slice(1).some((l) => !/^\s/.test(l))) return null;   // one block, for every page
  return Object.fromEntries(lines.slice(1).map((l) => [l.slice(0, l.indexOf(':')).trim().toLowerCase(), l.slice(l.indexOf(':') + 1).trim()]));
}

function problemsIn({ pages, headers, frontHeaders, library, assemble, databaseHost }) {
  const found = [];
  for (const [name, html] of Object.entries(pages)) {
    const text = html.replace(/<!--[\s\S]*?-->/g, '');
    for (const [, attrs] of text.matchAll(/<script\b([^>]*)>/gi)) {
      const src = (attrs.match(/\bsrc\s*=\s*["']?([^"'\s>]+)/i) || [])[1];
      if (!src) found.push(`${name}: a script written in the page. Browsers refuse it (_headers); put it in a file under js/.`);
      else if (/^([a-z]+:|\/\/)/i.test(src)) found.push(`${name}: a script from another site: ${src}`);
    }
    if (/<[^>]+\son[a-z]+\s*=/i.test(text)) found.push(`${name}: a script inside a tag (onclick= and the like). Browsers refuse it (_headers).`);
  }
  if (library !== LIBRARY.sha256) found.push(`${LIBRARY.file} is not the published library (its sha256 differs).`);
  for (const [name, text] of [['_headers', headers], ['www/_headers', frontHeaders]]) {
    const h = headersIn(text);
    if (!h) { found.push(`${name} must be one block for every page (/*).`); continue; }
    if (!/(^|;)\s*frame-ancestors 'none'\s*(;|$)/.test(h['content-security-policy'] || '') || h['x-frame-options'] !== 'DENY') found.push(`${name} lets another site show our pages inside its own.`);
    if (text.split('\n').some((l) => l.length > 2000)) found.push(`${name} has a line over 2,000 characters, which Cloudflare Pages does not take.`);
  }
  const csp = Object.fromEntries((((headersIn(headers) || {})['content-security-policy']) || '').split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v.join(' ')]));
  if (csp['default-src'] !== "'none'") found.push("_headers: default-src must be 'none', so that what is not named is refused.");
  if (csp['script-src'] !== "'self'") found.push("_headers: script-src must be 'self' and nothing else.");
  if (csp['base-uri'] !== "'none'") found.push("_headers: base-uri must be 'none'.");
  if (!(csp['connect-src'] || '').split(' ').includes(`https://${databaseHost}`)) found.push('_headers: the pages may not reach their own database (connect-src).');
  if (!/^cp _headers "\$OUT\/"/m.test(assemble)) found.push('scripts/assemble-site.sh does not publish _headers.');
  return found;
}

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const now = () => ({
  pages: Object.fromEntries(fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')).map((f) => [f, read(f)])),
  headers: read('_headers'), frontHeaders: read('www/_headers'), assemble: read('scripts/assemble-site.sh'),
  library: crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, LIBRARY.file))).digest('hex'),
  databaseHost: read('js/supabase-config.js').match(/https:\/\/([a-z0-9]+\.supabase\.co)/)[1],
});

if (process.argv.includes('--self-test')) {
  const bad = {
    'a script from another site': (s) => { s.pages['app.html'] += '<script src="https://cdn.example/x.js"></script>'; },
    'a script written in the page': (s) => { s.pages['app.html'] += '<script>1</script>'; },
    'a script inside a tag': (s) => { s.pages['app.html'] += '<a onclick="x()">'; },
    'another library': (s) => { s.library = 'x'; },
    'pages inside another site': (s) => { s.headers = s.headers.replace("; frame-ancestors 'none'", ''); },
    'the front page inside another site': (s) => { s.frontHeaders = s.frontHeaders.replace('DENY', 'ALLOW'); },
    'scripts from anywhere': (s) => { s.headers = s.headers.replace("script-src 'self'", "script-src 'self' https:"); },
    'a database out of reach': (s) => { s.databaseHost = 'other.supabase.co'; },
    'headers not published': (s) => { s.assemble = ''; },
  };
  for (const [what, spoil] of Object.entries(bad)) {
    const state = now(); spoil(state);
    if (problemsIn(state).length !== 1) { console.error(`FAIL  the self-test: ${what} gives ${problemsIn(state).length} problem(s), not 1.`); process.exit(1); }
  }
}
const found = problemsIn(now());
if (found.length) { console.error(found.map((f) => `FAIL  ${f}`).join('\n')); process.exit(1); }
console.log('PASS  only our own scripts run on the pages, and no other site can show them inside its own');
