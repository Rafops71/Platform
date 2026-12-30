-- 94_close_my_account.sql
--
-- Proves sql/121 and its revert (owner, 30 Dec 2026; Items 206 and 207): a member asks to close their account; nothing closes by itself.
-- a = the member who asks, b = another member, op = the admin seat. a and op have addresses that are not test addresses, so mail is queued.

\set QUIET on
\set VERBOSITY terse
\pset pager off

\echo
\echo '=========== CLOSE MY ACCOUNT ==========='

\i sql/121_close_my_account.sql
-- (tests/91 puts sql/118's version of keep_closed_file() back, so this file loads its own first)
create temp table seats94 as select id, operator_tier from public.profiles where operator_tier is not null;
update public.profiles set operator_tier = null where operator_tier is not null;
create temp table who94 (n text primary key, uid uuid, email text, pid uuid);
grant all on who94 to public;
insert into who94 (n, uid, email) values ('a', '94000000-0000-0000-0000-000000000001', 'a94@member-94.test'), ('b', '94000000-0000-0000-0000-000000000002', 'b94@example.invalid'),
  ('op', '94000000-0000-0000-0000-000000000003', 'op94@member-94.test'), ('sen', '94000000-0000-0000-0000-000000000004', 'sen94@example.invalid');
select public.test_invite(email) from who94;
insert into auth.users (id, email, raw_user_meta_data)
  select uid, email, '{"first_name":"P","last_name":"Q","phone":"+32","country":"Chile","language":"en"}' from who94;
update who94 w set pid = p.id from public.profiles p where p.user_id = w.uid;
update public.profiles set status = 'approved' where id in (select pid from who94);
update public.profiles set role = 'operator', operator_tier = 'admin' where id = (select pid from who94 where n = 'op');
update public.profiles set role = 'operator', operator_tier = 'senior' where id = (select pid from who94 where n = 'sen');
select public.test_sign_approved();
delete from public.email_outbox where to_email like '%94@%';

create function pg_temp.as94(p_who text, p_sql text) returns text language plpgsql as $$
declare v text; n int;
begin
  perform set_config('test.uid', (select uid::text from who94 where who94.n = p_who), true);
  execute 'set local role authenticated';
  begin
    if p_sql ~* '^\s*select' then execute p_sql into v;
    else execute p_sql; get diagnostics n = row_count; v := 'rows ' || n; end if;
  exception when others then v := sqlstate; end;
  execute 'reset role';
  perform set_config('test.uid', '', true);
  return v;
end $$;
create function pg_temp.mails94() returns bigint language sql as $$ select count(*) from public.email_outbox where to_email = 'op94@member-94.test' and subject = 'A member asks to close their account' $$;
create function pg_temp.open94(p_who text) returns text language sql as $$ select pg_temp.as94(p_who, 'select count(*)::text from public.account_closure_requests where withdrawn_at is null and profile_id = ''' || (select pid from who94 where n = 'a') || '''') $$;

select case when pg_temp.as94('a', $q$select (public.request_account_closure(E'Retiring\nnext month') is not null)::text$q$) = 'true' and pg_temp.open94('a') = '1'
  then 'PASS' else 'FAIL' end as "T1 Item206 a member asks, and sees their request";
select case when (select status from public.profiles where id = (select pid from who94 where n = 'a')) = 'approved'
             and exists (select 1 from auth.users where id = (select uid from who94 where n = 'a'))
  then 'PASS' else 'FAIL' end as "T2 Item206 the request closes nothing";
select case when pg_temp.mails94() = 1 and not exists (select 1 from public.email_outbox where to_email = 'op94@member-94.test' and body_text ~* 'a94|retiring')
  then 'PASS' else 'FAIL' end as "T3 the Operator gets one e-mail, without the member's name or reason";
create temp table again94 as select pg_temp.as94('a', 'select public.request_account_closure(''again'')::text');
select case when pg_temp.mails94() = 1 and (select reason from public.account_closure_requests where profile_id = (select pid from who94 where n = 'a')) = 'Retiring next month'
  then 'PASS' else 'FAIL' end as "T4 pressing twice changes nothing and sends no second e-mail";
select case when pg_temp.open94('op') = '1' and pg_temp.open94('b') = '0'
  then 'PASS' else 'FAIL' end as "T5 Item206 the Operator sees the request, another member does not";
select case when pg_temp.as94('b', 'select public.withdraw_account_closure()::text') is not distinct from '' and pg_temp.open94('a') = '1'
             and pg_temp.as94('b', 'delete from public.account_closure_requests') = '42501'
             and pg_temp.as94('b', 'insert into public.account_closure_requests (profile_id) select pid from who94 where n = ''b''') = '42501'
             and pg_temp.as94('b', 'update public.account_closure_requests set withdrawn_at = now()') = '42501'
  then 'PASS' else 'FAIL' end as "T6 Item206 nobody asks or withdraws for somebody else";
select case when pg_temp.as94('op', 'select public.request_account_closure()::text') = '42501' and not has_function_privilege('anon', 'public.request_account_closure(text)', 'execute')
  then 'PASS' else 'FAIL' end as "T7 an Operator and a visitor cannot ask";
select case when pg_temp.as94('a', 'select public.withdraw_account_closure()::text') is not distinct from '' and pg_temp.open94('a') = '0' and pg_temp.open94('op') = '0'
  then 'PASS' else 'FAIL' end as "T8 Item206 the member withdraws the request";
select case when pg_temp.as94('a', 'select (public.request_account_closure(repeat(''x'', 501)) is null)::text') = '22023'
             and pg_temp.as94('a', 'select (public.request_account_closure('' '') is not null)::text') = 'true' and pg_temp.open94('op') = '1' and pg_temp.mails94() = 1
  then 'PASS' else 'FAIL' end as "T9 asking again works without a reason, and within the hour sends no new e-mail";

update public.profiles set status = 'suspended' where id = (select pid from who94 where n = 'b');
select case when pg_temp.as94('b', 'select public.request_account_closure()::text') = '42501' then 'PASS' else 'FAIL' end as "T10 a suspended member is refused";

begin;
do $$ begin perform set_config('myplatform.stand_in_change', 'on', true); end $$;
update public.profiles set status = 'removed', removed_prev_status = 'approved', removed_at = now(), removed_reason = 'hold 94', removed_by = (select pid from who94 where n = 'sen') where id = (select pid from who94 where n = 'a');
do $$ begin perform set_config('myplatform.stand_in_change', 'off', true); end $$;
select case when pg_temp.open94('sen') = '0' and pg_temp.open94('op') = '1' then 'PASS' else 'FAIL' end as "T11 of a member on hold a stand-in finds no request, the admin does";
rollback;

update public.account_closure_requests set reason = 'Retiring next month' where profile_id = (select pid from who94 where n = 'a');
insert into public.closed_file_reasons (profile_id, reason, noted_by) select a.pid, 'you asked us to close your account', o.pid from who94 a, who94 o where a.n = 'a' and o.n = 'op';
delete from auth.users where id = (select uid from who94 where n = 'a');
select case when (select reason from public.closed_files where profile_id = (select pid from who94 where n = 'a'))
               ~ '^Closed at the member''s own request of \d\d/\d\d/\d{4}\.\nTheir reason: Retiring next month\nyou asked us to close your account$'
             and not exists (select 1 from public.account_closure_requests where profile_id = (select pid from who94 where n = 'a'))
  then 'PASS' else 'FAIL' end as "T12 Item207 the closed file says first that the member asked for it";
insert into public.closed_file_reasons (profile_id, reason) select pid, 'False documents' from who94 where n = 'b';
delete from auth.users where id = (select uid from who94 where n = 'b');
select case when (select reason from public.closed_files where profile_id = (select pid from who94 where n = 'b')) = 'False documents'
  then 'PASS' else 'FAIL' end as "T13 Item207 a member who did not ask has no such line";

\i sql/revert/121_close_my_account_revert.sql
select case when to_regclass('public.account_closure_requests') is null and to_regprocedure('public.request_account_closure(text)') is null
             and pg_get_functiondef('public.keep_closed_file()'::regprocedure) not like '%own request%'
  then 'PASS' else 'FAIL' end as "T14 the revert takes it all away";
\i sql/121_close_my_account.sql
\i sql/121_close_my_account.sql
select case when to_regclass('public.account_closure_requests') is not null and pg_get_functiondef('public.keep_closed_file()'::regprocedure) like '%own request%'
             and (select count(*) from public.email_templates where template_key = 'operator_closure_request') = 1
  then 'PASS' else 'FAIL' end as "T15 applied twice, it is back";

delete from public.closed_files where profile_id in (select pid from who94);
delete from public.email_outbox where to_email like '%94@%';
update public.profiles set operator_tier = null, role = 'participant' where id in (select pid from who94);
delete from auth.users where id in (select uid from who94);
update public.profiles p set operator_tier = s.operator_tier from seats94 s where p.id = s.id;
