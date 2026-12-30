-- 96_leave_at_once.sql
--
-- Proves sql/124 and its revert (owner, 30 Dec 2026; Items 206 and 207): a member closes their own account, at once, and nobody approves it.
-- a = the member who leaves, b = the member at the other side of a's deal, c = leaves without a reason, s = suspended, op = the admin seat.
-- a and op have addresses that are not test addresses, so mail is queued.

\set QUIET on
\set VERBOSITY terse
\pset pager off

\echo
\echo '=========== A MEMBER LEAVES ==========='

\i sql/124_leave_at_once.sql
create temp table seats96 as select id, operator_tier from public.profiles where operator_tier is not null;
update public.profiles set operator_tier = null where operator_tier is not null;
create temp table who96 (n text primary key, uid uuid, email text, pid uuid);
grant all on who96 to public;
insert into who96 (n, uid, email) values ('a', '96000000-0000-0000-0000-000000000001', 'a96@member-96.test'), ('b', '96000000-0000-0000-0000-000000000002', 'b96@example.invalid'),
  ('c', '96000000-0000-0000-0000-000000000003', 'c96@example.invalid'), ('s', '96000000-0000-0000-0000-000000000004', 's96@example.invalid'), ('op', '96000000-0000-0000-0000-000000000005', 'op96@member-96.test');
select public.test_invite(email) from who96;
insert into auth.users (id, email, raw_user_meta_data)
  select uid, email, '{"first_name":"P","last_name":"Q","phone":"+32","country":"Chile","language":"en"}' from who96;
update who96 w set pid = p.id from public.profiles p where p.user_id = w.uid;
update public.profiles set status = 'approved' where id in (select pid from who96);
update public.profiles set role = 'operator', operator_tier = 'admin' where id = (select pid from who96 where n = 'op');
select public.test_sign_approved();
update public.profiles set status = 'suspended' where id = (select pid from who96 where n = 's');
insert into public.listings (id, user_id, type, reference_number, commodity, quantity, unit, status, incoterm)
  select '96000000-0000-0000-0000-0000000000a1', pid, 'sell', 'T96-A', 'Coffee', 1, 'MT', 'available', 'CIF' from who96 where n = 'a';
insert into public.deals (listing_id, listing_ref, owner_id, counterparty_id)
  select '96000000-0000-0000-0000-0000000000a1', 'T96-A', a.pid, b.pid from who96 a, who96 b where a.n = 'a' and b.n = 'b';
delete from public.email_outbox where to_email like '%96@%';

create function pg_temp.leave96(p_who text, p_reason text) returns text language plpgsql as $$
declare v text := 'done';
begin
  perform set_config('test.uid', (select uid::text from who96 where who96.n = p_who), true);
  execute 'set local role authenticated';
  begin
    perform public.close_my_account(p_reason);
  exception when others then v := sqlstate; end;
  execute 'reset role';
  perform set_config('test.uid', '', true);
  return v;
end $$;
create function pg_temp.here96(p_who text) returns boolean language sql as $$
  select exists (select 1 from auth.users u join who96 w on w.uid = u.id where w.n = p_who) and exists (select 1 from public.profiles p join who96 w on w.pid = p.id where w.n = p_who) $$;

select case when pg_temp.leave96('op', null) = '42501' and pg_temp.leave96('s', null) = '42501' and pg_temp.here96('op') and pg_temp.here96('s')
             and not has_function_privilege('anon', 'public.close_my_account(text)', 'execute')
  then 'PASS' else 'FAIL' end as "T1 an Operator, a suspended member and a visitor cannot use it";
select case when pg_temp.leave96('a', repeat('x', 501)) = '22023' and pg_temp.here96('a') and not exists (select 1 from public.closed_file_reasons where profile_id = (select pid from who96 where n = 'a'))
  then 'PASS' else 'FAIL' end as "T2 a reason that is too long closes nothing and leaves nothing behind";

create temp table left96 as select pg_temp.leave96('a', E'Retiring\nnext month') as answer;
select case when (select answer from left96) = 'done' and not exists (select 1 from auth.users where id = (select uid from who96 where n = 'a'))
             and not exists (select 1 from public.profiles where id = (select pid from who96 where n = 'a')) and not exists (select 1 from public.listings where reference_number = 'T96-A')
  then 'PASS' else 'FAIL ' || (select answer from left96) end as "T3 Item206 the member leaves at once, open deal or not: sign-in, profile and listings are gone";
