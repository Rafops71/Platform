#!/usr/bin/env node
// Apply the MyPlatform SQL scripts to the live Supabase database, in order.
//
// Node equivalent of apply-sql.sh, for environments without `psql` installed.
//
//   node scripts/apply-sql.js                                   # apply everything
//   node scripts/apply-sql.js 002_updates.sql seed_commodities.sql   # or a subset
//
// Reads SUPABASE_DB_URL from .env.
//
// Each file is sent to Postgres as a single multi-statement query (like
// `psql -f`). Unlike psql's default autocommit-per-statement, the Postgres
// simple-query protocol implicitly wraps a multi-statement message in one
// transaction — so a failure partway through a file rolls that whole file
// back rather than leaving it half-applied. Every statement in these files
// is guarded (CREATE OR REPLACE / DROP IF EXISTS / ADD COLUMN IF NOT
// EXISTS), so they are safe to re-run either way.

'use strict';

const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const ROOT = path.join(__dirname, '..');

// The full apply order for a fresh database. Numbered migrations must follow
// schema and policies, and the commodity seed goes last because 007 reorders
// what it inserts. This list is the same one scripts/run-sql-tests.js applies
// before running the suite - if a migration is added to one and not the other,
// the tests stop describing the database anyone actually deploys.
const DEFAULT_ORDER = [
  'schema.sql',
  'rls_policies.sql',
  '002_updates.sql',
  '003_email_notifications.sql',
  '004_email_outbox_retry.sql',
  '005_confirmed_updates.sql',
  '006_checklist_and_price_unit.sql',
  '007_commodities_alphabetical.sql',
  '008_email_language.sql',
  '009_message_threading.sql',
  '010_terms_acceptance.sql',
  '011_profile_self_service.sql',
  '012_saved_searches.sql',
  '013_activity_export.sql',
  '014_listing_renewal.sql',
  '015_operator_analytics.sql',
  '016_rate_limits.sql',
  '017_lock_down_function_access.sql',
  '018_profile_deletion.sql',
  '019_rate_limit_race.sql',
  '020_foreign_key_indexes.sql',
  '021_activity_log_orphan_purge.sql',
  '022_reference_number_overflow.sql',
  '023_purge_orphaned_feeds.sql',
  '024_require_invitation.sql',
  '025_browse_requires_approval.sql',
  '026_active_account_required.sql',
  '027_purge_test_mail.sql',
  '028_reference_numbers_from_the_server.sql',
  '029_browse_from_the_server.sql',
  '030_activity_log_write_only_through_a_function.sql',
  '031_signing_and_acceptance.sql',
  '032_terms_3_0.sql',
  '033_listing_statements.sql',
  '034_signature_required_to_act.sql',
  '035_deal_files.sql',
  '036_terms_3_1.sql',
  '037_member_scorecard.sql',
  '038_deal_analytics.sql',
  '039_terms_3_2.sql',
  '040_terms_3_3.sql',
  '041_email_unit_as_typed.sql',
  '042_terms_3_4.sql',
  '043_principal_kind.sql',
  '044_welcome_seen.sql',
  '045_terms_3_5.sql',
  '046_forward_edit_activity.sql',
  '047_operator_mail_on_member_message.sql',
  '048_terms_receipt_email.sql',
  '049_terms_3_6.sql',
  '051_message_rewrite_activity.sql',
  '052_message_denied_status.sql',
  '053_test_prefix_cleanup_both.sql',
  '054_candidate_recommendations.sql',
  '055_recommendation_retention.sql',
  '056_terms_change_email.sql',
  '057_terms_gate_signed_once.sql',
  '058_terms_3_7.sql',
  '059_email_templates_myplatform.sql',
  '060_listing_error_myplatform.sql',
  '061_schedule_candidate_purge.sql',
  '062_rename_hms_commodity.sql',
  '063_documents_questions.sql',
  '064_dated_statements.sql',
  '065_terms_3_8.sql',
  '066_readiness_ticks.sql',
  '067_receipt_test_marker.sql',
  '068_message_on_hold.sql',
  '069_translate.sql',
  '070_translate_counters.sql',
  '071_drop_activity_log_insert_policy.sql',
  '072_profile_company_job_notice.sql',
  '073_forward_translation.sql',
  '074_activity_log_tidy.sql',
  '075_documents_wording.sql',
  '076_listing_display.sql',
  '077_reference_price.sql',
  '078_message_reads.sql',
  '079_saved_search_match_notification.sql',
  '080_previous_login.sql',
  '081_saved_search_side_incoterm.sql',
  '082_notify_operators_lock.sql',
  '083_fk_indexes_deals.sql',
  '084_rls_initplan.sql',
  '085_remove_under_review.sql',
  '086_listing_contact_details_check.sql',
  '087_my_enquiries.sql',
  '088_member_mailbox_neutral.sql',
  '089_phone_pattern_skips_dates.sql',
  '090_ai_listing_check.sql',
  '091_member_mail_on_operator_message.sql',
  '092_documents_in_window.sql',
  '093_stand_in_operators.sql',
  '094_hold_traces.sql',
  '095_held_message_stubs.sql',
  '096_held_notice.sql',
  '097_member_notices.sql',
  '098_split_commodities.sql',
  '099_alerts.sql',
  '100_prompt_emails.sql',
  '101_message_lock.sql',
  '102_no_test_mail.sql',
  '103_kept_messages.sql',
  '104_commission_signed.sql',
  '105_listing_grade.sql',
  '106_terms_3_9.sql',
  '107_database_tidy.sql',
  '108_closing_gaps.sql',
  '109_listing_waiting.sql',
  '110_whole_edit_waits.sql',
  '111_honest_reminders.sql',
  '112_ai_opinion.sql',
  '113_email_config_waits.sql',
  '114_suspended_listings_hidden.sql',
  '115_terms_4_0.sql',
  '116_ignore_reason.sql',
  '117_blocked_members_shut_out.sql',
  '118_closed_file.sql',
  '119_operator_messages.sql',
  '120_no_writer_code.sql',
  '121_close_my_account.sql',
  '122_split_goods.sql',
  '123_match_notice_lock.sql',
  '124_leave_at_once.sql',
  '125_amounts_are_not_phones.sql',
  '126_terms_4_1.sql',
  'seed_commodities.sql',
];

