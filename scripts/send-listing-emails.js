#!/usr/bin/env node
// Sends queued new-listing emails (sql/003_email_notifications.sql writes to
// public.email_outbox). The database itself sends them every minute (sql/100);
// this script is the backup and the hand tool.
//
// Provider: Resend (https://resend.com) — chosen for a generous free tier
// and a trivial REST API, but nothing here is Resend-specific beyond the
// request in sendOne(); swap providers by editing just that function.
//
// Requires in .env (see .env.example):
//   SUPABASE_DB_URL      — already used by apply-sql.js / verify-live.js
//   RESEND_API_KEY        — from https://resend.com/api-keys (Rafael must
//                            create the account; Claude cannot sign up for
//                            third-party services on anyone's behalf)
//   LISTING_EMAIL_FROM     — verified sender, e.g. "MyPlatform
//                            <notifications@yourdomain.com>". Until a domain
//                            is verified with Resend, use their sandbox
//                            sender "onboarding@resend.dev" — but Resend only
//                            delivers that one to the email address the
//                            Resend account itself is registered with, so
//                            it's only useful for testing against your own
//                            inbox, not real members.
//
// Usage:
//   node scripts/send-listing-emails.js               # send all pending, live
//   node scripts/send-listing-emails.js --dry-run     # print what would send, sends nothing
//   node scripts/send-listing-emails.js --retry-failed # un-fail given-up rows, then send
//
// Safe to run repeatedly / on a schedule: each row is only sent once (sent_at
// is set right after a successful send, before moving to the next row), and a
// row that cannot be sent is eventually retired rather than retried forever —
// see the failure handling below and sql/004_email_outbox_retry.sql.

'use strict';

const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const ROOT = path.join(__dirname, '..');
const DRY_RUN = process.argv.includes('--dry-run');
const RETRY_FAILED = process.argv.includes('--retry-failed');

// How many times a *transient* failure is retried before the row is retired.
// Permanent rejections ignore this and fail on the first attempt.
const MAX_ATTEMPTS = 5;

// How long a row must have waited before this script takes it. send-emails.yml sets it; 0 by hand.
const BACKUP_AFTER_MINUTES = Number(process.env.BACKUP_AFTER_MINUTES || 0);

// Overridable only so scripts/email-sender-test.js can point the sender at a
// fake provider that fails on purpose. Production never sets it.
const RESEND_URL = process.env.RESEND_API_URL || 'https://api.resend.com/emails';

function loadEnv() {
  // .env is a local-development convenience, not a requirement. CI has no
  // .env at all — it is git-ignored — and passes the same values as real
  // environment variables instead. Treating a missing file as fatal made this
  // script exit 1 on every GitHub Actions run before it ever looked at them.
  const envPath = path.join(ROOT, '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const value = trimmed.slice(eq + 1).trim();
      // Real environment variables win, so CI secrets are never shadowed.
      if (!(key in process.env)) process.env[key] = value;
    }
  }

  // Named generically: locally these come from .env, in CI from repo secrets.
  const where = fs.existsSync(envPath) ? '.env' : 'the environment (CI: repo secrets)';

  if (!process.env.SUPABASE_DB_URL) {
    console.error(`ERROR: SUPABASE_DB_URL not set in ${where}`);
    process.exit(1);
  }
  if (!DRY_RUN && !process.env.RESEND_API_KEY) {
    console.error(`ERROR: RESEND_API_KEY not set in ${where} — see the header of this file.`);
    console.error('(Use --dry-run to preview queued emails without sending or needing a key.)');
    process.exit(1);
  }
  if (!DRY_RUN && !process.env.LISTING_EMAIL_FROM) {
    console.error(`ERROR: LISTING_EMAIL_FROM not set in ${where} — see the header of this file.`);
    process.exit(1);
  }
}

// A 4xx means the provider understood the request and refused it — a bad
// address, an unverified sender, a malformed payload. Re-sending an identical
// request cannot change that answer, so these are terminal on the first try.
// 408 (timeout) and 429 (rate limited) are the two 4xx codes that *are* worth
// retrying. Everything else — 5xx, network errors — is treated as transient.
// 401, 403 and 429 never get here: sendOne() answers them first.
function isPermanent(status) {
  if (status === 408 || status === 429) return false;
  return status >= 400 && status < 500;
}

