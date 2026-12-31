#!/usr/bin/env node
// Item 213: an amount or a date is not a phone number, and a phone number next to one is still found. The reading lives in three places: the database
// (sql/125), the Operator console (js/operator.js) and the demo (js/demo/mock-supabase.js). This holds all three to tests/contact-numbers.json:
//   - the console's own code reads every example as the list says;
//   - the demo's block is the same text as the console's;
//   - the database proof (sql/tests/97) carries exactly the same examples, so npm run test:sql runs them on the real rule.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const problems = [];
const cases = JSON.parse(read('tests/contact-numbers.json'));

function block(file) {
  // A name the file already uses would stop the whole page: the file must parse with the block in it.
  try { new vm.Script(read(file)); } catch (e) { problems.push(`${file}: does not parse: ${e.message}`); }
  const m = read(file).match(/\/\/ >>> contact-numbers\n([\s\S]*?)\/\/ <<< contact-numbers/);
  if (!m) { problems.push(`${file}: the contact-numbers block is missing`); return ''; }
  return m[1].split('\n').map((l) => l.trim()).join('\n').trim();
}

const consoleBlock = block('js/operator.js');
if (block('js/demo/mock-supabase.js') !== consoleBlock) problems.push('js/demo/mock-supabase.js: its contact-numbers block differs from js/operator.js');

const findPhones = vm.runInNewContext(`const MIN_PHONE_DIGITS = 10;\n${consoleBlock}\nfindPhones`);
cases.allowed.forEach((t) => { if (findPhones(t).length) problems.push(`read as a phone number, and is none: ${t}`); });
cases.refused.forEach((t) => { if (!findPhones(t).length) problems.push(`a phone number that is let through: ${t}`); });

const proof = read('sql/tests/97_amounts_are_not_phones.sql');
for (const list of ['allowed', 'refused']) {
  const part = (proof.match(new RegExp(`insert into ${list}97 values\\n([\\s\\S]*?);\\n`)) || [])[1] || '';
  const inSql = [...part.matchAll(/^ {2}\('((?:[^']|'')*)'\),?$/gm)].map((m) => m[1].replace(/''/g, "'"));
  if (JSON.stringify(inSql) !== JSON.stringify(cases[list])) problems.push(`sql/tests/97: its "${list}" examples differ from tests/contact-numbers.json`);
}

if (problems.length) {
  console.error('Contact numbers:\n' + problems.map((p) => '  - ' + p).join('\n'));
  process.exit(1);
}
console.log(`Contact numbers: ${cases.allowed.length} amounts and dates pass, ${cases.refused.length} phone numbers are found; the console, the demo and the database proof agree on the list.`);
