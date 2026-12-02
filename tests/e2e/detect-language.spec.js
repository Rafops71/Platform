// The language of a typed text (owner, 2 Dec 2026, via the overseer: a SAFE OVERRIDE of the poster's page language when the text itself
// says clearly which language it is in; docs/AGREED-2026-11-30-listing-documents-lines.md item 36).
//
//   Item129 The detector is pure and offline and answers 'en', 'es' or "not sure": it is never WRONG on the samples (the right
//           language or "not sure"), it is sure about real sentences, and it is NOT sure about bare codes and numbers, which then
//           change nothing; it holds no call, no storage and no logging, and is used in exactly one place, to choose which
//           language the translator is told the text is in (MUST NOT: override when not sure, change anything a member sees,
//           send text anywhere but the translator)
//
// The test loads EXACTLY the block between DETECT-BEGIN and DETECT-END of the Edge Function's source, so what is tested is what is
// deployed. It needs no browser, no database and no translation service.

'use strict';

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

const SOURCE = fs.readFileSync(path.join(__dirname, '..', '..', 'supabase', 'functions', 'translate-listing', 'index.ts'), 'utf8');
const BLOCK = SOURCE.slice(SOURCE.indexOf('// ---- DETECT-BEGIN ----'), SOURCE.indexOf('// ---- DETECT-END ----'));
const detect = new Function(`${BLOCK}\nreturn detectLanguage;`)();

// [text, the language it is really in, must the detector be SURE?]
const SAMPLES = [
  ['Copper cathode 99.99%', 'en', false], ['Cátodos de cobre 99,99%', 'es', false], ['LME grade A, FOB Rotterdam', 'en', false],
  ['Grado A, FOB Rotterdam', 'es', false], ['Cu 99.9', 'en', false], ['Zn 98', 'en', false],
  ['Sn ingots, ISRI Birch/Cliff, 4,000 MT', 'en', false], ['Iron ore fines 62% Fe, CIF Qingdao', 'en', false],
  ['Mineral de hierro 62% Fe, entrega CIF Qingdao', 'es', false], ['Gold dore bars 90% Au', 'en', false],
  ['Available for shipment in March, subject to inspection', 'en', true], ['Disponible para embarque en marzo, sujeto a inspección', 'es', true],
  ['Payment by LC at sight, documents available on request', 'en', true],
  ['Pago mediante carta de crédito a la vista, documentos disponibles bajo petición', 'es', true],
  ['1000 MT monthly, 12 months contract', 'en', true], ['1000 TM mensuales, contrato de 12 meses', 'es', true],
  ['Quality as per attached specification. Sample can be sent to the buyer', 'en', true],
  ['La calidad según la especificación adjunta. Se puede enviar una muestra al comprador', 'es', true],
  ['Origin Peru, Mining company, documents held', 'en', true], ['Origen Perú, empresa minera, documentos en mano', 'es', true],
  // real-length mixed cases: a sentence in one language with a word or a term of the other, and codes with one sentence
  ['We can offer concentrado de zinc, 55% Zn, shipment in April, payment by LC at sight', 'en', true],
  ['Ofrecemos cátodos de cobre, FOB Callao, pago por LC a la vista, entrega en abril', 'es', true],
  ['Cu 99.99% LME grade A. Available for immediate shipment.', 'en', true],
  ['Sn 99.9%, ISRI. Disponible para entrega inmediata en puerto.', 'es', true],
  ['The goods are in stock at the port and can be inspected by the buyer before shipment', 'en', true],
  ['La mercancía está en el puerto y puede ser inspeccionada por el comprador antes del embarque', 'es', true],
  ['Disponible para embarque inmediato, CIF Rotterdam, quality as per specification attached', 'es', false],
  // names and words of other languages inside English or Spanish text must not decide the language
  ['Delivery to Müller GmbH, München, by rail, available in May', 'en', true], ['Société Générale is the buyer, payment by LC', 'en', true],
  ['Zürich warehouse, Müller & Söhne', 'en', false], ['Entrega a Müller GmbH en Hamburgo, pago por carta de crédito', 'es', true],
];

test.describe('detectLanguage', () => {

  test('Item129 it is never wrong on the samples: the right language, or not sure', () => {
    const wrong = SAMPLES.filter(([text, truth]) => { const d = detect(text); return d !== null && d !== truth; });
    expect(wrong.map(([t]) => t)).toEqual([]);
  });

  test('Item129 it is sure about real sentences in either language, with terms of the other language or codes in them', () => {
    const missed = SAMPLES.filter(([text, truth, sure]) => sure && detect(text) !== truth);
    expect(missed.map(([t]) => t)).toEqual([]);
  });

  test('Item129 it is NOT sure about bare codes, numbers and short product words, so the page language stays the guess', () => {
    for (const text of ['Cu 99.9', 'Zn 98', 'LME grade A, FOB Rotterdam', 'Gold dore bars 90% Au', 'Sn ingots, ISRI Birch/Cliff, 4,000 MT',
      '13850', '99.99%', 'HMS 1&2 (80:20)', 'Jet A-1', '', '   ', '— — —']) {
      expect(detect(text), JSON.stringify(text)).toBeNull();
    }
    // Half and half is not sure either: it never picks a side on a tie.
    expect(detect('the price and el precio and the buyer y el comprador')).toBeNull();
  });

  test('Item129 it is deterministic and takes anything a field can hold without failing', () => {
    for (const [text] of SAMPLES) expect(detect(text)).toBe(detect(text));
    for (const odd of [null, undefined, 12345, '😀😀😀', 'x'.repeat(100_000), 'ñ'.repeat(50), '<img src=x onerror=alert(1)>']) {
      expect(() => detect(odd)).not.toThrow();
    }
    expect(detect('ñ'.repeat(50)), 'a run of one letter is evidence of nothing but that letter').toBe('es');
  });

  test('Item129 the block holds no call, no storage and no logging, and it is used in exactly one place: choosing the translator\'s source language', () => {
    for (const forbidden of ['fetch(', 'Deno.', 'await ', 'import ', 'console.', 'localStorage', 'XMLHttpRequest', 'admin.', 'createClient']) {
      expect(BLOCK, `the detector must not contain ${forbidden}`).not.toContain(forbidden);
    }
    const uses = SOURCE.split('detectLanguage(').length - 1;
    expect(uses, 'defined once and called once').toBe(2);
    expect(SOURCE).toContain("const found = mode === 'save' ? detectLanguage(text) : null;");
    expect(SOURCE).toContain('const from = mode === \'save\' ? (found ?? source) : source;');
    // Never in the read-only mode, never in the page.
    const page = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'app.js'), 'utf8');
    expect(page).not.toContain('detectLanguage');
  });
});
