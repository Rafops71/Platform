-- 89_ignore_reason.sql
--
-- Proves sql/116 and its revert (Item 201): an approved Operator can record why a message was ignored; nobody else can, and no member reads it.

\set QUIET on
\pset pager off

\echo
\echo '=========== IGNORE NEEDS A REASON ==========='

select public.test_invite('ign-member@example.invalid');
insert into auth.users (id, email, raw_user_meta_data)
values ('10990000-0000-4000-8000-00000000089a'::uuid, 'ign-member@example.invalid', jsonb_build_object('first_name', 'Mia', 'last_name', 'Member'));
select public.test_invite('ign-op@example.invalid');
insert into auth.users (id, email, raw_user_meta_data)
values ('10990000-0000-4000-8000-00000000089b'::uuid, 'ign-op@example.invalid', jsonb_build_object('first_name', 'Olu', 'last_name', 'Operator'));
update public.profiles set status = 'approved' where user_id = '10990000-0000-4000-8000-00000000089a'::uuid;
update public.profiles set role = 'operator', status = 'approved' where user_id = '10990000-0000-4000-8000-00000000089b'::uuid;
create temp table t89 as select pg_get_functiondef('public.record_activity(text,jsonb)'::regprocedure) as f;
create temp table t89_r (name text, v text);
grant all on t89_r to authenticated;

set role authenticated; set "test.uid" = '10990000-0000-4000-8000-00000000089b';
select public.record_activity('message_ignored', '{"t":"89","reason":"respect"}'::jsonb);
reset role; reset "test.uid";
select case when count(*) = 1 and min(details->>'reason') = 'respect' then 'PASS' else 'FAIL ' || count(*) end
  as "T1 an approved Operator records why a message was ignored"
from public.activity_log where action = 'message_ignored' and details->>'t' = '89';

set role authenticated; set "test.uid" = '10990000-0000-4000-8000-00000000089a';
do $$ begin
  begin perform public.record_activity('message_ignored', '{"t":"89"}'::jsonb); insert into t89_r values ('member', 'written');
  exception when others then insert into t89_r values ('member', sqlstate); end;
end $$;
insert into t89_r select 'reads', count(*)::text from public.activity_log where action = 'message_ignored';
reset role; reset "test.uid";
select case when v = '22023' then 'PASS' else 'FAIL ' || v end as "T2 a member cannot record it" from t89_r where name = 'member';
select case when v = '0' then 'PASS' else 'FAIL ' || v end as "T3 a member cannot read the reason" from t89_r where name = 'reads';

\i sql/revert/116_ignore_reason_revert.sql
select case when f not like '%message_ignored%' and f like '%message_rewrite_requested%' and f like '%message_reconcile_requested%' then 'PASS' else 'FAIL' end
  as "T4 the revert takes only the new name out"
from (select pg_get_functiondef('public.record_activity(text,jsonb)'::regprocedure) as f) x;
select case when count(*) = 1 then 'PASS' else 'FAIL ' || count(*) end as "T5 the revert keeps the lines already logged"
from public.activity_log where action = 'message_ignored' and details->>'t' = '89';
\i sql/116_ignore_reason.sql
\i sql/116_ignore_reason.sql
select case when pg_get_functiondef('public.record_activity(text,jsonb)'::regprocedure) = (select f from t89) then 'PASS' else 'FAIL' end
  as "T6 applied again, twice, it is exactly the same";

delete from public.activity_log where details->>'t' = '89';
