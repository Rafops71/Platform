// The protections of the pages (docs/AGREED-2026-12-29-page-protections.md). The test server sends the same rules as the live site (_headers,
// scripts/serve.js), so every other browser test runs under them too. No account is needed here.

'use strict';

const http = require('http');
const { test, expect } = require('@playwright/test');

const PAGES = ['index.html', 'register.html', 'reset.html', 'confirm-email.html', 'terms.html', 'app.html', 'operator.html'];

/** What the browser refused on a page, as "rule address". */
async function refusals(page) {
  const seen = [];
  await page.exposeFunction('tellRefusal', (what) => { seen.push(what); });
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => window.tellRefusal(`${e.effectiveDirective} ${e.blockedURI}`)));
  return seen;
}

test('Item198 every page works under its own rules, loads its scripts from our own site, and refuses a foreign one', async ({ page, baseURL }) => {
  const seen = await refusals(page);
  const foreign = [];
  page.on('request', (r) => { if (r.resourceType() === 'script' && !r.url().startsWith(baseURL)) foreign.push(r.url()); });
  for (const name of PAGES) {
    const answer = await page.goto(`/${name}`, { waitUntil: 'load' });
    expect(answer.headers()['content-security-policy'], name).toContain("script-src 'self';");
    await page.waitForLoadState('networkidle');
  }
  expect(seen, 'nothing the pages need is refused').toEqual([]);
  expect(foreign).toEqual([]);

  // CONTROL: a foreign script and one written into the page are refused, so the silence above means something.
  await page.goto('/index.html');
  await page.route('https://foreign.example/**', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.foreignRan = true;' }));
  await page.evaluate(() => {
    const a = document.createElement('script'); a.src = 'https://foreign.example/x.js'; document.body.appendChild(a);
    const b = document.createElement('script'); b.textContent = 'window.writtenRan = true;'; document.body.appendChild(b);
  });
  await expect.poll(() => seen.length, { timeout: 10_000 }).toBe(2);
  expect(await page.evaluate(() => [window.foreignRan, window.writtenRan])).toEqual([undefined, undefined]);
});

test('Item198 another website cannot show a page of the app inside its own', async ({ page, baseURL }) => {
  const other = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end(req.url === '/plain' ? '<h1>Plain page</h1>' : `<iframe name="ours" src="${baseURL}/index.html"></iframe><iframe name="plain" src="/plain"></iframe>`);
  });
  await new Promise((done) => other.listen(0, '127.0.0.1', done));
  try {
    await page.goto(`http://127.0.0.1:${other.address().port}/`, { waitUntil: 'load' });
    await expect(page.frameLocator('iframe[name="plain"]').locator('h1'), 'CONTROL: a page without the rule is shown').toHaveText('Plain page');
    await expect(page.frameLocator('iframe[name="ours"]').locator('#email')).toHaveCount(0);
    expect(page.frame({ name: 'ours' }).url()).not.toContain('index.html');
  } finally { await new Promise((done) => other.close(done)); }
});
