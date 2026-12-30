-- 92_no_writer_code.sql
--
-- Proves sql/119 and its revert (owner, 30 Dec 2026: no glimpse of each other's id; Items 29 and 205).
-- CONTROL: under the revert the receiver of a forwarded message reads the writer's code again.

\set QUIET on
\set VERBOSITY terse
\pset pager off

\echo
\echo '=========== THE WRITER OF A MESSAGE STAYS UNKNOWN TO ITS RECEIVER ==========='

create temp table who92 (n text primary key, uid uuid, pid uuid);
grant all on who92 to public;
insert into who92 (n, uid) values ('a', '92000000-0000-0000-0000-000000000001'), ('b', '92000000-0000-0000-0000-000000000002'), ('op', '92000000-0000-0000-0000-000000000003');
select public.test_invite(n || '92@example.invalid') from who92;
insert into auth.users (id, email, raw_user_meta_data)
  select uid, n || '92@example.invalid', '{"first_name":"P","last_name":"Q","phone":"+32","country":"Chile","language":"en"}' from who92;
update who92 w set pid = p.id from public.profiles p where p.user_id = w.uid;
update public.profiles set status = 'approved' where id in (select pid from who92);
update public.profiles set role = 'operator' where id = (select pid from who92 where n = 'op');
select public.test_sign_approved();

insert into public.messages (id, sender_id, body, status) select '92000000-0000-0000-0000-0000000000a1', pid, 'T92 question', 'forwarded' from who92 where n = 'a';
insert into public.message_forward_log (message_id, operator_id, to_user_id)
  select '92000000-0000-0000-0000-0000000000a1', o.pid, b.pid from who92 o, who92 b where o.n = 'op' and b.n = 'b';
insert into public.messages (id, sender_id, body, status) select '92000000-0000-0000-0000-0000000000a2', pid, 'T92 from the Operator', 'forwarded' from who92 where n = 'op';

create function pg_temp.as92(p_who text, p_sql text) returns text language plpgsql as $$
declare v text; n int;
begin
  perform set_config('test.uid', (select uid::text from who92 where who92.n = p_who), true);
  execute 'set local role authenticated';
  begin
    if p_sql ~* '^\s*select' then execute p_sql into v;
    else execute p_sql; get diagnostics n = row_count; v := 'rows ' || n; end if;
  exception when others then v := sqlstate; end;
  execute 'reset role';
  perform set_config('test.uid', '', true);
  return v;
end $$;

select case when pg_temp.as92('b', $q$select body from public.messages where id = '92000000-0000-0000-0000-0000000000a1'$q$) = 'T92 question'
  then 'PASS' else 'FAIL' end as "T1 the receiver still reads the message";
select case when pg_temp.as92('b', 'select sender_id::text from public.messages limit 1') = '42501'
  then 'PASS' else 'FAIL' end as "T2 Item205 the receiver is refused the code of the writer";
select case when pg_temp.as92('b', 'select id::text from public.messages where sender_id is not null limit 1') = '42501'
  then 'PASS' else 'FAIL' end as "T3 Item205 nor can the receiver search by it";
select case when pg_temp.as92('b', 'select count(*)::text from public.operator_messages()') = '0' and pg_temp.as92('b', 'select public.operator_messages_waiting()::text') = '0'
  then 'PASS' else 'FAIL' end as "T4 Item205 the Operator's functions give a member nothing";
select case when pg_temp.as92('op', $q$select sender_id::text from public.operator_messages() where body = 'T92 question'$q$) = (select pid::text from who92 where n = 'a')
  then 'PASS' else 'FAIL' end as "T5 the Operator sees who wrote it";

create temp table w92 as select pg_temp.as92('op', 'select public.operator_messages_waiting()::text')::int n;
select case when pg_temp.as92('b', $q$insert into public.messages (sender_id, in_reply_to, body, status) select public.current_profile_id(), '92000000-0000-0000-0000-0000000000a1', 'T92 answer', 'pending_review'$q$) = 'rows 1'
  then 'PASS' else 'FAIL' end as "T6 a member can still write";
select case when pg_temp.as92('op', 'select public.operator_messages_waiting()::text')::int = (select n + 1 from w92)
  then 'PASS' else 'FAIL' end as "T7 a message for another member waits for the Operator";
insert into public.messages (sender_id, in_reply_to, body, status) select pid, '92000000-0000-0000-0000-0000000000a2', 'T92 to the Operator', 'pending_review' from who92 where n = 'b';
select case when pg_temp.as92('op', 'select public.operator_messages_waiting()::text')::int = (select n + 1 from w92)
  then 'PASS' else 'FAIL' end as "T8 an answer to the Operator does not count as waiting";
select case when pg_temp.as92('op', $q$update public.messages set status = 'forwarded' where body = 'T92 answer'$q$) = 'rows 1'
  then 'PASS' else 'FAIL' end as "T9 the Operator can still change the state of a message";

\i sql/revert/119_no_writer_code_revert.sql
select case when pg_temp.as92('b', $q$select sender_id::text from public.messages where body = 'T92 question'$q$) = (select pid::text from who92 where n = 'a')
  then 'PASS' else 'FAIL' end as "T10 CONTROL without sql/119 the receiver does read the code";
\i sql/119_no_writer_code.sql
\i sql/119_no_writer_code.sql
select case when pg_temp.as92('b', 'select sender_id::text from public.messages limit 1') = '42501'
  then 'PASS' else 'FAIL' end as "T11 applied twice, it holds";
\i sql/rls_policies.sql
select case when pg_temp.as92('b', 'select sender_id::text from public.messages limit 1') = '42501'
             and not has_column_privilege('authenticated', 'public.messages', 'body', 'update')
  then 'PASS' else 'FAIL' end as "T12 Item205 re-running sql/rls_policies.sql gives back neither the code nor the right to edit a message";

delete from public.messages where body like 'T92 %';
delete from auth.users where id in (select uid from who92);
