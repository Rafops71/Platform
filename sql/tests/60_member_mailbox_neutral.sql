-- 60_member_mailbox_neutral.sql
--
-- Proves sql/088 and its revert (owner, 8 Dec 2026, Q1 = A): a member never reads the Operator-side status of their own sent messages.
--   * T1 reading the messages table as the sender returns none of their own sent rows (pending, ignored, on_hold, denied, replied);
--   * T2 my_sent_messages() returns them with only 'sent' or 'replied', and leaves a denied one out;
--   * T3 a message forwarded TO a member is still readable by that member from the table;
--   * T4 the Operator still reads every message;
--   * T5 a member can still send a message (insert needs no read access), and it appears through my_sent_messages();
--   * T6 the function returns no status column and shows nobody else's messages;
--   * T7 the revert gives the sender their rows back; applying 088 again closes it again.

\set QUIET on
\pset pager off

\echo
\echo '=========== MEMBER MAILBOX NEUTRAL ==========='

select public.test_invite('mb-a@example.invalid');
select public.test_invite('mb-b@example.invalid');
select public.test_invite('mb-op@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
 ('c6c6c6c6-0060-0060-0060-000000000001'::uuid, 'mb-a@example.invalid', jsonb_build_object('first_name','Ana','last_name','Sender','phone','+3200000600','country','Chile','language','en')),
 ('c6c6c6c6-0060-0060-0060-000000000002'::uuid, 'mb-b@example.invalid', jsonb_build_object('first_name','Ben','last_name','Receiver','phone','+3200000601','country','Chile','language','en')),
 ('c6c6c6c6-0060-0060-0060-000000000003'::uuid, 'mb-op@example.invalid', jsonb_build_object('first_name','Olu','last_name','Operator','phone','+3200000602','country','Chile','language','en'));
update public.profiles set status = 'approved' where email in ('mb-a@example.invalid','mb-b@example.invalid');
update public.profiles set role = 'operator', status = 'approved' where email = 'mb-op@example.invalid';
select public.test_sign_approved();

\i sql/088_member_mailbox_neutral.sql

insert into public.messages (sender_id, body, status)
select a.id, 'mb-' || s.st, s.st
from public.profiles a, (values ('pending_review'),('forwarded'),('ignored'),('on_hold'),('denied'),('replied')) s(st)
where a.email = 'mb-a@example.invalid';
-- Ben's own message, and an Operator message forwarded to Ana.
insert into public.messages (sender_id, body, status)
select id, 'mb-ben-own', 'pending_review' from public.profiles where email = 'mb-b@example.invalid';
insert into public.messages (sender_id, body, status)
select id, 'mb-op-to-ana', 'forwarded' from public.profiles where email = 'mb-op@example.invalid';
insert into public.message_forward_log (message_id, operator_id, to_user_id)
select m.id, o.id, a.id from public.messages m, public.profiles o, public.profiles a
 where m.body = 'mb-op-to-ana' and o.email = 'mb-op@example.invalid' and a.email = 'mb-a@example.invalid';

create temp table t60 (name text, n int, txt text);
grant all on t60 to authenticated;

set role authenticated; set test.uid = 'c6c6c6c6-0060-0060-0060-000000000001';
insert into t60 select 'a_table_own', count(*), null from public.messages where body like 'mb-%' and body not in ('mb-op-to-ana','mb-ben-own');
insert into t60 select 'a_table_fwd', count(*), null from public.messages where body = 'mb-op-to-ana';
insert into t60 select 'a_fn', count(*), string_agg(body || '=' || state, ',' order by body) from public.my_sent_messages();
insert into public.messages (sender_id, body, status) select id, 'mb-new', 'pending_review' from public.profiles where email = 'mb-a@example.invalid';
insert into t60 select 'a_fn_after', count(*), string_agg(body || '=' || state, ',' order by body) from public.my_sent_messages() where body = 'mb-new';
reset role; reset test.uid;
set role authenticated; set test.uid = 'c6c6c6c6-0060-0060-0060-000000000003';
insert into t60 select 'op_table', count(*), null from public.messages where body like 'mb-%';
reset role; reset test.uid;

select case when (select n from t60 where name = 'a_table_own') = 0 then 'PASS' else 'FAIL ' || (select n from t60 where name = 'a_table_own') end
  as "T1 a member reads none of their own sent messages from the table (no Ignored, On hold or Denied can leak)";
select case when (select txt from t60 where name = 'a_fn') = 'mb-forwarded=sent,mb-ignored=sent,mb-on_hold=sent,mb-pending_review=sent,mb-replied=replied'
            then 'PASS' else 'FAIL ' || coalesce((select txt from t60 where name = 'a_fn'), 'null') end
  as "T2 my_sent_messages shows only sent or replied, and leaves a denied message out";
select case when (select n from t60 where name = 'a_table_fwd') = 1 then 'PASS' else 'FAIL' end
  as "T3 a message forwarded to the member is still readable from the table";
select case when (select n from t60 where name = 'op_table') >= 9 then 'PASS' else 'FAIL ' || (select n from t60 where name = 'op_table') end
  as "T4 the Operator still reads every message";
select case when (select txt from t60 where name = 'a_fn_after') = 'mb-new=sent' then 'PASS' else 'FAIL' end
  as "T5 a member can still send a message, and it shows as sent";
select case when (select pg_get_function_result(p.oid) from pg_proc p where p.proname = 'my_sent_messages' and p.pronamespace = 'public'::regnamespace)
                  = 'TABLE(id uuid, listing_id uuid, subject text, body text, created_at timestamp with time zone, state text)'
              and not exists (select 1 from t60 where name = 'a_fn' and txt like '%mb-ben-own%') then 'PASS' else 'FAIL' end
  as "T6 the function returns no status column and nobody else's messages";

\i sql/revert/088_member_mailbox_neutral_revert.sql
set role authenticated; set test.uid = 'c6c6c6c6-0060-0060-0060-000000000001';
insert into t60 select 'a_table_reverted', count(*), null from public.messages where body in ('mb-ignored','mb-on_hold');
reset role; reset test.uid;
select case when (select n from t60 where name = 'a_table_reverted') = 2 and not exists (select 1 from pg_proc where proname = 'my_sent_messages')
            then 'PASS' else 'FAIL' end
  as "T7a the revert gives the sender their rows back and removes the function";
\i sql/088_member_mailbox_neutral.sql
set role authenticated; set test.uid = 'c6c6c6c6-0060-0060-0060-000000000001';
insert into t60 select 'a_table_again', count(*), null from public.messages where body in ('mb-ignored','mb-on_hold');
reset role; reset test.uid;
select case when (select n from t60 where name = 'a_table_again') = 0 then 'PASS' else 'FAIL' end
  as "T7b applying 088 again closes it again";
