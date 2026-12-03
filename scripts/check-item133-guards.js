#!/usr/bin/env node
'use strict';
// Two guards for checklist Item 133 (docs/CHECKLIST.md), offline, in `npm run prepush` and in ci.yml.
//
// 1. THE CONTROL SWITCH IS NEVER ON WHERE IT COUNTS. SQL_TEST_FANOUT_CONTROL=no-lock deliberately breaks the Item 133 proof (scripts/sql-concurrency/
//    fanout-lock.js puts the pre-082 function back). Only scripts/check-fanout-control.js may set it. If a workflow or a package.json script set it,
//    the gate would go red (or, worse, someone would "fix" the red by removing the proof). So no workflow, no package.json script and no other
//    script may mention it, apart from the three files that own it.
// 2. THE ROW SAYS WHAT THE OWNER SAID. Row 133 of docs/CHECKLIST.md must read exactly as the owner worded it; a paraphrase changes what is promised.
//
//   node scripts/check-item133-guards.js [--self-test]

const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const OWNERS = new Set(['scripts/check-fanout-control.js', 'scripts/sql-concurrency/fanout-lock.js', 'scripts/check-item133-guards.js']);
const ROW = '| 133 | A member\'s message is never lost because an Operator account is removed at the same moment. | MUST NOT |';

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

function problems(files, checklistText) {
  const p = [];
  for (const [rel, text] of files) {
    if (OWNERS.has(rel)) continue;
    if (/SQL_TEST_FANOUT_CONTROL/.test(text)) p.push(`${rel} mentions SQL_TEST_FANOUT_CONTROL: only ${[...OWNERS].join(', ')} may`);
  }
  const rows = checklistText.split('\n').filter((l) => /^\| 133 \|/.test(l));
  if (rows.length !== 1) p.push(`docs/CHECKLIST.md must have exactly one row 133 (found ${rows.length})`);
  else if (rows[0].trim() !== ROW) p.push(`row 133 is not the owner's exact wording:\n        got:  ${rows[0].trim()}\n        want: ${ROW}`);
  return p;
}

if (process.argv.includes('--self-test')) {
  const ok = [['.github/workflows/ci.yml', 'run: npm run test:sql']];
  const good = `| 132 | x | MUST |\n${ROW}\n`;
  const cases = [
    ['clean tree passes', problems(ok, good), 0],
    ['a workflow setting the switch is caught', problems([['.github/workflows/ci.yml', 'env:\n  SQL_TEST_FANOUT_CONTROL: no-lock']], good), 1],
    ['a package script setting it is caught', problems([['package.json', '"x": "SQL_TEST_FANOUT_CONTROL=no-lock npm run test:sql"']], good), 1],
    ['the owning script may mention it', problems([['scripts/check-fanout-control.js', 'SQL_TEST_FANOUT_CONTROL']], good), 0],
    ['a paraphrased row is caught', problems(ok, good.replace('never lost', 'not lost')), 1],
    ['a missing row is caught', problems(ok, '| 132 | x | MUST |\n'), 1],
    ['a duplicated row is caught', problems(ok, good + ROW + '\n'), 1],
  ];
  let bad = 0;
  for (const [label, got, want] of cases) { const okc = got.length === want; if (!okc) bad++; console.log(`${okc ? 'PASS' : 'FAIL'}  ${label}${okc ? '' : ' (got ' + got.length + ', wanted ' + want + ')'}`); }
  process.exit(bad ? 1 : 0);
}

// Everything that can run in CI or from an npm script, whatever its extension: .github, scripts/, package.json (docs may talk about the switch).
const where = [...walk(path.join(ROOT, '.github')), ...walk(path.join(ROOT, 'scripts')), path.join(ROOT, 'package.json')];
const files = where.filter((f) => !/\.(png|jpe?g|gif|webp|ico|pdf)$/i.test(f)).map((f) => [path.relative(ROOT, f), fs.readFileSync(f, 'utf8')]);
const found = problems(files, fs.readFileSync(path.join(ROOT, 'docs/CHECKLIST.md'), 'utf8'));
if (found.length) { console.error('Item 133 guards:\n' + found.map((x) => '  - ' + x).join('\n')); process.exit(1); }
console.log('Item 133 guards: no workflow or script outside its owners sets the control switch; row 133 is the owner\'s exact wording.');
