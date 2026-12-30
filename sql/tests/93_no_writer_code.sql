-- 93_no_writer_code.sql
--
-- Proves sql/120 and its revert (owner, 30 Dec 2026: no glimpse of each other's id; Items 29 and 205).
-- CONTROL: under the revert the receiver of a forwarded message reads the writer's code again.

\set QUIET on
\set VERBOSITY terse
\pset pager off

\echo
\echo '=========== THE WRITER OF A MESSAGE STAYS UNKNOWN TO ITS RECEIVER ==========='

create temp table who93 (n text primary key, uid uuid, pid uuid);
grant all on who93 to public;
insert into who93 (n, uid) values ('a', '93000000-0000-0000-0000-000000000001'), ('b', '93000000-0000-0000-0000-000000000002'), ('op', '93000000-0000-0000-0000-000000000003');
select public.test_invite(n || '93@example.invalid') from who93;
insert into auth.users (id, email, raw_user_meta_data)
  select uid, n || '93@example.invalid', '{"first_name":"P","last_name":"Q","phone":"+32","country":"Chile","language":"en"}' from who93;
update who93 w set pid = p.id from public.profiles p where p.user_id = w.uid;
update public.profiles set status = 'approved' where id in (select pid from who93);
update public.profiles set role = 'operator' where id = (select pid from who93 where n = 'op');
select public.test_sign_approved();

insert into public.messages (id, sender_id, body, status) select '93000000-0000-0000-0000-0000000000a1', pid, 'T93 question', 'forwarded' from who93 where n = 'a';
insert into public.message_forward_log (message_id, operator_id, to_user_id)
  select '93000000-0000-0000-0000-0000000000a1', o.pid, b.pid from who93 o, who93 b where o.n = 'op' and b.n = 'b';

create function pg_temp.as93(p_who text, p_sql text) returns text language plpgsql as $$
declare v text; n int;
begin
  perform set_config('test.uid', (select uid::text from who93 where who93.n = p_who), true);
  execute 'set local role authenticated';
  begin
    if p_sql ~* '^\s*select' then execute p_sql into v;
    else execute p_sql; get diagnostics n = row_count; v := 'rows ' || n; end if;
  exception when others then v := sqlstate; end;
  execute 'reset role';
  perform set_config('test.uid', '', true);
  return v;
end $$;

select case when pg_temp.as93('b', $q$select body from public.messages where id = '93000000-0000-0000-0000-0000000000a1'$q$) = 'T93 question'
  then 'PASS' else 'FAIL' end as "T1 the receiver still reads the message";
select case when pg_temp.as93('b', 'select sender_id::text from public.messages limit 1') = '42501'
  then 'PASS' else 'FAIL' end as "T2 Item205 the receiver is refused the code of the writer";
select case when pg_temp.as93('b', 'select id::text from public.messages where sender_id is not null limit 1') = '42501'
  then 'PASS' else 'FAIL' end as "T3 Item205 nor can the receiver search by it";
select case when pg_temp.as93('op', $q$select sender_id::text from public.operator_messages() where body = 'T93 question'$q$) = (select pid::text from who93 where n = 'a')
  then 'PASS' else 'FAIL' end as "T4 the Operator sees who wrote it";

select case when pg_temp.as93('b', $q$insert into public.messages (sender_id, in_reply_to, body, status) select public.current_profile_id(), '93000000-0000-0000-0000-0000000000a1', 'T93 answer', 'pending_review'$q$) = 'rows 1'
  then 'PASS' else 'FAIL' end as "T5 a member can still write";
\i sql/revert/120_no_writer_code_revert.sql
select case when pg_temp.as93('b', $q$select sender_id::text from public.messages where body = 'T93 question'$q$) = (select pid::text from who93 where n = 'a')
  then 'PASS' else 'FAIL' end as "T6 CONTROL without sql/120 the receiver does read the code";
\i sql/120_no_writer_code.sql
\i sql/120_no_writer_code.sql
select case when pg_temp.as93('b', 'select sender_id::text from public.messages limit 1') = '42501'
  then 'PASS' else 'FAIL' end as "T7 applied twice, it holds";
\i sql/rls_policies.sql
select case when pg_temp.as93('b', 'select sender_id::text from public.messages limit 1') = '42501'
             and not has_column_privilege('authenticated', 'public.messages', 'body', 'update')
  then 'PASS' else 'FAIL' end as "T8 Item205 re-running sql/rls_policies.sql gives back neither the code nor the right to edit a message";

delete from public.messages where body like 'T93 %';
delete from auth.users where id in (select uid from who93);
