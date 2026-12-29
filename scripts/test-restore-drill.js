#!/usr/bin/env node
'use strict';
// LOCAL PROOF of the restore drill (scripts/restore-drill.sh), with NO real secret and NO network: a throwaway PostgreSQL, a local bare git
// repository standing in for the private backup repository, and a fake passphrase. It proves the things that matter before the drill is ever
// pointed at the real backups (docs/AGREED-2026-11-22-backup.md):
//   * the success path prints PRESENCE only (has rows: yes/no) and a verdict, never a count (one switch turns exact counts on), and removes every file it made;
//   * NOTHING from the data reaches the output: the fixture holds a SENTINEL in names, emails, messages and the activity log, and the
//     sentinel (and the passphrase) must never appear in stdout or stderr, in any case below;
//   * a pg_restore that quotes a row in its error (a stand-in wrapper does exactly that) still leaks nothing: only a count is printed;
//   * a wrong passphrase, an empty backup (no profiles), a stale file, a non-empty target and an existing DRILL_DIR all fail, and the
//     drill's folder is gone afterwards (except an existing one it did not make, which it leaves alone);
//   * the backup repository's HEAD is the same after every run: nothing is written to it.
//
//   su pgtest -c "cd /home/user/Platform && node scripts/test-restore-drill.js"     (npm run test:restore-drill; run it as a non-root user)
// It needs a PostgreSQL server of version 16 or 17 under PG_BIN (default /usr/lib/postgresql/16/bin), git and openssl. Not part of
// `npm run prepush` (it starts a server); the output goes in the pull request.

const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

if (process.getuid && process.getuid() === 0) { console.error('Run this as a non-root user: PostgreSQL will not start as root (su pgtest -c "...").'); process.exit(2); }

const PG_BIN = process.env.PG_BIN || '/usr/lib/postgresql/16/bin';
const DRILL = path.join(__dirname, 'restore-drill.sh');
const SENTINEL = 'LEAKCHECK-7f3a91';
const PASS = 'fake-passphrase-for-the-local-proof-only';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-drill-test-'));
const PORT = 54000 + Math.floor(Math.random() * 900);
let failed = 0;
const allOutput = [];

