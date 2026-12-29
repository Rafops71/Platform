#!/usr/bin/env bash
#
# THE REAL RESTORE: the platform is lost, and a backup must become a working platform again in a NEW, EMPTY Supabase project.
# docs/BACKUP_RECOVERY.md section 4b is the whole list of steps; this script is step 4 of it.
#
# WHY A SECOND SCRIPT. scripts/restore-backup.sh proves that a backup file can be read: it restores into a plain, empty PostgreSQL. It cannot
# rebuild the platform, for two reasons found on 28 Dec 2026: a Supabase project is never empty (it comes with its own sign-in tables, so that
# script refuses it), and the backup is taken without privileges, timers and keys, so the copy would not let any member read anything.
# So the STRUCTURE comes from this repository (scripts/apply-sql.js: tables, rules, privileges, timers) and only the DATA comes from the backup:
# every public table, and from the sign-in side the accounts, their identities and their second factors. Open sessions are not brought back:
# everybody signs in again, with the password they had.
#
#   1. node scripts/apply-sql.js                       against the new project (SUPABASE_DB_URL = its connection string)
#   2. BACKUP_PASSPHRASE='...' ./scripts/restore-to-new-project.sh <db-YYYY-MM-DD.dump.enc> "<the same connection string>"
#
# IT CANNOT HARM A LIVE PLATFORM: it refuses the live project by name, and any database that already holds one member or one sign-in account.
# All or nothing: everything is loaded in one transaction, so a failure leaves the new project as it was. The way back is to delete the new project.
# IT PRINTS FIXED WORDS ONLY: never a row, a count, the passphrase or psql's own messages (those can quote a row).
# Needs pg_restore and psql 17 or newer (PG_BIN), and openssl. Proof: scripts/test-restore-new-project.js (npm run test:restore-new-project).

set -euo pipefail
umask 077

ENC="${1:-}"; TARGET="${2:-}"
PG_BIN="${PG_BIN:-/usr/lib/postgresql/17/bin}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LIVE_REF=coarclhafggkakmpggfh
fail() { echo "STOPPED: $*" >&2; exit 1; }

[ -n "$ENC" ] && [ -n "$TARGET" ] || { echo "usage: BACKUP_PASSPHRASE='...' $0 <backup.dump.enc> <new-project-postgres-url>" >&2; exit 64; }
[ -f "$ENC" ] || fail "no such file: $ENC"
[ -n "${BACKUP_PASSPHRASE:-}" ] || fail "BACKUP_PASSPHRASE is not set in the environment."
for tool in pg_restore psql; do [ -x "$PG_BIN/$tool" ] || fail "missing $PG_BIN/$tool (set PG_BIN to a PostgreSQL 17+ bin directory)."; done
case "$TARGET" in *"$LIVE_REF"*) fail "this is the address of the LIVE platform. This script only fills a new project." ;; esac

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
ask() { "$PG_BIN/psql" "$TARGET" -X -q -tA -v ON_ERROR_STOP=1 -c "$1" 2>/dev/null || echo unreadable; }

echo "1/5  Checking the new project."
[ "$(ask "select to_regclass('public.profiles') is not null and to_regclass('public.terms_versions') is not null")" = t ] \
  || fail "the platform's tables are not there (or the address is wrong). Run  node scripts/apply-sql.js  against it first."
[ "$(ask "select not exists (select 1 from public.profiles) and not exists (select 1 from auth.users)")" = t ] \
  || fail "this database already holds members or sign-in accounts. Nothing was changed."
echo "     It holds the structure and no members."

echo "2/5  Decrypting."
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE -in "$ENC" -out "$WORK/backup.dump" 2>/dev/null \
  || fail "decryption failed: the wrong passphrase, or a damaged file."
# About one wrong passphrase in 256 gets past openssl by chance and gives noise: this line stops that one.
head -c 5 "$WORK/backup.dump" | grep -q PGDMP || fail "decryption failed: the wrong passphrase, or this file is not one of the backups."

echo "3/5  Taking the data out of the backup."
"$PG_BIN/pg_restore" --list "$WORK/backup.dump" > "$WORK/list" 2>/dev/null || fail "the backup's own list cannot be read: the file is damaged."
# Every public table and counter, and the three sign-in tables that make an account.
grep -E '^[0-9]+; [0-9]+ [0-9]+ (TABLE DATA|SEQUENCE SET) public |^[0-9]+; [0-9]+ [0-9]+ TABLE DATA auth (users|identities|mfa_factors) ' "$WORK/list" > "$WORK/wanted" || true
grep -q ' TABLE DATA public profiles ' "$WORK/wanted" && grep -q ' TABLE DATA auth users ' "$WORK/wanted" || fail "the backup holds no members or no sign-in accounts."
"$PG_BIN/pg_restore" --data-only --no-owner --no-privileges --use-list="$WORK/wanted" --file="$WORK/data.sql" "$WORK/backup.dump" 2>/dev/null \
  || fail "the data cannot be read from the backup: the file is damaged."

echo "4/5  Loading it, all or nothing."
{
  # Triggers and foreign keys wait: the rows were consistent when they were saved, and a trigger would write a second welcome for every member.
  echo "set session_replication_role = replica;"
  # What apply-sql.js put in these tables (commodities, texts, Terms) makes room for what the backup holds.
  sed -nE 's/^[0-9]+; [0-9]+ [0-9]+ TABLE DATA public ([a-z_0-9]+) .*/delete from public.\1;/p' "$WORK/wanted"
} > "$WORK/before.sql"
"$PG_BIN/psql" "$TARGET" -X -q --single-transaction -v ON_ERROR_STOP=1 -f "$WORK/before.sql" -f "$WORK/data.sql" >/dev/null 2>"$WORK/errors" \
  || fail "loading failed and nothing was kept. Most likely the repository is older or newer than the backup: check out the commit of the backup's day, start again with a new project. ($(grep -oE 'relation "[a-z_.0-9]+" does not exist|column "[a-z_0-9]+" of relation "[a-z_0-9]+" does not exist|permission denied[a-z ]*' "$WORK/errors" | head -1 || true))"

echo "5/5  Checking the platform."
for f in verify-restore.sql verify-new-project.sql; do
  "$PG_BIN/psql" "$TARGET" -X -q -v ON_ERROR_STOP=1 -f "$HERE/$f" >"$WORK/check" 2>&1 \
    || { grep -E 'ERROR:' "$WORK/check" | sed 's/[0-9][0-9]*/N/g' >&2 || true; fail "the data is in, but the check above did not pass."; }
  grep -oE '(NOTICE|WARNING): .*' "$WORK/check" | sed 's/^/     /' || true
done
echo ""
echo "THE DATA IS BACK. Members cannot use it yet: go on with step 5 in docs/BACKUP_RECOVERY.md, section 4b."
