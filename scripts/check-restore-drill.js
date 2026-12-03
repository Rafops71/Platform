#!/usr/bin/env node
'use strict';
// Fails the build if the restore drill (.github/workflows/backup-restore-drill.yml + scripts/restore-drill.sh + the fetch-latest part of
// scripts/backup-repo.sh) stops being safe to run with the REAL backup passphrase and token on a PUBLIC repository, whose run logs are public.
// Plain text, no YAML library. docs/AGREED-2026-11-22-backup.md.
//
// WHAT IT GUARDS, each a way the drill could leak or write:
//   - it runs only by hand (workflow_dispatch): no schedule, no pull_request, no push, no workflow_run;
//   - it writes nothing: no git add/commit/push/rm anywhere in the drill, no `gh api` that is not a plain read, no artifact, no cache,
//     no step summary, and fetch-latest in backup-repo.sh has none of git_run, push_dir, add, commit, push, rm, pull, config;
//   - it prints no secret and no content: no `set -x`, no env/printenv/export -p, no echo of a secret, a secret only on an `env:` line;
//   - its psql calls are only count(*) on fixed names (plus the fixed role set-up), so no column of any row can reach a log;
//   - the decrypted dump and the restore log are touched only by the exact lines that need them (decrypt, header check, restore, count,
//     shred/rm): never printed, copied, teed or inspected by another command;
//   - everything it creates is deleted: a trap on EXIT, an assertion that the folder is gone, and a last workflow step `if: always()`
//     that removes it again and fails if it is still there;
//   - it fails (red, never skipped) when a secret is missing, and checks the backup repository is private.
//   - the table list it counts is the one scripts/verify-restore.sql checks.
//
//   node scripts/check-restore-drill.js            (npm run check:restore-drill; part of npm run prepush)
//   node scripts/check-restore-drill.js --self-test

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const FILES = {
  workflow: '.github/workflows/backup-restore-drill.yml',
  script: 'scripts/restore-drill.sh',
  repoSh: 'scripts/backup-repo.sh',
  verifySql: 'scripts/verify-restore.sql',
};

