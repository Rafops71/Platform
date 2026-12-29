-- 65_stand_in_operators.sql
--
-- Proves sql/093 and its revert (stand-in Operators, owner 19 Dec 2026; docs/AGREED-2026-12-19-stand-in-operators.md):
--   * the revert takes the seats away and the migration puts them back; applying it twice changes nothing more (teardown proven before setup);
--   * three seats and no more: one admin, one senior, one junior; a fourth Operator is refused;
--   * only the admin appoints the senior, only the admin or the senior appoints the junior; a junior and a member cannot appoint;
--   * nobody can demote the admin, nobody can change the admin's account but the admin, nobody can delete the admin's profile;
--   * a stand-in cannot change an account of equal or higher rank, nor their own status; the day-to-day suspend of a member still works;
--   * authorize_member_delete(): the admin and the senior only, never the admin's account, never one's own;
--   * authorize_recovery_link(): never the admin's account, only the admin for the senior, a junior members only;
--   * the activity log cannot be edited or deleted by anybody signed in, the admin included; stand-ins can read it; every change of seat is logged.
-- Ends with 093 applied, as the rest of the suite expects.

\set QUIET on
\pset pager off

\echo
\echo '=========== STAND-IN OPERATORS ==========='

-- ---- the helpers: run one statement as a signed-in member (by key), or with no session at all ----
create temp table t65 (k text primary key, uid uuid, pid uuid);
create function pg_temp.p65(p_k text) returns uuid language sql stable as $$ select pid from t65 where k = p_k $$;
create function pg_temp.as65(p_k text, p_stmt text, p_role boolean default true) returns text
language plpgsql as $$
declare v_uid uuid;
begin
  if p_k is not null then
    select uid into v_uid from t65 where k = p_k;
    perform set_config('test.uid', v_uid::text, true);
    if p_role then set local role authenticated; end if;
  end if;
  execute p_stmt;
  reset role;
  perform set_config('test.uid', '', true);
  return 'ok';
exception when others then
  return sqlstate;
end $$;
-- the same, returning what the expression gives (or 'ERR ' || sqlstate)
create function pg_temp.q65(p_k text, p_expr text) returns text
language plpgsql as $$
declare v_uid uuid; v_out text;
begin
  select uid into v_uid from t65 where k = p_k;
  perform set_config('test.uid', v_uid::text, true);
  set local role authenticated;
  execute 'select (' || p_expr || ')::text' into v_out;
  reset role;
  perform set_config('test.uid', '', true);
  return coalesce(v_out, 'null');
exception when others then
  return 'ERR ' || sqlstate;
end $$;

-- ---- A. the revert, then the migration, then the migration again ----
-- sql/097 and 096 sit on top of 093 (soft_remove_member with a reason, restore_member, protect_profile_columns): take it off first, put it back after.
\i sql/revert/097_member_notices_revert.sql
\i sql/revert/096_held_notice_revert.sql
\i sql/revert/093_stand_in_operators_revert.sql

select case when not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'operator_tier')
             and not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname in ('appoint_stand_in','demote_stand_in','authorize_member_delete','authorize_recovery_link','caller_operator_rank','soft_remove_member','restore_member','purge_removed_members','trg_operator_seats'))
             and not exists (select 1 from pg_trigger where tgname in ('trg_activity_log_immutable','trg_protect_admin_profile'))
            then 'PASS' else 'FAIL' end
  as "T1 the revert takes the seats, the functions and the two triggers away";

select case when pg_get_functiondef('public.purge_orphaned_activity()'::regprocedure) ~* 'delete from public\.activity_log'
            then 'PASS' else 'FAIL' end
  as "T2 the revert puts back the older purge, which deleted log rows";

\i sql/093_stand_in_operators.sql
\i sql/093_stand_in_operators.sql
\i sql/096_held_notice.sql
\i sql/097_member_notices.sql
\i sql/114_suspended_listings_hidden.sql

select case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'operator_tier')
             and (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('appoint_stand_in','demote_stand_in','authorize_member_delete','authorize_recovery_link','caller_operator_rank','soft_remove_member','restore_member','purge_removed_members','trg_operator_seats')) = 9
             and (select count(*) from pg_trigger where tgname in ('trg_activity_log_immutable','trg_protect_admin_profile')) = 2
             and (select count(*) from pg_indexes where indexname in ('profiles_one_admin','profiles_one_senior','profiles_one_junior')) = 2
            then 'PASS' else 'FAIL' end
  as "T3 the migration, applied twice, leaves the seats, nine functions, two triggers and the admin and junior indexes (no senior index: two seniors are allowed)";

