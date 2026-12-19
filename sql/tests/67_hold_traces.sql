-- 67_hold_traces.sql
--
-- Proves sql/094_hold_traces.sql (owner, 19 Dec 2026, answer A; docs/AGREED-2026-12-19-stand-in-operators.md), Item166:
--   * a member on hold leaves no trace for a stand-in (senior or junior): the member scorecard, the listing-check queue,
--     the candidate recommendations and the messages skip that member; the admin still sees all of it, both ways;
--   * a stand-in cannot decide that member's listing check and cannot invite from that member's recommendation;
--   * profile_on_hold_op() answers only the admin; profile_on_hold_stand_in() answers only a stand-in;
--   * no e-mail row and no notification is ever stored for a member on hold, the admin's writes included;
--     after the admin restores the member, the same writes are stored again.
-- Accounts: g-admin (admin), g-s1 (senior, appointed by the admin), g-j (junior, appointed by g-s1 as in test 66),
-- g-m (the member put on hold by g-s1 with soft_remove_member), g-m2 (a plain approved member, the control).
-- Every assertion compares snapshots taken at the right moment (before the hold, on hold, after the restore), as test 66 does.

\set QUIET on
\pset pager off

\echo
\echo '=========== HOLD TRACES: A STAND-IN SEES NOTHING OF A MEMBER ON HOLD ==========='

-- tests 52, 60, 62 and 64 re-apply older migrations (090, 088) over the later ones; put the newest one back, as test 40 does.
\i sql/094_hold_traces.sql

create temp table t67 (k text primary key, uid uuid, pid uuid);
create temp table snap67 (k text primary key, v text);
create function pg_temp.p67(p_k text) returns uuid language sql stable as $$ select pid from t67 where k = p_k $$;
create function pg_temp.as67(p_k text, p_stmt text) returns text
language plpgsql as $$
declare v_uid uuid;
begin
  if p_k is not null then
    select uid into v_uid from t67 where k = p_k;
    perform set_config('test.uid', v_uid::text, true);
    set local role authenticated;
  end if;
  execute p_stmt;
  reset role;
  perform set_config('test.uid', '', true);
  return 'ok';
exception when others then
  return sqlstate;
end $$;
create function pg_temp.q67(p_k text, p_expr text) returns text
language plpgsql as $$
declare v_uid uuid; v_out text;
begin
  select uid into v_uid from t67 where k = p_k;
  perform set_config('test.uid', v_uid::text, true);
  set local role authenticated;
  execute 'select (' || p_expr || ')::text' into v_out;
  reset role;
  perform set_config('test.uid', '', true);
  return coalesce(v_out, 'null');
exception when others then
  return 'ERR ' || sqlstate;
end $$;
-- like as67, but returns the error MESSAGE (for the one refusal that is told apart by its words, not its code)
create function pg_temp.msg67(p_k text, p_stmt text) returns text
language plpgsql as $$
declare v_uid uuid;
begin
  select uid into v_uid from t67 where k = p_k;
  perform set_config('test.uid', v_uid::text, true);
  set local role authenticated;
  execute p_stmt;
  reset role;
  perform set_config('test.uid', '', true);
  return 'ok';
exception when others then
  reset role;
  perform set_config('test.uid', '', true);
  return sqlerrm;
end $$;

-- a clean slate: no seats at all (a direct connection, as the SQL editor would)
update public.profiles set operator_tier = null where operator_tier is not null;

