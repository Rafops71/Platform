#!/usr/bin/env node
'use strict';
// Builds the DEMO site into dist-demo/: the same screens, with fake data and
// no connection to Supabase. Run with `npm run build:demo`.
//
// WHAT IT DOES
//
//   1. Copies css/, js/, films/ and the HTML pages, exactly as the live site
//      ships them (scripts/assemble-site.sh), except:
//   2. js/supabase-config.js is NOT copied. In its place each page loads
//      js/demo/seed.js and js/demo/mock-supabase.js, which define the same
//      `myplatform` client name in memory.
//   3. The Supabase script from the CDN is removed from every page, so the
//      demo never asks the CDN for it.
//   4. js/demo/demo-ui.js is added to every page: the "example data" ribbon,
//      and on the start page the demo's one enter button.
//   5. NO LOGIN, NO SIGN-UP, NO PASSWORD PAGES (owner, 29 Nov 2026: "no login and
//      password on the first page", "a pure demo of the app", "the terms and
//      conditions not on the demo"). terms.html, register.html and reset.html are
//      not copied into either demo, the start page keeps only its logo, the
//      language switch (member demo) and the demo's own enter button(s), and the
//      links the app pages had to the removed pages are taken out of the demo
//      copy. check() fails the build if any of this slips back.
//
// WHY THE REAL CONFIG IS READ, NOT COPIED
//
// The real project address and publishable key live only in
// js/supabase-config.js. This script reads them from there and then refuses
// to finish if either one, or any "supabase.co" address, appears anywhere in
// dist-demo/. A demo that quietly talks to the live database is the one
// mistake this build must not make, so it is checked, not hoped for.
//
// The real site is untouched: nothing here changes a file in the repository.

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

// THE TWO DEMOS. The member demo (dist-demo/) is the default and is unchanged.
// DEMO_KIND=operator builds the Operator demo (dist-demo-operator/): the
// Operator console on the same fake data, with one sign-in button and no
// member screens. It is published to its own project and is never linked from
// the member demo. Item 42 (owner's decision).
const KIND = process.env.DEMO_KIND === 'operator' ? 'operator' : 'member';
const OUT = path.join(ROOT, KIND === 'operator' ? 'dist-demo-operator' : 'dist-demo');
// The Operator demo carries only these pages. Nothing member-only is copied.
const OPERATOR_PAGES = ['index.html', 'operator.html'];
// Pages that belong to the real login, sign-up and password flows. NEITHER demo carries them (owner, 29 Nov 2026).
const NO_LOGIN_PAGES = ['terms.html', 'register.html', 'reset.html'];

const SUPABASE_CDN_TAG = /<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@[^"]*"><\/script>\r?\n?/g;
const REAL_CONFIG_TAG = /<script src="js\/supabase-config\.js"><\/script>/g;
const DEMO_CLIENT_TAGS = '<script src="js/demo/seed.js"></script>\n<script src="js/demo/mock-supabase.js"></script>';
const DEMO_UI_TAG = '<script src="js/demo/demo-ui.js"></script>';

// The demo is for members only. The Operator console is not part of it at all:
// not its page, not its script, and no way into it from the demo's sign-in.
// (Owner's correction, 3 Nov: no Operator entry in the demo.)
const EXCLUDED_PAGES = KIND === 'operator' ? [...NO_LOGIN_PAGES] : ['operator.html', ...NO_LOGIN_PAGES];
const EXCLUDED_FILES = KIND === 'operator' ? ['js/app.js'] : ['js/operator.js'];

// ------------------------------------------------ the values that must not ship
function forbiddenValues() {
  const real = fs.readFileSync(path.join(ROOT, 'js', 'supabase-config.js'), 'utf8');
  const url = (real.match(/https:\/\/[a-z0-9-]+\.supabase\.co/) || [])[0];
  const key = (real.match(/sb_publishable_[A-Za-z0-9_-]+/) || [])[0];
  if (!url || !key) throw new Error('could not read the Supabase URL and key from js/supabase-config.js');
  const ref = url.replace('https://', '').split('.')[0];
  return [url, key, ref, 'supabase.co', 'sb_publishable_', 'sb_secret_'];
}

// ------------------------------------------------------------------- build --
function copyDir(from, to, skip) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (skip && skip(src)) continue;
    if (entry.isDirectory()) copyDir(src, dst, skip);
    else fs.copyFileSync(src, dst);
  }
}

/** Cut `from` up to (not including) `to` out of `text`; both must be found, so a changed page cannot slip past silently. */
function cutBetween(text, from, to, what) {
  const a = text.indexOf(from);
  const b = a === -1 ? -1 : text.indexOf(to, a);
  if (a === -1 || b === -1) throw new Error(`build-demo: could not find ${what} in index.html to remove it from the demo`);
  return text.slice(0, a) + text.slice(b);
}

/** The demo's start page: no email box, no password box, no "forgotten password" link or panel, no notice area, no
 *  walkthrough film under the sign-in box, no "access is by invitation only" line. What stays: the logo row, the language
 *  switch (member demo) and, added by js/demo/demo-ui.js, the one enter button. */
