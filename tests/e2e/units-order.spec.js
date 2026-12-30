// The Unit and "Price per" dropdowns must both list their units in plain
// alphabetical order.
//
// Both are fed from the single UNITS constant in js/utils.js, so this could be
// asserted against the array alone — but that would pass even if a dropdown
// stopped using UNITS, or re-sorted on the way to the DOM. The check that is
// worth having is the one on the rendered <option> list a participant sees.
//
// Ordering is asserted on the option VALUES, which are canonical English. The
// Spanish labels are not alphabetical in Spanish and are not meant to be:
// reordering per language would move an option under the participant while
// they were switching, and the stored value is the English one either way.

'use strict';

const { test, expect } = require('@playwright/test');
const { createAccount, cleanup, assertConfigured } = require('./helpers/fixtures');
const { signIn, openScreen } = require('./helpers/session');
const { query } = require('../../scripts/db');

// Every unit that must survive the sort. DMTU is listed here explicitly
// because it is the one with a parenthetical and the one most likely to be
// "tidied" into a group of its own at the end of the list.
const EXPECTED = [
  'Barrels',
  'Cubic meters',
  'Dry Metric Ton Units (DMTU)',
  'Gallons',
  'Grams',
  'Kilograms',
  'Liters',
  'Metric tons',
  'Ounces',
  'Pounds',
];

let participant;

test.beforeAll(async () => {
  assertConfigured();
  await cleanup();
  participant = await createAccount({ label: 'units', role: 'participant', status: 'approved' });
});

test.afterAll(async () => { await cleanup(); });

async function optionValues(page, selectId) {
  return page.locator(`#${selectId} option`).evaluateAll(opts =>
    opts.map(o => o.value).filter(v => v !== '')  // drop the leading blank
  );
}