select public.test_invite('g-admin@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('67670000-0067-4067-8067-000000000001'::uuid, 'g-admin@example.invalid', jsonb_build_object('first_name','Gil','last_name','Admin'));
select public.test_invite('g-s1@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('67670000-0067-4067-8067-000000000002'::uuid, 'g-s1@example.invalid', jsonb_build_object('first_name','Sam','last_name','One'));
select public.test_invite('g-j@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('67670000-0067-4067-8067-000000000003'::uuid, 'g-j@example.invalid', jsonb_build_object('first_name','Jay','last_name','Junior'));
select public.test_invite('g-m@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('67670000-0067-4067-8067-000000000004'::uuid, 'g-m@example.invalid', jsonb_build_object('first_name','Mo','last_name','Member'));
select public.test_invite('g-m2@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('67670000-0067-4067-8067-000000000005'::uuid, 'g-m2@example.invalid', jsonb_build_object('first_name','Mel','last_name','Member'));
update public.profiles set status = 'approved' where email like 'g-%@example.invalid';
insert into t67 select substr(split_part(email, '@', 1), 3), user_id, id from public.profiles where email like 'g-%@example.invalid';
grant all on t67 to authenticated;
update public.profiles set role = 'operator', operator_tier = 'admin' where email = 'g-admin@example.invalid';
select public.test_sign_approved();

-- seats: the admin appoints one senior; that senior appoints the junior (as test 66, T1 and T7)
create temp table r67a as select pg_temp.as67('admin', format('select public.appoint_stand_in(%L, ''senior'')', pg_temp.p67('s1'))) as r;
create temp table r67b as select pg_temp.as67('s1', format('select public.appoint_stand_in(%L, ''junior'')', pg_temp.p67('j'))) as r;

-- one live listing of the member who will be put on hold (as test 66)
insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, specification, status, reference_number, poster_role, principal_kind, docs_seen, docs_showable, truth_confirmed)
 select id, 'sell', 'Nickel Cathodes', 50, 'MT', 'FOB', 'Peru', 'Ni 99.8%', 'available', public.next_reference('sell'), 'principal', 'producer', 'held', 'on_request', true
 from public.profiles where email = 'g-m@example.invalid';
select public.test_release_listings();
create temp table l67 as select id from public.listings where user_id = (select id from public.profiles where email = 'g-m@example.invalid');
-- the listing check of that listing is still waiting for an Operator (a direct connection: the listing was not inserted as the member,
-- so no check row was opened by the trigger; the row below is the one the queue would hold)
insert into public.listing_checks (listing_id, kind, verdict)
select id, 'new', 'doubtful' from l67
on conflict (listing_id) do update set kind = 'new', verdict = 'doubtful', decided_at = null;

-- a deal in which the member is the poster (as test 22, T-scorecard fixture)
insert into public.deals (listing_ref, owner_id, counterparty_id, docs_match, deal_result)
select 'SELL-G67-1', m.id, m2.id, 'never_arrived', 'fell_through'
  from public.profiles m, public.profiles m2
 where m.email = 'g-m@example.invalid' and m2.email = 'g-m2@example.invalid';

-- an open candidate recommendation made by the member (as test 28)
insert into public.candidate_recommendations
  (referrer_id, candidate_name, candidate_company, candidate_email, how_known, commodities, agreed_contact, own_experience, status)
select m.id, 'Cand Sixty', 'Cand Co', 'g67-cand@example.invalid', 'met at a trade fair', 'Nickel', true, 'bought nickel before', 'open'
  from public.profiles m where m.email = 'g-m@example.invalid';
create temp table rec67 as select id from public.candidate_recommendations where candidate_email = 'g67-cand@example.invalid';

-- a message from the member (as test 21, the subject and listing columns)
insert into public.messages (sender_id, listing_id, subject, body)
select m.id, (select id from l67), 'G67 probe subject', 'G67 message from the member who goes on hold'
  from public.profiles m where m.email = 'g-m@example.invalid';

-- ---------------------------------------------------------------- baseline: visible to a stand-in before the hold
insert into snap67 values ('base_sc_s1', pg_temp.q67('s1', format('(select count(*) from public.member_scorecard(%L))', pg_temp.p67('m'))));
insert into snap67 values ('base_cl_s1', pg_temp.q67('s1', format('(select count(*) from public.operator_listings_to_check() where listing_id = %L)', (select id from l67))));
insert into snap67 values ('base_rec_s1', pg_temp.q67('s1', format('(select count(*) from public.operator_list_candidate_recommendations() where id = %L)', (select id from rec67))));
insert into snap67 values ('base_msg_s1', pg_temp.q67('s1', format('(select count(*) from public.messages where subject = %L)', 'G67 probe subject')));
insert into snap67 values ('base_msg_j', pg_temp.q67('j', format('(select count(*) from public.messages where subject = %L)', 'G67 probe subject')));

-- ---------------------------------------------------------------- the senior puts the member on hold
create temp table hold67 as select pg_temp.as67('s1', format('select public.soft_remove_member(%L, ''test reason'')', pg_temp.p67('m'))) as r;
insert into snap67 values ('hold_r', (select r from hold67));
insert into snap67 values ('hold_status', (select status from public.profiles where email = 'g-m@example.invalid'));

-- ---------------------------------------------------------------- on hold: scorecard, queue, recommendations, messages
insert into snap67 values ('sc_s1_hold', pg_temp.q67('s1', format('(select count(*) from public.member_scorecard(%L))', pg_temp.p67('m'))));
insert into snap67 values ('sc_admin_hold', pg_temp.q67('admin', format('(select count(*) from public.member_scorecard(%L))', pg_temp.p67('m'))));
insert into snap67 values ('cl_s1_hold', pg_temp.q67('s1', format('(select count(*) from public.operator_listings_to_check() where listing_id = %L)', (select id from l67))));
insert into snap67 values ('cl_admin_hold', pg_temp.q67('admin', format('(select count(*) from public.operator_listings_to_check() where listing_id = %L)', (select id from l67))));
insert into snap67 values ('rec_s1_hold', pg_temp.q67('s1', format('(select count(*) from public.operator_list_candidate_recommendations() where id = %L)', (select id from rec67))));
insert into snap67 values ('rec_admin_hold', pg_temp.q67('admin', format('(select count(*) from public.operator_list_candidate_recommendations() where id = %L)', (select id from rec67))));
insert into snap67 values ('msg_s1_hold', pg_temp.q67('s1', format('(select count(*) from public.messages where subject = %L)', 'G67 probe subject')));
insert into snap67 values ('msg_j_hold', pg_temp.q67('j', format('(select count(*) from public.messages where subject = %L)', 'G67 probe subject')));
insert into snap67 values ('msg_admin_hold', pg_temp.q67('admin', format('(select count(*) from public.messages where subject = %L)', 'G67 probe subject')));

insert into snap67 values ('op_s1', pg_temp.q67('s1', format('public.profile_on_hold_op(%L)', pg_temp.p67('m'))));
insert into snap67 values ('op_admin', pg_temp.q67('admin', format('public.profile_on_hold_op(%L)', pg_temp.p67('m'))));
insert into snap67 values ('si_s1', pg_temp.q67('s1', format('public.profile_on_hold_stand_in(%L)', pg_temp.p67('m'))));
insert into snap67 values ('si_admin', pg_temp.q67('admin', format('public.profile_on_hold_stand_in(%L)', pg_temp.p67('m'))));
insert into snap67 values ('si_m2', pg_temp.q67('m2', format('public.profile_on_hold_stand_in(%L)', pg_temp.p67('m'))));

-- ---------------------------------------------------------------- on hold: a stand-in cannot decide the listing check
insert into snap67 values ('dec_s1', pg_temp.as67('s1', format('select public.operator_decide_listing_check(%L, true)', (select id from l67))));
insert into snap67 values ('dec_s1_pending', (select (decided_at is null)::text from public.listing_checks where listing_id = (select id from l67)));
insert into snap67 values ('dec_admin', pg_temp.as67('admin', format('select public.operator_decide_listing_check(%L, true)', (select id from l67))));

-- ---------------------------------------------------------------- on hold: a stand-in cannot invite from the recommendation
insert into snap67 values ('cand_before', (select count(*)::text from public.email_outbox where to_email = 'g67-cand@example.invalid'));
insert into snap67 values ('inv_s1', pg_temp.msg67('s1', format('select public.operator_invite_from_recommendation(%L, ''g67-invite-token-xxxxxxxxxxxxxxxxxxxx'', ''https://example.invalid/invite/g67-invite-token-xxxxxxxxxxxxxxxxxxxx'', ''en'', ''https://example.invalid/privacy'')', (select id from rec67))));
insert into snap67 values ('cand_after_s1', (select count(*)::text from public.email_outbox where to_email = 'g67-cand@example.invalid'));
-- the admin is not held back: the same invitation goes through for the admin, and only then is a row written
insert into snap67 values ('inv_admin', pg_temp.msg67('admin', format('select public.operator_invite_from_recommendation(%L, ''g67-invite-token-xxxxxxxxxxxxxxxxxxxx'', ''https://example.invalid/invite/g67-invite-token-xxxxxxxxxxxxxxxxxxxx'', ''en'', ''https://example.invalid/privacy'')', (select id from rec67))));
insert into snap67 values ('cand_after_admin', (select count(*)::text from public.email_outbox where to_email = 'g67-cand@example.invalid'));

-- ---------------------------------------------------------------- on hold: no mail and no notice is stored for the member
insert into public.email_outbox (to_email, subject, body_text) values ('g-m@example.invalid', 'G67 on hold probe', 'probe');
insert into public.email_outbox (to_email, subject, body_text) values ('g-m2@example.invalid', 'G67 m2 probe', 'probe');
insert into snap67 values ('eo_m_hold', (select count(*)::text from public.email_outbox where to_email = 'g-m@example.invalid' and subject = 'G67 on hold probe'));
insert into snap67 values ('eo_m2', (select count(*)::text from public.email_outbox where to_email = 'g-m2@example.invalid' and subject = 'G67 m2 probe'));

insert into public.notifications (user_id, type, message, related_id)
select p.id, 'new_listing', 'G67 on hold probe', (select id from l67) from public.profiles p where p.email = 'g-m@example.invalid';
insert into public.notifications (user_id, type, message, related_id)
select p.id, 'new_listing', 'G67 m2 probe', (select id from l67) from public.profiles p where p.email = 'g-m2@example.invalid';
insert into snap67 values ('nt_m_hold', (select count(*)::text from public.notifications n join public.profiles p on p.id = n.user_id where p.email = 'g-m@example.invalid' and n.message = 'G67 on hold probe'));
insert into snap67 values ('nt_m2', (select count(*)::text from public.notifications n join public.profiles p on p.id = n.user_id where p.email = 'g-m2@example.invalid' and n.message = 'G67 m2 probe'));

-- ---------------------------------------------------------------- on hold: the admin's reminder writes no notice for the member
insert into snap67 values ('rem_admin', pg_temp.msg67('admin', format('select public.send_manual_reminder(%L)', (select id from l67))));
insert into snap67 values ('rem_nt_m_hold', (select count(*)::text from public.notifications n join public.profiles p on p.id = n.user_id where p.email = 'g-m@example.invalid' and n.type = 'listing_reminder'));

-- ---------------------------------------------------------------- the admin restores the member
insert into snap67 values ('restore_r', pg_temp.as67('admin', format('select public.restore_member(%L)', pg_temp.p67('m'))));
insert into snap67 values ('hold_status_after', (select status from public.profiles where email = 'g-m@example.invalid'));

-- ---------------------------------------------------------------- after the restore: visible again, and mail and notices stored again
insert into snap67 values ('msg_s1_after', pg_temp.q67('s1', format('(select count(*) from public.messages where subject = %L)', 'G67 probe subject')));
insert into snap67 values ('msg_j_after', pg_temp.q67('j', format('(select count(*) from public.messages where subject = %L)', 'G67 probe subject')));
insert into snap67 values ('msg_admin_after', pg_temp.q67('admin', format('(select count(*) from public.messages where subject = %L)', 'G67 probe subject')));
insert into public.email_outbox (to_email, subject, body_text) values ('g-m@example.invalid', 'G67 after restore probe', 'probe');
insert into snap67 values ('eo_m_after', (select count(*)::text from public.email_outbox where to_email = 'g-m@example.invalid' and subject = 'G67 after restore probe'));
insert into public.notifications (user_id, type, message, related_id)
select p.id, 'new_listing', 'G67 after restore probe', (select id from l67) from public.profiles p where p.email = 'g-m@example.invalid';
insert into snap67 values ('nt_m_after', (select count(*)::text from public.notifications n join public.profiles p on p.id = n.user_id where p.email = 'g-m@example.invalid' and n.message = 'G67 after restore probe'));

-- ---------------------------------------------------------------- the assertions (each one gives both ways)
select case when (select v from snap67 where k = 'hold_status') = 'removed'
             and (select v from snap67 where k = 'base_sc_s1')::int > 0
             and (select v from snap67 where k = 'sc_s1_hold') = '0'
             and (select v from snap67 where k = 'sc_admin_hold')::int > 0
            then 'PASS' else 'FAIL' end
  as "T1 Item166 a member on hold is gone from member_scorecard for a stand-in, and the admin still gets the scorecard (prohibition)";

select case when (select v from snap67 where k = 'hold_status') = 'removed'
             and (select v from snap67 where k = 'base_cl_s1') = '1'
             and (select v from snap67 where k = 'cl_s1_hold') = '0'
             and (select v from snap67 where k = 'cl_admin_hold') = '1'
            then 'PASS' else 'FAIL' end
  as "T2 Item166 a pending listing check of a member on hold is gone from operator_listings_to_check for a stand-in, and the admin still sees it (prohibition)";

select case when (select v from snap67 where k = 'dec_s1') = '42501'
             and (select v from snap67 where k = 'dec_s1_pending') = 'true'
             and (select v from snap67 where k = 'dec_admin') <> '42501'
             and (select v from snap67 where k = 'dec_admin') = 'ok'
            then 'PASS' else 'FAIL' end
  as "T3 Item166 a stand-in cannot approve the listing check of a member on hold (42501, and it stays pending); the admin can (prohibition)";

select case when (select v from snap67 where k = 'base_rec_s1') = '1'
             and (select v from snap67 where k = 'rec_s1_hold') = '0'
             and (select v from snap67 where k = 'rec_admin_hold') = '1'
            then 'PASS' else 'FAIL' end
  as "T4 Item166 an open candidate recommendation by a member on hold is gone from operator_list_candidate_recommendations for a stand-in, and the admin still sees it (prohibition)";

select case when (select v from snap67 where k = 'inv_s1') = 'No open candidate recommendation has that id'
             and (select v from snap67 where k = 'cand_before') = '0'
             and (select v from snap67 where k = 'cand_after_s1') = '0'
             and (select v from snap67 where k = 'inv_admin') = 'ok'
             and (select v from snap67 where k = 'cand_after_admin') = '1'
            then 'PASS' else 'FAIL' end
  as "T5 Item166 a stand-in cannot invite from a recommendation by a member on hold, and no e-mail is written for it; the admin can (prohibition)";

select case when (select v from snap67 where k = 'op_s1') = 'false'
             and (select v from snap67 where k = 'op_admin') = 'true'
             and (select v from snap67 where k = 'si_s1') = 'true'
             and (select v from snap67 where k = 'si_admin') = 'false'
             and (select v from snap67 where k = 'si_m2') = 'false'
            then 'PASS' else 'FAIL' end
  as "T6 Item166 profile_on_hold_op answers only the admin, and profile_on_hold_stand_in answers only a stand-in (prohibition)";

select case when (select v from snap67 where k = 'base_msg_s1') = '1'
             and (select v from snap67 where k = 'base_msg_j') = '1'
             and (select v from snap67 where k = 'msg_s1_hold') = '0'
             and (select v from snap67 where k = 'msg_j_hold') = '0'
             and (select v from snap67 where k = 'msg_admin_hold') = '1'
             and (select v from snap67 where k = 'restore_r') = 'ok'
             and (select v from snap67 where k = 'msg_s1_after') = '1'
             and (select v from snap67 where k = 'msg_j_after') = '1'
             and (select v from snap67 where k = 'msg_admin_after') = '1'
            then 'PASS' else 'FAIL' end
  as "T7 Item166 a message from a member on hold is hidden from a senior and a junior, shown to the admin, and shown to everyone again after the admin restores the member (prohibition)";

select case when (select v from snap67 where k = 'eo_m_hold') = '0'
             and (select v from snap67 where k = 'eo_m2') = '1'
             and (select v from snap67 where k = 'eo_m_after') = '1'
            then 'PASS' else 'FAIL' end
  as "T8 Item166 no e-mail is stored for a member on hold, even by a direct insert; mail to the other member is stored; mail to the member is stored again after the restore (prohibition)";

select case when (select v from snap67 where k = 'nt_m_hold') = '0'
             and (select v from snap67 where k = 'nt_m2') = '1'
             and (select v from snap67 where k = 'nt_m_after') = '1'
            then 'PASS' else 'FAIL' end
  as "T9 Item166 no notification is stored for a member on hold, by a direct insert; the other member gets one; the member gets one again after the restore (prohibition)";

select case when (select v from snap67 where k = 'rem_admin') = 'ok'
             and (select v from snap67 where k = 'rem_nt_m_hold') = '0'
            then 'PASS' else 'FAIL' end
  as "T10 Item166 the admin's manual reminder for a listing of a member on hold stores no notification for that member (prohibition)";

\echo 'done'