// Records the outcome of one attempt. `permanent` retires the row immediately;
// otherwise it is retired once it has used up MAX_ATTEMPTS.
async function recordFailure(client, row, message, permanent) {
  const attempts = row.attempts + 1;
  const giveUp = permanent || attempts >= MAX_ATTEMPTS;

  await client.query(
    `update public.email_outbox
        set attempts  = $2,
            error     = $3,
            failed_at = case when $4 then now() else null end
      where id = $1`,
    [row.id, attempts, message.slice(0, 2000), giveUp]
  );

  return giveUp
    ? `gave up (${permanent ? 'permanent rejection' : `${attempts} attempts`})`
    : `will retry (attempt ${attempts}/${MAX_ATTEMPTS})`;
}

async function sendOne(client, row) {
  let res;
  try {
    res = await fetch(RESEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        // One key per outbox row. If Resend accepted a send but the answer
        // was lost (timeout, crash before sent_at was written), the retry
        // carries the same key and Resend does not send it again - it keeps
        // keys for 24 hours (resend.com/docs, "Idempotency Keys", checked
        // 2026-10-28). docs/AGREED-2026-10-25.md, review Block 3.
        'Idempotency-Key': `email-outbox/${row.id}`,
      },
      body: JSON.stringify({
        from: process.env.LISTING_EMAIL_FROM,
        to: row.to_email,
        subject: row.subject,
        text: row.body_text,
        ...(row.body_html ? { html: row.body_html } : {}),   // sql/099: the alert email has a button
        // Reply-To only where the row has one (resend.com/docs, Send Email: `reply_to`, a string for one address)
        ...(row.reply_to ? { reply_to: row.reply_to } : {}),
      }),
    });
  } catch (err) {
    // Never reached the provider (DNS, TLS, timeout) — always transient.
    const note = await recordFailure(client, row, `NETWORK: ${err.message}`, false);
    return { ok: false, note };
  }

  if (res.ok) {
    await client.query(
      'update public.email_outbox set sent_at = now(), attempts = attempts + 1, error = null where id = $1',
      [row.id]
    );
    return { ok: true };
  }

  const detail = await res.text().catch(() => res.statusText);
  // 429 says nothing about THIS email: too many a second, or the day's or month's allowance is used up (resend.com/docs, Errors,
  // read 2026-12-27: the daily one resets at midnight UTC). The row keeps its tries and goes out on a later run, so none is lost.
  if (res.status === 429) return { ok: false, limited: /rate_limit/.test(detail) ? 'second' : 'quota', note: `HTTP 429: ${detail.slice(0, 200)}` };
  // 401 and 403 say the key is refused or suspended, or the sender's domain is not confirmed (resend.com/docs, Errors, read 2026-12-28). That is
  // about the account, never about this email: the run stops, the email keeps its tries, and the run ends RED so that somebody looks.
  if (res.status === 401 || res.status === 403) return { ok: false, limited: 'refused', note: `HTTP ${res.status}: ${detail.slice(0, 200)}` };
  // The two 409s, read as the database timer reads them (sql/100): the provider already took an email under this row's key, or is taking it now.
  if (res.status === 409 && detail.includes('invalid_idempotent_request')) {
    await client.query('update public.email_outbox set sent_at = now(), attempts = attempts + 1, error = null where id = $1', [row.id]);
    return { ok: true };
  }
  if (res.status === 409 && detail.includes('concurrent_idempotent_requests')) return { ok: false, later: true, note: 'being sent already; a later run looks again' };
  const note = await recordFailure(
    client,
    row,
    `HTTP ${res.status}: ${detail}`,
    isPermanent(res.status)
  );
  return { ok: false, note };
}

