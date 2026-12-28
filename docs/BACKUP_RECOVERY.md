# Backup & Recovery

What exists in more than one place, what exists in only one, and what to do
when something is lost.

The short version: **the code is on GitHub, the data is in our own encrypted nightly backup in a private repository, and two
things exist nowhere else: `.env` on the laptop and the backup passphrase, which only the owner holds. Without the passphrase the
backups cannot be read by anybody.**

---

## 1. What is backed up

The live database is Supabase project `coarclhafggkakmpggfh`, on the free plan, which has **no backups of its own** (docs/BACKUPS.md,
read 21 Oct 2026). Our own run every night (`.github/workflows/database-backup.yml`): the public tables and the sign-in accounts,
encrypted, restored once in the same run as proof, kept 30 days in the private repository `Rafops71/platform-backups`.

What is **not** in it: your `.env`, your GitHub repo, or anything
on this laptop.

## 2. What is stored in GitHub

Remote: `https://github.com/Rafops71/Platform.git`, branch `main`.

Everything that defines the platform is committed:

- **Schema and migrations** — `sql/schema.sql`, `sql/rls_policies.sql`, and
  the numbered files (the order is in `scripts/apply-sql.js`), plus `sql/seed_commodities.sql`.
- **The whole front end** — `*.html`, `css/`, `js/`.
- **Scripts** — `scripts/` (apply-sql, verify-live, q, send-listing-emails,
  bootstrap-operator).
- **Tests** — `tests/e2e/` and `sql/tests/`.
- **Automation** — `.github/workflows/` (heartbeat, reminders, send-emails).
- **Docs** — `README.md`, `HANDOFF.md`, and this `docs/` directory.

GitHub Actions secrets are configured separately from the repo and are **not**
in a backup you control. They are: `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, `RESEND_API_KEY`,
`LISTING_EMAIL_FROM`. If the repo is ever recreated, these must be re-entered by
hand — you cannot read them back out of GitHub afterwards.

## 3. What local files matter

Only one file is irreplaceable, and it is deliberately not in git:

- **`.env` — the one to worry about.** It holds `SUPABASE_SERVICE_ROLE_KEY` and
  `SUPABASE_DB_URL`, each of which bypasses Row Level Security completely and
  grants full read/write to every table, including the real identities behind
  anonymous listings. It is git-ignored on purpose. **It exists on this laptop
  and nowhere else.**
  - Keep a copy in a password manager, not in cloud storage, not in a chat, not
    in a screenshot.
  - Every value in it can be regenerated from the Supabase dashboard if lost,
    so losing it is an inconvenience, not a disaster. Leaking it is the
    disaster. If it leaks, rotate both secrets immediately (Dashboard →
    Project Settings → API → rotate service key; and change the database
    password) and update the GitHub Actions secrets to match.
  - `.env.example` **is** committed and documents every key with instructions.
    Recovering `.env` means copying that file and refilling the two secrets.

- **`test-results/`** — Playwright output. Git-ignored, and should stay that
  way: traces and screenshots from a failed run can contain session tokens and
  test-account contents. **Disposable.** Never back it up; delete it freely.

- **`node_modules/`** — disposable, `npm install` rebuilds it.

Nothing else on the laptop is unique. The working tree is a clone.

## 4. How to restore the database

There are two different situations and they have different answers. Decide
which one you are in first.

### 4a. The data is intact, the schema is wrong

Something was dropped, a migration went badly, an object is missing. You do not
need a backup — the repo is the source of truth for structure.

```bash
node scripts/verify-live.js            # what is actually there now
node scripts/apply-sql.js 112_ai_opinion.sql   # only the file whose object is missing
node scripts/verify-live.js            # confirm
```

**Never run `apply-sql.js` without a file name on a database that already holds the platform.** The whole list is for an empty
project. On a filled one it stops at `rls_policies.sql` ("cannot change return type of existing function", seen 27 Oct 2026), and an
old file run again would put an old version of a function back. Apply the newest file that defines the object. A file that fails
rolls itself back.

### 4b. The data is gone

Rows deleted, project damaged or closed. The repository rebuilds the structure; the **data comes from our own nightly
backup** (docs/BACKUPS.md). The way is always a **new, empty Supabase project**: never write over the old one, look at
the new one first, then switch to it. Rehearsed from end to end with made-up data by `npm run test:restore-new-project`
(28 Dec 2026). **Not yet rehearsed with a real backup in a real new project**: the free plan has no room for a third one.

What the backup holds: every public table, and the sign-in accounts with their passwords. What it does **not** hold: the
privileges, the timers, the email key, the sign-in settings, the functions and their secrets. Steps 2 and 5 to 9 put those back.

1. **New project** in Supabase, same region as the old one (`eu-west-3`). Switch on the extensions `pg_cron` and `pg_net`.
2. **Structure:** `SUPABASE_DB_URL="<the new project's connection string>" node scripts/apply-sql.js`. On an empty project the
   whole list runs in order. (On a database that already holds the platform it does **not**: see 4a.)
3. **Backup file:** the newest `db-YYYY-MM-DD.dump.enc` from **before** the damage, from the private repository
   `Rafops71/platform-backups`. At most one day of work is lost.
4. **Data:** `BACKUP_PASSPHRASE='...' ./scripts/restore-to-new-project.sh <file> "<the same connection string>"`. It refuses the live
   project and any database with members in it, loads everything or nothing, and checks the data, the protection, the
   privileges and the timers.
5. **Look at the waiting emails before any can leave** (section 6, item 5). None leaves until step 8.
6. **Functions:** deploy `translate-listing`, `operator-translate`, `check-listing` and `operator-recovery-link` (and
   `delete-member`, `restore-member` if they were live) from `supabase/functions/`, each with the login check on. Their secrets:
   `CF_ACCOUNT_ID`, `CF_AI_TOKEN`, `SITE_RESET_URL`.
7. **Sign-in settings:** Site URL `https://app.myplatform.trade/`; allowed redirect `https://app.myplatform.trade/reset.html`; no
   confirmation email (registration is by invitation). If the old project still answers, copy the rest from
   `GET https://api.supabase.com/v1/projects/<old ref>/config/auth`.
