#!/usr/bin/env node
'use strict';
// THE REHEARSAL of a lost platform (scripts/restore-to-new-project.sh; docs/BACKUP_RECOVERY.md section 4b), with no real secret and no network.
// Two databases on a throwaway PostgreSQL, both with this platform's whole real structure (the list of scripts/pg-harness.js):
//   "old" gets an Operator, two members, a listing, a message, a signature, a deal and a waiting email, and is saved exactly as the nightly job
//   saves it (same pg_dump flags, same encryption); "fresh" is the new project. After the restore every public table must hold the same rows,
//   nothing may have been written twice, members must be able to use it, and what is closed must still be closed.
// It also proves each refusal, that a failure half-way keeps nothing, and that no data reaches the output.
//   su pgtest -c "cd <repo> && node scripts/test-restore-new-project.js"      (non-root; PostgreSQL 16 or 17 server binaries under PG_BIN)

const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Client } = require('pg');
const { SETUP } = require('./pg-harness');

if (process.getuid && process.getuid() === 0) { console.error('Run this as a non-root user (su pgtest -c "...").'); process.exit(2); }
const PG_BIN = process.env.PG_BIN || ['17', '16'].map((v) => `/usr/lib/postgresql/${v}/bin`).find((d) => fs.existsSync(path.join(d, 'initdb')));
if (!PG_BIN) { console.error('No PostgreSQL server binaries found; set PG_BIN.'); process.exit(2); }
const ROOT = path.join(__dirname, '..');
const SCRIPT = path.join(__dirname, 'restore-to-new-project.sh');
const SENTINEL = 'LEAKCHECK-5e21';
const PASS = 'fake-passphrase-for-the-rehearsal';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-new-'));
// Below 32768: from there on Linux hands ports to outgoing connections, and a browser suite running alongside took ours (31 Dec 2026).
const PORT = 21000 + Math.floor(Math.random() * 900);
const url = (db) => `postgresql://postgres@127.0.0.1:${PORT}/${db}`;
let failed = 0;
const said = [];
const check = (label, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) { failed++; if (detail) console.log(String(detail).split('\n').slice(0, 15).map((l) => '        ' + l).join('\n')); } };
const sh = (cmd, args, opts = {}) => { const r = spawnSync(cmd, args, { encoding: 'utf8', ...opts }); return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}` }; };
async function on(db, work) { const c = new Client({ connectionString: url(db) }); await c.connect(); try { return await work(c); } finally { await c.end(); } }
const one = (db, sql) => on(db, async (c) => Object.values((await c.query(sql)).rows[0])[0]);
const restore = (file, db, env = {}) => { const r = sh('bash', [SCRIPT, file, db.includes('://') ? db : url(db)], { env: { ...process.env, PG_BIN, BACKUP_PASSPHRASE: PASS, ...env } }); said.push(r.out); return r; };

// Every public table as one fingerprint, whatever the order of its rows.
const fingerprints = (db) => on(db, async (c) => {
  const out = {};
  const { rows } = await c.query("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1");
  for (const { relname: t } of rows) out[t] = (await c.query(`select count(*) || ' ' || coalesce(md5(string_agg(x::text, '|' order by x::text)), '-') f from public.${t} x`)).rows[0].f;
  return out;
});

async function fill(c) {
  const person = async (n, mail, role) => {
    await c.query('select public.test_invite($1)', [mail]);
    await c.query("insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values ($1, $2, 'hash-' || $2, jsonb_build_object('first_name', $3::text, 'last_name', 'Test', 'phone', '+32', 'country', 'Chile', 'language', 'en'))",
      [`99000000-0000-4000-8000-00000000000${n}`, mail, `${SENTINEL}${n}`]);
    await c.query("update public.profiles set status = 'approved', role = $2, operator_tier = case when $2 = 'operator' then 'admin' end where lower(email) = lower($1)", [mail, role]);
    return (await c.query('select id from public.profiles where lower(email) = lower($1)', [mail])).rows[0].id;
  };
  const op = await person(1, 'op@restore.example', 'operator');
  const a = await person(2, `a-${SENTINEL}@restore.example`, 'participant');
  const b = await person(3, 'b@restore.example', 'participant');
  await c.query('select public.test_sign_approved()');
  const as = async (n, sql, args) => { await c.query("select set_config('test.uid', $1, false)", [n ? `99000000-0000-4000-8000-00000000000${n}` : '']); return sql ? c.query(sql, args) : null; };
  const listing = (await as(2, `insert into public.listings (user_id, reference_number, type, commodity, specification, quantity, unit, incoterm, origin, price_conditions, currency, price_unit,
      poster_role, principal_kind, docs_seen, readiness, truth_confirmed) values ($1, 'x', 'sell', 'Iron Ore — Fines', $2, 100, 'Metric tons', 'FOB', 'Chile', '9500', 'USD', 'Metric tons', 'principal', 'producer',
      'held', '{own_available}', true) returning id`, [a, `Words ${SENTINEL}`])).rows[0].id;
  await as(3, "insert into public.messages (sender_id, listing_id, subject, body) values ($1, $2, 'Question', $3)", [b, listing, `Hello ${SENTINEL}`]);
  await as(0);
  await c.query("insert into public.email_outbox (to_email, subject, body_text) values ('b@restore.example', 'Waiting', $1)", [SENTINEL]);
  await c.query("with d as (insert into public.deals (listing_id, listing_ref, owner_id, counterparty_id, note) values ($1, 'ref', $2, $3, $4) returning id) insert into public.deal_history (deal_id, field, new_value, changed_by) select id, 'note', $4, $5 from d", [listing, a, b, SENTINEL, op]);
}

(async () => {
  fs.mkdirSync(path.join(root, 'data'));
  let r = sh(path.join(PG_BIN, 'initdb'), ['-D', path.join(root, 'data'), '-U', 'postgres', '--auth=trust', '-E', 'UTF8', '--locale=C.UTF-8']);
  if (r.code) throw new Error(r.out);
  r = sh(path.join(PG_BIN, 'pg_ctl'), ['-D', path.join(root, 'data'), '-o', `-p ${PORT} -k ${root} -c listen_addresses=127.0.0.1 -c fsync=off`, '-l', path.join(root, 'pg.log'), '-w', 'start']);
  if (r.code) throw new Error(r.out);
  try {
    // "fresh" is built once and copied: a new project for every case.
    await on('postgres', (c) => c.query('create database built'));
    await on('built', async (c) => {
      for (const f of SETUP) await c.query(fs.readFileSync(path.join(ROOT, f), 'utf8'));
      // The sign-in tables a real project has and the stub does not.
      await c.query("create table auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users on delete cascade, provider text); create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid)");
    });
    const copy = (name) => on('postgres', (c) => c.query(`create database ${name} template built`));
    await copy('old');
    await on('old', fill);
    await on('old', (c) => c.query("insert into auth.identities (user_id, provider) select id, 'email' from auth.users; insert into auth.sessions (user_id) select id from auth.users"));
    const before = await fingerprints('old');

    // Exactly as the nightly job saves it.
    const save = (db, file, cut) => {
      const dump = path.join(root, `${db}.dump`);
      let x = sh(path.join(PG_BIN, 'pg_dump'), ['--format=custom', '--compress=9', '--no-owner', '--no-privileges', '--schema=public', '--schema=auth', `--file=${dump}`, url(db)]);
      if (x.code) throw new Error(x.out);
      if (cut) fs.truncateSync(dump, Math.floor(fs.statSync(dump).size * cut));
      x = sh('openssl', ['enc', '-aes-256-cbc', '-pbkdf2', '-iter', '600000', '-salt', '-pass', 'env:P', '-in', dump, '-out', file], { env: { ...process.env, P: PASS } });
      if (x.code) throw new Error(x.out);
      fs.rmSync(dump);
    };
    const good = path.join(root, 'good.enc'), cut = path.join(root, 'cut.enc');
    save('old', good); save('old', cut, 0.7);

    // 0. what the older script does with a Supabase project, and what its copy lacks: the reason for the new one
    await copy('p0');
    r = sh('bash', [path.join(__dirname, 'restore-backup.sh'), good, url('p0')], { env: { ...process.env, PG_BIN, BACKUP_PASSPHRASE: PASS } });
    check('CONTROL: restore-backup.sh refuses a new project, so it could not rebuild the platform', r.code !== 0 && /already holds/.test(r.out), r.out);

    // 1. the restore
    await copy('p1');
    r = restore(good, 'p1');
    check('the restore ends well and says what is still to do', r.code === 0 && /THE DATA IS BACK/.test(r.out) && /NO TIMERS/.test(r.out) && /NO EMAIL KEY/.test(r.out), r.out);
    const after = await fingerprints('p1');
    const differ = Object.keys(before).filter((t) => before[t] !== after[t]);
    check(`every public table holds the same rows as before the loss (${Object.keys(before).length} tables compared), none written twice`, differ.length === 0 && Object.keys(after).length === Object.keys(before).length, differ.map((t) => `${t}: ${before[t]} / ${after[t]}`).join('\n'));
    const filled = Object.keys(before).filter((t) => !before[t].startsWith('0 '));
    check('CONTROL: the comparison had something to compare (members, listing, message, signature, log, waiting email, deal and its history)', ['profiles', 'listings', 'messages', 'terms_acceptances', 'activity_log', 'email_outbox', 'deals', 'deal_history', 'listing_checks'].every((t) => filled.includes(t)), filled.join(' '));
    check('the accounts came back with their passwords and identities; the open sessions did not', await one('p1', "select (select count(*) from auth.users where encrypted_password = 'hash-' || email) = 3 and (select count(*) from auth.identities) = 3 and (select count(*) from auth.sessions) = 0"));

    // 2. it is a working platform
    const asMember = (n, sql) => on('p1', async (c) => { await c.query('begin'); await c.query("select set_config('test.uid', $1, true)", [`99000000-0000-4000-8000-00000000000${n}`]); await c.query('set local role authenticated'); try { return Object.values((await c.query(sql)).rows[0])[0]; } catch (e) { return `refused: ${e.message}`; } finally { await c.query('rollback'); } });
    const own = [await asMember(2, 'select count(*)::int from public.listings'), await asMember(3, 'select count(*)::int from public.my_enquiries()')];
    check('a member reads their own listing, and the other the question they asked', own.join() === '1,1', own.join(' | '));
    check('another member does not see who posted, and nobody reads the email queue', (await asMember(3, 'select count(*)::int from public.listings')) === 0 && /refused: permission denied/.test(await asMember(3, 'select count(*) from public.email_outbox')));
    const next = await on('p1', async (c) => { const p = (await c.query("select id from public.profiles where email = 'b@restore.example'")).rows[0].id; await c.query("select set_config('test.uid', '99000000-0000-4000-8000-000000000003', false)");
      return (await c.query("insert into public.listings (user_id, reference_number, type, commodity, specification, quantity, unit, incoterm, origin, price_conditions, currency, price_unit, poster_role, principal_kind, docs_seen, readiness, truth_confirmed) values ($1, 'x', 'sell', 'Iron Ore — Fines', 'New', 5, 'Metric tons', 'FOB', 'Chile', '9500', 'USD', 'Metric tons', 'principal', 'producer', 'held', '{own_available}', true) returning reference_number", [p])).rows[0].reference_number; });
    check('a new listing after the restore gets the next number, not one that exists', (await one('p1', `select count(*)::int from public.listings where reference_number = '${next}'`)) === 1 && next !== (await one('old', 'select reference_number from public.listings')), next);

    // 3. refusals; each leaves the database as it was
    const same = async (db, f) => JSON.stringify(await fingerprints(db)) === f;
    const used = JSON.stringify(await fingerprints('p1'));
    r = restore(good, 'p1');
    check('a database that already holds members is refused and not touched', r.code !== 0 && /already holds members/.test(r.out) && await same('p1', used), r.out);
    r = restore(good, 'postgresql://postgres.coarclhafggkakmpggfh:x@pooler.example:5432/postgres');
    check('the live platform is refused by name, before anything is asked of it', r.code !== 0 && /LIVE platform/.test(r.out) && !/1\/5/.test(r.out), r.out);
    await on('postgres', (c) => c.query('create database bare'));
    r = restore(good, 'bare');
    check('a project without the structure is refused, and it says which command comes first', r.code !== 0 && /apply-sql\.js/.test(r.out), r.out);
    await copy('p3'); const clean = JSON.stringify(await fingerprints('p3'));
    r = restore(good, 'p3', { BACKUP_PASSPHRASE: 'wrong' });
    check('a wrong passphrase is refused', r.code !== 0 && /wrong passphrase/.test(r.out) && await same('p3', clean), r.out);
    // About one wrong passphrase in 256 decrypts "successfully" into noise (the padding fits by chance). Made certain here:
    // noise locked with the right passphrase looks the same to the script. It must be refused, and name the passphrase too.
    const noise = path.join(root, 'noise.enc'), raw = path.join(root, 'noise.raw');
    fs.writeFileSync(raw, Buffer.alloc(4096, 7));
    const enc = sh('openssl', ['enc', '-aes-256-cbc', '-pbkdf2', '-iter', '600000', '-salt', '-pass', 'env:P', '-in', raw, '-out', noise], { env: { ...process.env, P: PASS } });
    if (enc.code) throw new Error(enc.out);
    r = restore(noise, 'p3');
    check('a wrong passphrase that decrypts into noise by chance is refused too, and the message names the passphrase', r.code !== 0 && /wrong passphrase/.test(r.out) && await same('p3', clean), r.out);
    r = restore(cut, 'p3');
    check('a cut-off backup is refused and nothing is kept', r.code !== 0 && await same('p3', clean), r.out);
    await on('p3', (c) => c.query('alter table public.messages drop column subject cascade'));
    const older = JSON.stringify(await fingerprints('p3'));
    r = restore(good, 'p3');
    check('a structure that does not fit stops the load, names the reason, and nothing is kept', r.code !== 0 && /column "subject"/.test(r.out) && await same('p3', older), r.out);

    // 4. the safety check notices what is missing
    const verify = (db) => sh(path.join(PG_BIN, 'psql'), [url(db), '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', path.join(__dirname, 'verify-new-project.sql')]);
    for (const [label, sql] of [['row protection switched off', 'alter table public.messages disable row level security'], ['the members\' privileges missing', 'revoke select on public.listings from authenticated'],
      ['the writer of a message readable by members', 'grant select on public.messages to authenticated'],
      ['the email queue open to members', 'grant select on public.email_outbox to authenticated'], ['the registration trigger missing', 'drop trigger on_auth_user_created on auth.users'],
      ['a timer missing', "create schema cron; create table cron.job (jobname text, active boolean); insert into cron.job values ('send-emails', true)"]]) {
      await on('postgres', async (c) => { await c.query('drop database if exists bad'); await c.query('create database bad template built'); });
      const ok = verify('bad').code === 0; await on('bad', (c) => c.query(sql)); const now = verify('bad');
      check(`the last check notices: ${label}`, ok && now.code !== 0, now.out);
    }
    check('no name, address, text or passphrase in anything the script said', !said.join('\n').includes(SENTINEL) && !said.join('\n').includes(PASS) && !/restore\.example/.test(said.join('\n')));
  } finally {
    sh(path.join(PG_BIN, 'pg_ctl'), ['-D', path.join(root, 'data'), '-m', 'immediate', 'stop']);
    fs.rmSync(root, { recursive: true, force: true });
  }
  console.log(failed ? `\n${failed} failed.` : '\nThe rehearsal passed: a lost platform came back from the backup.');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