async function main() {
  loadEnv();

  const client = new Client({
    connectionString: process.env.SUPABASE_DB_URL,
    // sslmode=disable only for the throwaway local database of the test.
    ssl: /sslmode=disable/.test(process.env.SUPABASE_DB_URL) ? false : { rejectUnauthorized: false },
    connectionTimeoutMillis: 10000,
  });
  await client.connect();

  try {
    if (RETRY_FAILED) {
      const { rowCount } = await client.query(
        'update public.email_outbox set failed_at = null, attempts = 0 where sent_at is null and failed_at is not null'
      );
      console.log(`Re-queued ${rowCount} previously failed row(s).\n`);
    }

    const { rows } = await client.query(
      `select id, to_email, subject, body_text, body_html, reply_to, attempts
       from public.email_outbox
       where sent_at is null and failed_at is null
         -- The database sends every minute (sql/100). This script is the backup: it takes only what has waited BACKUP_AFTER_MINUTES, and
         -- never a row the database has in hand (a repeat under one key within 24 hours could be refused).
         and created_at <= now() - make_interval(mins => $1) and request_id is null and (claimed_at is null or claimed_at < now() - interval '24 hours')
         -- nothing goes to a member on hold (sql/094), even a row queued before the hold
         -- except the one notice the stand-in's delete writes for the member (allow_to_held, sql/096)
         and (email_outbox.allow_to_held or not exists (select 1 from public.profiles p where p.status = 'removed' and lower(p.email) = lower(email_outbox.to_email)))
         -- nothing a test account caused: not to one, not about a listing one posted (sql/102)
         and not public.is_test_address(email_outbox.to_email)
         and not exists (select 1 from public.listings l join public.profiles t on t.id = l.user_id where l.id = email_outbox.related_listing_id and public.is_test_address(t.email))
       -- What is addressed to one person (registration, invitation, a message waiting) goes before the emails about listings,
       -- so those cannot use up the day's allowance first.
       order by (related_listing_id is not null), created_at asc`,
      [BACKUP_AFTER_MINUTES]
    );

    // Surface retired rows so a silent permanent failure is still visible.
    const { rows: [{ n: retired }] } = await client.query(
      'select count(*)::int n from public.email_outbox where failed_at is not null'
    );

    if (rows.length === 0) {
      console.log('Nothing queued.');
      if (retired > 0) {
        console.log(`(${retired} row(s) previously given up on — re-queue with --retry-failed.)`);
      }
      return;
    }

    console.log(`${rows.length} queued email(s)${DRY_RUN ? ' (dry run — not sending)' : ''}:\n`);

    let sent = 0, failed = 0, elsewhere = 0;
    for (const row of rows) {
      console.log(`-> ${row.to_email} — ${row.subject}`);
      if (DRY_RUN) continue;
      // Taken in one step, so neither the database nor a second sender picks up the same row; given back below if it did not go out.
      const taken = await client.query(
        "update public.email_outbox set claimed_at = now() where id = $1 and sent_at is null and failed_at is null and request_id is null and (claimed_at is null or claimed_at < now() - interval '24 hours')",
        [row.id]);
      if (taken.rowCount === 0) { console.log('   already in hand elsewhere'); elsewhere++; continue; }
      let result = await sendOne(client, row);
      for (let i = 0; i < 5 && result.limited === 'second'; i += 1) {
        await new Promise((r) => setTimeout(r, 1000));
        result = await sendOne(client, row);
      }
      if (!result.ok) await client.query('update public.email_outbox set claimed_at = null where id = $1', [row.id]);
      if (result.limited) {
        console.log(`   STOPPED - ${result.note}\n   ${rows.length - sent - failed - elsewhere} email(s) stay in the queue for a later run.`);
        if (result.limited === 'refused') {
          console.error('::error::The email provider refuses the key or the sender. Nothing is lost: every email waits. Put the key right in the repository secrets and with email-timer-key.yml.');
          process.exitCode = 1;
        }
        break;
      }
      if (result.ok) { sent++; } else if (result.later) { elsewhere++; console.log(`   ${result.note}`); } else { failed++; console.log(`   FAILED — ${result.note}`); }
    }

    if (!DRY_RUN) {
      console.log(`\nSent: ${sent}  Failed: ${failed}`);
      if (retired > 0) console.log(`Previously given up on: ${retired} (re-queue with --retry-failed)`);
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('\nERROR:', err.message);
  process.exit(1);
});
