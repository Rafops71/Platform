// Items 146 and 147: the Trade Board window names the documents a seller ticked, for a Sell offer only
// (owner, 30 Nov 2026 item 39; docs/AGREED-2026-12-11-documents-in-window.md). Written, not yet run: needs CI and the live project.
// The database half (the feed's names, the checklist still unreadable) is sql/tests/64.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen, openTradeRow, closeTradeDetail } = require('./helpers/session');
const { query } = require('../../scripts/db');

let poster, reader;
const ref = {};

test.describe('documents in the Trade Board window', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    assertConfigured();
    await cleanup();
    poster = await createAccount({ label: 'dwpost', role: 'participant', status: 'approved',
      meta: { first_name: 'Dora', last_name: 'Docposter', company: 'Docposter Metals', phone: '+32471559091' } });
    reader = await createAccount({ label: 'dwread', role: 'participant', status: 'approved',
      meta: { first_name: 'Rex', last_name: 'Docreader', company: 'Docreader Trading', phone: '+32471559092' } });
    const mk = async (type, place, ticks) => {
      const r = (await query(
        `insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, ${type === 'sell' ? 'origin' : 'destination'}, status,
           reference_number, poster_role, principal_kind, docs_seen, truth_confirmed_at, held)
         values ($1, $2, 'Antimony — Ingots', 120, 'Metric tons', 'FOB', $3, 'available', public.next_reference($2), 'principal', $4, $5, now(), false)
         returning id, reference_number`,
        [poster.profileId, type, place, type === 'sell' ? 'producer' : null, type === 'sell' ? 'held' : null])).rows[0];
      for (const [doc, ind] of ticks) {
        await query('insert into public.document_checklist (listing_id, doc_type, indicated) values ($1, $2, $3)', [r.id, doc, ind]);
      }
      return r.reference_number;
    };
    ref.sell = await mk('sell', 'Peru', [['Photographs', true], ['Certificate of Origin', true], ['Assay Report', false]]);
    ref.sellNone = await mk('sell', 'Chile', []);
    ref.buy = await mk('buy', 'Spain', [['Photographs', true]]);
  });

  test.afterAll(async () => { await cleanup(); });

  test('Item147 a Sell offer\'s window names the documents the seller ticked in one line, beside the yes/no statement line', async ({ page }) => {
    await signIn(page, reader, 'app.html');
    await openScreen(page, 'browse');
    const win = await openTradeRow(page, ref.sell);
    await expect(win.locator('[data-documents-line]')).toHaveText('Documents: Certificate of Origin, Photographs');
    await expect(win.locator('[data-statements]'), 'the existing statement line stays').toHaveCount(1);
    await closeTradeDetail(page);
    const none = await openTradeRow(page, ref.sellNone);
    await expect(none.locator('[data-documents-line]'), 'nothing ticked, no line').toHaveCount(0);
  });

  test('Item146 the window never names a document the seller did not tick, and a Buy request never shows a documents line', async ({ page }) => {
    await signIn(page, reader, 'app.html');
    await openScreen(page, 'browse');
    const win = await openTradeRow(page, ref.sell);
    await expect(win).not.toContainText('Assay Report');
    await closeTradeDetail(page);
    const buy = await openTradeRow(page, ref.buy);
    await expect(buy.locator('[data-documents-line]')).toHaveCount(0);
    await expect(buy).not.toContainText('Photographs');
  });
});