function sh(cmd, args, opts = {}) { const r = spawnSync(cmd, args, { encoding: 'utf8', ...opts }); return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}` }; }
function check(label, ok, detail = '') { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) { failed++; if (detail) console.log(detail.split('\n').slice(0, 25).map((l) => '        ' + l).join('\n')); } }
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const psql = (db, sql) => sh(path.join(PG_BIN, 'psql'), ['-h', '127.0.0.1', '-p', String(PORT), '-U', 'postgres', '-d', db, '-X', '-q', '-tA', '-v', 'ON_ERROR_STOP=1', '-c', sql]);
const resetTarget = () => { psql('postgres', 'drop database if exists drill'); const r = psql('postgres', 'create database drill'); if (r.code !== 0) throw new Error('cannot create the target: ' + r.out); };
const tablesIn = (db) => Number(psql(db, "select count(*) from information_schema.tables where table_schema in ('public','auth')").out.trim());

const CORE = 'profiles listings messages message_forward_log activity_log invitations matches notifications document_checklist document_requests saved_searches terms_acceptances reference_counters email_outbox deals deal_history terms_versions commodities'.split(' ');
function buildFixture(db, withRows) {
  let sql = 'create schema if not exists auth; create table auth.users (id uuid primary key, email text);';
  for (const t of CORE) {
    if (t === 'profiles') sql += "create table public.profiles (id uuid primary key, user_id uuid, email text unique, first_name text, role text, status text);";
    else if (t === 'activity_log') sql += 'create table public.activity_log (id serial primary key, note text);';
    else if (t === 'messages') sql += 'create table public.messages (id serial primary key, body text);';
    else if (t.startsWith('terms_')) sql += `create table public.${t} (id serial primary key, version text, terms_sha256 text);`;
    else sql += `create table public.${t} (id serial primary key, payload text);`;
  }
  if (withRows) {
    sql += `insert into auth.users values ('00000000-0000-4000-8000-000000000001','op-${SENTINEL}@example.invalid'),('00000000-0000-4000-8000-000000000002','m1-${SENTINEL}@example.invalid'),('00000000-0000-4000-8000-000000000003','m2-${SENTINEL}@example.invalid');`;
    sql += `insert into public.profiles values ('00000000-0000-4000-8001-000000000001','00000000-0000-4000-8000-000000000001','op-${SENTINEL}@example.invalid','Olga ${SENTINEL}','operator','approved'),('00000000-0000-4000-8001-000000000002','00000000-0000-4000-8000-000000000002','m1-${SENTINEL}@example.invalid','Mia ${SENTINEL}','participant','approved'),('00000000-0000-4000-8001-000000000003','00000000-0000-4000-8000-000000000003','m2-${SENTINEL}@example.invalid','Max ${SENTINEL}','participant','pending');`;
    sql += `insert into public.activity_log (note) values ('signed in ${SENTINEL}'),('listing ${SENTINEL}');`;
    sql += `insert into public.messages (body) values ('hello ${SENTINEL}');`;
    sql += `insert into public.listings (payload) values ('Copper ${SENTINEL}');`;
  }
  const r = psql(db, sql);
  if (r.code !== 0) throw new Error('fixture failed: ' + r.out);
}
function encryptedDump(db, file, passphrase = PASS, cutAt = 0) {
  const dump = path.join(root, `${db}.dump`);
  let r = sh(path.join(PG_BIN, 'pg_dump'), ['-h', '127.0.0.1', '-p', String(PORT), '-U', 'postgres', '--format=custom', '--compress=9', '--no-owner', '--no-privileges', '--schema=public', '--schema=auth', `--file=${dump}`, db]);
  if (r.code !== 0) throw new Error('pg_dump failed: ' + r.out);
  if (cutAt) fs.writeFileSync(dump, fs.readFileSync(dump).subarray(0, Math.floor(fs.statSync(dump).size * cutAt)));   // a stored file that was cut off
  r = sh('openssl', ['enc', '-aes-256-cbc', '-pbkdf2', '-iter', '600000', '-salt', '-pass', 'env:P', '-in', dump, '-out', file], { env: { ...process.env, P: passphrase } });
  if (r.code !== 0) throw new Error('openssl failed: ' + r.out);
  fs.rmSync(dump);
}
// A bare repository holding the given files {name: path-to-content-file}, as the private backup repository would.
function makeRepo(name, files) {
  const bare = path.join(root, `${name}.git`); const seed = path.join(root, `${name}-seed`);
  sh('git', ['init', '--quiet', '--bare', '--initial-branch=main', bare]); sh('git', ['clone', '--quiet', bare, seed]);
  sh('git', ['-C', seed, 'config', 'user.name', 't']); sh('git', ['-C', seed, 'config', 'user.email', 't@example.invalid']);
  fs.writeFileSync(path.join(seed, 'README.md'), 'readme\n');
  for (const [n, src] of Object.entries(files)) fs.copyFileSync(src, path.join(seed, n));
  sh('git', ['-C', seed, 'add', '-A']); sh('git', ['-C', seed, 'commit', '--quiet', '-m', 'seed']); sh('git', ['-C', seed, 'push', '--quiet', 'origin', 'HEAD:main']);
  return bare;
}
const head = (bare) => sh('git', ['--git-dir', bare, 'rev-parse', 'main']).out.trim();
function drill(bare, extra = {}) {
  const dir = path.join(root, 'drill-dir');
  const r = sh('bash', [DRILL], { env: { ...process.env, BACKUP_REPO_URL: `file://${bare}`, BACKUP_REPO_TOKEN: '', BACKUP_PASSPHRASE: PASS, DRILL_DIR: dir, DRILL_PG_HOST: '127.0.0.1', DRILL_PG_PORT: String(PORT), DRILL_PG_USER: 'postgres', DRILL_PG_DB: 'drill', PGPASSWORD: 'unused-trust-auth', PG_BIN, MAX_AGE_DAYS: '2', ...extra } });
  allOutput.push(r.out);
  return { ...r, dir };
}
const noLeak = (out) => !out.includes(SENTINEL) && !out.includes(PASS);

