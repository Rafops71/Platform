#!/usr/bin/env bash
#
# THE RESTORE DRILL: prove that the backup file the OWNER would download from the private backup repository can be decrypted with
# the real passphrase and restored into an empty PostgreSQL, and that what comes back is the platform. The nightly job
# (.github/workflows/database-backup.yml) restores its own fresh dump in the same job; this restores the file that is actually STORED.
# Run by .github/workflows/backup-restore-drill.yml (docs/AGREED-2026-11-22-backup.md). Nothing here is written to any repository,
# to staging or to live: the target is a throwaway PostgreSQL that dies with the job.
#
# WHAT IT READS      the newest db-YYYY-MM-DD.dump.enc of the private backup repository, through `scripts/backup-repo.sh fetch-latest`
#                    (read only: that command has no git add, commit, push or rm). It fails when that file is older than MAX_AGE_DAYS.
# WHAT IT CREATES    one folder, DRILL_DIR, which must NOT exist yet: the encrypted file, the decrypted dump and the restore log.
#                    The throwaway PostgreSQL is the workflow's service container.
# HOW IT DELETES     a trap removes DRILL_DIR on every exit (the decrypted dump is overwritten with shred and unlinked first: belt and braces, with NO claim that this defeats recovery on a journaled or copy-on-write disk; the folder removal and the discarded runner are the guarantees), and the workflow's last
#                    step, `if: always()`, removes it again and asserts that it is gone. Nothing is uploaded, cached or committed.
# WHAT IT PRINTS     file name, encrypted size, encrypted sha256, age in days; for each core table and auth.users ONLY whether it has rows
#                    (yes / no); the verdict. This repository is public and so are its run logs, and a row count is the size of the business:
#                    exact per-table counts are printed only if SHOW_ROW_COUNTS below is changed to yes (scripts/verify-restore.sql's own
#                    notices are words only, never a count, whatever the switch says: scripts/test-verify-output.js proves it), which is the OWNER's decision, not a default (Supervisor 2, 3 Dec 2026).
# WHAT IT NEVER PRINTS  the passphrase, the token, any row or column value, the decrypted file, or the restore log (a pg_restore error
#                    can quote a row: "COPY ... line 3: ..." or "Key (email)=(...) already exists"). psql's own errors go to a file in
#                    DRILL_DIR for the count queries; only a number or the word "unreadable" is printed.
#
# Environment (all required unless a default is shown)
#   BACKUP_PASSPHRASE        the passphrase of the stored backups (never printed, never an argument)
#   BACKUP_REPO_TOKEN        read by scripts/backup-repo.sh (never printed)
#   DRILL_DIR                a folder that does not exist yet, e.g. $RUNNER_TEMP/restore-drill
#   DRILL_PG_HOST, DRILL_PG_PORT, DRILL_PG_USER, DRILL_PG_DB, PGPASSWORD    the EMPTY throwaway PostgreSQL
#   PG_BIN                   default /usr/lib/postgresql/17/bin
#   MAX_AGE_DAYS             default 2

set -euo pipefail
umask 077
export GIT_TERMINAL_PROMPT=0

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PG_BIN="${PG_BIN:-/usr/lib/postgresql/17/bin}"
MAX_AGE_DAYS="${MAX_AGE_DAYS:-2}"
SHOW_ROW_COUNTS=no   # THE ONE SWITCH: yes prints exact row counts into the public log. Presence only (no) until the owner decides.
DRILL_DIR="${DRILL_DIR:-}"

fail() { echo "::error::$*" >&2; exit 1; }

[ -n "${BACKUP_PASSPHRASE:-}" ] || fail "BACKUP_PASSPHRASE is not set."
[ -n "$DRILL_DIR" ] || fail "DRILL_DIR is not set."
for v in DRILL_PG_HOST DRILL_PG_PORT DRILL_PG_USER DRILL_PG_DB PGPASSWORD; do [ -n "${!v:-}" ] || fail "$v is not set."; done
[ ! -e "$DRILL_DIR" ] || fail "DRILL_DIR already exists: the drill only starts in a folder it makes itself."

# The passphrase comes from a repository secret, which GitHub masks in the log by itself; nothing here echoes it, not even to mask it.

cleanup() {
  if [ -f "$DRILL_DIR/restored.dump" ]; then shred -u "$DRILL_DIR/restored.dump" 2>/dev/null || true; fi
  rm -rf "$DRILL_DIR"
}
trap cleanup EXIT

mkdir -p "$DRILL_DIR"
PSQL=("$PG_BIN/psql" -h "$DRILL_PG_HOST" -p "$DRILL_PG_PORT" -U "$DRILL_PG_USER" -d "$DRILL_PG_DB" -X -q)

echo "1/6  Fetching the newest stored backup (read only; at most $MAX_AGE_DAYS day(s) old)."
"$HERE/backup-repo.sh" fetch-latest "$DRILL_DIR/stored.dump.enc" "$MAX_AGE_DAYS"

