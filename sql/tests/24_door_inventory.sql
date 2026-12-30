-- 24_door_inventory.sql
--
-- Every door, read from the database's own catalogue and compared with an
-- approved list. Asked for on 2026-10-28 (ChatGPT's review, agreed by the
-- owner; docs/AGREED-2026-10-25.md): the security grid tries every door it
-- knows about, but a NEW table or function added without a lock would not be
-- known to it. These assertions fail on anything not on the list - so adding
-- a door means adding it here, on purpose, in the same change.

\set QUIET on
\pset pager off

\echo
\echo '=========== EVERY DOOR IS ON THE LIST ==========='

select case when count(*) = 0 then 'PASS'
            else 'FAIL no row-level security on: ' || string_agg(c.relname, ', ') end
  as "T1 every table in public has row-level security switched on"
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity;

with actual as (
  select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p')
), approved(name) as (values
  ('activity_log'), ('candidate_recommendations'), ('commodities'), ('deal_history'), ('deals'), ('document_checklist'),
  ('document_requests'), ('email_outbox'), ('email_phrases'), ('email_templates'), ('email_timer_state'), ('kept_messages'), ('closed_files'), ('closed_file_reasons'), ('account_closure_requests'),
  ('invitations'), ('listing_checks'), ('listing_translations'), ('listings'), ('matches'), ('member_translate_usage'),
  ('message_forward_log'), ('message_reads'), ('messages'),
  ('notifications'), ('profiles'), ('reference_counters'), ('saved_searches'),
  ('terms_acceptances'), ('terms_change_emails'), ('terms_versions'), ('translate_daily_budget'), ('ai_opinion_results')
), diff as (
  (select '+' || name d from actual except select '+' || name from approved)
  union all
  (select '-' || name from approved except select '-' || name from actual)
)
select case when count(*) = 0 then 'PASS'
            else 'FAIL tables not as approved (+ new, - missing): ' || string_agg(d, ', ' order by d) end
  as "T2 the tables are exactly the approved list"
from diff;

select case when count(*) = 0 then 'PASS'
            else 'FAIL views or materialised views, which skip row-level security by default: ' || string_agg(c.relname, ', ') end
  as "T3 there are no views in public"
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('v', 'm');

select case when count(*) = 0 then 'PASS'
            else 'FAIL security-definer functions with no fixed search_path: ' || string_agg(p.proname, ', ') end
  as "T4 every security-definer function fixes its search_path"
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef
  and p.proname not like 'test\_%'
  and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg like 'search_path=%');

-- Trigger functions are left out: they cannot be called as an API.
with actual as (
  select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as f
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prorettype <> 'trigger'::regtype and p.proname not like 'test\_%'
     and has_function_privilege('anon', p.oid, 'execute')
), approved(f) as (values
  ('current_profile_id()'), ('get_invitation_by_token(p_token text)'),
  ('is_approved_participant()'), ('is_operator()'),
  ('stop_alert_emails(p_token uuid)')   -- sql/099: the "Stop emails for this alert" link works without signing in; it can only switch that alert's email off
), diff as (
  (select '+' || f d from actual except select '+' || f from approved)
  union all
  (select '-' || f from approved except select '-' || f from actual)
)
select case when count(*) = 0 then 'PASS'
            else 'FAIL functions a stranger may call, not as approved: ' || string_agg(d, ', ' order by d) end
  as "T5 a stranger may call exactly the approved functions"
from diff;

with actual as (
  select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as f
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prorettype <> 'trigger'::regtype and p.proname not like 'test\_%'
     and has_function_privilege('authenticated', p.oid, 'execute')
     and not has_function_privilege('anon', p.oid, 'execute')
), approved(f) as (values
  ('accept_terms(p_version text, p_language text, p_signed_name text, p_capacity text, p_company text, p_address_line1 text, p_address_line2 text, p_city text, p_postal_code text, p_country text)'),
  ('submit_candidate_recommendation(p_candidate_name text, p_candidate_company text, p_candidate_email text, p_how_known text, p_commodities text, p_agreed_contact boolean, p_own_experience text)'),
  ('deal_analytics(p_bucket text, p_periods integer)'), ('get_listing_texts(p_listing_id uuid)'), ('get_public_listings()'),
  ('has_accepted_current_terms()'), ('looks_like_po_box(p text)'), ('mark_invitation_used(p_token text)'),
  ('member_scorecard(p_profile_id uuid)'), ('my_activity_export()'), ('my_listing_checks()'), ('my_pending_edit(p_listing_id uuid)'), ('set_alert_email(p_alert uuid, p_on boolean)'), ('my_enquiries()'), ('my_sent_messages()'), ('my_previous_login()'), ('my_unread_message_count()'), ('next_reference(p_type text)'),
  ('operator_analytics(p_bucket text, p_periods integer)'), ('operator_decide_listing_check(p_listing_id uuid, p_approve boolean)'), ('operator_decide_listing_check(p_listing_id uuid, p_approve boolean, p_text_hash text)'), ('operator_checks_waiting()'), ('operator_decline_candidate_recommendation(p_id uuid)'),
  ('operator_invite_from_recommendation(p_id uuid, p_token text, p_link text, p_lang text, p_privacy_link text)'),
  ('operator_list_candidate_recommendations()'), ('operator_listings_to_check()'), ('operator_messages()'), ('operator_messages_waiting()'), ('purge_orphaned_activity()'),
  ('queue_invitation_email(p_to_email text, p_link text, p_lang text)'),
  ('record_activity(p_action text, p_details jsonb)'), ('renew_listing(p_listing_id uuid)'), ('request_account_closure(p_reason text)'), ('withdraw_account_closure()'), ('may_see_closure_request(p_profile uuid)'),
  ('send_manual_reminder(p_listing_id uuid)'),
  ('appoint_stand_in(p_profile uuid, p_tier text)'), ('authorize_member_delete(p_profile uuid)'), ('authorize_recovery_link(p_email text)'),
  ('caller_operator_rank()'), ('may_read_kept_messages()'), ('may_read_closed_files()'), ('demote_stand_in(p_profile uuid)'), ('soft_remove_member(p_profile uuid, p_reason text)'), ('restore_member(p_profile uuid)'), ('profile_on_hold_op(p_profile uuid)'), ('profile_on_hold_stand_in(p_profile uuid)'), ('message_on_hold_for_stand_in(p_message uuid)'), ('message_hidden_from_caller(p_message uuid)'), ('my_held_message_stubs()'), ('queue_admin_delete_notice(p_profile uuid, p_reason text)')
), diff as (
  (select '+' || f d from actual except select '+' || f from approved)
  union all
  (select '-' || f from approved except select '-' || f from actual)
)
select case when count(*) = 0 then 'PASS'
            else 'FAIL functions only a signed-in caller may call, not as approved: ' || string_agg(d, ', ' order by d) end
  as "T6 a signed-in caller may call exactly the approved functions"
from diff;

select case when count(*) = 0 then 'PASS'
            else 'FAIL ' || string_agg(grantee || ' ' || privilege_type || ' on ' || table_name, ', ') end
  as "T7 no stranger or member holds TRUNCATE, REFERENCES or TRIGGER on any table"
from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon', 'authenticated')
  and privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER');
