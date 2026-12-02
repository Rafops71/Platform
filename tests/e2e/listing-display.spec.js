// How a listing reads in Browse, and the New listing form (owner, 30 Nov 2026;
// docs/AGREED-2026-11-30-listing-documents-lines.md, items 1, 2, 3, 5, 6, 7, 8 and 14).
//
//   Item102 The documents status is shown ONCE: the member's claim, or "No supporting documentation stated" when there is
//           none, never both; a Buy request shows no documents line at all; the fixed "Document exchange" line is gone (MUST NOT)
//   Item103 The Translate button is on the same line as Contact, on the other side
//   Item104 A closed listing never appears in Browse; its owner still sees it in My listings (MUST NOT)
//   Item105 On New listing the role question comes directly below the listing type, and a Sell offer's Principal option
//           carries only the seller's half of the words
//   Item106 The Documentation Available list: the owner's fourteen items, in three sections, CIS directly below KYC
//
// Rows are found by reference number, never by position: other specs post listings at the same time on the other worker.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, signOut, openScreen, waitForListSettled, tradeRow, openTradeRow, closeTradeDetail } = require('./helpers/session');
const { query } = require('../../scripts/db');

const NOTES = 'Display test notes about the shipment';
let poster, reader;
const ref = {};

test.describe('listing display', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    assertConfigured();
    await cleanup();
    poster = await createAccount({ label: 'ldpost', role: 'participant', status: 'approved',
      meta: { first_name: 'Lorcan', last_name: 'Displaymere', company: 'Displaymere Metals', phone: '+32471559041' } });
    reader = await createAccount({ label: 'ldread', role: 'participant', status: 'approved',
      meta: { first_name: 'Ravenna', last_name: 'Viewfield', company: 'Viewfield Trading', phone: '+32471559042' } });
    const mk = async (type, commodity, role, kind, answer, status, notes) => (await query(
      `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, destination, status, reference_number,
         poster_role, principal_kind, broker_via, docs_seen, notes, truth_confirmed_at)
       values ($1, $2, $3, 10, 'Metric tons', 'FOB', 'Peru', 'Peru', $4, public.next_reference($2), $5, $6, $7, $8, $9, now())
       returning reference_number`,
      [poster.profileId, type, commodity, status, role, kind, role === 'broker' ? 'principal' : null, answer, notes])).rows[0].reference_number;
    ref.claim = await mk('sell', 'Display Copper Claim', 'principal', 'producer', 'held', 'available', NOTES);
    ref.none = await mk('sell', 'Display Copper None', 'broker', null, null, 'available', null);
    ref.buy = await mk('buy', 'Display Copper Buy', 'principal', null, null, 'available', null);
    ref.closed = await mk('sell', 'Display Copper Closed', 'principal', 'producer', 'held', 'closed', null);
  });

  test.afterAll(async () => { await cleanup(); });

  async function openBrowse(page, account) {
    await signIn(page, account, 'app.html');
    await openScreen(page, 'browse');
    await expect(tradeRow(page, ref.claim)).toBeVisible({ timeout: 20_000 });
    await waitForListSettled(page, '#browse-list');
  }

  // Since the Trade Board (items 34, 35, 39) the documents line, Translate and Contact live in the listing's own window: a row
  // is opened, read, and closed again.
  test('Item102 the documents status is shown once, and the "Document exchange" line is gone', async ({ page }) => {
    await openBrowse(page, reader);
    const claim = await openTradeRow(page, ref.claim);
    await expect(claim).toContainText('Supporting documentation: Documentation held and available');
    await expect(claim).not.toContainText('No supporting documentation stated');
    await expect(claim).not.toContainText('Documents indicated');
    await expect(claim).toContainText('Posted ');
    await closeTradeDetail(page);
    {
      const none = await openTradeRow(page, ref.none);
      const text = await none.innerText();
      expect(text.split('No supporting documentation stated').length - 1, 'a Sell offer with no claim says it once').toBe(1);
      expect(text).toContain('Posted ');
      expect(text).not.toContain('No documents indicated');
      // A broker's listing with no answer carries no claim line either, so the sentence is the only status.
      await expect(none.locator('[data-statements]')).not.toContainText('Supporting documentation');
      await closeTradeDetail(page);
    }
    // A Buy request shows NO documents line at all (owner, 30 Nov 2026, item 15): neither a claim nor the sentence.
    {
      const buy = await openTradeRow(page, ref.buy);
      const text = await buy.innerText();
      expect(text).toContain('Posted ');
      expect(text).not.toContain('No supporting documentation stated');
      expect(text).not.toMatch(/No documents indicated|Documents indicated|Supporting documentation/);
      await closeTradeDetail(page);
    }
    const all = await page.locator('#browse-list').innerText();
    expect(all).not.toContain('Document exchange');
    await expect(page.locator('#browse-list [data-docs-line]')).toHaveCount(0);
  });

  test('Item103 the Translate button is on the same line as Contact, on the other side', async ({ page }) => {
    await openBrowse(page, reader);
    const withText = await openTradeRow(page, ref.claim);
    const contact = withText.locator('[data-contact]');
    const translate = withText.locator('[data-translate-btn]');
    await expect(translate).toHaveCount(1);
    await expect(contact, 'a Sell offer is contacted as the seller').toHaveText('Contact seller');
    const c = await contact.boundingBox();
    const t = await translate.boundingBox();
    expect(Math.abs((c.y + c.height / 2) - (t.y + t.height / 2)), 'the same line').toBeLessThan(4);
    expect(t.x, 'Translate is to the right of Contact').toBeGreaterThan(c.x + c.width);
    // The same row of the window holds both, and nothing else sits between them.
    const sameRow = await withText.evaluate((el) =>
      el.querySelector('[data-contact]').parentElement === el.querySelector('[data-translate-btn]').parentElement);
    expect(sameRow).toBe(true);
    await closeTradeDetail(page);
    // A listing with no free text has no Translate button, and Contact is still there.
    const none = await openTradeRow(page, ref.none);
    await expect(none.locator('[data-translate-btn]')).toHaveCount(0);
    await expect(none.locator('[data-contact]')).toHaveCount(1);
    await closeTradeDetail(page);
    // A Buy request is contacted as the buyer.
    const buy = await openTradeRow(page, ref.buy);
    await expect(buy.locator('[data-contact]')).toHaveText('Contact buyer');
  });

  test('Item104 a closed listing is not in Browse for anyone, and its owner still sees it in My listings', async ({ page }) => {
    await openBrowse(page, reader);
    await expect(page.locator('#browse-list', { hasText: ref.closed })).toHaveCount(0);
    await expect(page.locator('#browse-filter-status option[value="closed"]')).toHaveCount(0);
    await signOut(page);
    await signIn(page, poster, 'app.html');
    await openScreen(page, 'browse');
    await expect(tradeRow(page, ref.claim)).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#browse-list', { hasText: ref.closed }), 'not even to the member who posted it').toHaveCount(0);
    await openScreen(page, 'my-listings');
    await expect(page.locator('#screen-my-listings .list-row', { hasText: ref.closed })).toBeVisible({ timeout: 20_000 });
  });

  test('Item105 on New listing the role comes directly below the type, and a Sell offer\'s Principal says only the seller\'s half', async ({ page }) => {
    await signIn(page, poster, 'app.html');
    await openScreen(page, 'new-listing');
    const order = await page.evaluate(() => {
      const y = (sel) => document.querySelector(sel).getBoundingClientRect().top;
      return { type: y('input[name="type"]'), role: y('#poster_role'), commodity: y('#commodity-select') };
    });
    expect(order.role, 'role is below the type').toBeGreaterThan(order.type);
    expect(order.role, 'role is above the commodity').toBeLessThan(order.commodity);
    // Directly below: no other question sits between the type and the role.
    const between = await page.evaluate(() => {
      const form = document.getElementById('listing-form');
      const els = Array.from(form.querySelectorAll('input:not([type=hidden]), select, textarea'));
      const t = els.findIndex((e) => e.name === 'type' && e.value === 'buy');
      const r = els.findIndex((e) => e.id === 'poster_role');
      return els.slice(t + 1, r).map((e) => e.id || e.name);
    });
    expect(between).toEqual([]);
    await page.check('input[name="type"][value="sell"]');
    await expect(page.locator('#poster_role option[value="principal"]')).toHaveText('Principal - I produce the goods or hold legal title to them');
    await page.check('input[name="type"][value="buy"]');
    await expect(page.locator('#poster_role option[value="principal"]')).toHaveText('Principal - I purchase as the contracting party');
  });

  test('Item105 the Buy wording of the Principal option survives a page that finishes loading after the type was chosen', async ({ page }) => {
    // The commodities arrive last in the page's start-up and applyTranslations() runs after them, rewriting every data-i18n text.
    // Held back 3 s here so the member chooses Buy first; without showRoleQuestions() after it the Sell words came back.
    await page.route(/\/rest\/v1\/commodities/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      await route.continue();
    });
    await signIn(page, poster, 'app.html');
    await openScreen(page, 'new-listing');
    await page.check('input[name="type"][value="buy"]');
    await expect(page.locator('#poster_role option[value="principal"]')).toHaveText('Principal - I purchase as the contracting party');
    // The start-up finishes: the commodity list is there, and the page has had its translations applied.
    await expect.poll(async () => (await page.locator('#commodity-select option').evaluateAll((os) => os.map((o) => o.value))).includes('Antimony'),
      { timeout: 20_000 }).toBe(true);
    await waitForListSettled(page, '#my-listings-list');
    await expect(page.locator('#poster_role option[value="principal"]')).toHaveText('Principal - I purchase as the contracting party');
  });

  test('Item106 the Documentation Available list is the owner\'s fourteen items in three sections, CIS directly below KYC', async ({ page }) => {
    await signIn(page, poster, 'app.html');
    await openScreen(page, 'new-listing');
    await expect(page.locator('#listing-form legend[data-i18n="form.documentsYouHave"]')).toHaveText('Documentation Available');
    const shown = await page.locator('#doc-checklist').evaluate((el) =>
      Array.from(el.children).map((c) => c.tagName === 'P' ? `# ${c.textContent.trim()}` : c.textContent.trim()));
    expect(shown).toEqual([
      '# Material / Product Documentation',
      'Certificate of Analysis (COA) / Assay Report',
      'Certificate of Origin',
      'Proof of Title / Ownership Documentation',
      'Warehouse Receipt, where applicable',
      'Bill of Lading / Shipping Documentation, where applicable',
      'Packing List, where applicable',
      'Export / Import Permits or Licences, where applicable',
      'Other Relevant Product / Material Documentation',
      '# Media',
      'Photographs',
      'Videos',
      '# Company / Compliance & Supporting Documentation',
      'Company Registration / Corporate Documents',
      'KYC Documentation',
      'CIS (Customer Information Sheet)',
      'Written Mandate / Authorisation',
    ]);
    await expect(page.locator('#doc-checklist input[type="checkbox"]')).toHaveCount(14);
  });
});
