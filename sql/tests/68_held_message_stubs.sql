-- 68_held_message_stubs.sql
--
-- Proves sql/095_held_message_stubs.sql (owner, 19 Dec 2026; docs/AGREED-2026-12-19-stand-in-operators.md), Item167:
--   * a message from a member on hold is hidden from every plain member and every stand-in, the forward recipient included;
--     the admin still sees it;
--   * the admin's restore of that member brings the message back for everyone who could see it before;
--   * a member who was forwarded such a message gets a placeholder (my_held_message_stubs): the id, the listing and the date,
--     and nothing else (no body, no subject, no sender);
--   * the admin gets no placeholder, and a member who was not forwarded the message gets none.
-- Accounts: g68-admin (admin), g68-s1 (senior, appointed by the admin), g68-j (junior, appointed by g68-s1 as in test 66),
-- g68-m (the member who sends the message and is put on hold by g68-s1 with soft_remove_member), g68-r (a plain member, forwarded
-- the message), g68-m2 (a plain member, the control: not forwarded).
-- The accounts are named g68- and not g-: the suites share one database, and test 67 owns the g- accounts.
-- Every assertion compares snapshots taken at the right moment (before the hold, on hold, after the restore), as test 67 does.

\set QUIET on
\pset pager off

\echo
\echo '=========== HELD MESSAGE STUBS: A MESSAGE FROM A MEMBER ON HOLD ==========='

-- the newest migration, put back over the older ones that tests 52 to 64 re-apply (as test 67 does with 094)
\i sql/095_held_message_stubs.sql

create temp table t68 (k text primary key, uid uuid, pid uuid);
create temp table snap68 (k text primary key, v text);
create temp table m68 (id uuid, listing_id uuid);
create function pg_temp.p68(p_k text) returns uuid language sql stable as $$ select pid from t68 where k = p_k $$;
create function pg_temp.as68(p_k text, p_stmt text) returns text
language plpgsql as $$
declare v_uid uuid;
begin
  if p_k is not null then
    select uid into v_uid from t68 where k = p_k;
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
create function pg_temp.q68(p_k text, p_expr text) returns text
language plpgsql as $$
declare v_uid uuid; v_out text;
begin
  select uid into v_uid from t68 where k = p_k;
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

