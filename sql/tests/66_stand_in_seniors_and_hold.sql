-- 66_stand_in_seniors_and_hold.sql
--
-- Proves the owner's second round of stand-in decisions (19 Dec 2026; docs/AGREED-2026-12-19-stand-in-operators.md, items 13-18), sql/093:
--   * the admin appoints up to two seniors; a senior appoints the junior; the admin does not appoint a junior; a senior can never make a senior;
--   * 3 seats in all: admin + 2 seniors, or admin + 1 senior + 1 junior; a fourth is refused;
--   * one senior cannot demote, suspend or delete the other;
--   * a senior's delete puts the member on hold (hidden from everybody but the admin, login blocked by the edge function);
--     only the admin can restore within 30 days; after 30 days purge_removed_members() makes it final;
--   * the admin's own delete stays instant (authorize_member_delete says hard = true).
--   * a member on hold: their listings leave the feed, the texts and the table for everybody but the admin, and return on restore (owner, leak c).
-- Runs after 65, which leaves 093 applied.

\set QUIET on
\pset pager off

\echo
\echo '=========== STAND-IN SENIORS AND THE 30-DAY HOLD ==========='

create temp table t66 (k text primary key, uid uuid, pid uuid);
create function pg_temp.p66(p_k text) returns uuid language sql stable as $$ select pid from t66 where k = p_k $$;
create function pg_temp.as66(p_k text, p_stmt text) returns text
language plpgsql as $$
declare v_uid uuid;
begin
  if p_k is not null then
    select uid into v_uid from t66 where k = p_k;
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
create function pg_temp.q66(p_k text, p_expr text) returns text
language plpgsql as $$
declare v_uid uuid; v_out text;
begin
  select uid into v_uid from t66 where k = p_k;
  perform set_config('test.uid', v_uid::text, true);
  set local role authenticated;
  execute 'select (' || p_expr || ')::text' into v_out;
  reset role;
  perform set_config('test.uid', '', true);
  return coalesce(v_out, 'null');
exception when others then
  return 'ERR ' || sqlstate;
end $$;

-- a clean slate: no seats at all (a direct connection, as the SQL editor would)
update public.profiles set operator_tier = null where operator_tier is not null;

