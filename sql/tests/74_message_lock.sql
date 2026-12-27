-- 74_message_lock.sql
--
-- Proves sql/101 and its revert: nobody can change a message after it is sent, and the Operator's own work (status) still goes through.
-- T1 is the control: with the lock taken off, the Operator account DOES change the text. Ends with 101 applied.

\set QUIET on
\pset pager off

\echo
\echo '=========== MESSAGE LOCK ==========='

do $$ begin
  perform public.test_invite('lock-member@example.invalid'); perform public.test_invite('lock-op@example.invalid');
  insert into auth.users (id, email, raw_user_meta_data) values
    ('74740000-0074-4074-8074-000000000001', 'lock-member@example.invalid', '{"first_name":"Lo","last_name":"Member"}'),
    ('74740000-0074-4074-8074-000000000002', 'lock-op@example.invalid', '{"first_name":"Lo","last_name":"Operator"}');
  update public.profiles set status = 'approved' where user_id = '74740000-0074-4074-8074-000000000001';
  update public.profiles set role = 'operator', status = 'approved' where user_id = '74740000-0074-4074-8074-000000000002';
end $$;
insert into public.messages (sender_id, listing_id, subject, body)
  select id, (select id from public.listings limit 1), 'Lock', 'lock test 1000 tons' from public.profiles where email = 'lock-member@example.invalid';
insert into public.messages (sender_id, in_reply_to, body)
  select p.id, m.id, 'lock test answer' from public.profiles p, public.messages m where p.email = 'lock-op@example.invalid' and m.body = 'lock test 1000 tons';

-- Tries one change as one role; says 'refused', or how many rows changed. A change that went through is undone.
create function pg_temp.try(p_role text, p_uid text, p_set text) returns text language plpgsql as $f$
declare n int; begin
  perform set_config('test.uid', coalesce(p_uid, ''), true);
  execute format('set local role %I', p_role);
  begin
    execute 'update public.messages set ' || p_set || ' where body like ''lock test%''';
    get diagnostics n = row_count;
    raise exception using errcode = 'ZZ001', message = n::text;
  exception when insufficient_privilege then n := -1; when sqlstate 'ZZ001' then n := sqlerrm::int;
  end;
  reset role; perform set_config('test.uid', '', true);
  return case n when -1 then 'refused' else n || ' changed' end;
end $f$;

\i sql/revert/101_message_lock_revert.sql
select case when pg_temp.try('authenticated', '74740000-0074-4074-8074-000000000002', 'body = body || ''x''') = '2 changed' then 'PASS' else 'FAIL' end
  as "T1 control: without the lock an Operator account does change the text";
\i sql/101_message_lock.sql
\i sql/101_message_lock.sql

select case when bool_and(pg_temp.try('authenticated', '74740000-0074-4074-8074-000000000002', c) = 'refused') then 'PASS' else 'FAIL ' || string_agg(c || ' -> ' || pg_temp.try('authenticated', '74740000-0074-4074-8074-000000000002', c), '; ') end
  as "T2 Item178 an Operator account cannot change the text, subject, sender, listing, parent, time or number of a sent message"
  from unnest(array['body = body || ''x''', 'subject = ''x''', 'sender_id = gen_random_uuid()', 'listing_id = null', 'in_reply_to = null', 'created_at = now() - interval ''1 day''', 'id = gen_random_uuid()', 'status = ''forwarded'', body = ''x''']) c;
select case when pg_temp.try('authenticated', '74740000-0074-4074-8074-000000000001', 'body = ''x''') = 'refused' and pg_temp.try('authenticated', '74740000-0074-4074-8074-000000000001', 'status = ''forwarded''') = '0 changed' and pg_temp.try('anon', null, 'body = ''x''') = 'refused' then 'PASS' else 'FAIL' end
  as "T3 Item178 a member cannot change a sent message, their own included, and a stranger cannot either";
select case when bool_and(pg_temp.try(current_user::text, null, c) = 'refused') then 'PASS' else 'FAIL' end
  as "T4 Item178 the database refuses the change even from its own owner while the lock is there"
  from unnest(array['body = body || ''x''', 'subject = ''x''', 'created_at = now() - interval ''1 day''', 'sender_id = (select id from public.profiles where email = ''lock-op@example.invalid'')', 'listing_id = gen_random_uuid()']) c;
select case when bool_and(pg_temp.try('authenticated', '74740000-0074-4074-8074-000000000002', 'status = ''' || s || '''') = '2 changed') then 'PASS' else 'FAIL' end
  as "T5 the Operator can still forward, ignore, hold, deny and mark a message as answered"
  from unnest(array['forwarded', 'ignored', 'on_hold', 'denied', 'replied']) s;
set role authenticated; set "test.uid" = '74740000-0074-4074-8074-000000000002';
update public.messages set status = 'forwarded' where body = 'lock test 1000 tons';
reset role; reset "test.uid";
select case when status = 'forwarded' and reviewed_at is not null and subject = 'Lock' then 'PASS' else 'FAIL' end
  as "T6 forwarding stamps the day it was handled and leaves the message as it was"
  from public.messages where body = 'lock test 1000 tons';
delete from public.messages where body = 'lock test 1000 tons';
select case when count(*) = 1 then 'PASS' else 'FAIL' end
  as "T7 the clean-up after a deleted parent still works: the answer stays, its link is emptied"
  from public.messages where body = 'lock test answer' and in_reply_to is null;

delete from public.messages where body like 'lock test%';
delete from auth.users where email in ('lock-member@example.invalid', 'lock-op@example.invalid');
