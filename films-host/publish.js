#!/usr/bin/env node
'use strict';
// node films-host/publish.js up <folder made by pack.sh> [project name]
// node films-host/publish.js down <project name>        removes the project and its storage
//
// Needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (Pages and Workers KV, edit).
// Why not "wrangler pages deploy": that uploads with a short-lived key of its own, which a cloud session's proxy replaces.
const fs = require('fs');
const path = require('path');

const { CLOUDFLARE_ACCOUNT_ID: ACCOUNT, CLOUDFLARE_API_TOKEN: TOKEN } = process.env;
const API = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}`;

async function call(method, url, body, json = true) {
  for (let turn = 1; ; turn++) {
    let r = null;
    let data = {};
    try {
      r = await fetch(API + url, { method, body: json && body ? JSON.stringify(body) : body, headers: { Authorization: `Bearer ${TOKEN}`, ...(json ? { 'Content-Type': 'application/json' } : {}) } });
      data = await r.json();
    } catch (e) { data = { errors: [{ message: e.message }] }; }
    if (data.success) return data.result;
    if (turn >= 4 || (r && r.status < 500 && r.status !== 429)) throw new Error(`${method} ${url}: ${r && r.status} ${JSON.stringify(data.errors)}`);
    await new Promise((done) => setTimeout(done, turn * 3000));
  }
}

const storage = async (title) => (await call('GET', '/storage/kv/namespaces?per_page=100')).find((n) => n.title === title);

async function up(folder, project) {
  const files = fs.readdirSync(folder, { recursive: true }).map(String).filter((f) => fs.statSync(path.join(folder, f)).isFile());
  const space = (await storage(project)) || (await call('POST', '/storage/kv/namespaces', { title: project }));
  let sent = 0;
  // Pieces first, lists last: a list must never name a piece that is not there yet.
  const send = async (list) => {
    const queue = [...list];
    await Promise.all(Array.from({ length: 8 }, async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        const bytes = fs.readFileSync(path.join(folder, f));
        const form = new FormData();
        form.append('value', new Blob([bytes]));
        form.append('metadata', JSON.stringify({ size: bytes.length }));
        await call('PUT', `/storage/kv/namespaces/${space.id}/values/${encodeURIComponent(f.split(path.sep).join('/'))}`, form, false);
        sent += 1;
      }
    }));
  };
  await send(files.filter((f) => !f.endsWith('.m3u8')));
  await send(files.filter((f) => f.endsWith('.m3u8')));
  console.log(`${sent} of ${files.length} files stored`);

  const config = { compatibility_date: '2026-12-01', kv_namespaces: { FILMS: { namespace_id: space.id } } };
  const settings = { production_branch: 'main', deployment_configs: { production: config, preview: config } };
  const known = await call('GET', `/pages/projects/${project}`).catch(() => null);
  if (known) await call('PATCH', `/pages/projects/${project}`, settings);
  else await call('POST', '/pages/projects', { name: project, ...settings });
  const form = new FormData();
  form.append('manifest', '{}');
  form.append('branch', 'main');
  form.append('_worker.js', new Blob([fs.readFileSync(path.join(__dirname, '_worker.js'))], { type: 'application/javascript' }), '_worker.js');
  const made = await call('POST', `/pages/projects/${project}/deployments`, form, false);
  console.log(`published: https://${project}.pages.dev (${made.id})`);
}

async function down(project) {
  await call('DELETE', `/pages/projects/${project}`);
  const space = await storage(project);
  if (space) await call('DELETE', `/storage/kv/namespaces/${space.id}`);
  console.log(`removed: ${project} and its storage`);
}

const [what, a, b] = process.argv.slice(2);
const job = what === 'up' && a ? up(a, b || 'myplatform-films') : what === 'down' && a ? down(a) : null;
if (!job) { console.error('usage: publish.js up <folder> [project] | down <project>'); process.exit(2); }
job.catch((e) => { console.error(`FAIL - ${e.message}`); process.exit(1); });