select case when pg_temp.here96('b') and pg_temp.here96('c') and pg_temp.here96('s') and pg_temp.here96('op') then 'PASS' else 'FAIL' end as "T4 Item206 nobody else's account is touched";
select case when (select reason from public.closed_files where profile_id = (select pid from who96 where n = 'a'))
               ~ '^Closed at the member''s own request of \d\d/\d\d/\d{4}\.\nTheir reason: Retiring next month\nThe member closed the account\.$'
  then 'PASS' else 'FAIL' end as "T5 Item207 the closed file says first that the member closed it, with their reason";
select case when (select f.listings->0->>'reference_number' = 'T96-A' and f.deals->0->>'listing_ref' = 'T96-A' and f.deleted_by is null
                    from public.closed_files f where f.profile_id = (select pid from who96 where n = 'a'))
             and exists (select 1 from public.deals where listing_ref = 'T96-A' and counterparty_id = (select pid from who96 where n = 'b'))
  then 'PASS' else 'FAIL' end as "T6 Item207 the closed file holds the listing and the deal, and the deal file itself stays";
select case when (select count(*) from public.email_outbox where to_email = 'op96@member-96.test' and subject = 'A member has closed their account') = 1
             and not exists (select 1 from public.email_outbox where to_email = 'op96@member-96.test' and body_text ~* 'a96|retiring')
  then 'PASS' else 'FAIL' end as "T7 the Operator is informed by one e-mail, without the name or the reason";
select case when exists (select 1 from public.activity_log where action = 'member_closed_account' and details->>'profile' = (select pid::text from who96 where n = 'a'))
  then 'PASS' else 'FAIL' end as "T8 the log says who closed what";

do $$ begin perform set_config('test.uid', (select uid::text from who96 where n = 'b'), false); end $$;
create function pg_temp.edit96() returns text language plpgsql as $$ begin delete from public.activity_log; return 'deleted'; exception when others then return sqlstate; end $$;
select case when pg_temp.edit96() = '42501' then 'PASS' else 'FAIL' end as "T14 the activity log stays locked for everybody who is signed in, after somebody has left";
do $$ begin perform set_config('test.uid', '', false); end $$;

create temp table leftc96 as select pg_temp.leave96('c', '  ') as answer;
select case when (select answer from leftc96) = 'done' and (select reason from public.closed_files where profile_id = (select pid from who96 where n = 'c')) !~ 'Their reason'
             and (select count(*) from public.email_outbox where to_email = 'op96@member-96.test') = 1
  then 'PASS' else 'FAIL' end as "T9 without a reason it works too, and a test address sends no mail";
insert into public.closed_file_reasons (profile_id, reason) select pid, 'False documents' from who96 where n = 's';
delete from auth.users where id = (select uid from who96 where n = 's');
select case when (select reason from public.closed_files where profile_id = (select pid from who96 where n = 's')) = 'False documents'
  then 'PASS' else 'FAIL' end as "T10 Item207 a member who was removed has no such line";

select case when to_regprocedure('public.request_account_closure(text)') is null and to_regprocedure('public.withdraw_account_closure()') is null
             and not exists (select 1 from public.email_templates where template_key = 'operator_closure_request')
  then 'PASS' else 'FAIL' end as "T11 Item206 the request that waited for the Operator is gone";
\i sql/revert/124_leave_at_once_revert.sql
select case when to_regprocedure('public.close_my_account(text)') is null and to_regprocedure('public.request_account_closure(text)') is not null and to_regprocedure('public.withdraw_account_closure()') is not null
             and has_function_privilege('authenticated', 'public.request_account_closure(text)', 'execute') and not has_function_privilege('anon', 'public.request_account_closure(text)', 'execute')
             and (select count(*) from public.email_templates where template_key in ('operator_closure_request', 'operator_member_left')) = 1
  then 'PASS' else 'FAIL' end as "T12 the revert brings the old functions back";
\i sql/124_leave_at_once.sql
\i sql/124_leave_at_once.sql
select case when to_regprocedure('public.close_my_account(text)') is not null and (select count(*) from public.email_templates where template_key = 'operator_member_left') = 1
  then 'PASS' else 'FAIL' end as "T13 applied twice, it is back";

delete from public.deals where listing_ref = 'T96-A';
delete from public.closed_files where profile_id in (select pid from who96);
delete from public.activity_log where action = 'member_closed_account';
delete from public.email_outbox where to_email like '%96@%';
update public.profiles set operator_tier = null, role = 'participant' where id in (select pid from who96);
delete from auth.users where id in (select uid from who96);
update public.profiles p set operator_tier = s.operator_tier from seats96 s where p.id = s.id;