function startPage(html) {
  let out = html;
  // The tagline says "Sign in to continue", which is not true of a demo with no sign-in: out too.
  out = cutBetween(out, '<p data-i18n="login.tagline">', '</div>\n\n  <div id="notice"', 'the sign-in tagline'); 
  out = cutBetween(out, '<div id="notice" class="card hidden"></div>', '<div class="card">\n    <form id="login-form">', 'the notice area');
  out = cutBetween(out, '<div class="card">\n    <form id="login-form">', '<!-- The member walkthrough', 'the sign-in form card');
  out = cutBetween(out, '<!-- The member walkthrough', '</main>', 'the walkthrough film and the invitation line');
  return out;
}

/** The app pages' links to the removed pages (the Terms page): taken out of the demo copy, so no link leads to a missing page. */
function withoutRemovedLinks(html) {
  return html
    .replace(/<footer class="app-footer">\s*<a href="terms\.html"[^>]*id="footer-terms-link"[^>]*>[^<]*<\/a>\s*<\/footer>\r?\n?/g, '')
    .replace(/[ \t]*<p><a href="terms\.html"[^>]*>[^<]*<\/a><\/p>\r?\n?/g, '');
}

/** Elements marked data-live-only (the Home banner's tagline) are for the live site: the demo copy does not carry them.
 *  Only a <p> with plain text inside is handled (that is all that is marked today); anything else marked this way is left in
 *  place and check() then fails the build, so it can never reach a demo unnoticed. */
function withoutLiveOnly(html) {
  return html.replace(/[ \t]*<p\b[^>]*\bdata-live-only\b[^>]*>[^<]*<\/p>\r?\n?/g, '');
}

function rewritePage(html, file) {
  let out = html.replace(SUPABASE_CDN_TAG, '');
  if (file === 'index.html') out = startPage(out);
  out = withoutRemovedLinks(out);
  out = withoutLiveOnly(out);
  if (KIND === 'operator') {
    // Before any other script, so the demo's seed and sign-in panel can read it.
    out = out.replace('<head>', '<head>\n<script>window.DEMO_KIND = "operator";</script>');
  }
  if (REAL_CONFIG_TAG.test(out)) {
    REAL_CONFIG_TAG.lastIndex = 0;
    out = out.replace(REAL_CONFIG_TAG, DEMO_CLIENT_TAGS);
  } else {
    // A page that never talked to the database (terms.html) still
    // gets the ribbon, but not the client.
  }
  const at = out.lastIndexOf('</body>');
  out = at === -1 ? out + '\n' + DEMO_UI_TAG + '\n' : out.slice(0, at) + DEMO_UI_TAG + '\n' + out.slice(at);
  return out;
}

function build() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  copyDir(path.join(ROOT, 'css'), path.join(OUT, 'css'));
  copyDir(path.join(ROOT, 'films'), path.join(OUT, 'films'));
  copyDir(path.join(ROOT, 'js'), path.join(OUT, 'js'),
    (src) => path.basename(src) === 'supabase-config.js'
      || EXCLUDED_FILES.some((f) => src === path.join(ROOT, f)));

  const pages = fs.readdirSync(ROOT)
    .filter((f) => f.endsWith('.html') && !EXCLUDED_PAGES.includes(f))
    .filter((f) => KIND !== 'operator' || OPERATOR_PAGES.includes(f))
    .sort();
  for (const page of pages) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    fs.writeFileSync(path.join(OUT, page), rewritePage(html, page));
  }

  // The removed pages, opened by hand, send the visitor to the demo's start page (not a 404): a Cloudflare Pages `_redirects`
  // file in the output folder (one rule per line: source, destination, status; docs:
  // developers.cloudflare.com/pages/configuration/redirects). Both spellings: the page file and the address without .html.
  const rules = ['# Opened by hand, the login, sign-up and password pages are not in this demo: send the visitor to the start page.'];
  for (const f of NO_LOGIN_PAGES) {
    const name = f.replace(/\.html$/, '');
    rules.push(`/${f} /index.html 302`, `/${name} /index.html 302`);
  }
  fs.writeFileSync(path.join(OUT, '_redirects'), rules.join('\n') + '\n');

  let revision = process.env.GITHUB_SHA || 'unknown';
  try { revision = process.env.GITHUB_SHA || execSync('git rev-parse HEAD', { cwd: ROOT }).toString().trim(); } catch (e) { /* not a checkout */ }
  fs.writeFileSync(path.join(OUT, 'REVISION'), revision + ' (demo build)\n');
  return pages;
}

// ------------------------------------------------------------------ check --
function listFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(p));
    else out.push(p);
  }
  return out;
}

