#!/usr/bin/env node
// Gives the database's email timer (sql/100) what it needs to send, or takes it away: the provider's key and the sender, kept in Supabase
// Vault. Run by the manual workflow email-timer-key.yml, because the key exists only as a repository secret. Never prints a value.
//
//   node scripts/email-timer-key.js status | put | remove
'use strict';
const { Client } = require('pg');
const NAMES = { resend_api_key: 'RESEND_API_KEY', listing_email_from: 'LISTING_EMAIL_FROM' };

async function main() {
  const action = process.argv[2];
  if (!['status', 'put', 'remove'].includes(action)) throw new Error('say status, put or remove');
  const url = process.env.SUPABASE_DB_URL;
  if (!url) throw new Error('SUPABASE_DB_URL is not set');
  const client = new Client({ connectionString: url, ssl: /sslmode=disable/.test(url) ? false : { rejectUnauthorized: false }, connectionTimeoutMillis: 10000 });
  await client.connect();
  try {
    if (action !== 'status') {
      for (const env of Object.values(NAMES)) if (action === 'put' && !process.env[env]) throw new Error(`${env} is not set`);
      await client.query('begin');
      await client.query('delete from vault.secrets where name = any($1)', [Object.keys(NAMES)]);
      if (action === 'put') for (const [name, env] of Object.entries(NAMES)) await client.query('select vault.create_secret($1, $2)', [process.env[env], name]);
      await client.query('commit');
    }
    const { rows } = await client.query('select name from vault.secrets where name = any($1) order by name', [Object.keys(NAMES)]);
    console.log(`In the vault: ${rows.map((r) => r.name).join(', ') || 'neither the key nor the sender'}`);
    if (rows.length !== (action === 'put' ? 2 : action === 'remove' ? 0 : rows.length)) throw new Error('the vault does not hold what was asked');
  } finally { await client.end(); }
}
main().catch((err) => { console.error(`ERROR: ${err.message}`); process.exit(1); });
