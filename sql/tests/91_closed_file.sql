-- 91_closed_file.sql
--
-- Proves sql/118 and its revert (owner, 30 Dec 2026; Item203): the closed file of a deleted member.
-- Accounts: t91-op (the admin seat), t91-stand (a senior stand-in), t91-hard (the admin deletes), t91-hold (on hold, then the 30 days pass),
-- t91-both (on hold, then the admin deletes), t91-hand (removed by hand, no reason), t91-other (another member).

\set QUIET on
\pset pager off

\echo
\echo '=========== THE CLOSED FILE OF A DELETED MEMBER ==========='

\i sql/118_closed_file.sql

create temp table t91_rest as select * from public.closed_files;   -- files other tests' accounts left
delete from public.closed_files;
-- The seats may be held by other tests' accounts: this test needs its own, and puts the others back at the end.
create temp table t91_seats as select id, operator_tier from public.profiles where operator_tier is not null;
update public.profiles set operator_tier = null where operator_tier is not null;
select public.test_invite('t91-' || k || '@example.invalid') from unnest(array['op','stand','hard','hold','both','hand','other']) k;
insert into auth.users (id, email, raw_user_meta_data)
select ('91910000-0091-4091-8091-00000000000' || n)::uuid, 't91-' || k || '@example.invalid',
       jsonb_build_object('first_name', initcap(k), 'last_name', 'Ninetyone', 'company', 'Firm ' || k, 'phone', '+32000091' || n, 'country', 'Chile', 'language', 'en')
  from (values (1,'op'),(2,'stand'),(3,'hard'),(4,'hold'),(5,'both'),(6,'hand'),(7,'other')) v(n,k);
update public.profiles set status = 'approved', company = 'Firm ' || split_part(split_part(email, '-', 2), '@', 1) where email like 't91-%';
update public.profiles set role = 'operator' where email in ('t91-op@example.invalid', 't91-stand@example.invalid');
update public.profiles set operator_tier = 'admin'  where email = 't91-op@example.invalid';
update public.profiles set operator_tier = 'senior' where email = 't91-stand@example.invalid';
create temp table t91_id as select split_part(split_part(email, '-', 2), '@', 1) k, id, user_id from public.profiles where email like 't91-%';
grant select on t91_id to public;
create function pg_temp.p91(x text) returns uuid language sql stable as $$ select id from t91_id where k = x $$;

insert into public.listings (user_id, type, commodity, specification, incoterm, origin, reference_number, notes)
select pg_temp.p91(k), 'sell', 'Zinc Ingots', 't91 spec ' || k, 'FOB', 'Chile', 'SELL-T91-' || k, 't91 notes ' || k from unnest(array['hard','hold','both','hand','other']) k;
insert into public.messages (sender_id, listing_id, subject, body)
select pg_temp.p91(k), (select id from public.listings where reference_number = 'SELL-T91-other'), 'Price?', 't91 waiting ' || k from unnest(array['hard','hold']) k;
insert into public.messages (sender_id, listing_id, body) values (pg_temp.p91('hard'), (select id from public.listings where reference_number = 'SELL-T91-other'), 't91 forwarded');
insert into public.message_forward_log (message_id, operator_id, to_user_id) select id, pg_temp.p91('op'), pg_temp.p91('other') from public.messages where body = 't91 forwarded';

create function pg_temp.try91(x text, q text) returns text language plpgsql as $$
declare v text := 'ok';
begin
  if x is not null then
    perform set_config('test.uid', (select user_id::text from t91_id where k = x), true);
    set local role authenticated;
  end if;
  if q ~* '^select' then execute q into v; else execute q; end if;
  reset role; perform set_config('test.uid', '', true);
  return coalesce(v, 'null');
exception when others then return sqlstate;
end $$;
grant execute on all functions in schema pg_temp to public;
create temp table r91 (k text, r text);