function check(pages) {
  const problems = [];
  const forbidden = forbiddenValues();
  const files = listFiles(OUT);

  for (const file of files) {
    // Every file, whatever its extension: a key in a video or a map file would still ship.
    const text = fs.readFileSync(file).toString('latin1');
    for (const bad of forbidden) {
      if (text.includes(bad)) problems.push(`${path.relative(OUT, file)} contains "${bad}"`);
    }
  }
  for (const f of [...EXCLUDED_PAGES, ...EXCLUDED_FILES]) {
    if (fs.existsSync(path.join(OUT, f))) problems.push(`${f} was copied into ${path.basename(OUT)} (not allowed in this demo)`);
  }
  if (KIND === 'member') {
    for (const page of pages) {
      const html = fs.readFileSync(path.join(OUT, page), 'utf8');
      if (/js\/operator\.js/.test(html)) problems.push(`${page} loads the Operator console script`);
    }
    if (/data-i18n="login\.noAccount"/.test(fs.readFileSync(path.join(OUT, 'index.html'), 'utf8'))) problems.push('index.html (member demo) still has the invitation-only line');
  } else {
    // The Operator demo has no member pages, and no member film on its pages.
    for (const page of ['app.html', 'register.html', 'reset.html']) {
      if (fs.existsSync(path.join(OUT, page))) problems.push(`${page} was copied into the Operator demo`);
    }
    for (const page of pages) {
      if (!OPERATOR_PAGES.includes(page)) problems.push(`${page} is not allowed in the Operator demo`);
      if (!/window\.DEMO_KIND = "operator"/.test(fs.readFileSync(path.join(OUT, page), 'utf8'))) {
        problems.push(`${page} does not declare the Operator demo`);
      }
    }
  }
  // NO LOGIN in either demo (owner, 29 Nov 2026): none of the login, sign-up and password pages, and nothing of the real
  // login form on the start page.
  for (const f of NO_LOGIN_PAGES) {
    if (fs.existsSync(path.join(OUT, f))) problems.push(`${f} was copied into ${path.basename(OUT)} (no login, sign-up or password page may be in a demo)`);
  }
  const redirects = fs.existsSync(path.join(OUT, '_redirects')) ? fs.readFileSync(path.join(OUT, '_redirects'), 'utf8') : '';
  for (const f of NO_LOGIN_PAGES) {
    for (const src of [`/${f}`, `/${f.replace(/\.html$/, '')}`]) {
      if (!new RegExp(`^${src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+/index\\.html\\s+302\\s*$`, 'm').test(redirects)) problems.push(`_redirects has no rule sending ${src} to /index.html`);
    }
  }
  const start = fs.existsSync(path.join(OUT, 'index.html')) ? fs.readFileSync(path.join(OUT, 'index.html'), 'utf8') : '';
  for (const [re, what] of [
    [/type="password"/i, 'a password box'], [/type="email"/i, 'an email box'], [/id="login-form"/, 'the login form'],
    [/forgot/i, 'the forgotten-password link or panel'], [/walkthrough-video/, 'the walkthrough film'],
    [/id="login-btn"/, 'the Sign In button'],
  ]) {
    if (re.test(start)) problems.push(`the demo's start page still has ${what}`);
  }
  if (fs.existsSync(path.join(OUT, 'js', 'supabase-config.js'))) {
    problems.push('js/supabase-config.js was copied into dist-demo (it holds the real project address)');
  }

  for (const page of pages) {
    const html = fs.readFileSync(path.join(OUT, page), 'utf8');
    if (/cdn\.jsdelivr\.net\/npm\/@supabase/.test(html)) problems.push(`${page} still loads the Supabase library`);
    if (/js\/supabase-config\.js/.test(html)) problems.push(`${page} still loads the real client configuration`);
    if (/js\/demo\/demo-ui\.js/.test(html) === false) problems.push(`${page} has no demo ribbon`);
    if (/<[^>]*\bdata-live-only\b/.test(html)) problems.push(`${page} still carries an element that is for the live site only`);
    const usesClient = /js\/demo\/mock-supabase\.js/.test(html);
    const originallyUsed = /js\/supabase-config\.js/.test(fs.readFileSync(path.join(ROOT, page), 'utf8'));
    if (originallyUsed && !usesClient) problems.push(`${page} talks to the database but has no demo client`);
  }

  // Every local file a page points at must exist in the demo, as in assemble-site.sh.
  const refs = new Set();
  for (const page of pages) {
    const html = fs.readFileSync(path.join(OUT, page), 'utf8');
    for (const m of html.matchAll(/(?:src|href|poster)="([^"#?]+)/g)) {
      if (/^(https?:|mailto:|tel:|\/\/|data:)/.test(m[1])) continue;
      refs.add(m[1].replace(/^\.\//, ''));
    }
  }
  for (const ref of refs) {
    if (!fs.existsSync(path.join(OUT, ref))) problems.push(`a page points at ${ref}, which is not in the demo`);
  }

  return problems;
}

const pages = build();
const problems = check(pages);
if (problems.length) {
  console.error('DEMO BUILD REFUSED - these must be fixed before anything is published:');
  problems.forEach((p) => console.error('  - ' + p));
  process.exit(1);
}
const count = listFiles(OUT).length;
console.log(`Demo built in ${path.basename(OUT)}/: ${count} files, ${pages.length} pages. No Supabase address or key found in it.`);