try {
  // a throwaway PostgreSQL
  fs.mkdirSync(path.join(root, 'data'));
  let r = sh(path.join(PG_BIN, 'initdb'), ['-D', path.join(root, 'data'), '-U', 'postgres', '--auth=trust', '-E', 'UTF8']);
  if (r.code !== 0) throw new Error('initdb failed: ' + r.out);
  r = sh(path.join(PG_BIN, 'pg_ctl'), ['-D', path.join(root, 'data'), '-o', `-p ${PORT} -k ${root} -c listen_addresses=127.0.0.1 -c fsync=off`, '-l', path.join(root, 'pg.log'), '-w', 'start']);
  if (r.code !== 0) throw new Error('pg_ctl start failed: ' + r.out + fs.readFileSync(path.join(root, 'pg.log'), 'utf8'));
  psql('postgres', 'create database src'); psql('postgres', 'create database src_empty');
  buildFixture('src', true); buildFixture('src_empty', false);

  // files: today's real fixture, an older different file, an empty-database backup, a fixture encrypted with ANOTHER passphrase
  const today = path.join(root, `db-${day(0)}.dump.enc`), yday = path.join(root, `db-${day(-1)}.dump.enc`), emptyFile = path.join(root, 'empty.enc'), stale = path.join(root, `db-${day(-5)}.dump.enc`);
  encryptedDump('src', today); fs.writeFileSync(yday, 'yesterday\n'); encryptedDump('src_empty', emptyFile); const cutFile = path.join(root, 'cut.enc'); encryptedDump('src', cutFile, PASS, 0.6); fs.copyFileSync(today, stale);
  const repoOk = makeRepo('ok', { [`db-${day(0)}.dump.enc`]: today, [`db-${day(-1)}.dump.enc`]: yday });
  const repoEmpty = makeRepo('empty', { [`db-${day(0)}.dump.enc`]: emptyFile });
  const repoStale = makeRepo('stale', { [`db-${day(-5)}.dump.enc`]: stale });
  const heads = { ok: head(repoOk), empty: head(repoEmpty), stale: head(repoStale) };

  // 1. success
  resetTarget();
  let d = drill(repoOk);
  check('SUCCESS: exit 0 and the verdict is printed', d.code === 0 && /THE STORED BACKUP DECRYPTS, RESTORES AND HOLDS THE PLATFORM/.test(d.out), d.out);
  check('SUCCESS: it names the stored file, its age in days, its size and the sha256 of the ENCRYPTED file', d.out.includes(`stored file:        db-${day(0)}.dump.enc`) && /age in days:        0/.test(d.out) && /encrypted sha256:   [0-9a-f]{64}/.test(d.out) && /encrypted bytes:    \d+/.test(d.out), d.out);
  check('SUCCESS: presence only - "has rows" yes/no per table and auth.users, NO count anywhere and no Operator count', /profiles\s+yes\b/.test(d.out) && /activity_log\s+yes\b/.test(d.out) && /messages\s+yes\b/.test(d.out) && /auth\.users\s+yes\b/.test(d.out) && /message_forward_log\s+no\b/.test(d.out) && !/(profiles|activity_log|messages|auth\.users)\s+\d/.test(d.out) && !/Profiles restored|restored: \d/.test(d.out) && !/operator/i.test(d.out.replace(/approved Operator, sign-in users/g, '')), d.out);
  check('SUCCESS: no sentinel and no passphrase anywhere in the output', noLeak(d.out), d.out);
  check('SUCCESS: the drill\'s folder is gone and it says so', !fs.existsSync(d.dir) && /drill files removed: yes/.test(d.out), d.out);
  check('SUCCESS: the data really was restored into the throwaway database (18 core tables + auth.users)', tablesIn('drill') >= 19, String(tablesIn('drill')));

  // 1b. THE ONE SWITCH: with SHOW_ROW_COUNTS changed to yes (a copy of the script, as the negative control below), exact counts DO appear
  resetTarget();
  const yesDir = path.join(root, 'yes'); fs.mkdirSync(yesDir);
  for (const f of ['backup-repo.sh', 'verify-restore.sql']) fs.symlinkSync(path.join(__dirname, f), path.join(yesDir, f));
  fs.writeFileSync(path.join(yesDir, 'restore-drill.sh'), fs.readFileSync(DRILL, 'utf8').replace(/^SHOW_ROW_COUNTS=no /m, 'SHOW_ROW_COUNTS=yes '));
  const yes = sh('bash', [path.join(yesDir, 'restore-drill.sh')], { env: { ...process.env, BACKUP_REPO_URL: `file://${repoOk}`, BACKUP_REPO_TOKEN: '', BACKUP_PASSPHRASE: PASS, DRILL_DIR: path.join(root, 'drill-dir'), DRILL_PG_HOST: '127.0.0.1', DRILL_PG_PORT: String(PORT), DRILL_PG_USER: 'postgres', DRILL_PG_DB: 'drill', PGPASSWORD: 'unused-trust-auth', PG_BIN, MAX_AGE_DAYS: '2' } });
  check('SWITCH = yes: exact counts appear (profiles 3, activity_log 2, auth.users 3; the verify notices are words only since main), still no sentinel', /profiles\s+3\b/.test(yes.out) && /activity_log\s+2\b/.test(yes.out) && /auth\.users\s+3\b/.test(yes.out) && /Profiles restored: yes/.test(yes.out) && !/Profiles restored: \d/.test(yes.out) && noLeak(yes.out), yes.out);
  fs.rmSync(path.join(root, 'drill-dir'), { recursive: true, force: true });

  // 2. a pg_restore whose error quotes a row (the stand-in wrapper does what the real one can do)
  resetTarget();
  const wrapDir = path.join(root, 'pgbin'); fs.mkdirSync(wrapDir);
  for (const f of fs.readdirSync(PG_BIN)) if (f !== 'pg_restore') fs.symlinkSync(path.join(PG_BIN, f), path.join(wrapDir, f));
  fs.writeFileSync(path.join(wrapDir, 'pg_restore'), `#!/usr/bin/env bash\necho 'pg_restore: error: COPY failed for table "profiles": ERROR:  duplicate key value violates unique constraint' >&2\necho 'DETAIL:  Key (email)=(op-${SENTINEL}@example.invalid) already exists.' >&2\necho 'CONTEXT:  COPY profiles, line 1: "x	Olga ${SENTINEL}"' >&2\nexec "${path.join(PG_BIN, 'pg_restore')}" "$@"\n`, { mode: 0o755 });
  d = drill(repoOk, { PG_BIN: wrapDir });
  check('A QUOTING pg_restore: the row it quoted never reaches the output; only a count of error lines does', /pg_restore exit code \d+; ([2-9]|\d\d+) line\(s\) start with 'pg_restore: error'/.test(d.out) && noLeak(d.out), d.out);
  check('A QUOTING pg_restore: the run still succeeds on the data that came back, and the folder is gone', d.code === 0 && !fs.existsSync(d.dir), d.out);

  // 2b. NEGATIVE CONTROL: a drill that DID print the restore log must be seen leaking by this test (else the checks above prove nothing)
  resetTarget();
  const mutDir = path.join(root, 'mutant'); fs.mkdirSync(mutDir);
  for (const f of ['backup-repo.sh', 'verify-restore.sql']) fs.symlinkSync(path.join(__dirname, f), path.join(mutDir, f));
  fs.writeFileSync(path.join(mutDir, 'restore-drill.sh'), fs.readFileSync(DRILL, 'utf8').replace('echo "6/6  Checking what came back."', 'cat "$DRILL_DIR/restore.log"\necho "6/6  Checking what came back."'));
  const mutant = sh('bash', [path.join(mutDir, 'restore-drill.sh')], { env: { ...process.env, BACKUP_REPO_URL: `file://${repoOk}`, BACKUP_REPO_TOKEN: '', BACKUP_PASSPHRASE: PASS, DRILL_DIR: path.join(root, 'drill-dir'), DRILL_PG_HOST: '127.0.0.1', DRILL_PG_PORT: String(PORT), DRILL_PG_USER: 'postgres', DRILL_PG_DB: 'drill', PGPASSWORD: 'unused-trust-auth', PG_BIN: wrapDir, MAX_AGE_DAYS: '2' } });
  check('NEGATIVE CONTROL: a drill that prints the restore log IS seen leaking by this test (the sentinel appears)', !noLeak(mutant.out), mutant.out);
  fs.rmSync(path.join(root, 'drill-dir'), { recursive: true, force: true });

  // 3. wrong passphrase
  resetTarget();
  d = drill(repoOk, { BACKUP_PASSPHRASE: 'the-wrong-passphrase' });
  check('WRONG PASSPHRASE: fails with the decryption message, prints nothing from the data, leaves no folder', d.code !== 0 && /Decryption failed/.test(d.out) && noLeak(d.out) && !fs.existsSync(d.dir), d.out);
  check('WRONG PASSPHRASE: nothing was restored (the throwaway database is still empty)', tablesIn('drill') === 0, String(tablesIn('drill')));

  // 4. an empty backup: a perfect-looking restore with no members in it
  resetTarget();
  d = drill(makeRepo('empty2', { [`db-${day(0)}.dump.enc`]: emptyFile }));
  check('EMPTY BACKUP (no profiles): fails and names it, leaves no folder', d.code !== 0 && /holds no profiles/.test(d.out) && !fs.existsSync(d.dir), d.out);

  // 4b. a stored file that was CUT OFF: its header still says PGDMP, so only pg_restore's own words tell
  resetTarget();
  d = drill(makeRepo('cut', { [`db-${day(0)}.dump.enc`]: cutFile }));
  check('CUT-OFF DUMP: fails and says the dump is damaged (a count, never the lines), leaves no folder, nothing leaked', d.code !== 0 && /damaged or cut off/.test(d.out) && noLeak(d.out) && !fs.existsSync(d.dir), d.out);

  // 5. a stale newest file
  resetTarget();
  d = drill(repoStale);
  check('STALE FILE (5 days old, limit 2): fails before decrypting anything, leaves no folder, restores nothing', d.code !== 0 && /5 day\(s\) old/.test(d.out) && !/decrypted: yes/.test(d.out) && !fs.existsSync(d.dir) && tablesIn('drill') === 0, d.out);

  // 6. a target that is not empty
  resetTarget(); psql('drill', 'create table public.already_here (id int)');
  d = drill(repoOk);
  check('NON-EMPTY TARGET: refuses, leaves no folder', d.code !== 0 && /not empty/.test(d.out) && !fs.existsSync(d.dir), d.out);
  resetTarget();

  // 7. DRILL_DIR already exists: the drill must not touch what it did not make
  const pre = path.join(root, 'drill-dir'); fs.mkdirSync(pre); fs.writeFileSync(path.join(pre, 'keep.txt'), 'mine\n');
  d = drill(repoOk);
  check('EXISTING DRILL_DIR: refuses and leaves the existing folder and its file alone', d.code !== 0 && /already exists/.test(d.out) && fs.existsSync(path.join(pre, 'keep.txt')), d.out);
  fs.rmSync(pre, { recursive: true, force: true });

  // 8. nothing was ever written to the backup repository
  check('NOTHING WRITTEN: the backup repository\'s HEAD is the same after every run', head(repoOk) === heads.ok && head(repoEmpty) === heads.empty && head(repoStale) === heads.stale, `${head(repoOk)} vs ${heads.ok}`);
  check('NOTHING LEAKED in any run: the sentinel and the passphrase appear in none of the outputs', allOutput.every(noLeak), '');
} catch (e) {
  console.log('ERROR  ' + e.message); failed++;
} finally {
  sh(path.join(PG_BIN, 'pg_ctl'), ['-D', path.join(root, 'data'), '-m', 'immediate', 'stop']);
  fs.rmSync(root, { recursive: true, force: true });
  console.log(`local files removed: ${fs.existsSync(root) ? 'NO' : 'yes'}`);
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll restore-drill checks passed.');
process.exit(failed ? 1 : 0);