test.describe.serial('unit dropdowns are alphabetical', () => {

  test.beforeEach(async ({ page }) => {
    // Every test starts in English. These tests share ONE member, and the Spanish test below presses ES, which the page saves to the member's
    // profile (profiles.language) and which the NEXT sign-in adopts: whether that write landed before the next test signed in decided whether
    // the next test saw English or Spanish (CI run 46915892774: the English commodity test read the fixed Spanish names). The Spanish tests
    // also wait for their own write below, so the reset here never races a write still in flight.
    await query(`update public.profiles set language = 'en' where id = $1`, [participant.profileId]);
    // signIn() waits for #user-name, which is what makes the click and the
    // read below safe: the unit selects are populated in that same
    // synchronous block. Without that wait this spec read #price_unit back as
    // an empty option list. See tests/e2e/helpers/session.js.
    await signIn(page, participant);
    await openScreen(page, 'new-listing');
  });

  for (const selectId of ['unit', 'price_unit']) {
    test(`#${selectId} lists every unit in alphabetical order`, async ({ page }) => {
      const values = await optionValues(page, selectId);

      // Nothing dropped or duplicated by the reordering.
      expect([...values].sort()).toEqual([...EXPECTED].sort());
      expect(values).toContain('Dry Metric Ton Units (DMTU)');

      // Case-insensitive alphabetical, with no group pinned anywhere.
      const alphabetical = [...values].sort((a, b) =>
        a.toLowerCase().localeCompare(b.toLowerCase())
      );
      expect(values).toEqual(alphabetical);
      expect(values).toEqual(EXPECTED);
    });
  }

  test('Item17 the Spanish labels follow the same option order', async ({ page }) => {
    // The page saves the chosen language to the member's profile; wait for that write to finish so it cannot land in the next test.
    const saved = page.waitForResponse((r) => r.url().includes('/rest/v1/profiles') && r.request().method() === 'PATCH');
    await page.click('#lang-toggle .lang-btn >> nth=1');
    // Translating must not reorder or drop options — only relabel them.
    for (const selectId of ['unit', 'price_unit']) {
      expect(await optionValues(page, selectId)).toEqual(EXPECTED);
    }
    await expect(page.locator('#unit option[value="Metric tons"]')).toHaveText('Toneladas métricas');
    await saved;
  });

  // ITEM 17 for commodities (owner, 1 Dec 2026: fixed English and Spanish names; the list is alphabetical in the language on screen).
  // The test used to look at units only. The Spanish names below are the fixed ones; the values under them stay the English names.
  const SPANISH = {
    'Aluminum Ingots — A7': 'Lingotes de aluminio — A7', 'Aluminum Ingots — A8': 'Lingotes de aluminio — A8', 'Antimony — Concentrate': 'Antimonio — Concentrado', 'Antimony — Ingots': 'Antimonio — Lingotes', 'Chrome Concentrate': 'Concentrado de cromo',
    'Chrome Ore': 'Mineral de cromo', 'Copper Cathodes — Grade A': 'Cátodos de cobre — Grado A', 'Copper Concentrate': 'Concentrado de cobre',
    'Crude Oil': 'Petróleo crudo', 'EN590 Diesel': 'Diésel EN590', 'Ferrochrome — High Carbon': 'Ferrocromo — Alto carbono',
    'Ferrochrome — Low Carbon': 'Ferrocromo — Bajo carbono', 'Gold — Bullion': 'Oro — Refinado (bullion)', 'Gold — Doré': 'Oro — Doré',
    'HMS 1&2 (80:20)': 'HMS 1&2 (80:20)', 'Hot Briquetted Iron (HBI)': 'Hierro briquetado en caliente (HBI)', 'Iron Ore — Concentrate': 'Mineral de hierro — Concentrado', 'Iron Ore — Fines': 'Mineral de hierro — Finos', 'Iron Ore — Lump': 'Mineral de hierro — Granulado (lump)', 'Iron Ore — Pellets': 'Mineral de hierro — Pellets',
    'Jet A-1': 'Jet A-1', 'Lead Concentrate': 'Concentrado de plomo', 'Lead Ingots': 'Lingotes de plomo', 'LNG': 'GNL',
    'Manganese Concentrate': 'Concentrado de manganeso', 'Manganese Ore': 'Mineral de manganeso', 'Palladium': 'Paladio',
    'Petroleum Coke — Calcined': 'Coque de petróleo — Calcinado',
    'Petroleum Coke — Fuel Grade': 'Coque de petróleo — Grado combustible', 'Platinum': 'Platino', 'Silver — Bullion': 'Plata — Refinada (bullion)', 'Silver — Doré': 'Plata — Doré', 'Steel Billets': 'Palanquillas de acero',
    'Thermal Coal': 'Carbón térmico', 'Zinc Concentrate': 'Concentrado de zinc', 'Zinc Ingots': 'Lingotes de zinc',
  };
  const commodityOptions = (page) => page.locator('#commodity-select option').evaluateAll(opts =>
    opts.map(o => ({ value: o.value, label: o.textContent.trim() })).filter(o => o.value !== '' && o.value !== '__other__'));

  // The commodities arrive LAST in the page's start-up (a request to the database, after the units, which are drawn at once), so the list is
  // empty for a moment after the screen opens. Reading it then is reading nothing: wait until the page has drawn it (the whole list of the
  // fixed names, not just one), then read.
  const waitForCommodities = async (page) => {
    await expect.poll(async () => (await commodityOptions(page)).length, { timeout: 20_000, message: 'the commodity list was never drawn' })
      .toBeGreaterThanOrEqual(Object.keys(SPANISH).length);
  };

  test('Item17 commodities are listed alphabetically in English, under their English names', async ({ page }) => {
    await waitForCommodities(page);
    const options = await commodityOptions(page);
    for (const name of Object.keys(SPANISH)) expect(options.map(o => o.value), `${name} is on offer`).toContain(name);
    expect(options.map(o => o.label)).toEqual(options.map(o => o.value));
    const sorted = [...options.map(o => o.label)].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
    expect(options.map(o => o.label)).toEqual(sorted);
  });

  test('Item17 in Spanish the commodities carry their fixed Spanish names, alphabetical in Spanish, with the same values underneath', async ({ page }) => {
    await waitForCommodities(page);
    const english = await commodityOptions(page);
    await page.click('#lang-toggle .lang-btn >> nth=1');
    await expect(page.locator('#unit option[value="Metric tons"]')).toHaveText('Toneladas métricas');
    await expect.poll(async () => (await commodityOptions(page)).find(o => o.value === 'Silver — Doré')?.label, { timeout: 15_000 }).toBe('Plata — Doré');
    const spanish = await commodityOptions(page);
    for (const [value, label] of Object.entries(SPANISH)) {
      expect(spanish.find(o => o.value === value)?.label, `the Spanish name of ${value}`).toBe(label);
    }
    expect([...spanish.map(o => o.value)].sort(), 'nothing dropped, nothing added, values still English').toEqual([...english.map(o => o.value)].sort());
    const labels = spanish.map(o => o.label);
    expect(labels, 'alphabetical in Spanish').toEqual([...labels].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })));
  });
});