-- The admin's delete, in its two calls. First with a file that cannot be written.
insert into r91 select 'notice', pg_temp.try91('op', format('select public.queue_admin_delete_notice(%L, %L)::text', pg_temp.p91('hard'), 'Sent false documents'));
alter table public.closed_files add constraint t91_refuse check (email <> 't91-hard@example.invalid') not valid;
insert into r91 select 'refused', pg_temp.try91(null, $q$delete from auth.users where email = 't91-hard@example.invalid'$q$);
select case when (select r from r91 where k = 'refused') = '23514' and exists (select 1 from public.profiles where id = pg_temp.p91('hard'))
             and exists (select 1 from public.listings where reference_number = 'SELL-T91-hard')
            then 'PASS' else 'FAIL ' || (select string_agg(k || '=' || r, ' ') from r91) end
  as "T1 Item203 when the file cannot be written the delete stops, and the member and their listing are still there";
alter table public.closed_files drop constraint t91_refuse;

delete from auth.users where email = 't91-hard@example.invalid';
select case when not exists (select 1 from public.profiles where id = pg_temp.p91('hard')) and exists (
         select 1 from public.closed_files f where f.profile_id = pg_temp.p91('hard') and f.reason = 'Sent false documents' and f.deleted_by = pg_temp.p91('op')
            and f.name = 'Hard Ninetyone' and f.company = 'Firm hard' and f.email = 't91-hard@example.invalid' and f.role = 'participant'
            and jsonb_array_length(f.listings) = 1 and f.listings->0->>'reference_number' = 'SELL-T91-hard'
            and f.listings->0->>'specification' = 't91 spec hard' and f.listings->0->>'notes' = 't91 notes hard')
            then 'PASS' else 'FAIL ' || coalesce((select f::text from public.closed_files f where f.profile_id = pg_temp.p91('hard')), 'no file') end
  as "T2 Item203 the admin deletes: the file has who it was, the reason, who deleted them, and the listing in full";
select case when (select jsonb_array_length(messages) = 1 and messages->0->>'body' = 't91 waiting hard' and messages->0->>'listing_ref' = 'SELL-T91-other'
                         and messages->0->>'subject' = 'Price?' from public.closed_files where profile_id = pg_temp.p91('hard'))
             and (select count(*) from public.kept_messages where body = 't91 forwarded') = 1
            then 'PASS' else 'FAIL' end
  as "T3 Item203 the message never forwarded is in the file; the forwarded one is kept where it always was, not twice";
select case when (select jsonb_array_length(deals) = 1 and deals->0->>'listing_ref' = 'SELL-T91-other' and deals->0->>'side' = 'other side'
                    from public.closed_files where profile_id = pg_temp.p91('hard')) then 'PASS'
            else 'FAIL ' || coalesce((select deals::text from public.closed_files where profile_id = pg_temp.p91('hard')), 'none') end
  as "T4 Item203 the file names the deal file that was theirs";

-- A hold by the senior stand-in, and the 30 days pass.
insert into r91 select 'hold', pg_temp.try91('stand', format('select public.soft_remove_member(%L, %L)::text', pg_temp.p91(k), 'Rude to members')) from unnest(array['hold','both']) k;
select case when not exists (select 1 from public.closed_files where profile_id in (pg_temp.p91('hold'), pg_temp.p91('both'))) then 'PASS' else 'FAIL' end
  as "T5 Item203 a hold alone makes no file: the member can still come back";
insert into r91 select 'on', set_config('myplatform.stand_in_change', 'on', false);
update public.profiles set removed_at = now() - interval '31 days' where id = pg_temp.p91('hold');
insert into r91 select 'off', set_config('myplatform.stand_in_change', 'off', false);
insert into r91 select 'purge', public.purge_removed_members()::text;
select case when not exists (select 1 from public.profiles where id = pg_temp.p91('hold')) and exists (
         select 1 from public.closed_files f where f.profile_id = pg_temp.p91('hold') and f.reason = 'Rude to members' and f.deleted_by = pg_temp.p91('stand')
            and f.deleted_at < now() - interval '30 days' and jsonb_array_length(f.listings) = 1 and jsonb_array_length(f.messages) = 1)
            then 'PASS' else 'FAIL ' || coalesce((select f::text from public.closed_files f where f.profile_id = pg_temp.p91('hold')), 'no file') end
  as "T6 Item203 after the 30 days of a hold the file is there too, with the reason of the hold and who did it";