select case when pg_get_functiondef('public.purge_orphaned_activity()'::regprocedure) !~* 'delete from public\.activity_log'
            then 'PASS' else 'FAIL' end
  as "T4 Item158 the purge no longer deletes from the activity log";

-- The backfill gave the admin seat to the earliest approved Operator the earlier suites left behind (or to nobody): clear it, so this file owns the seats.
select case when (select count(*) from public.profiles where operator_tier = 'admin') = (case when exists (select 1 from public.profiles where role = 'operator' and status = 'approved') then 1 else 0 end)
             and coalesce((select id from public.profiles where operator_tier = 'admin'), (select id from public.profiles where role = 'operator' and status = 'approved' order by created_at, id limit 1))
               is not distinct from (select id from public.profiles where role = 'operator' and status = 'approved' order by created_at, id limit 1)
            then 'PASS' else 'FAIL' end
  as "T5 the migration seats exactly the earliest approved Operator as admin";
update public.profiles set operator_tier = null where operator_tier is not null;

-- ---- B. six accounts ----
select public.test_invite('si-admin@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('65650000-0065-4065-8065-00000000000a'::uuid, 'si-admin@example.invalid', jsonb_build_object('first_name','Ada','last_name','Admin'));
select public.test_invite('si-senior@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('65650000-0065-4065-8065-00000000000b'::uuid, 'si-senior@example.invalid', jsonb_build_object('first_name','Sia','last_name','Senior'));
select public.test_invite('si-junior@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('65650000-0065-4065-8065-00000000000c'::uuid, 'si-junior@example.invalid', jsonb_build_object('first_name','Jo','last_name','Junior'));
select public.test_invite('si-m1@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('65650000-0065-4065-8065-00000000000d'::uuid, 'si-m1@example.invalid', jsonb_build_object('first_name','Mia','last_name','One'));
select public.test_invite('si-m2@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('65650000-0065-4065-8065-00000000000e'::uuid, 'si-m2@example.invalid', jsonb_build_object('first_name','Max','last_name','Two'));
select public.test_invite('si-pending@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('65650000-0065-4065-8065-00000000000f'::uuid, 'si-pending@example.invalid', jsonb_build_object('first_name','Pia','last_name','Pending'));
update public.profiles set status = 'approved' where email in ('si-admin@example.invalid','si-senior@example.invalid','si-junior@example.invalid','si-m1@example.invalid','si-m2@example.invalid');
insert into t65 select split_part(email, '@', 1), user_id, id from public.profiles where email like 'si-%@example.invalid';
update t65 set k = replace(k, 'si-', '');
grant all on t65 to authenticated;

-- the admin seat, as the migration or the SQL editor would give it (no end-user session)
update public.profiles set role = 'operator', operator_tier = 'admin' where email = 'si-admin@example.invalid';

select case when pg_temp.as65(null, format('update public.profiles set role = ''operator'', operator_tier = ''admin'' where id = %L', pg_temp.p65('m1'))) = '23505'
            then 'PASS' else 'FAIL' end
  as "T6 Item153 a second admin seat cannot exist";
select case when pg_temp.as65(null, format('update public.profiles set operator_tier = ''senior'' where id = %L', pg_temp.p65('m1'))) = '23514'
            then 'PASS' else 'FAIL' end
  as "T7 Item153 a seat on an account that is not an Operator is refused";

select case when pg_temp.q65('admin', 'public.caller_operator_rank()') = '3' and pg_temp.q65('m1', 'public.caller_operator_rank()') = '0'
            then 'PASS' else 'FAIL' end
  as "T8 the admin ranks 3 and a member 0";

-- ---- C. appointing ----
select case when pg_temp.as65('m1', format('select public.appoint_stand_in(%L, ''junior'')', pg_temp.p65('m2'))) = '42501'
             and pg_temp.as65('senior', format('select public.appoint_stand_in(%L, ''junior'')', pg_temp.p65('m2'))) = '42501'
            then 'PASS' else 'FAIL' end
  as "T9 Item152 a member cannot appoint anybody (and a member who is not yet a stand-in has no seat to give)";
select case when pg_temp.as65('admin', format('select public.appoint_stand_in(%L, ''senior'')', pg_temp.p65('pending'))) = '22023'
             and pg_temp.as65('admin', format('select public.appoint_stand_in(%L, ''senior'')', pg_temp.p65('admin'))) = '22023'
             and pg_temp.as65('admin', format('select public.appoint_stand_in(%L, ''boss'')', pg_temp.p65('senior'))) = '22023'
            then 'PASS' else 'FAIL' end
  as "T10 only an approved member who is not an Operator can be appointed, and only as senior or junior";
create temp table r11 as select pg_temp.as65('admin', format('select public.appoint_stand_in(%L, ''senior'')', pg_temp.p65('senior'))) as r;
select case when (select r from r11) = 'ok'
             and (select role || ':' || operator_tier from public.profiles where email = 'si-senior@example.invalid') = 'operator:senior'
            then 'PASS' else 'FAIL' end
  as "T11 Item159 the admin appoints the senior stand-in";
select case when pg_temp.as65('senior', format('select public.appoint_stand_in(%L, ''senior'')', pg_temp.p65('m2'))) = '42501'
            then 'PASS' else 'FAIL' end
  as "T12 Item152 the senior cannot appoint a senior";
create temp table r13 as select pg_temp.as65('senior', format('select public.appoint_stand_in(%L, ''junior'')', pg_temp.p65('junior'))) as r;
select case when (select r from r13) = 'ok'
             and (select role || ':' || operator_tier from public.profiles where email = 'si-junior@example.invalid') = 'operator:junior'
            then 'PASS' else 'FAIL' end
  as "T13 Item159 the senior appoints the junior stand-in";
select case when pg_temp.as65('junior', format('select public.appoint_stand_in(%L, ''junior'')', pg_temp.p65('m2'))) = '42501'
             and pg_temp.as65('junior', format('select public.appoint_stand_in(%L, ''senior'')', pg_temp.p65('m2'))) = '42501'
            then 'PASS' else 'FAIL' end
  as "T14 Item152 a junior cannot appoint anybody (prohibition)";
select case when pg_temp.as65('admin', format('select public.appoint_stand_in(%L, ''junior'')', pg_temp.p65('m2'))) = '42501'
             and pg_temp.as65('admin', format('select public.appoint_stand_in(%L, ''senior'')', pg_temp.p65('m2'))) = '23505'
             and pg_temp.as65('senior', format('select public.appoint_stand_in(%L, ''junior'')', pg_temp.p65('m2'))) = '23505'
             and (select count(*) from public.profiles where operator_tier is not null) = 3
            then 'PASS' else 'FAIL' end
  as "T15 Item153 a fourth Operator is refused, whoever asks and whatever the seat (prohibition)";
select case when pg_temp.as65(null, format('update public.profiles set role = ''operator'', operator_tier = ''junior'' where id = %L', pg_temp.p65('m2'))) = '23505'
             and (select count(*) from public.profiles where operator_tier is not null) = 3
            then 'PASS' else 'FAIL' end
  as "T16 Item153 the cap holds in the database even for a direct write with no session";

-- ---- D. direct writes to seats, and to the admin ----
select case when pg_temp.as65('admin', format('update public.profiles set role = ''participant'' where id = %L', pg_temp.p65('senior'))) = '42501'
             and pg_temp.as65('admin', format('update public.profiles set operator_tier = ''junior'' where id = %L', pg_temp.p65('senior'))) = '42501'
             and pg_temp.as65('senior', format('update public.profiles set role = ''operator'', operator_tier = ''admin'' where id = %L', pg_temp.p65('m1'))) = '42501'
            then 'PASS' else 'FAIL' end
  as "T17 Item155 a seat changes only through the functions: a direct UPDATE of role or seat is refused, the admin's included";
select case when pg_temp.as65('m1', format('update public.profiles set role = ''operator'', operator_tier = ''admin'', status = ''approved'' where id = %L', pg_temp.p65('m1'))) = 'ok'
             and (select role || ':' || coalesce(operator_tier, '-') from public.profiles where email = 'si-m1@example.invalid') = 'participant:-'
            then 'PASS' else 'FAIL' end
  as "T18 a member who writes their own role or seat changes nothing";
select case when pg_temp.as65('senior', format('update public.profiles set first_name = ''Hacked'' where id = %L', pg_temp.p65('admin'))) = '42501'
             and pg_temp.as65('junior', format('update public.profiles set first_name = ''Hacked'' where id = %L', pg_temp.p65('admin'))) = '42501'
             and pg_temp.as65('senior', format('update public.profiles set email = ''x@example.invalid'' where id = %L', pg_temp.p65('admin'))) = '42501'
             and pg_temp.as65('junior', format('update public.profiles set status = ''suspended'' where id = %L', pg_temp.p65('senior'))) = '42501'
             and (select first_name from public.profiles where email = 'si-admin@example.invalid') = 'Ada'
            then 'PASS' else 'FAIL' end
  as "T19 Item155 nobody of lower rank can change the admin's account, and a junior cannot touch the senior (prohibition)";
create temp table r20 as select pg_temp.as65('junior', format('update public.profiles set status = ''suspended'' where id = %L', pg_temp.p65('m1'))) as r;
create temp table s20 as select status from public.profiles where email = 'si-m1@example.invalid';
create temp table r20b as select pg_temp.as65('junior', format('update public.profiles set status = ''approved'' where id = %L', pg_temp.p65('m1'))) as r;
select case when (select r from r20) = 'ok' and (select status from s20) = 'suspended' and (select r from r20b) = 'ok'
             and (select status from public.profiles where email = 'si-m1@example.invalid') = 'approved'
            then 'PASS' else 'FAIL' end
  as "T20 Item160 a junior still suspends and reinstates a member (day-to-day work unchanged)";
select case when pg_temp.as65('senior', format('update public.profiles set status = ''suspended'' where id = %L', pg_temp.p65('senior'))) = '42501'
             and pg_temp.as65('admin', format('update public.profiles set status = ''suspended'' where id = %L', pg_temp.p65('admin'))) = '42501'
             and pg_temp.as65('admin', format('update public.profiles set status = ''suspended'' where id = %L', pg_temp.p65('junior'))) = 'ok'
             and pg_temp.q65('junior', 'public.caller_operator_rank()') = '0'
             and pg_temp.as65('admin', format('update public.profiles set status = ''approved'' where id = %L', pg_temp.p65('junior'))) = 'ok'
            then 'PASS' else 'FAIL' end
  as "T21 Item155 nobody suspends themselves; the admin can suspend and reinstate a stand-in, and a suspended stand-in has no rank";

-- ---- E. demoting ----
select case when pg_temp.as65('senior', format('select public.demote_stand_in(%L)', pg_temp.p65('admin'))) = '42501'
             and pg_temp.as65('admin', format('select public.demote_stand_in(%L)', pg_temp.p65('admin'))) = '42501'
             and pg_temp.as65('junior', format('select public.demote_stand_in(%L)', pg_temp.p65('admin'))) = '42501'
             and pg_temp.as65('m1', format('select public.demote_stand_in(%L)', pg_temp.p65('admin'))) = '42501'
             and (select operator_tier from public.profiles where email = 'si-admin@example.invalid') = 'admin'
            then 'PASS' else 'FAIL' end
  as "T22 Item154 no one can demote the admin, the admin included (prohibition)";
select case when pg_temp.as65('junior', format('select public.demote_stand_in(%L)', pg_temp.p65('senior'))) = '42501'
             and pg_temp.as65('senior', format('select public.demote_stand_in(%L)', pg_temp.p65('senior'))) = '42501'
            then 'PASS' else 'FAIL' end
  as "T23 Item155 a junior cannot demote the senior, and the senior cannot demote themselves";
create temp table r24 as select pg_temp.as65('admin', format('select public.demote_stand_in(%L)', pg_temp.p65('senior'))) as r;
select case when (select r from r24) = 'ok'
             and (select role || ':' || coalesce(operator_tier, '-') from public.profiles where email = 'si-senior@example.invalid') = 'participant:-'
             and (select role || ':' || operator_tier from public.profiles where email = 'si-junior@example.invalid') = 'operator:junior'
            then 'PASS' else 'FAIL' end
  as "T24 Item159 the admin demotes the senior to a regular member and the junior stays junior";
create temp table r25a as select pg_temp.as65('admin', format('select public.appoint_stand_in(%L, ''senior'')', pg_temp.p65('senior'))) as r;
-- owner, 19 Dec 2026: the junior's appointing senior was demoted, so this junior is the admin's alone; the new senior is refused and the admin demotes
create temp table r25x as select pg_temp.as65('senior', format('select public.demote_stand_in(%L)', pg_temp.p65('junior'))) as r;
create temp table r25b as select pg_temp.as65('admin', format('select public.demote_stand_in(%L)', pg_temp.p65('junior'))) as r;
create temp table s25 as select role || ':' || coalesce(operator_tier, '-') as v from public.profiles where email = 'si-junior@example.invalid';
create temp table r25c as select pg_temp.as65('senior', format('select public.appoint_stand_in(%L, ''junior'')', pg_temp.p65('junior'))) as r;
select case when (select r from r25a) = 'ok' and (select r from r25x) = '42501' and (select r from r25b) = 'ok' and (select v from s25) = 'participant:-' and (select r from r25c) = 'ok'
             and (select role || ':' || operator_tier from public.profiles where email = 'si-junior@example.invalid') = 'operator:junior'
            then 'PASS' else 'FAIL' end
  as "T25 Item159 the senior seat can be filled again; the new senior cannot demote the old senior's junior (the admin does), and then makes a junior of their own";

-- ---- F. deleting a member: the rule the edge function asks first ----
select case when pg_temp.q65('junior', format('public.authorize_member_delete(%L)', pg_temp.p65('m2'))) = 'ERR 42501'
             and pg_temp.q65('m1', format('public.authorize_member_delete(%L)', pg_temp.p65('m2'))) = 'ERR 42501'
            then 'PASS' else 'FAIL' end
  as "T26 Item156 a junior stand-in and a member cannot delete a member (prohibition)";
select case when pg_temp.q65('senior', format('(public.authorize_member_delete(%L))->>''user_id''', pg_temp.p65('m2'))) = (select uid::text from t65 where k = 'm2')
             and pg_temp.q65('admin', format('(public.authorize_member_delete(%L))->>''user_id''', pg_temp.p65('m2'))) = (select uid::text from t65 where k = 'm2')
            then 'PASS' else 'FAIL' end
  as "T27 Item156 the senior and the admin may delete a member (the answer is the login to remove)";
select case when pg_temp.q65('senior', format('public.authorize_member_delete(%L)', pg_temp.p65('admin'))) = 'ERR 42501'
             and pg_temp.q65('admin', format('public.authorize_member_delete(%L)', pg_temp.p65('admin'))) = 'ERR 42501'
             and pg_temp.q65('senior', format('public.authorize_member_delete(%L)', pg_temp.p65('senior'))) = 'ERR 42501'
            then 'PASS' else 'FAIL' end
  as "T28 Item156 nobody may delete the admin's account, and nobody their own (prohibition)";
select case when pg_temp.q65('admin', format('(public.authorize_member_delete(%L))->>''user_id''', pg_temp.p65('senior'))) = (select uid::text from t65 where k = 'senior')
             and pg_temp.q65('senior', format('(public.authorize_member_delete(%L))->>''user_id''', pg_temp.p65('junior'))) = (select uid::text from t65 where k = 'junior')
            then 'PASS' else 'FAIL' end
  as "T29 Item156 the admin may delete the senior and the senior the junior";
select case when pg_temp.as65(null, format('delete from public.profiles where id = %L', pg_temp.p65('admin'))) = '42501'
             and exists (select 1 from public.profiles where email = 'si-admin@example.invalid')
            then 'PASS' else 'FAIL' end
  as "T30 Item154 the admin's profile cannot be deleted, even by a direct connection (prohibition)";
create temp table r31 as select pg_temp.as65(null, format('delete from public.profiles where id = %L', pg_temp.p65('pending'))) as r;
select case when (select r from r31) = 'ok'
             and not exists (select 1 from public.profiles where email = 'si-pending@example.invalid')
            then 'PASS' else 'FAIL' end
  as "T31 any other profile still deletes as before (an account removed with its login)";

-- ---- G. recovery links ----
select case when pg_temp.q65('junior', 'public.authorize_recovery_link(''si-admin@example.invalid'')') = 'ERR 42501'
             and pg_temp.q65('senior', 'public.authorize_recovery_link(''si-admin@example.invalid'')') = 'ERR 42501'
             and pg_temp.q65('admin', 'public.authorize_recovery_link(''si-admin@example.invalid'')') = 'ERR 42501'
            then 'PASS' else 'FAIL' end
  as "T32 Item157 no recovery link is made for the admin's account, for anybody (prohibition)";
select case when pg_temp.q65('junior', 'public.authorize_recovery_link(''si-senior@example.invalid'')') = 'ERR 42501'
             and pg_temp.q65('senior', 'public.authorize_recovery_link(''si-senior@example.invalid'')') = 'ERR 42501'
             and pg_temp.q65('admin', 'public.authorize_recovery_link(''SI-Senior@example.invalid'')') = (select pid::text from t65 where k = 'senior')
            then 'PASS' else 'FAIL' end
  as "T33 Item157 only the admin makes a recovery link for the senior (any letter case)";
select case when pg_temp.q65('junior', 'public.authorize_recovery_link(''si-junior@example.invalid'')') = 'ERR 42501'
             and pg_temp.q65('senior', 'public.authorize_recovery_link(''si-junior@example.invalid'')') = (select pid::text from t65 where k = 'junior')
             and pg_temp.q65('junior', 'public.authorize_recovery_link(''si-m1@example.invalid'')') = (select pid::text from t65 where k = 'm1')
            then 'PASS' else 'FAIL' end
  as "T34 Item157 a junior makes recovery links for members only";
select case when pg_temp.q65('junior', 'public.authorize_recovery_link(''nobody-here@example.invalid'')') = 'null'
             and pg_temp.q65('m1', 'public.authorize_recovery_link(''si-m2@example.invalid'')') = 'ERR 42501'
            then 'PASS' else 'FAIL' end
  as "T35 an unknown address answers nothing, and a member is refused";

-- ---- H. the activity log ----
select case when pg_temp.as65('admin', 'update public.activity_log set action = action') = '42501'
             and pg_temp.as65('admin', 'delete from public.activity_log') = '42501'
             and pg_temp.as65('senior', 'delete from public.activity_log') = '42501'
             and pg_temp.as65('junior', 'update public.activity_log set action = ''x''') = '42501'
            then 'PASS' else 'FAIL' end
  as "T36 Item158 nobody signed in, the admin included, can edit or delete an activity-log entry (prohibition)";
select case when pg_temp.as65('admin', 'update public.activity_log set action = action', false) = '42501'
             and pg_temp.as65('admin', 'delete from public.activity_log', false) = '42501'
            then 'PASS' else 'FAIL' end
  as "T37 Item158 the log's own trigger refuses an edit or delete from a signed-in session even where the privileges would allow it";
select case when pg_temp.as65(null, 'update public.activity_log set action = action where false') = 'ok'
             and pg_temp.as65(null, 'update public.activity_log set user_id = user_id') = 'ok'
             and pg_temp.as65(null, 'insert into public.activity_log (user_id, action, details) values (null, ''t38_teardown_probe'', ''{}''::jsonb)') = 'ok'
             and pg_temp.as65(null, 'delete from public.activity_log where action = ''t38_teardown_probe''') = 'ok'
             and pg_temp.as65(null, 'do $x$ begin if exists (select 1 from public.activity_log where action = ''t38_teardown_probe'') then raise exception ''probe row left''; end if; end $x$') = 'ok'
            then 'PASS' else 'FAIL' end
  as "T38 a direct connection with no session (test teardown, the account-delete step) is not blocked, for a delete as well as an update";
select case when pg_temp.q65('junior', 'select count(*) from public.activity_log') ~ '^[1-9]'
             and pg_temp.q65('m1', 'select count(*) from public.activity_log') = '0'
            then 'PASS' else 'FAIL' end
  as "T39 Item158 a stand-in can read the activity log; a member sees none of it";
select case when exists (select 1 from public.activity_log where action = 'stand_in_appointed' and details->>'tier' = 'senior')
             and exists (select 1 from public.activity_log where action = 'stand_in_demoted' and details->>'tier' = 'senior')
            then 'PASS' else 'FAIL' end
  as "T40 Item159 appointing and demoting are written to the activity log";

\echo 'done'
