#!/usr/bin/env node
'use strict';
// The lists a member picks from on the listing form live in js/utils.js and app.html; sql/108's listing_value_known() holds the same lists, so
// that the database knows which values are the platform's own and which are the member's words (those are read by the AI check). If the two
// part, a country picked from the form would make a live listing wait for a check. This fails the build when they do.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// The newest migration that defines the function is the one the database runs.
const file = fs.readdirSync(path.join(ROOT, 'sql')).filter((f) => /^\d+_.*\.sql$/.test(f)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
  .filter((f) => /create or replace function public\.listing_value_known\(/i.test(read(`sql/${f}`))).pop();
if (!file) { console.error('no migration defines listing_value_known()'); process.exit(1); }
const sql = read(`sql/${file}`);
const inSql = (field) => {
  const m = sql.match(new RegExp(`p_field = '${field}' then[\\s\\S]*?array\\[([\\s\\S]*?)\\]\\) x\\)`));
  return m ? [...m[1].matchAll(/'((?:[^']|'')*)'/g)].map((x) => x[1].replace(/''/g, "'")) : [];
};
const utils = read('js/utils.js');
const inJs = (name) => {
  const body = utils.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\n\\];`))[1].replace(/^\s*\/\/.*$/gm, '');
  return [...body.matchAll(/'((?:[^'\\]|\\.)*)'|"([^"]*)"/g)].map((x) => (x[1] ?? x[2]).replace(/\\(.)/g, '$1'));
};
const select = read('app.html').match(/<select id="price_reference">([\s\S]*?)<\/select>/)[1];
const references = [...select.matchAll(/<option value="([^"]+)"/g)].map((x) => x[1]).filter((v) => v !== '__other__');

const problems = [];
const same = (what, page, db) => {
  if (!page.length || !db.length) problems.push(`${what}: one of the lists could not be read`);
  page.filter((v) => !db.includes(v)).forEach((v) => problems.push(`${what}: "${v}" is on the form and not in sql/${file}`));
  db.filter((v) => !page.includes(v)).forEach((v) => problems.push(`${what}: "${v}" is in sql/${file} and not on the form`));
};
same('countries', inJs('COUNTRIES'), inSql('place'));
same('units', [...inJs('UNITS'), 'Bushels'], inSql('unit'));   // Bushels: no longer offered, still stored on older listings (30 Nov 2026)
same('reference prices', references, inSql('price_reference'));
if (problems.length) { console.error(`The listing form and the database part:\n  ${problems.join('\n  ')}`); process.exit(1); }
console.log(`listing values: ${inSql('place').length} countries, ${inSql('unit').length} units, ${references.length} reference prices, the same on the form and in sql/${file}.`);