const codeOf = (text) => text.split('\n').filter((l) => !/^\s*#/.test(l));
const WRITES = /\bgit\s+(-C\s+\S+\s+)?(add|commit|push|rm|pull|config|clone|remote|tag|branch|checkout|reset|rebase|merge|mv)\b|\bgit_run\b|\bpush_dir\b/;

function problemsIn({ workflow, script, repoSh, verifySql }) {
  const p = [];
  const wf = codeOf(workflow);
  const wfBody = wf.join('\n');

  // ---- the workflow
  if (!/^on:\s*\n\s+workflow_dispatch:/m.test(wfBody)) p.push('the drill must be triggered by workflow_dispatch (by hand) only');
  if (/^\s*(schedule|pull_request|pull_request_target|push|workflow_run|repository_dispatch|release|issues|issue_comment)\s*:/m.test(wfBody)) p.push('the drill has a trigger other than workflow_dispatch: with the real secrets it must only ever run by hand');
  if (!/^permissions:\s*\n\s+contents: read\s*$/m.test(wfBody)) p.push('the drill must declare permissions: contents: read');
  if (/upload-artifact|actions\/cache|download-artifact/.test(wfBody)) p.push('the drill uploads or caches something: this repository is public and the drill must leave nothing behind');
  if (/continue-on-error|failure\s*\(|cancelled\s*\(/.test(wfBody)) p.push('a drill step is allowed to hide a failure (continue-on-error / failure() / cancelled())');
  if (/^\s*if:.*secrets\./m.test(wfBody)) p.push('a drill step is skipped on a secret: a missing secret must turn the run red');
  if (/GITHUB_STEP_SUMMARY|GITHUB_OUTPUT|GITHUB_ENV/.test(wfBody)) p.push('the drill writes to the step summary, outputs or the environment file: nothing but its own log may carry what it prints');
  if (WRITES.test(wfBody)) p.push('the drill workflow runs a git command that writes or fetches: it must go through scripts/restore-drill.sh');
  if (/\bgh\s+api\b[^\n]*(-X|--method|\s-f\b|\s-F\b|--field|--raw-field|--input)/.test(wfBody)) p.push('the drill runs a gh api call that is not a plain read');
  if (/\bset\s+-x\b|bash\s+-x|\bxtrace\b/.test(wfBody + '\n' + codeOf(script).join('\n'))) p.push('shell tracing (set -x) would print the commands with their secrets');
  if (/(^|[;&|(]\s*|^\s*)(printenv|env|export\s+-p|declare\s+-x|compgen\s+-e)(\s|$)/m.test(wf.filter((l) => !/^\s+[A-Z_a-z]+:/.test(l) || /run:/.test(l)).join('\n').replace(/^\s*env:\s*$/gm, ''))) p.push('the drill dumps the environment (env/printenv/export -p): the secrets live there');
  wf.forEach((l, i) => {
    if (/secrets\./.test(l) && !/^\s+[A-Z_]+:\s*\$\{\{\s*secrets\.[A-Z_]+\s*\}\}\s*$/.test(l)) p.push(`a secret is used somewhere other than an env: line (code line ${i + 1}: ${l.trim()})`);
    if (/\b(echo|printf)\b.*\$\{?(PASSPHRASE|REPO_TOKEN|BACKUP_REPO_TOKEN|GH_TOKEN|BACKUP_PASSPHRASE|PGPASSWORD)\b/.test(l)) p.push(`a line prints a secret: ${l.trim()}`);
  });
  const refuse = wfBody.slice(wfBody.indexOf('Refuse to run half-configured'), wfBody.indexOf('Check the backup repository is private'));
  for (const [secret, variable] of [['BACKUP_PASSPHRASE', 'PASSPHRASE'], ['BACKUP_REPO_TOKEN', 'REPO_TOKEN']]) {
    if (!refuse.includes(`${variable}: \${{ secrets.${secret} }}`) || !refuse.includes(`[ -z "$${variable}" ]`)) p.push(`the "refuse half-configured" step does not test ${secret} for being empty`);
  }
  { const steps0 = wfBody.split(/^      - /m); const first = steps0[1] || '';
    if (!/^name: Refuse to run from anywhere but main\n/.test(first) || !/\[ "\$GITHUB_REF" != "refs\/heads\/main" \]/.test(first) || !/exit 1/.test(first)) p.push('the FIRST step of the drill must refuse to run from any ref but refs/heads/main (an accident guard; the real lock is an Environment limited to main)'); }
  if (!/\.private/.test(wfBody)) p.push('the drill does not check the backup repository is private');
  if (!/run:\s*scripts\/restore-drill\.sh\s*$/m.test(wfBody)) p.push('the drill workflow must run scripts/restore-drill.sh');
  if (!/^    timeout-minutes: (\d|[12]\d|30)\s*$/m.test(wfBody)) p.push('the drill job must cap its run with timeout-minutes (30 at most): a hung step must not hold the real secrets for hours');
  if (!/MAX_AGE_DAYS: '2'/.test(wfBody)) p.push("the drill must fail on a backup older than 2 days (MAX_AGE_DAYS: '2')");
  // the last step: if: always(), removes the folder, fails if it is still there
  const steps = wfBody.split(/^      - /m);
  const last = steps[steps.length - 1] || '';
  if (!/^name: Remove the drill's files and prove they are gone\n\s+if: always\(\)\s*\n/.test(last)) p.push('the last step of the drill must be "Remove the drill\'s files and prove they are gone" under `if: always()`');
  if (!/rm -rf "\$DRILL_DIR"/.test(last) || !/\[ -e "\$DRILL_DIR" \]/.test(last) || !/exit 1/.test(last)) p.push('the last step must `rm -rf "$DRILL_DIR"`, test that it is gone and fail with exit 1 if not');
  if (/DRILL_DIR: \$\{\{ runner\.temp \}\}\/restore-drill/.test(wfBody) === false) p.push('DRILL_DIR must be a folder under runner.temp named restore-drill');

  // ---- the drill script
  const sc = codeOf(script);
  const scBody = sc.join('\n');
  if (WRITES.test(scBody)) p.push('scripts/restore-drill.sh runs a git command: it must only call scripts/backup-repo.sh fetch-latest');
  if (!/backup-repo\.sh" fetch-latest /.test(scBody)) p.push('scripts/restore-drill.sh must fetch the stored file with backup-repo.sh fetch-latest');
  if (/backup-repo\.sh"?\s+(push|verify|retention|teardown-test)\b/.test(scBody)) p.push('scripts/restore-drill.sh calls a backup-repo.sh command that writes');
  if (!/^trap cleanup EXIT\s*$/m.test(scBody)) p.push('scripts/restore-drill.sh has no `trap cleanup EXIT`');
  if (!/\[ ! -e "\$DRILL_DIR" \] \|\| fail/.test(scBody) || !/\[ ! -e "\$DRILL_DIR" \] \|\| fail "DRILL_DIR already exists/.test(scBody)) p.push('scripts/restore-drill.sh must refuse a DRILL_DIR that exists and assert that it is gone at the end');
  if (!/rm -rf "\$DRILL_DIR"/.test(scBody) || !/shred -u "\$DRILL_DIR\/restored\.dump"/.test(scBody)) p.push('the cleanup must overwrite and unlink the decrypted dump (shred -u) and remove the folder');
  if (!/MAX_AGE_DAYS="\$\{MAX_AGE_DAYS:-2\}"/.test(scBody)) p.push('scripts/restore-drill.sh must default MAX_AGE_DAYS to 2');
  if (/\b(printenv|export\s+-p|declare\s+-x)\b|(^|[;&|(]\s*)env(\s|$)/m.test(scBody)) p.push('scripts/restore-drill.sh dumps the environment');
  if (/\b(echo|printf)\b[^\n]*\$\{?(BACKUP_PASSPHRASE|BACKUP_REPO_TOKEN|PGPASSWORD)\b/.test(scBody)) p.push('scripts/restore-drill.sh prints a secret');
  // psql: only count(*) on fixed names, the fixed role set-up, and the verify script
  const sql = [];
  sc.forEach((l) => {
    for (const m of l.matchAll(/(?:-c\s+|count_of\s+|shown\s+)"((?:[^"\\]|\\.)*)"/g)) sql.push(m[1]);
  });
  const okSql = [
    /^select count\(\*\) from information_schema\.tables where table_schema in \('public','auth'\)$/,
    /^do \\\$\\\$ begin create role \$r nologin; exception when duplicate_object then null; end \\\$\\\$;$/,
    /^\$1$/,   // the body of count_of(), whose callers are each checked above
    /^select count\(\*\) from public\.\$t$/,
    /^select count\(\*\) from auth\.users$/,
  ];
  for (const s of sql) if (!okSql.some((re) => re.test(s))) p.push(`a psql call is not a count(*) on a fixed name: "${s}"`);
  if (/\bpsql\b[^\n]*\s-c\s+(?!")/.test(scBody) || /\bpsql\b[^\n]*\s-f\s+(?!"\$HERE\/verify-restore\.sql")/.test(scBody)) p.push('a psql call runs SQL that is not one of the fixed statements');
  if (/\bselect\s+\*|\bcopy\b[^\n]*\bto\b|\\copy|pg_dump\b|\\\s*(g|gx)\b/i.test(scBody)) p.push('the drill selects whole rows, copies data out, or dumps: only count(*) may be asked of the restored copy');
  // the decrypted dump and the logs: only the exact lines that need them
  const allowed = [
    /^\s*if \[ -f "\$DRILL_DIR\/restored\.dump" \]; then shred -u "\$DRILL_DIR\/restored\.dump" 2>\/dev\/null \|\| true; fi\s*$/,
    /^\s*-in "\$DRILL_DIR\/stored\.dump\.enc" -out "\$DRILL_DIR\/restored\.dump" 2>\/dev\/null \\\s*$/,
    /^head -c 5 "\$DRILL_DIR\/restored\.dump" \| grep -q PGDMP \|\| fail "Decrypted, but the result is not a PostgreSQL custom-format dump\."\s*$/,
    /^\s*"\$DRILL_DIR\/restored\.dump" 2>"\$DRILL_DIR\/restore\.log" \|\| restore_rc=\$\?\s*$/,
    /^echo "\s+pg_restore exit code \$restore_rc; \$\(grep -c '\^pg_restore: error' "\$DRILL_DIR\/restore\.log" \|\| true\) line\(s\) start with[^"]*"\s*$/,
    /^\s*n="\$\("\$\{PSQL\[@\]\}" -tA -v ON_ERROR_STOP=1 -c "\$1" 2>>"\$DRILL_DIR\/psql-errors\.log" \|\| true\)"\s*$/,
    /^damaged="\$\(grep -ciE 'unexpected end of file\|could not read from input file\|end of file\|file is too short\|corrupt\|checksum\|not a valid archive\|invalid \(archive\|input\)' "\$DRILL_DIR\/restore\.log" \|\| true\)"\s*$/,
    /^VERIFY_LOG="\$DRILL_DIR\/verify\.out"\s*$/,
    /^if "\$\{PSQL\[@\]\}" -v ON_ERROR_STOP=1 -f "\$HERE\/verify-restore\.sql" >"\$VERIFY_LOG" 2>&1; then\s*$/,
    /^\s+if \[ "\$SHOW_ROW_COUNTS" = yes \]; then grep 'NOTICE:' "\$VERIFY_LOG" \|\| true; fi\s*$/,
    /^\s+if \[ "\$SHOW_ROW_COUNTS" = yes \]; then grep 'ERROR:' "\$VERIFY_LOG" \|\| true; else grep 'ERROR:' "\$VERIFY_LOG" \| sed 's\/\[0-9\]\[0-9\]\*\/N\/g' \|\| true; fi\s*$/,
  ];
  sc.forEach((l) => {
    if (!/restored\.dump|restore\.log|psql-errors\.log|stored\.dump\.enc|VERIFY_LOG|verify\.out/.test(l)) return;
    if (/^\s*"\$HERE\/backup-repo\.sh" fetch-latest "\$DRILL_DIR\/stored\.dump\.enc" "\$MAX_AGE_DAYS"\s*$/.test(l)) return;
    if (/^\s*rm -rf "\$DRILL_DIR"\s*$/.test(l)) return;
    if (!allowed.some((re) => re.test(l))) p.push(`the decrypted dump or a drill log is touched by a line that is not one of the allowed uses: ${l.trim()}`);
  });
  if (/\b(cat|less|more|strings|xxd|od|hexdump|base64|tee|cp|mv|sed|awk|diff|cmp|zcat|gzip|tar)\b[^\n|]*\b(restored\.dump|restore\.log|psql-errors\.log)\b/.test(scBody)) p.push('a command that could show the decrypted dump or a drill log is used on it');
  // PRESENCE ONLY by default (Supervisor 2, 3 Dec 2026): one switch, default no; the table lines go through shown(), whose non-yes branch can only say yes/no/unreadable
  if (!/^SHOW_ROW_COUNTS=no\s/m.test(scBody)) p.push('SHOW_ROW_COUNTS must be set to no in scripts/restore-drill.sh (presence only in a public log until the owner decides)');
  if (!/^for t in \$CORE_TABLES; do printf '       %-24s %s\\n' "\$t" "\$\(shown "select count\(\*\) from public\.\$t"\)"; done$/m.test(scBody) || !/^printf '       %-24s %s\\n' "auth\.users" "\$\(shown "select count\(\*\) from auth\.users"\)"$/m.test(scBody)) p.push('the per-table lines must print through shown(), never through count_of (shown prints only yes/no unless SHOW_ROW_COUNTS is yes)');
  if (!/if \[ "\$SHOW_ROW_COUNTS" = yes \]; then echo "\$n"; else case "\$n" in unreadable\) echo unreadable ;; 0\) echo no ;; \*\) echo yes ;; esac; fi/.test(scBody)) p.push('shown() must print the count only when SHOW_ROW_COUNTS is yes, and otherwise only yes, no or unreadable');
  if (!/-f "\$HERE\/verify-restore\.sql" >"\$VERIFY_LOG" 2>&1; then/.test(scBody)) p.push('the output of scripts/verify-restore.sql must go to a file in DRILL_DIR, never straight to the log (its notices carry counts)');
  if (!/\[ "\$\{damaged:-0\}" = "0" \] \|\| fail "pg_restore says the stored dump is damaged/.test(scBody)) p.push('the drill must fail when pg_restore says the dump itself is damaged or cut off (a count is printed, never the lines)');
  // the table list is verify-restore.sql's
  const listed = /CORE_TABLES="([^"]*)"/.exec(scBody);
  const verified = /array\[([\s\S]*?)\]\s+as t|unnest\(array\[([\s\S]*?)\]\)/.exec(verifySql);
  const fromSql = verified ? (verified[1] || verified[2]).split(',').map((x) => x.replace(/['\s]/g, '')).filter(Boolean).sort().join(' ') : '';
  const fromScript = listed ? listed[1].trim().split(/\s+/).sort().join(' ') : '';
  if (!listed || !fromSql || fromScript !== fromSql) p.push(`the table list the drill counts differs from the one scripts/verify-restore.sql checks (drill: ${fromScript || 'missing'}; verify: ${fromSql || 'missing'})`);

  // ---- fetch-latest in backup-repo.sh: read only
  const m = /^\s*fetch-latest\)\n([\s\S]*?)^\s*;;\s*$/m.exec(repoSh);
  if (!m) p.push('scripts/backup-repo.sh has no fetch-latest command');
  else {
    const block = codeOf(m[1]).join('\n');
    if (WRITES.test(block)) p.push('fetch-latest writes to the backup repository (git add/commit/push/rm/pull/config or push_dir/git_run)');
    if (!/clone_into "\$WORK\/read"/.test(block)) p.push('fetch-latest must read from a fresh clone in its own temp folder');
    if (/\brm\b|\bgit\b/.test(block.replace(/clone_into/g, ''))) p.push('fetch-latest runs rm or git itself');
  }
  return p;
}

function load() { return Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, read(f)])); }

if (process.argv.includes('--self-test')) {
  const good = load();
  const swap = (k, from, to) => ({ ...good, [k]: typeof from === 'string' ? good[k].replace(from, to) : good[k].replace(from, to) });
  const cases = [
    ['the real drill is clean', good, 0],
    ['a schedule is caught', swap('workflow', 'on:\n  workflow_dispatch: {}', "on:\n  schedule:\n    - cron: '1 1 * * *'\n  workflow_dispatch: {}"), 1],
    ['a pull_request trigger is caught', swap('workflow', 'on:\n  workflow_dispatch: {}', 'on:\n  pull_request:\n  workflow_dispatch: {}'), 1],
    ['an uploaded artifact is caught', swap('workflow', "      - name: Remove the drill's files", "      - uses: actions/upload-artifact@v6\n        with:\n          path: x\n      - name: Remove the drill's files"), 1],
    ['a cache is caught', swap('workflow', "      - name: Remove the drill's files", "      - uses: actions/cache@v5\n        with:\n          path: x\n          key: y\n      - name: Remove the drill's files"), 1],
    ['continue-on-error is caught', swap('workflow', '    runs-on: ubuntu-latest\n', '    runs-on: ubuntu-latest\n    continue-on-error: true\n'), 1],
    ['a missing always() clean-up is caught', swap('workflow', '        if: always()\n', ''), 1],
    ['a clean-up that is not the last step is caught', swap('workflow', "          echo \"drill files removed: yes\"\n", "          echo \"drill files removed: yes\"\n      - name: later\n        run: echo hi\n"), 1],
    ['a drill that can start from any branch is caught', swap('workflow', '[ "$GITHUB_REF" != "refs/heads/main" ]', '[ -z "$GITHUB_REF" ]'), 1],
    ['a missing timeout-minutes is caught', swap('workflow', '    timeout-minutes: 30\n', ''), 1],
    ['a printed Operator count is caught', swap('script', 'printf \'       %-24s %s\\n\' "auth.users"', 'printf \'       %-24s %s\\n\' "approved Operators" "$(count_of "select count(*) from public.profiles where role = \'operator\' and status = \'approved\'")"\nprintf \'       %-24s %s\\n\' "auth.users"'), 1],
    ['a clean-up that does not assert is caught', swap('workflow', '          if [ -e "$DRILL_DIR" ]; then', '          if [ -e "$DRILL_DIR/x" ]; then'), 1],
    ['a secret in a run line is caught', swap('workflow', 'run: scripts/restore-drill.sh', 'run: scripts/restore-drill.sh ${{ secrets.BACKUP_PASSPHRASE }}'), 1],
    ['echoing a secret is caught', swap('workflow', 'echo "Both secrets present."', 'echo "$PASSPHRASE"'), 1],
    ['printenv is caught', swap('workflow', 'echo "Both secrets present."', 'printenv'), 1],
    ['set -x is caught', swap('script', 'set -euo pipefail', 'set -euxo pipefail\nset -x'), 1],
    ['a git push is caught', swap('workflow', 'echo "Both secrets present."', 'git push origin main'), 1],
    ['a gh api write is caught', swap('workflow', "gh api repos/Rafops71/platform-backups --jq '.private'", "gh api -X DELETE repos/Rafops71/platform-backups --jq '.private'"), 1],
    ['a step summary is caught', swap('workflow', 'echo "Both secrets present."', 'echo hi >> "$GITHUB_STEP_SUMMARY"'), 1],
    ['a git write in the drill script is caught', swap('script', 'mkdir -p "$DRILL_DIR"', 'mkdir -p "$DRILL_DIR"\ngit push origin main'), 1],
    ['a backup-repo.sh write command in the drill script is caught', swap('script', '"$HERE/backup-repo.sh" fetch-latest', '"$HERE/backup-repo.sh" retention 30\n"$HERE/backup-repo.sh" fetch-latest'), 1],
    ['a missing trap is caught', swap('script', 'trap cleanup EXIT', ':'), 1],
    ['a select of rows is caught', swap('script', 'shown "select count(*) from auth.users"', 'shown "select email from auth.users"'), 1],
    ['select * is caught', swap('script', 'shown "select count(*) from auth.users"', 'shown "select * from auth.users"'), 1],
    ['a psql -c of other SQL is caught', swap('script', '-c "do \\$\\$ begin create role', '-c "select email from public.profiles" -c "do \\$\\$ begin create role'), 1],
    ['printing the restore log is caught', swap('script', 'echo "6/6  Checking what came back."', 'tail -5 "$DRILL_DIR/restore.log"\necho "6/6  Checking what came back."'), 1],
    ['a head of the decrypted dump is caught', swap('script', 'echo "6/6  Checking what came back."', 'head -c 200 "$DRILL_DIR/restored.dump"\necho "6/6  Checking what came back."'), 1],
    ['strings on the decrypted dump is caught', swap('script', 'echo "6/6  Checking what came back."', 'strings "$DRILL_DIR/restored.dump"\necho "6/6  Checking what came back."'), 1],
    ['a copy of the decrypted dump is caught', swap('script', 'echo "6/6  Checking what came back."', 'cp "$DRILL_DIR/restored.dump" /tmp/x\necho "6/6  Checking what came back."'), 1],
    ['a drill table list that differs from verify-restore.sql is caught', swap('script', 'profiles listings messages', 'profiles messages'), 1],
    ['the presence-only switch defaulting to yes is caught', swap('script', 'SHOW_ROW_COUNTS=no ', 'SHOW_ROW_COUNTS=yes '), 1],
    ['a table line that prints the count directly is caught', swap('script', '"$(shown "select count(*) from public.$t")"; done', '"$(count_of "select count(*) from public.$t")"; done'), 1],
    ['shown() that prints the count when the switch is off is caught', swap('script', '0) echo no ;; *) echo yes ;; esac; fi', '0) echo no ;; *) echo "$n" ;; esac; fi'), 1],
    ['verify-restore.sql output straight into the log is caught', swap('script', '-f "$HERE/verify-restore.sql" >"$VERIFY_LOG" 2>&1; then', '-f "$HERE/verify-restore.sql" 2>&1; then'), 1],
    ['a verify failure message printed with its numbers when the switch is off is caught', swap('script', "else grep 'ERROR:' \"$VERIFY_LOG\" | sed 's/[0-9][0-9]*/N/g' || true; fi", "else grep 'ERROR:' \"$VERIFY_LOG\" || true; fi"), 1],
    ['printing the lines that say the dump is damaged is caught', swap('script', 'damaged="$(grep -ciE', 'damaged="$(grep -iE'), 1],
    ['a missing damaged-dump check is caught', swap('script', '[ "${damaged:-0}" = "0" ] || fail', ': # fail'), 1],
    ['a printed passphrase in the script is caught', swap('script', 'echo "2/6  Decrypting it with the passphrase."', 'echo "$BACKUP_PASSPHRASE"'), 1],
    ['a MAX_AGE_DAYS default changed is caught', swap('script', 'MAX_AGE_DAYS:-2', 'MAX_AGE_DAYS:-200'), 1],
    ['a git push inside fetch-latest is caught', swap('repoSh', '    (umask 077; cp -f "$WORK/read/$NEWEST" "$DEST")', '    git -C "$WORK/read" push origin HEAD\n    (umask 077; cp -f "$WORK/read/$NEWEST" "$DEST")'), 1],
    ['push_dir inside fetch-latest is caught', swap('repoSh', '    (umask 077; cp -f "$WORK/read/$NEWEST" "$DEST")', '    push_dir "$WORK/read"\n    (umask 077; cp -f "$WORK/read/$NEWEST" "$DEST")'), 1],
  ];
  let failed = 0;
  for (const [label, files, atLeast] of cases) {
    if (atLeast > 0 && JSON.stringify(files) === JSON.stringify(good)) { console.log(`FAIL  ${label}  (the mutation did not change the file)`); failed++; continue; }
    const n = problemsIn(files).length;
    const ok = atLeast === 0 ? n === 0 : n >= atLeast;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `  (found ${n} problem(s))`}`);
    if (!ok) failed++;
  }
  process.exit(failed ? 1 : 0);
}

const problems = problemsIn(load());
if (problems.length) {
  console.error('The restore drill has problems:\n' + problems.map((x) => '  - ' + x).join('\n'));
  process.exit(1);
}
console.log('restore drill: manual only; reads the newest stored backup read-only; writes nothing; psql only counts fixed names; the decrypted dump and the restore log are never printed or copied; everything it creates is removed and the removal is asserted.');