select public.test_invite('g68-admin@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('68680000-0068-4068-8068-000000000001'::uuid, 'g68-admin@example.invalid', jsonb_build_object('first_name','Gil','last_name','Admin'));
select public.test_invite('g68-s1@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('68680000-0068-4068-8068-000000000002'::uuid, 'g68-s1@example.invalid', jsonb_build_object('first_name','Sam','last_name','One'));
select public.test_invite('g68-j@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('68680000-0068-4068-8068-000000000003'::uuid, 'g68-j@example.invalid', jsonb_build_object('first_name','Jay','last_name','Junior'));
select public.test_invite('g68-m@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('68680000-0068-4068-8068-000000000004'::uuid, 'g68-m@example.invalid', jsonb_build_object('first_name','Mo','last_name','Member'));
select public.test_invite('g68-r@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('68680000-0068-4068-8068-000000000005'::uuid, 'g68-r@example.invalid', jsonb_build_object('first_name','Ro','last_name','Recipient'));
select public.test_invite('g68-m2@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('68680000-0068-4068-8068-000000000006'::uuid, 'g68-m2@example.invalid', jsonb_build_object('first_name','Mel','last_name','Control'));
update public.profiles set status = 'approved' where email like 'g68-%@example.invalid';
insert into t68 select regexp_replace(split_part(email, '@', 1), '^g68-', ''), user_id, id from public.profiles where email like 'g68-%@example.invalid';
grant all on t68 to authenticated;
update public.profiles set role = 'operator', operator_tier = 'admin' where email = 'g68-admin@example.invalid';
select public.test_sign_approved();

-- seats: the admin appoints one senior; that senior appoints the junior (as test 66, T1 and T7)
create temp table r68a as select pg_temp.as68('admin', format('select public.appoint_stand_in(%L, ''senior'')', pg_temp.p68('s1'))) as r;
create temp table r68b as select pg_temp.as68('s1', format('select public.appoint_stand_in(%L, ''junior'')', pg_temp.p68('j'))) as r;

-- one live listing of the member who will be put on hold (as test 67)
insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, specification, status, reference_number, poster_role, principal_kind, docs_seen, docs_showable, truth_confirmed)
 select id, 'sell', 'Nickel Cathodes', 50, 'MT', 'FOB', 'Peru', 'Ni 99.8%', 'available', public.next_reference('sell'), 'principal', 'producer', 'held', 'on_request', true
 from public.profiles where email = 'g68-m@example.invalid';
select public.test_release_listings();
create temp table l68 as select id from public.listings where user_id = (select id from public.profiles where email = 'g68-m@example.invalid');

-- a message from the member (as test 67, the subject and listing columns)
insert into public.messages (sender_id, listing_id, subject, body)
select m.id, (select id from l68), 'G68 probe subject', 'G68 message from the member who goes on hold'
  from public.profiles m where m.email = 'g68-m@example.invalid';
insert into m68 select id, listing_id from public.messages where subject = 'G68 probe subject';

-- the admin forwards that message to the plain member g68-r (a direct insert, as tests 01 and 21 do)
insert into public.message_forward_log (message_id, operator_id, to_user_id)
select (select id from m68), a.id, r.id
  from public.profiles a, public.profiles r
 where a.email = 'g68-admin@example.invalid' and r.email = 'g68-r@example.invalid';

-- ---------------------------------------------------------------- baseline: before the hold
insert into snap68 values ('base_r', pg_temp.q68('r', format('(select count(*) from public.messages where subject = %L)', 'G68 probe subject')));
insert into snap68 values ('base_stub_r', pg_temp.q68('r', '(select count(*) from public.my_held_message_stubs())'));
insert into snap68 values ('base_s1', pg_temp.q68('s1', format('(select count(*) from public.messages where subject = %L)', 'G68 probe subject')));
insert into snap68 values ('base_j', pg_temp.q68('j', format('(select count(*) from public.messages where subject = %L)', 'G68 probe subject')));

-- ---------------------------------------------------------------- the senior puts the member on hold
create temp table hold68 as select pg_temp.as68('s1', format('select public.soft_remove_member(%L, ''test reason'')', pg_temp.p68('m'))) as r;
insert into snap68 values ('hold_r', (select r from hold68));
insert into snap68 values ('hold_status', (select status from public.profiles where email = 'g68-m@example.invalid'));

-- ---------------------------------------------------------------- on hold: the message, the placeholder, the control
insert into snap68 values ('hold_msg_r', pg_temp.q68('r', format('(select count(*) from public.messages where subject = %L)', 'G68 probe subject')));
insert into snap68 values ('hold_msg_s1', pg_temp.q68('s1', format('(select count(*) from public.messages where subject = %L)', 'G68 probe subject')));
insert into snap68 values ('hold_msg_j', pg_temp.q68('j', format('(select count(*) from public.messages where subject = %L)', 'G68 probe subject')));
insert into snap68 values ('hold_msg_m2', pg_temp.q68('m2', format('(select count(*) from public.messages where subject = %L)', 'G68 probe subject')));
insert into snap68 values ('hold_msg_admin', pg_temp.q68('admin', format('(select count(*) from public.messages where subject = %L)', 'G68 probe subject')));

insert into snap68 values ('hold_stub_r', pg_temp.q68('r', '(select count(*) from public.my_held_message_stubs())'));
insert into snap68 values ('hold_stub_match_r', pg_temp.q68('r', format('(select count(*) = 1 and bool_and(s.id = %L and s.listing_id is not distinct from %L) from public.my_held_message_stubs() s)', (select id from m68), (select listing_id from m68))));
insert into snap68 values ('hold_stub_m2', pg_temp.q68('m2', '(select count(*) from public.my_held_message_stubs())'));
insert into snap68 values ('hold_stub_admin', pg_temp.q68('admin', '(select count(*) from public.my_held_message_stubs())'));

-- the placeholder has exactly the three columns: no body, no subject, no sender
insert into snap68 values ('stub_cols', (select (proargnames = array['id','listing_id','created_at']::text[])::text from pg_proc where oid = 'public.my_held_message_stubs()'::regprocedure));

-- ---------------------------------------------------------------- the admin restores the member
insert into snap68 values ('restore_r', pg_temp.as68('admin', format('select public.restore_member(%L)', pg_temp.p68('m'))));
insert into snap68 values ('hold_status_after', (select status from public.profiles where email = 'g68-m@example.invalid'));

-- ---------------------------------------------------------------- after the restore: the message is back, the placeholder is not
insert into snap68 values ('after_r', pg_temp.q68('r', format('(select count(*) from public.messages where subject = %L)', 'G68 probe subject')));
insert into snap68 values ('after_stub_r', pg_temp.q68('r', '(select count(*) from public.my_held_message_stubs())'));
insert into snap68 values ('after_s1', pg_temp.q68('s1', format('(select count(*) from public.messages where subject = %L)', 'G68 probe subject')));
insert into snap68 values ('after_j', pg_temp.q68('j', format('(select count(*) from public.messages where subject = %L)', 'G68 probe subject')));
insert into snap68 values ('after_admin', pg_temp.q68('admin', format('(select count(*) from public.messages where subject = %L)', 'G68 probe subject')));

-- ---------------------------------------------------------------- the assertions (each one gives both ways)
select case when (select v from snap68 where k = 'hold_r') = 'ok'
             and (select v from snap68 where k = 'hold_status') = 'removed'
             and (select v from snap68 where k = 'base_r') = '1'
             and (select v from snap68 where k = 'hold_msg_r') = '0'
             and (select v from snap68 where k = 'restore_r') = 'ok'
             and (select v from snap68 where k = 'after_r') = '1'
            then 'PASS' else 'FAIL' end
  as "T1 Item167 a message from a member on hold is hidden from the plain member it was forwarded to, and shown to that member again after the admin restores the member (prohibition)";

select case when (select v from snap68 where k = 'base_stub_r') = '0'
             and (select v from snap68 where k = 'hold_stub_r') = '1'
             and (select v from snap68 where k = 'hold_stub_match_r') = 'true'
             and (select v from snap68 where k = 'after_stub_r') = '0'
            then 'PASS' else 'FAIL' end
  as "T2 Item167 a member who was forwarded a message from a member on hold gets exactly one placeholder (its id and listing), and none before the hold or after the restore";

select case when (select v from snap68 where k = 'stub_cols') = 'true'
            then 'PASS' else 'FAIL' end
  as "T3 Item167 the placeholder carries only id, listing_id and created_at: no body, no subject, no sender (prohibition)";

select case when (select v from snap68 where k = 'base_s1') = '1'
             and (select v from snap68 where k = 'base_j') = '1'
             and (select v from snap68 where k = 'hold_msg_s1') = '0'
             and (select v from snap68 where k = 'hold_msg_j') = '0'
             and (select v from snap68 where k = 'after_s1') = '1'
             and (select v from snap68 where k = 'after_j') = '1'
            then 'PASS' else 'FAIL' end
  as "T4 Item167 a message from a member on hold is hidden from a senior and a junior stand-in, and shown to them again after the admin restores the member (prohibition)";

select case when (select v from snap68 where k = 'hold_msg_admin') = '1'
             and (select v from snap68 where k = 'hold_stub_admin') = '0'
            then 'PASS' else 'FAIL' end
  as "T5 Item167 the admin still sees a message from a member on hold, and gets no placeholder for it (prohibition)";

select case when (select v from snap68 where k = 'hold_stub_m2') = '0'
             and (select v from snap68 where k = 'hold_msg_m2') = '0'
            then 'PASS' else 'FAIL' end
  as "T6 Item167 a member who was not forwarded a message from a member on hold gets no placeholder and no message (prohibition)";

\echo 'done'