insert into r91 select 'both', pg_temp.try91('op', format('select public.queue_admin_delete_notice(%L, %L)::text', pg_temp.p91('both'), 'Threats'));
delete from auth.users where email = 't91-both@example.invalid';
select case when (select reason from public.closed_files where profile_id = pg_temp.p91('both')) = E'Threats\nEarlier, when put on hold: Rude to members' then 'PASS'
            else 'FAIL ' || coalesce((select reason from public.closed_files where profile_id = pg_temp.p91('both')), 'no file') end
  as "T7 Item203 on hold first and then deleted by the admin: both reasons are kept";

-- A reason noted for a delete that failed long ago is not lent to a later removal by hand.
insert into public.closed_file_reasons (profile_id, reason, noted_at) values (pg_temp.p91('hand'), 'an old attempt', now() - interval '2 hours');
delete from auth.users where email = 't91-hand@example.invalid';
select case when not exists (select 1 from public.profiles where id = pg_temp.p91('hand')) and not exists (select 1 from public.closed_files where profile_id = pg_temp.p91('hand'))
             and not exists (select 1 from public.closed_file_reasons where profile_id not in (select id from public.profiles)) then 'PASS' else 'FAIL' end
  as "T8 an account removed by hand without a reason goes as before, an old reason is not used, and no noted reason is left";

select case when pg_temp.try91('op', 'select count(*)::text from public.closed_files') = '3'
             and pg_temp.try91('stand', 'select count(*)::text from public.closed_files') = '0'
             and pg_temp.try91('other', 'select count(*)::text from public.closed_files') = '0'
             and not has_table_privilege('anon', 'public.closed_files', 'select')
             and pg_temp.try91('op', 'select count(*)::text from public.closed_file_reasons') = '42501'
             and pg_temp.try91('other', 'select count(*)::text from public.closed_file_reasons') = '42501'
            then 'PASS' else 'FAIL op ' || pg_temp.try91('op', 'select count(*)::text from public.closed_files') end
  as "T9 Item203 the admin seat reads the files; no stand-in, no member and no stranger does";
select case when pg_temp.try91('op', 'delete from public.closed_files') = '42501'
             and pg_temp.try91('op', $q$update public.closed_files set reason = 'changed'$q$) = '42501'
             and pg_temp.try91('op', 'insert into public.closed_files select * from public.closed_files') = '42501'
             and pg_temp.try91('other', 'delete from public.closed_files') = '42501'
            then 'PASS' else 'FAIL' end
  as "T10 Item203 nobody adds, changes or removes a file through the platform, the admin seat included";

\i sql/revert/118_closed_file_revert.sql
select case when (select count(*) from public.closed_files) = 3 and to_regprocedure('public.keep_closed_file()') is null
             and to_regclass('public.closed_file_reasons') is null
             and pg_get_functiondef('public.queue_admin_delete_notice(uuid,text)'::regprocedure) not like '%closed_file%' then 'PASS' else 'FAIL' end
  as "T11 the revert stops the files and does not destroy those that exist";
delete from public.closed_files where email like 't91-%';
\i sql/revert/118_closed_file_revert.sql
select case when to_regclass('public.closed_files') is null then 'PASS' else 'FAIL' end as "T12 with no files the revert leaves nothing behind";
\i sql/118_closed_file.sql
\i sql/118_closed_file.sql
insert into public.closed_files select * from t91_rest;
select case when to_regprocedure('public.keep_closed_file()') is not null and has_table_privilege('authenticated', 'public.closed_files', 'select') then 'PASS' else 'FAIL' end
  as "T13 applied twice, in place";

update public.profiles set operator_tier = null where email in ('t91-op@example.invalid', 't91-stand@example.invalid');
delete from auth.users where email like 't91-%@example.invalid';
delete from public.kept_messages where body like 't91 %';
delete from public.deals where listing_ref like 'SELL-T91-%';
update public.profiles p set operator_tier = s.operator_tier from t91_seats s where s.id = p.id;