function loadEnv() {
  // An already-set SUPABASE_DB_URL wins and needs no file. On a CI runner the
  // credential arrives as a repository secret in the environment and there is
  // no .env to read - demanding one there failed a migration run that had
  // everything it needed. A local .env still fills the gap when it exists.
  if (process.env.SUPABASE_DB_URL) {
    process.env.MYPLATFORM_DB_SOURCE = 'the environment';
    return;
  }

  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) {
    console.error(
      'ERROR: no SUPABASE_DB_URL in the environment and no .env file.\n' +
      'Locally:  cp .env.example .env  and fill it in.'
    );
    process.exit(1);
  }
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) process.env[key] = value;
  }
  if (!process.env.SUPABASE_DB_URL) {
    console.error('ERROR: SUPABASE_DB_URL is empty in .env.');
    console.error('Get it from the Supabase Dashboard -> Connect -> connection string.');
    process.exit(1);
  }
}

async function main() {
  loadEnv();

  // --only-new: apply only the files a ledger in the target database has not
  // seen, and record each one. Used for the STAGING project, which is kept in
  // step with every commit (.github/workflows/security-grid.yml). Re-running
  // the whole list is not actually safe, whatever the header above says: on
  // 2026-10-27 rls_policies.sql failed on a database that already had 029's
  // get_public_listings() ("cannot change return type of existing function").
  // The ledger lives in its own schema, out of PostgREST's reach.
  const onlyNew = process.argv.includes('--only-new');
  const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const targets = files.length ? files : DEFAULT_ORDER;

  const dbUrl = process.env.SUPABASE_DB_URL;
  const at = dbUrl.indexOf('@');
  const scheme = dbUrl.slice(0, dbUrl.indexOf(':'));
  // Which database, AND where the address came from. The second half matters
  // now that an existing SUPABASE_DB_URL wins over .env: a stale value left in
  // a shell would silently take precedence over the file somebody had just
  // edited, and migrations would run against the wrong project with nothing on
  // screen to say so. Raised by the independent reviewer on PR #14, and the
  // one point of five worth acting on.
  console.log(`Target: ${scheme}://...@${dbUrl.slice(at + 1)}`);
  console.log(`Address taken from: ${process.env.MYPLATFORM_DB_SOURCE || 'the .env file'}`);
  console.log('');

  const client = new Client({
    connectionString: dbUrl,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 10000,
  });
  await client.connect();

  try {
    let seen = new Set();
    if (onlyNew) {
      await client.query(`create schema if not exists ops;
        create table if not exists ops.applied_sql (file text primary key, applied_at timestamptz not null default now());
        revoke all on schema ops from public, anon, authenticated;`);
      seen = new Set((await client.query('select file from ops.applied_sql')).rows.map((r) => r.file));
      if (!seen.size) {
        console.error('ERROR: --only-new found an empty ledger. Record what this database already holds first.');
        process.exit(1);
      }
    }
    for (const f of targets) {
      if (onlyNew && seen.has(f)) continue;
      const filePath = path.join(ROOT, 'sql', f);
      if (!fs.existsSync(filePath)) {
        console.error(`ERROR: sql/${f} not found`);
        process.exit(1);
      }
      console.log(`=== applying ${f} ===`);
      const sql = fs.readFileSync(filePath, 'utf8');
      try {
        await client.query(sql);
        if (onlyNew) await client.query('insert into ops.applied_sql (file) values ($1) on conflict do nothing', [f]);
        console.log('    OK');
      } catch (err) {
        console.error(`    FAILED on ${f} — stopping.`);
        console.error(`    ${err.message}`);
        process.exit(1);
      }
      console.log('');
    }
    console.log('All scripts applied.');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('\nERROR:', err.message);
  process.exit(1);
});
