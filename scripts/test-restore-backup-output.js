#!/usr/bin/env node
'use strict';
// PROOF that scripts/restore-backup.sh never prints pg_restore's messages. They can quote a row of data ("COPY profiles, line 3: ...",
// "Key (email)=(...) already exists"), and this script runs as the restore drill, in a PUBLIC repository whose run logs are public (owner, 3 Dec 2026).
//
// No database is needed. A fake pg_restore writes a row-quoting sentinel to stderr (as the real one does on a COPY error); a fake psql answers
// "0 tables" to the emptiness check and exits with the code the test chooses for the verification; the file is really encrypted with openssl and
// really decrypted by the script. Checked: the sentinel never reaches the output; the fixed words do; and the exit code is unchanged
// (0 when verification passes, 1 when it fails).
//
//   node scripts/test-restore-backup-output.js        (any user; part of npm run prepush)

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

// RESTORE_SCRIPT: the negative control (the OLD script, which tails the log, must make this test FAIL), never used by prepush.
const SCRIPT = path.resolve(process.env.RESTORE_SCRIPT || path.join(__dirname, 'restore-backup.sh'));
const SENTINEL = 'ROWSENTINEL-9f3a-secret-member@example.invalid';
let failed = 0;
function check(label, ok, detail = '') { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) { failed++; if (detail) console.log(String(detail).split('\n').slice(0, 25).map((l) => '        ' + l).join('\n')); } }

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-out-'));
try {
  const bin = path.join(dir, 'bin'); fs.mkdirSync(bin);
  const stub = (name, body) => { fs.writeFileSync(path.join(bin, name), `#!/usr/bin/env bash\n${body}\n`); fs.chmodSync(path.join(bin, name), 0o755); };
  stub('pg_restore', `echo 'pg_restore: error: COPY profiles, line 3: ${SENTINEL}' >&2\necho 'pg_restore: error: Key (email)=(${SENTINEL}) already exists.' >&2\nexit 1`);
  stub('psql', 'case " $* " in *" -tAc "*) echo 0;; *" -f "*) exit "${STUB_VERIFY_RC:-0}";; *) exit 0;; esac');

  const plain = path.join(dir, 'plain.dump'); fs.writeFileSync(plain, 'PGDMP' + 'x'.repeat(200));
  const enc = path.join(dir, 'db-test.dump.enc');
  const e = spawnSync('openssl', ['enc', '-aes-256-cbc', '-pbkdf2', '-iter', '600000', '-pass', 'env:BACKUP_PASSPHRASE', '-in', plain, '-out', enc], { env: { ...process.env, BACKUP_PASSPHRASE: 'test-pass' }, encoding: 'utf8' });
  if (e.status !== 0) { console.log('FAIL  could not encrypt the test file: ' + e.stderr); process.exit(1); }

  const run = (verifyRc) => {
    const r = spawnSync('bash', [SCRIPT, enc, 'postgresql://stub/x'], { env: { ...process.env, PG_BIN: bin, BACKUP_PASSPHRASE: 'test-pass', STUB_VERIFY_RC: String(verifyRc) }, encoding: 'utf8', timeout: 60000 });
    return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
  };
  const show = (o) => o.split('\n').map((l) => '        ' + l).join('\n');

  let r = run(0);
  console.log(show(r.out));
  check('VERIFY PASSES: the row-quoting sentinel never reaches the output', !r.out.includes('ROWSENTINEL') && !r.out.includes('secret-member') && !/COPY profiles/.test(r.out), r.out);
  check('VERIFY PASSES: no line of pg_restore output is printed at all', !/pg_restore: error/.test(r.out), r.out);
  check('VERIFY PASSES: the fixed words are there', /pg_restore finished\. Its messages are not printed/.test(r.out), r.out);
  check('VERIFY PASSES: exit code 0, as before', r.code === 0, `exit ${r.code}`);

  r = run(3);
  check('VERIFY FAILS: the sentinel still never reaches the output', !r.out.includes('ROWSENTINEL') && !/pg_restore: error/.test(r.out), r.out);
  check('VERIFY FAILS: exit code 1, as before, and it says the restore did not produce a usable platform', r.code === 1 && /did not produce a usable platform/.test(r.out), `exit ${r.code}\n${r.out}`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll restore-backup output checks passed: pg_restore messages are never printed.');
process.exit(failed ? 1 : 0);
