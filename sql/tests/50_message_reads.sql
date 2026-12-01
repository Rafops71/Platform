-- 50_message_reads.sql
--
-- Proves sql/078 and its revert (owner, 1 Dec 2026; docs/AGREED-2026-11-30-listing-documents-lines.md items 25, 26, 30, 45):
--   * a member's unread count is the messages forwarded TO them with no read row, denied ones left out;
--   * recording a read lowers the count, and recording it twice is refused (one read, once);
--   * a member can record a read only as themselves, and only for a message they can see;
--   * a member never sees another member's read rows, and cannot change or delete them;
--   * the count of one member is not affected by another member's reads;
--   * anon cannot call the function;
--   * the revert drops the function and KEEPS the table and its rows; applying 078 again restores the function.
-- Ends with 078 applied, as the rest of the suite expects.

\set QUIET on
\pset pager off

\echo
\echo '=========== MESSAGE READS AND THE UNREAD COUNT ==========='

\i sql/078_message_reads.sql

select public.test_invite('mr-sender@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
 ('50500000-0050-4050-8050-00000000000a'::uuid, 'mr-sender@example.invalid', jsonb_build_object('first_name','Sven','last_name','Sender'));
select public.test_invite('mr-recip@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
 ('50500000-0050-4050-8050-00000000000b'::uuid, 'mr-recip@example.invalid', jsonb_build_object('first_name','Rita','last_name','Recipient'));
select public.test_invite('mr-other@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
 ('50500000-0050-4050-8050-00000000000c'::uuid, 'mr-other@example.invalid', jsonb_build_object('first_name','Otto','last_name','Other'));
select public.test_invite('mr-op@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
 ('50500000-0050-4050-8050-00000000000d'::uuid, 'mr-op@example.invalid', jsonb_build_object('first_name','Olga','last_name','Operator'));
update public.profiles set status = 'approved'
 where user_id in ('50500000-0050-4050-8050-00000000000a'::uuid, '50500000-0050-4050-8050-00000000000b'::uuid, '50500000-0050-4050-8050-00000000000c'::uuid);
update public.profiles set role = 'operator', status = 'approved' where user_id = '50500000-0050-4050-8050-00000000000d'::uuid;
select public.test_sign_approved();

-- three messages from the sender; the Operator forwards two to the recipient and one that is denied
insert into public.messages (id, sender_id, body, status)
select m.id, s.id, m.body, m.status
  from public.profiles s,
       (values ('50500000-0050-4050-8050-0000000000f1'::uuid, 'MR one', 'forwarded'),
               ('50500000-0050-4050-8050-0000000000f2'::uuid, 'MR two', 'forwarded'),
               ('50500000-0050-4050-8050-0000000000f3'::uuid, 'MR three', 'denied')) as m(id, body, status)
 where s.user_id = '50500000-0050-4050-8050-00000000000a'::uuid;
insert into public.message_forward_log (message_id, operator_id, to_user_id)
select m.id, o.id, r.id
  from public.messages m, public.profiles o, public.profiles r
 where m.id in ('50500000-0050-4050-8050-0000000000f1'::uuid, '50500000-0050-4050-8050-0000000000f2'::uuid, '50500000-0050-4050-8050-0000000000f3'::uuid)
   and o.user_id = '50500000-0050-4050-8050-00000000000d'::uuid and r.user_id = '50500000-0050-4050-8050-00000000000b'::uuid;

create temp table t50 (label text, val text); grant all on t50 to authenticated;
-- profile ids, taken here on the direct connection: a member's own session cannot see another member's profile row, and an
-- INSERT ... SELECT over it would quietly insert nothing (the trap sql/tests/03 describes).
create temp table t50_ids as select user_id, id from public.profiles where user_id::text like '50500000-0050-4050-8050-00000000000%'; grant all on t50_ids to authenticated;

-- the recipient's count, the sender's and an outsider's
set role authenticated; set "test.uid" = '50500000-0050-4050-8050-00000000000b';
insert into t50 values ('recip-before', public.my_unread_message_count()::text);
reset role; reset "test.uid";
set role authenticated; set "test.uid" = '50500000-0050-4050-8050-00000000000a';
insert into t50 values ('sender', public.my_unread_message_count()::text);
reset role; reset "test.uid";
set role authenticated; set "test.uid" = '50500000-0050-4050-8050-00000000000c';
insert into t50 values ('other', public.my_unread_message_count()::text);
reset role; reset "test.uid";
select case when (select val from t50 where label = 'recip-before') = '2'
             and (select val from t50 where label = 'sender') = '0'
             and (select val from t50 where label = 'other') = '0'
            then 'PASS' else 'FAIL ' || (select string_agg(label || '=' || val, '; ') from t50) end
  as "T1 Item111 the unread count is the messages forwarded to the member (denied left out); the sender and an outsider have none";

-- reading one lowers the count; a second read row for the same message is refused
set role authenticated; set "test.uid" = '50500000-0050-4050-8050-00000000000b';
insert into public.message_reads (user_id, message_id)
select p.id, '50500000-0050-4050-8050-0000000000f1'::uuid from public.profiles p where p.user_id = '50500000-0050-4050-8050-00000000000b'::uuid;
insert into t50 values ('recip-after', public.my_unread_message_count()::text);
do $$ begin
  begin
    insert into public.message_reads (user_id, message_id)
    select p.id, '50500000-0050-4050-8050-0000000000f1'::uuid from public.profiles p where p.user_id = '50500000-0050-4050-8050-00000000000b'::uuid;
    insert into t50 values ('twice', 'ACCEPTED');
  exception when unique_violation then insert into t50 values ('twice', 'REFUSED'); end;
end $$;
reset role; reset "test.uid";
select case when (select val from t50 where label = 'recip-after') = '1' and (select val from t50 where label = 'twice') = 'REFUSED'
            then 'PASS' else 'FAIL ' || (select string_agg(label || '=' || val, '; ') from t50) end
  as "T2 Item111 recording a read lowers the count by one, and the same read twice is refused";

-- another member cannot record a read AS the recipient, nor for a message they cannot see
set role authenticated; set "test.uid" = '50500000-0050-4050-8050-00000000000c';
do $$ begin
  begin
    insert into public.message_reads (user_id, message_id)
    select p.id, '50500000-0050-4050-8050-0000000000f2'::uuid from t50_ids p where p.user_id = '50500000-0050-4050-8050-00000000000b'::uuid;
    insert into t50 values ('as-other', 'ACCEPTED');
  exception when others then insert into t50 values ('as-other', 'REFUSED'); end;
  begin
    insert into public.message_reads (user_id, message_id)
    select p.id, '50500000-0050-4050-8050-0000000000f2'::uuid from t50_ids p where p.user_id = '50500000-0050-4050-8050-00000000000c'::uuid;
    insert into t50 values ('unseen', 'ACCEPTED');
  exception when others then insert into t50 values ('unseen', 'REFUSED'); end;
end $$;
reset role; reset "test.uid";
select case when (select val from t50 where label = 'as-other') = 'REFUSED' and (select val from t50 where label = 'unseen') = 'REFUSED'
            then 'PASS' else 'FAIL ' || (select string_agg(label || '=' || val, '; ') from t50) end
  as "T3 Item111 a read can be recorded only as oneself and only for a message the member can see";

-- read rows are private, and cannot be changed or deleted by someone else
create temp table t50_seen (n bigint); grant all on t50_seen to authenticated;
set role authenticated; set "test.uid" = '50500000-0050-4050-8050-00000000000c';
insert into t50_seen select count(*) from public.message_reads;
delete from public.message_reads;
update public.message_reads set read_at = now() - interval '1 year';
reset role; reset "test.uid";
select case when (select n from t50_seen) = 0
             and (select count(*) from public.message_reads where message_id = '50500000-0050-4050-8050-0000000000f1'::uuid) = 1
             and (select read_at > now() - interval '1 hour' from public.message_reads where message_id = '50500000-0050-4050-8050-0000000000f1'::uuid)
            then 'PASS' else 'FAIL' end
  as "T4 Item111 another member sees no read rows, and a delete or update by them touches nothing";

-- anon cannot call the function; nobody gets an update grant
create temp table t50_anon (msg text); grant all on t50_anon to anon;
set role anon;
do $$ begin
  begin perform public.my_unread_message_count(); insert into t50_anon values ('ACCEPTED');
  exception when insufficient_privilege then insert into t50_anon values ('REFUSED'); end;
end $$;
reset role;
select case when (select msg from t50_anon) = 'REFUSED'
             and not has_table_privilege('authenticated', 'public.message_reads', 'UPDATE')
             and not has_table_privilege('anon', 'public.message_reads', 'SELECT')
            then 'PASS' else 'FAIL' end
  as "T5 Item111 anon cannot call the count; no one holds an update grant on the table";

-- ---- the revert ----
\i sql/revert/078_message_reads_revert.sql
select case when not exists (select 1 from pg_proc where proname = 'my_unread_message_count')
             and (select count(*) from public.message_reads) = 1
            then 'PASS' else 'FAIL' end
  as "T6 AFTER THE REVERT the function is gone and the table keeps its row";

\i sql/078_message_reads.sql
set role authenticated; set "test.uid" = '50500000-0050-4050-8050-00000000000b';
insert into t50 values ('again', public.my_unread_message_count()::text);
reset role; reset "test.uid";
select case when (select val from t50 where label = 'again') = '1'
            then 'PASS' else 'FAIL' end
  as "T7 APPLIED AGAIN the function is back and answers as before (the saved read is still counted)";
