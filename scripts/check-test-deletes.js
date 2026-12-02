#!/usr/bin/env node
'use strict';
// A spec must not delete a listing or a message straight from the table.
//
// WHY (hygiene job, 2 Dec 2026). The database triggers write the audit trail (activity_log) with the actor current_profile_id(), which is
// NULL for anything written over the suite's direct SQL connection. So every listing a spec seeds by SQL gets audit rows whose only key
// is details.listing_id. If the spec then deletes that listing itself, before teardown, nothing teardown knows can find those rows any
// more (the listing is gone, user_id is null, there is no e-mail): they stay on the database for good, and the daily hygiene check
// counts them as "activity rows about something gone". tests/e2e/translate.spec.js did exactly that, once per run.
//
// THE RULE. Under tests/e2e/, "delete from public.listings" and "delete from public.messages" may appear only in helpers/fixtures.js, whose
// removeTestListing() deletes the listing, its messages AND the rows only they can name, in one call. A spec calls removeTestListing(id).
//
//   node scripts/check-test-deletes.js            the whole tests/e2e folder
//   node scripts/check-test-deletes.js --self-test

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'tests', 'e2e');
// The helper itself, and the one spec whose job is to SHOW that a raw delete leaves rows behind (named here, so it is a visible exception).
const ALLOWED = new Set([path.join('tests', 'e2e', 'helpers', 'fixtures.js'), path.join('tests', 'e2e', 'teardown-audit.spec.js')]);
// Over the whole text, so a statement wrapped across lines, a quoted name or "only" is found too.
const RAW = /delete\s+from\s+(?:only\s+)?(?:"?public"?\s*\.\s*)?"?(?:listings|messages)"?(?![\w.])/gi;

/** The raw deletes in one file's text: [{ line, text }]. No exceptions: the helper is the one place, and it is allowed by name. */
function findRawDeletes(text) {
  const hits = [];
  const lines = text.split('\n');
  for (const m of text.matchAll(RAW)) {
    const line = text.slice(0, m.index).split('\n').length;
    if (/^\s*(\/\/|\*|\/\*)/.test(lines[line - 1])) continue;   // prose in a comment is not a statement
    hits.push({ line, text: lines[line - 1].trim().slice(0, 120) });
  }
  return hits;
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []);
}

function selfTest() {
  let bad = 0;
  const check = (name, got, want) => { const ok = got === want; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}`); if (!ok) bad++; };
  check('a raw delete in a spec is found', findRawDeletes("await query('delete from public.listings where id = $1', [id]);").length, 1);
  check('without the schema name too', findRawDeletes("await q(`DELETE FROM listings WHERE id = 1`)").length, 1);
  check('across several lines it is the line with the statement that counts', findRawDeletes('a\nb\nawait query(`delete  from  public.listings`)').map((h) => h.line).join(','), '3');
  check('a statement wrapped over two lines is found', findRawDeletes('await q(`delete\n   from public.listings where id = 1`)').length, 1);
  check('quoted names are found', findRawDeletes('await q(\'delete from "public"."messages"\')').length, 1);
  check('delete from only is found', findRawDeletes('await q("delete from only public.listings")').length, 1);
  check('a comment that mentions the statement is not one', findRawDeletes('// never delete from public.listings here').length, 0);
  check('the helper call is not a raw delete', findRawDeletes('await removeTestListing(id);').length, 0);
  check('another table is not a listing', findRawDeletes("await query('delete from public.listing_translations where listing_id = $1')").length, 0);
  check('a raw delete of messages is found too', findRawDeletes("await query(`delete from public.messages where listing_id = $1`, [id])").length, 1);
  check('there is no way to wave a raw delete through in a line', findRawDeletes('await q("delete from public.listings"); // raw-delete-ok: because').length, 1);
  console.log(bad ? `\n${bad} self-test case(s) failed` : '\nself-test passed');
  process.exit(bad ? 1 : 0);
}

if (process.argv.includes('--self-test')) selfTest();

const problems = [];
for (const file of walk(DIR)) {
  const rel = path.relative(ROOT, file);
  if (ALLOWED.has(rel)) continue;
  for (const h of findRawDeletes(fs.readFileSync(file, 'utf8'))) problems.push(`${rel}:${h.line}  ${h.text}`);
}
if (problems.length) {
  console.error('A spec deletes a listing or a message straight from the table, which leaves its audit rows behind for good:\n');
  for (const p of problems) console.error('  • ' + p);
  console.error('\nUse removeTestListing(id) from tests/e2e/helpers/fixtures.js: it deletes the listing, its messages and the rows only they can name.');
  process.exit(1);
}
console.log('No spec deletes a listing or a message straight from the table.');