8. **Keys on GitHub** (repository secrets): `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`. Then run
   *email-timer-key.yml* with `put`: it puts the email key in the new database, and the emails start.
9. **The site:** the new project's address and public key in `js/supabase-config.js`, and the old project's reference wherever
   `git grep coarclhafggkakmpggfh` finds it; then the normal route (pull request, green checks, publish).
10. Work through section 6. Everybody signs in again, with the password they had.

Supabase's own backups exist only on its paid plans (read 21 Oct 2026, docs/BACKUPS.md). If the platform is on one by then,
their restore is the quicker way for a damaged project.

## 5. How to restore the repo if the laptop fails

The repo is on GitHub, so this is short:

```bash
git clone https://github.com/Rafops71/Platform.git
cd Platform
npm install
npx playwright install chromium
cp .env.example .env
#   then fill in SUPABASE_SERVICE_ROLE_KEY and SUPABASE_DB_URL from the
#   Supabase dashboard, and RESEND_API_KEY from resend.com/api-keys
node scripts/verify-live.js
```

That is the entire local setup. The only step that needs anything not in the
clone is `.env`, and `.env.example` tells you where each value comes from.

**Check before you trust the clone:** `git log --oneline -5` on the new machine
should show the same tip commit as the old one. Anything committed but never
pushed died with the laptop. This project commits straight to `main` and pushes
on request, so an unpushed commit is a real possibility — `git status` and
`git log origin/main..HEAD` on the old machine, while it still works, is the
cheapest insurance there is.

## 6. What to check after recovery

Work down this list. It is ordered so that a failure early explains the
failures after it.

1. **Structure** — `node scripts/verify-live.js`. Every table present with
   `RLS on`, every security function `present | definer`, all ten triggers
   present, and both bug-fix checks reading `FIXED`. RLS showing as off on any
   table is an emergency: it means anonymity is not being enforced.
2. **Migration level** — the newest file in `sql/` carries a line `-- applied-probe: select ...`; that query must answer `true`
   (`node scripts/q.js "<the query>"`).
3. **Policy counts** — `verify-live.js` prints policies per table. A table that
   lost its policies answers nobody: members see empty screens.
4. **Accounts** — at least one approved operator must exist, or nobody can
   administer anything:
   ```bash
   node scripts/q.js "select count(*) from public.profiles where role='operator' and status='approved'"
   ```
   If it returns 0, run `scripts/bootstrap-operator.sh`.
5. **The email outbox** — check nothing is queued that would re-send on the
   next workflow run:
   ```bash
   node scripts/q.js "select count(*) from public.email_outbox where sent_at is null and failed_at is null"
   ```
   A restore can resurrect already-sent rows as unsent. Inspect before letting
   `send-listing-emails` run.
6. **Both suites** — `node scripts/run-sql-tests.js` (local, safe) and
   `npx playwright test` (writes prefixed fixtures to the **live** database and
   deletes them again). Green means the schema, the policies and the UI agree.
7. **Live data is clean afterwards** — the E2E suite tears itself down, so
   confirm nothing was left behind:
   ```bash
   node scripts/q.js "select count(*) from public.profiles where email like 'jericho-e2e-%'"
   ```
8. **Sign in as a real operator** in a browser and open every tab. The suites
   check behaviour; this catches a broken deploy, a stale cached asset, or a
   dashboard that loads but shows `—` in every tile because a count query is
   failing silently.

---

## Known gaps in this plan

Recorded honestly rather than left to be discovered during an incident.

- **No restore with real data into a real new project yet.** Rehearsed only with made-up data on a local server (section 4b).
  The nightly job and the drill prove that the real file can be read and holds the platform.
- **`.env` has no off-machine copy** unless you have made one. See section 3.
- **GitHub Actions secrets are write-only.** They cannot be exported. If the
  repo is recreated, they are re-entered from the Supabase and Resend
  dashboards by hand.
- **No backup of the Resend configuration** — but it holds nothing that cannot
  be recreated: an API key and a sender address.