select public.test_invite('h-admin@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('66660000-0066-4066-8066-00000000000a'::uuid, 'h-admin@example.invalid', jsonb_build_object('first_name','Hana','last_name','Admin'));
select public.test_invite('h-s1@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('66660000-0066-4066-8066-00000000000b'::uuid, 'h-s1@example.invalid', jsonb_build_object('first_name','Sam','last_name','One'));
select public.test_invite('h-s2@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('66660000-0066-4066-8066-00000000000c'::uuid, 'h-s2@example.invalid', jsonb_build_object('first_name','Sue','last_name','Two'));
select public.test_invite('h-s3@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('66660000-0066-4066-8066-00000000000d'::uuid, 'h-s3@example.invalid', jsonb_build_object('first_name','Sid','last_name','Three'));
select public.test_invite('h-j@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('66660000-0066-4066-8066-00000000000e'::uuid, 'h-j@example.invalid', jsonb_build_object('first_name','Jay','last_name','Junior'));
select public.test_invite('h-m@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('66660000-0066-4066-8066-00000000000f'::uuid, 'h-m@example.invalid', jsonb_build_object('first_name','Mo','last_name','Member'));
select public.test_invite('h-m2@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('66660000-0066-4066-8066-000000000010'::uuid, 'h-m2@example.invalid', jsonb_build_object('first_name','Mel','last_name','Member'));
update public.profiles set status = 'approved' where email like 'h-%@example.invalid';
insert into t66 select substr(split_part(email, '@', 1), 3), user_id, id from public.profiles where email like 'h-%@example.invalid';
grant all on t66 to authenticated;
update public.profiles set role = 'operator', operator_tier = 'admin' where email = 'h-admin@example.invalid';
select public.test_sign_approved();
-- one live listing of the member who will be put on hold
insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, specification, status, reference_number, poster_role, principal_kind, docs_seen, docs_showable, truth_confirmed)
 select id, 'sell', 'Copper Cathodes', 100, 'MT', 'FOB', 'Chile', 'Cu 99.9%', 'available', public.next_reference('sell'), 'principal', 'producer', 'held', 'on_request', true
 from public.profiles where email = 'h-m@example.invalid';
select public.test_release_listings();
create temp table l66 as select id from public.listings where user_id = (select id from public.profiles where email = 'h-m@example.invalid');
-- how many of the three doors show the listing to this person: feed, text, table
create function pg_temp.see66(p_k text) returns text language sql as $f$
  select pg_temp.q66(p_k, format('(select count(*) from public.get_public_listings() where id = %L)', (select id from l66)))
      || '/' || pg_temp.q66(p_k, format('(select count(*) from public.get_listing_texts(%L))', (select id from l66)))
      || '/' || pg_temp.q66(p_k, format('(select count(*) from public.listings where id = %L)', (select id from l66)));
$f$;

-- ---- seniors ----
create temp table r1 as select pg_temp.as66('admin', format('select public.appoint_stand_in(%L, ''senior'')', pg_temp.p66('s1'))) as r;
create temp table r2 as select pg_temp.as66('admin', format('select public.appoint_stand_in(%L, ''senior'')', pg_temp.p66('s2'))) as r;
select case when (select r from r1) = 'ok' and (select r from r2) = 'ok'
             and (select count(*) from public.profiles where operator_tier = 'senior') = 2
            then 'PASS' else 'FAIL' end
  as "T1 Item159 the admin appoints two senior stand-ins";
select case when pg_temp.as66('admin', format('select public.appoint_stand_in(%L, ''senior'')', pg_temp.p66('s3'))) = '23505'
             and pg_temp.as66(null, format('update public.profiles set role = ''operator'', operator_tier = ''senior'' where id = %L', pg_temp.p66('s3'))) = '23505'
             and pg_temp.as66(null, format('update public.profiles set role = ''operator'', operator_tier = ''junior'' where id = %L', pg_temp.p66('j'))) = '23505'
             and (select count(*) from public.profiles where operator_tier is not null) = 3
            then 'PASS' else 'FAIL' end
  as "T2 Item153 admin + 2 seniors is the cap: a fourth Operator is refused, by the function and by a direct write (prohibition)";
select case when pg_temp.as66('s1', format('select public.appoint_stand_in(%L, ''senior'')', pg_temp.p66('m'))) = '42501'
             and pg_temp.as66('s2', format('select public.appoint_stand_in(%L, ''senior'')', pg_temp.p66('m'))) = '42501'
             and pg_temp.as66('s1', format('select public.appoint_stand_in(%L, ''junior'')', pg_temp.p66('m'))) = '23505'
            then 'PASS' else 'FAIL' end
  as "T3 Item161 a senior cannot make a senior, and cannot make a junior while the cap is full (prohibition)";
select case when pg_temp.as66('admin', format('select public.appoint_stand_in(%L, ''junior'')', pg_temp.p66('j'))) = '42501'
            then 'PASS' else 'FAIL' end
  as "T4 Item152 the admin does not appoint a junior directly (prohibition)";

-- ---- one senior cannot act on the other ----
select case when pg_temp.as66('s1', format('update public.profiles set status = ''suspended'' where id = %L', pg_temp.p66('s2'))) = '42501'
             and pg_temp.as66('s2', format('update public.profiles set status = ''suspended'' where id = %L', pg_temp.p66('s1'))) = '42501'
             and pg_temp.as66('s1', format('select public.demote_stand_in(%L)', pg_temp.p66('s2'))) = '42501'
             and pg_temp.as66('s2', format('select public.demote_stand_in(%L)', pg_temp.p66('s1'))) = '42501'
             and pg_temp.q66('s1', format('public.authorize_member_delete(%L)', pg_temp.p66('s2'))) = 'ERR 42501'
             and pg_temp.q66('s2', format('public.authorize_member_delete(%L)', pg_temp.p66('s1'))) = 'ERR 42501'
             and pg_temp.as66('s1', format('select public.soft_remove_member(%L, ''test reason'')', pg_temp.p66('s2'))) = '42501'
             and (select count(*) from public.profiles where operator_tier = 'senior' and status = 'approved') = 2
            then 'PASS' else 'FAIL' end
  as "T5 Item161 one senior cannot suspend, demote or delete the other (prohibition)";
select case when pg_temp.q66('s1', format('public.authorize_recovery_link(%L)', 'h-s2@example.invalid')) = 'ERR 42501'
            then 'PASS' else 'FAIL' end
  as "T6 Item157 a senior cannot make a recovery link for the other senior";

-- the admin demotes one senior; the senior then makes the junior
select pg_temp.as66('admin', format('select public.demote_stand_in(%L)', pg_temp.p66('s2')));
create temp table r7 as select pg_temp.as66('s1', format('select public.appoint_stand_in(%L, ''junior'')', pg_temp.p66('j'))) as r;
select case when (select r from r7) = 'ok'
             and (select operator_tier from public.profiles where email = 'h-j@example.invalid') = 'junior'
             and pg_temp.as66('admin', format('select public.appoint_stand_in(%L, ''senior'')', pg_temp.p66('s2'))) = '23505'
            then 'PASS' else 'FAIL' end
  as "T7 Item153 admin + 1 senior + 1 junior is the other shape; then the cap is full again";

-- ---- the 30-day hold ----
select case when pg_temp.q66('s1', format('(public.authorize_member_delete(%L))->>''hard''', pg_temp.p66('m'))) = 'false'
             and pg_temp.q66('admin', format('(public.authorize_member_delete(%L))->>''hard''', pg_temp.p66('m'))) = 'true'
            then 'PASS' else 'FAIL' end
  as "T8 Item156 the admin's delete is instant and final (hard); a senior's goes through the hold";
select case when pg_temp.as66('j', format('select public.soft_remove_member(%L, ''test reason'')', pg_temp.p66('m'))) = '42501'
             and pg_temp.as66('m2', format('select public.soft_remove_member(%L, ''test reason'')', pg_temp.p66('m'))) = '42501'
             and pg_temp.as66('admin', format('select public.soft_remove_member(%L, ''test reason'')', pg_temp.p66('m'))) = '42501'
             and (select status from public.profiles where email = 'h-m@example.invalid') = 'approved'
            then 'PASS' else 'FAIL' end
  as "T9 Item156 a junior and a member cannot delete a member, and the admin does not use the hold (prohibition)";
create temp table r10 as select pg_temp.as66('s1', format('select public.soft_remove_member(%L, ''test reason'')', pg_temp.p66('m'))) as r;
select case when (select r from r10) = 'ok'
             and (select status from public.profiles where email = 'h-m@example.invalid') = 'removed'
             and (select removed_prev_status from public.profiles where email = 'h-m@example.invalid') = 'approved'
            then 'PASS' else 'FAIL' end
  as "T10 Item162 a senior's delete puts the member on hold at once";
select case when pg_temp.q66('s1', format('(select count(*) from public.profiles where id = %L)', pg_temp.p66('m'))) = '0'
             and pg_temp.q66('j', format('(select count(*) from public.profiles where id = %L)', pg_temp.p66('m'))) = '0'
             and pg_temp.q66('admin', format('(select count(*) from public.profiles where id = %L)', pg_temp.p66('m'))) = '1'
            then 'PASS' else 'FAIL' end
  as "T11 Item162 only the admin can see a member on hold; to a senior and a junior the profile is gone";
create temp table r12 as select pg_temp.as66('s1', format('update public.profiles set status = ''approved'' where id = %L', pg_temp.p66('m'))) as r;
select case when (select status from public.profiles where email = 'h-m@example.invalid') = 'removed'
             and pg_temp.as66('admin', format('update public.profiles set status = ''approved'' where id = %L', pg_temp.p66('m'))) = '42501'
             and pg_temp.as66('s1', format('update public.profiles set status = ''removed'' where id = %L', pg_temp.p66('m2'))) = '42501'
             and (select status from public.profiles where email = 'h-m2@example.invalid') = 'approved'
            then 'PASS' else 'FAIL' end
  as "T12 Item162 nobody can bring a member back, or put one on hold, by a direct write (prohibition)";
select case when pg_temp.see66('m2') = '0/0/0' and pg_temp.see66('s1') = '0/0/0' and pg_temp.see66('j') = '0/0/0' and pg_temp.see66('admin') = '1/1/1'
            then 'PASS' else 'FAIL' end
  as "T21 Item164 a member on hold: their listing is gone for other members and every Operator but the admin, in the feed, the text and the table (prohibition)";
create function pg_temp.rows66(p_k text, p_stmt text) returns text
language plpgsql as $$
declare v_uid uuid; v_n bigint;
begin
  select uid into v_uid from t66 where k = p_k;
  perform set_config('test.uid', v_uid::text, true);
  set local role authenticated;
  execute p_stmt;
  get diagnostics v_n = row_count;
  reset role;
  perform set_config('test.uid', '', true);
  return v_n::text;
exception when others then
  return 'ERR ' || sqlstate;
end $$;
select case when pg_temp.rows66('s1', format('update public.listings set commodity = commodity where id = %L', (select id from l66))) = '0'
             and pg_temp.rows66('j', format('update public.listings set commodity = commodity where id = %L', (select id from l66))) = '0'
             and pg_temp.rows66('m2', format('update public.listings set commodity = commodity where id = %L', (select id from l66))) = '0'
             and pg_temp.rows66('s1', format('delete from public.listings where id = %L', (select id from l66))) = '0'
             and pg_temp.rows66('j', format('delete from public.listings where id = %L', (select id from l66))) = '0'
             and pg_temp.rows66('m2', format('delete from public.listings where id = %L', (select id from l66))) = '0'
             and pg_temp.rows66('admin', format('update public.listings set commodity = commodity where id = %L', (select id from l66))) = '1'
            then 'PASS' else 'FAIL' end
  as "T24 Item164 a member on hold: no non-admin Operator and no other member can change or delete their listing by id; the admin can (prohibition)";
select case when pg_temp.q66('s1', 'public.authorize_recovery_link(''h-m@example.invalid'')') = 'null'
             and pg_temp.q66('j', 'public.authorize_recovery_link(''h-m@example.invalid'')') = 'null'
             and pg_temp.q66('admin', 'public.authorize_recovery_link(''h-m@example.invalid'')') = pg_temp.p66('m')::text
            then 'PASS' else 'FAIL' end
  as "T25 Item164 a senior or junior asking for a recovery link for a member on hold learns nothing; the admin gets the member (prohibition)";
select case when pg_temp.q66('s1', format('public.authorize_member_delete(%L)', pg_temp.p66('m'))) = 'ERR 22023'
             and pg_temp.q66('admin', format('(public.authorize_member_delete(%L))->>''hard''', pg_temp.p66('m'))) = 'true'
            then 'PASS' else 'FAIL' end
  as "T13 Item162 a senior asking about a member on hold gets 'no such member'; the admin can still delete it for good";
select case when pg_temp.as66('s1', format('select public.restore_member(%L)', pg_temp.p66('m'))) = '42501'
             and pg_temp.as66('j', format('select public.restore_member(%L)', pg_temp.p66('m'))) = '42501'
             and pg_temp.as66('m2', format('select public.restore_member(%L)', pg_temp.p66('m'))) = '42501'
             and (select status from public.profiles where email = 'h-m@example.invalid') = 'removed'
            then 'PASS' else 'FAIL' end
  as "T14 Item162 nobody but the admin can restore a member (prohibition)";
select case when exists (select 1 from public.activity_log where action = 'member_deleted' and details->>'profile' = (select id::text from public.profiles where email = 'h-m@example.invalid'))
             and pg_temp.q66('s1', 'select count(*) from public.activity_log where action = ''member_deleted''') ~ '^[1-9]'
            then 'PASS' else 'FAIL' end
  as "T15 Item156 a senior's delete is logged as 'member_deleted', the same words as the admin's, and the senior can read it";
create temp table r16 as select pg_temp.as66('admin', format('select public.restore_member(%L)', pg_temp.p66('m'))) as r;
select case when (select r from r16) = 'ok'
             and (select status || ':' || coalesce(removed_at::text, '-') from public.profiles where email = 'h-m@example.invalid') = 'approved:-'
             and pg_temp.q66('s1', format('(select count(*) from public.profiles where id = %L)', pg_temp.p66('m'))) = '1'
            then 'PASS' else 'FAIL' end
  as "T16 Item162 the admin restores a member within 30 days, as they were";
create temp table see22 as select pg_temp.see66('m2') as m2, pg_temp.see66('s1') as s1, pg_temp.see66('j') as j, pg_temp.see66('admin') as ad;
select case when (select m2 from see22) = '1/1/0' and (select s1 from see22) = '1/1/1' and (select j from see22) = '1/1/1' and (select ad from see22) = '1/1/1'
            then 'PASS' else 'FAIL' end
  as "T22 Item164 after the admin restores the member, everybody sees the listing again, with no data changed";
select case when pg_temp.q66('s1', 'select count(*) from public.activity_log where action = ''member_restored''') = '0'
             and pg_temp.q66('j', 'select count(*) from public.activity_log where action = ''member_restored''') = '0'
             and pg_temp.q66('admin', 'select count(*) from public.activity_log where action = ''member_restored''') = '1'
            then 'PASS' else 'FAIL' end
  as "T17 Item162 a restore leaves no trace a senior or junior can read (the log row is the admin's to see)";

-- the clock: after 30 days it is final
select pg_temp.as66('s1', format('select public.soft_remove_member(%L, ''test reason'')', pg_temp.p66('m')));
select pg_temp.as66('s1', format('select public.soft_remove_member(%L, ''test reason'')', pg_temp.p66('m2')));
update public.profiles set removed_at = now() - interval '31 days' where email = 'h-m@example.invalid';
update public.profiles set removed_at = now() - interval '29 days' where email = 'h-m2@example.invalid';
select case when pg_temp.as66('admin', format('select public.restore_member(%L)', pg_temp.p66('m'))) = '22023'
             and pg_temp.as66('admin', format('select public.restore_member(%L)', pg_temp.p66('m2'))) = 'ok'
            then 'PASS' else 'FAIL' end
  as "T18 Item163 after 30 days the admin can no longer restore; at 29 days still can";
select pg_temp.as66('s1', format('select public.soft_remove_member(%L, ''test reason'')', pg_temp.p66('m2')));
update public.profiles set removed_at = now() - interval '29 days' where email = 'h-m2@example.invalid';
create temp table r19 as select public.purge_removed_members() as n;
select case when (select n from r19) = 1
             and not exists (select 1 from auth.users where email = 'h-m@example.invalid')
             and not exists (select 1 from public.profiles where email = 'h-m@example.invalid')
             and exists (select 1 from public.profiles where email = 'h-m2@example.invalid' and status = 'removed')
            then 'PASS' else 'FAIL' end
  as "T19 Item163 after 30 days the purge removes the member and the login for good, and leaves one still on hold";
select case when not has_function_privilege('authenticated', 'public.profile_on_hold(uuid)', 'execute')
             and pg_temp.q66('m2', format('public.profile_on_hold_op(%L)', pg_temp.p66('m'))) = 'false'
            then 'PASS' else 'FAIL' end
  as "T23 Item164 a member cannot probe whether another member is on hold";
select case when not has_function_privilege('authenticated', 'public.purge_removed_members()', 'execute')
             and not has_function_privilege('anon', 'public.purge_removed_members()', 'execute')
             and has_function_privilege('service_role', 'public.purge_removed_members()', 'execute')
            then 'PASS' else 'FAIL' end
  as "T20 Item163 only service_role can run the purge";

-- ---- a senior acts only on the junior they appointed (owner, 19 Dec 2026) ----
select case when pg_temp.q66('s1', 'select appointed_by = (select id from public.profiles where email = ''h-s1@example.invalid'') from public.profiles where email = ''h-j@example.invalid''') = 'true'
             and pg_temp.q66('s1', format('public.authorize_recovery_link(%L)', 'h-j@example.invalid')) = pg_temp.p66('j')::text
             and pg_temp.q66('s1', format('(public.authorize_member_delete(%L))->>''hard''', pg_temp.p66('j'))) = 'false'
             and pg_temp.as66('s1', format('update public.profiles set status = ''suspended'' where id = %L', pg_temp.p66('j'))) = 'ok'
             and pg_temp.as66('s1', format('update public.profiles set status = ''approved'' where id = %L', pg_temp.p66('j'))) = 'ok'
            then 'PASS' else 'FAIL' end
  as "T26 Item165 a senior can suspend, reinstate, recovery-link and delete the junior they appointed themselves";
-- the appointing senior leaves; the admin appoints the other one: the junior is now the admin's alone
select pg_temp.as66('admin', format('select public.demote_stand_in(%L)', pg_temp.p66('s1')));
create temp table r27 as select pg_temp.as66('admin', format('select public.appoint_stand_in(%L, ''senior'')', pg_temp.p66('s2'))) as r;
select case when (select r from r27) = 'ok'
             and (select appointed_by is null from public.profiles where email = 'h-j@example.invalid')
             and pg_temp.as66('s2', format('select public.demote_stand_in(%L)', pg_temp.p66('j'))) = '42501'
             and pg_temp.as66('s2', format('update public.profiles set status = ''suspended'' where id = %L', pg_temp.p66('j'))) = '42501'
             and pg_temp.q66('s2', format('public.authorize_member_delete(%L)', pg_temp.p66('j'))) = 'ERR 42501'
             and pg_temp.as66('s2', format('select public.soft_remove_member(%L, ''test reason'')', pg_temp.p66('j'))) = '42501'
             and pg_temp.q66('s2', format('public.authorize_recovery_link(%L)', 'h-j@example.invalid')) = 'ERR 42501'
             and (select status from public.profiles where email = 'h-j@example.invalid') = 'approved'
            then 'PASS' else 'FAIL' end
  as "T27 Item165 a different senior, or any senior once the appointing senior is gone, cannot demote, suspend, delete or recovery-link that junior (prohibition)";
select case when pg_temp.q66('admin', format('public.authorize_recovery_link(%L)', 'h-j@example.invalid')) = pg_temp.p66('j')::text
             and pg_temp.q66('admin', format('(public.authorize_member_delete(%L))->>''hard''', pg_temp.p66('j'))) = 'true'
             and pg_temp.as66('admin', format('update public.profiles set status = ''suspended'' where id = %L', pg_temp.p66('j'))) = 'ok'
             and pg_temp.as66('admin', format('update public.profiles set status = ''approved'' where id = %L', pg_temp.p66('j'))) = 'ok'
             and pg_temp.as66('admin', format('select public.demote_stand_in(%L)', pg_temp.p66('j'))) = 'ok'
            then 'PASS' else 'FAIL' end
  as "T28 Item165 the admin can always act on any junior, whoever appointed them";


\echo 'done'
