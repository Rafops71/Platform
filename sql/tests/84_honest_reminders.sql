-- 84_honest_reminders.sql
--
-- Proves sql/111 and its revert (owner's yes, 28 Dec 2026; Item 194).

\set QUIET on
\pset pager off

\echo
\echo '=========== HONEST REMINDERS ==========='

select public.test_invite('a84@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
  ('84000000-0000-0000-0000-000000000001', 'a84@example.invalid', '{"first_name":"P","last_name":"Q","phone":"+32","country":"Chile","language":"en"}');
update public.profiles set status = 'approved' where email = 'a84@example.invalid';
create function pg_temp.fill84() returns void language sql as $$
  delete from public.listings where reference_number like '84-%';
  insert into public.listings (user_id, reference_number, type, commodity, incoterm, status, created_at, updated_at, last_reminder_at)
  select p.id, v.ref, 'sell', 'Copper', 'FOB', v.status, now() - interval '90 days', now() - v.quiet, now() - v.reminded
    from public.profiles p, (values
      ('84-RENEWED', 'available', interval '1 day', null::interval), ('84-QUIET', 'available', interval '45 days', null),
      ('84-ASKED', 'available', interval '45 days', interval '5 days'), ('84-AGAIN', 'available', interval '70 days', interval '35 days'),
      ('84-NEGO', 'negotiation', interval '45 days', null), ('84-CLOSED', 'closed', interval '45 days', null)) v(ref, status, quiet, reminded)
   where p.email = 'a84@example.invalid';
$$;
create function pg_temp.asked84() returns text language sql as $$
  select string_agg(l.reference_number, ',' order by l.reference_number) from public.notifications n join public.listings l on l.id = n.related_id
   where n.type = 'listing_reminder' and l.reference_number like '84-%' $$;

\i sql/revert/111_honest_reminders_revert.sql
select pg_temp.fill84();
select public.send_listing_reminders();
select case when pg_temp.asked84() = '84-AGAIN,84-NEGO,84-QUIET,84-RENEWED' and (select updated_at > now() - interval '1 minute' from public.listings where reference_number = '84-QUIET') then 'PASS' else 'FAIL ' || pg_temp.asked84() end
  as "T1 CONTROL before 111 a renewed listing was asked about, and a reminder made a quiet one look fresh";
\i sql/111_honest_reminders.sql
\i sql/111_honest_reminders.sql
select pg_temp.fill84();
select public.send_listing_reminders();
select case when pg_temp.asked84() = '84-AGAIN,84-QUIET' then 'PASS' else 'FAIL ' || coalesce(pg_temp.asked84(), 'none') end
  as "T2 Item194 only an available listing that nobody confirmed for 30 days is asked about, once in 30 days";
select case when (select updated_at < now() - interval '44 days' and last_reminder_at > now() - interval '1 minute' from public.listings where reference_number = '84-QUIET') then 'PASS' else 'FAIL' end
  as "T3 Item194 the reminder does not make the listing look confirmed";
select public.send_listing_reminders();
select case when (select count(*) from public.notifications n join public.listings l on l.id = n.related_id where n.type = 'listing_reminder' and l.reference_number = '84-QUIET') = 1 then 'PASS' else 'FAIL' end
  as "T4 Item194 the next day it is not asked again";
update public.listings set quantity = 5 where reference_number = '84-QUIET';
update public.listings set last_reminder_at = null, quantity = 6 where reference_number = '84-AGAIN';
select case when (select bool_and(updated_at > now() - interval '1 minute') from public.listings where reference_number in ('84-QUIET', '84-AGAIN')) then 'PASS' else 'FAIL' end
  as "T5 every other change still counts as one";
delete from public.listings where reference_number like '84-%';
