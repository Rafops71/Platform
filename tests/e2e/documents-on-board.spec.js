// Items 148 to 151: documents on the Trade Board (owner, 12 Dec 2026, option B; docs/AGREED-2026-12-12-documents-on-board.md).
// Written, not yet run: needs CI and the live project. No database change: the feed already carries documents and truth_confirmed_at.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen, showTradeSide } = require('./helpers/session');
const { query } = require('../../scripts/db');

let poster, reader;
const ref = {};
const BANNED = /verif|check|trust|comprob|confia|fiabl/i;

const rowOf = (page, r) => page.locator('#browse-list .trade-row', { hasText: r });
const mineInOrder = (page) => page.evaluate((refs) => Array.from(document.querySelectorAll('#browse-list .trade-row'))
  .map((tr) => tr.dataset.ref).filter((r) => refs.includes(r)), Object.values(ref));

test.describe('documents on the Trade Board', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    assertConfigured();
    await cleanup();
    poster = await createAccount({ label: 'dbpost', role: 'participant', status: 'approved',
      meta: { first_name: 'Dina', last_name: 'Boardposter', company: 'Boardposter Metals', phone: '+32471559191' } });
    reader = await createAccount({ label: 'dbread', role: 'participant', status: 'approved',
      meta: { first_name: 'Ralf', last_name: 'Boardreader', company: 'Boardreader Trading', phone: '+32471559192' } });
    const mk = async (type, place, ticks) => {
      const r = (await query(
        `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, ${type === 'sell' ? 'origin' : 'destination'}, status,
           reference_number, poster_role, principal_kind, docs_seen, truth_confirmed_at, held)
         values ($1, $2, 'Antimony — Ingots', 120, 'Metric tons', 'FOB', $3, 'available', public.next_reference($2), 'principal', $4, $5, '2026-12-10T12:00:00Z', false)
         returning id, reference_number`,
        [poster.profileId, type, place, type === 'sell' ? 'producer' : null, type === 'sell' ? 'held' : null])).rows[0];
      for (const [doc, ind] of ticks) {
        await query('insert into public.document_checklist (listing_id, doc_type, indicated) values ($1, $2, $3)', [r.id, doc, ind]);
      }
      return r.reference_number;
    };
    ref.sellDocs = await mk('sell', 'Peru', [['Photographs', true], ['Certificate of Origin', true]]);
    ref.sellOne = await mk('sell', 'Bolivia', [['Photographs', true]]);
    ref.sellNone = await mk('sell', 'Chile', [['Assay Report', false]]);
    ref.buy = await mk('buy', 'Spain', [['Photographs', true]]);
  });

  test.afterAll(async () => { await cleanup(); });

  test('Item148 a Sell offer with a ticked document shows one grey line under the commodity: "Documents stated by seller", a dot, the statement date as a short day and month', async ({ page }) => {
    await signIn(page, reader, 'app.html');
    await openScreen(page, 'browse');
    await showTradeSide(page, 'all');
    const mark = rowOf(page, ref.sellDocs).locator('[data-board-documents]');
    await expect(mark).toHaveCount(1);
    await expect(mark).toHaveText(/Documents stated by seller · 10 Dec$/);
    await expect(rowOf(page, ref.sellOne).locator('[data-board-documents]')).toHaveText(/Documents stated by seller · 10 Dec$/);
    // On a phone too the line is under the commodity, not squeezed in beside it (the demo twin also checks that no word breaks).
    await page.setViewportSize({ width: 390, height: 844 });
    const name = await rowOf(page, ref.sellDocs).locator('[data-commodity-name]').boundingBox();
    const line = await mark.boundingBox();
    expect(line.y, 'the documents line is under the commodity on a phone').toBeGreaterThanOrEqual(name.y + name.height - 1);
  });

  test('Item149 no mark on a Buy request, none on a Sell offer without a ticked document, and no count anywhere', async ({ page }) => {
    await signIn(page, reader, 'app.html');
    await openScreen(page, 'browse');
    await showTradeSide(page, 'all');
    await expect(rowOf(page, ref.buy).locator('[data-board-documents]')).toHaveCount(0);
    await expect(rowOf(page, ref.sellNone).locator('[data-board-documents]')).toHaveCount(0);
    // Two documents are ticked on one offer and one on the other: the line reads the same, with no number in it.
    const two = (await rowOf(page, ref.sellDocs).locator('[data-board-documents]').innerText()).trim();
    const one = (await rowOf(page, ref.sellOne).locator('[data-board-documents]').innerText()).trim();
    expect(two).toBe(one);
    expect(two.replace(/10 Dec/, '')).not.toMatch(/\d/);
  });

  test('Item150 the words verified, checked and trusted never appear on the documents line or its filter', async ({ page }) => {
    await signIn(page, reader, 'app.html');
    await openScreen(page, 'browse');
    await showTradeSide(page, 'all');
    await expect(rowOf(page, ref.sellDocs).locator('[data-board-documents]')).toHaveCount(1);
    for (const text of await page.locator('#browse-list [data-board-documents]').allInnerTexts()) expect(text).not.toMatch(BANNED);
    const options = await page.locator('#browse-filter-documents option').allInnerTexts();
    expect(options).toEqual(['All offers', 'Only offers with documents stated']);
    for (const text of options) expect(text).not.toMatch(BANNED);
  });

  test('Item151 the documents filter starts on All offers, and "Only offers with documents stated" only narrows: same order, nothing ranked', async ({ page }) => {
    await signIn(page, reader, 'app.html');
    await openScreen(page, 'browse');
    await showTradeSide(page, 'all');
    await expect(page.locator('#browse-filter-documents')).toHaveValue('all');
    const all = await mineInOrder(page);
    expect(all.sort()).toEqual(Object.values(ref).sort());
    const allOrder = await mineInOrder(page);
    await page.selectOption('#browse-filter-documents', 'with');
    // The change blanks the list to "Loading..." before it draws again: wait for the drawn table (an offer with documents is in it) before reading it.
    await expect(rowOf(page, ref.sellDocs)).toHaveCount(1);
    await expect(rowOf(page, ref.sellNone)).toHaveCount(0);
    const narrowed = await mineInOrder(page);
    expect(new Set(narrowed)).toEqual(new Set([ref.sellDocs, ref.sellOne]));
    expect(narrowed, 'the same relative order as on All offers').toEqual(allOrder.filter((r) => narrowed.includes(r)));
    await page.selectOption('#browse-filter-documents', 'all');
    await expect(rowOf(page, ref.buy)).toHaveCount(1);
  });
});