echo "2/6  Decrypting it with the passphrase."
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE \
  -in "$DRILL_DIR/stored.dump.enc" -out "$DRILL_DIR/restored.dump" 2>/dev/null \
  || fail "Decryption failed: the wrong passphrase, or the stored file is damaged."
head -c 5 "$DRILL_DIR/restored.dump" | grep -q PGDMP || fail "Decrypted, but the result is not a PostgreSQL custom-format dump."
echo "     decrypted: yes; the header is a PostgreSQL dump."

echo "3/6  Checking the throwaway database is empty."
EXISTING="$("${PSQL[@]}" -tA -c "select count(*) from information_schema.tables where table_schema in ('public','auth')" 2>/dev/null || echo unreadable)"
[ "$EXISTING" = "0" ] || fail "The throwaway database is not empty or not reachable (tables in public/auth: $EXISTING)."

echo "4/6  Creating the roles a Supabase dump refers to."
for r in anon authenticated service_role supabase_admin authenticator; do
  "${PSQL[@]}" -c "do \$\$ begin create role $r nologin; exception when duplicate_object then null; end \$\$;" >/dev/null 2>&1 || true
done

echo "5/6  Restoring."
restore_rc=0
"$PG_BIN/pg_restore" --no-owner --no-privileges --dbname="$DRILL_PG_DB" \
  -h "$DRILL_PG_HOST" -p "$DRILL_PG_PORT" -U "$DRILL_PG_USER" \
  "$DRILL_DIR/restored.dump" 2>"$DRILL_DIR/restore.log" || restore_rc=$?
echo "     pg_restore exit code $restore_rc; $(grep -c '^pg_restore: error' "$DRILL_DIR/restore.log" || true) line(s) start with 'pg_restore: error' (a count, not a health signal: the checks below decide); the log itself is not printed."

# A damaged or cut-off stored file is NOT noise: pg_restore says so in a few fixed phrases. Only the COUNT of such lines is printed.
damaged="$(grep -ciE 'unexpected end of file|could not read from input file|end of file|file is too short|corrupt|checksum|not a valid archive|invalid (archive|input)' "$DRILL_DIR/restore.log" || true)"
echo "     lines that say the dump itself is damaged or cut off: $damaged"
[ "${damaged:-0}" = "0" ] || fail "pg_restore says the stored dump is damaged or cut off ($damaged line(s)): the stored backup is NOT usable even if some tables came back."

echo "6/6  Checking what came back."
# The same eighteen tables as scripts/verify-restore.sql (scripts/check-restore-drill.js fails the build if the two lists differ).
CORE_TABLES="profiles listings messages message_forward_log activity_log invitations matches notifications document_checklist document_requests saved_searches terms_acceptances reference_counters email_outbox deals deal_history terms_versions commodities"
count_of() {   # count_of <sql that returns one count>; prints a number or the word unreadable, never anything else
  local n
  n="$("${PSQL[@]}" -tA -v ON_ERROR_STOP=1 -c "$1" 2>>"$DRILL_DIR/psql-errors.log" || true)"
  if [[ "$n" =~ ^[0-9]+$ ]]; then echo "$n"; else echo unreadable; fi
}
# What a table's answer looks like in the log: only yes/no unless the one switch above says yes.
shown() {   # shown <sql that returns one count>
  local n
  n="$(count_of "$1")"
  if [ "$SHOW_ROW_COUNTS" = yes ]; then echo "$n"; else case "$n" in unreadable) echo unreadable ;; 0) echo no ;; *) echo yes ;; esac; fi
}
if [ "$SHOW_ROW_COUNTS" = yes ]; then echo "     rows per core table (numbers):"; else echo "     has rows? (yes / no; exact counts are not printed in a public log):"; fi
for t in $CORE_TABLES; do printf '       %-24s %s\n' "$t" "$(shown "select count(*) from public.$t")"; done
printf '       %-24s %s\n' "auth.users" "$(shown "select count(*) from auth.users")"
VERIFY_LOG="$DRILL_DIR/verify.out"
if "${PSQL[@]}" -v ON_ERROR_STOP=1 -f "$HERE/verify-restore.sql" >"$VERIFY_LOG" 2>&1; then
  echo "     verify-restore.sql: every assertion passed (the core tables exist; profiles, an approved Operator, sign-in users and the activity log are present)."
  if [ "$SHOW_ROW_COUNTS" = yes ]; then grep 'NOTICE:' "$VERIFY_LOG" || true; fi
  echo "THE STORED BACKUP DECRYPTS, RESTORES AND HOLDS THE PLATFORM."
else
  echo "     verify-restore.sql FAILED; what it says (numbers hidden unless the switch says yes):"
  if [ "$SHOW_ROW_COUNTS" = yes ]; then grep 'ERROR:' "$VERIFY_LOG" || true; else grep 'ERROR:' "$VERIFY_LOG" | sed 's/[0-9][0-9]*/N/g' || true; fi
  fail "The stored backup did not restore into a usable platform: the message above names what was missing or empty."
fi

cleanup
[ ! -e "$DRILL_DIR" ] || fail "The drill's files are still there after the clean-up."
echo "drill files removed: yes"
