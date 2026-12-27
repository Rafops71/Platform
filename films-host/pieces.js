#!/usr/bin/env node
'use strict';
// Cuts the finished films into 8 MiB pieces for films-host/_worker.js.
//   node films-host/pieces.js <folder with film-{en,es}{,-phone}.mp4> <output folder>
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const [from, out] = process.argv.slice(2);
if (!from || !out) { console.error('usage: node films-host/pieces.js <films folder> <output folder>'); process.exit(1); }
if (fs.existsSync(out)) { console.error(`${out} already exists: give a new folder`); process.exit(1); }
const PIECE = 8 * 1024 * 1024; const sizes = {};
for (const lang of ['en', 'es']) {
  for (const kind of ['', '-phone']) {
    const name = `film-${lang}${kind}`; const data = fs.readFileSync(path.join(from, `${name}.mp4`));
    const dir = path.join(out, 'pieces', name); fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; i * PIECE < data.length; i += 1) fs.writeFileSync(path.join(dir, `${String(i).padStart(3, '0')}.bin`), data.subarray(i * PIECE, (i + 1) * PIECE));
    sizes[name] = { size: data.length, sha: crypto.createHash('sha256').update(data).digest('hex').slice(0, 32) };
  }
}
fs.writeFileSync(path.join(out, 'pieces', 'sizes.json'), JSON.stringify(sizes));
fs.copyFileSync(path.join(__dirname, '_worker.js'), path.join(out, '_worker.js'));
console.log(sizes);
