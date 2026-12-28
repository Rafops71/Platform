-- 82_listing_waiting.sql
--
-- Proves sql/109 and its revert (owner's yes, 28 Dec 2026; docs/AGREED-2026-12-28-listing-waiting.md; Item 189).

\set QUIET on
\pset pager off

\echo
\echo '=========== A LISTING WAITS ==========='

\i sql/109_listing_waiting.sql

create temp table who82 (n text primary key, uid uuid, pid uuid);
grant all on who82 to public;
insert into who82 (n, uid) values ('m', '82000000-0000-0000-0000-000000000001'), ('o', '82000000-0000-0000-0000-000000000002'), ('p', '82000000-0000-0000-0000-000000000003');
select public.test_invite(n || '82@example.invalid') from who82;
insert into auth.users (id, email, raw_user_meta_data)
  select uid, n || '82@example.invalid', '{"first_name":"Zebedee","last_name":"Quillfeather","phone":"+32","country":"Chile","language":"es"}' from who82;
update who82 w set pid = p.id from public.profiles p where p.user_id = w.uid;
update public.profiles set status = 'approved' where id in (select pid from who82 where n in ('m', 'o'));
update public.profiles set role = 'operator' where id in (select pid from who82 where n in ('o', 'p'));
select public.test_sign_approved();
create temp table res82 (k text, n int, txt text);
grant all on res82 to public;

create function pg_temp.mails82(p_ref text) returns table (to_email text, subject text, body_text text) language sql as $$
  select o.to_email, o.subject, o.body_text from public.email_outbox o join public.listings l on l.id = o.related_listing_id
   where l.commodity = 'Copper' and l.notes like p_ref || '%' and o.to_email like '%82@example.invalid' $$;
create function pg_temp.post82(p_who text, p_note text) returns void language plpgsql as $$
begin
  perform set_config('test.uid', (select uid::text from who82 where who82.n = p_who), true);
  execute 'set local role authenticated';
  insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, reference_number, poster_role, principal_kind, docs_seen, docs_showable, truth_confirmed, specification, notes)
    select pid, 'sell', 'Copper', 10, 'Metric tons', 'FOB', 'Chile', 'x', 'principal', 'producer', 'held', 'on_request', true, 'Cathode', p_note from who82 where who82.n = p_who;
  execute 'reset role'; perform set_config('test.uid', '', true);
end $$;
create function pg_temp.edit82(p_from text, p_to text) returns void language plpgsql as $$
begin
  perform set_config('test.uid', (select uid::text from who82 where n = 'm'), true);
  execute 'set local role authenticated';
  update public.listings set notes = p_to, truth_confirmed = true where notes = p_from;
  execute 'reset role'; perform set_config('test.uid', '', true);
end $$;
create function pg_temp.queue82(p_note text) returns int language plpgsql as $$
declare n int;
begin
  perform set_config('test.uid', (select uid::text from who82 where who82.n = 'o'), true);
  execute 'set local role authenticated';
  select count(*) into n from public.operator_listings_to_check() q where q.notes = p_note;
  execute 'reset role'; perform set_config('test.uid', '', true);
  return n;
end $$;

select pg_temp.post82('m', 'w82 one');
select case when (select count(*) from pg_temp.mails82('w82 one')) = 1
              and (select to_email from pg_temp.mails82('w82 one')) = 'o82@example.invalid'
              and (select subject from pg_temp.mails82('w82 one')) = 'A listing is waiting for your approval: ' || (select reference_number from public.listings where notes = 'w82 one') || ', Copper'
            then 'PASS' else 'FAIL ' || coalesce((select string_agg(to_email || ': ' || subject, ' ; ') from pg_temp.mails82('w82 one')), 'none') end
  as "T1 Item189 a new listing that waits sends one e-mail to an approved Operator, in English, and none to a member or a pending account";
select case when not exists (select 1 from pg_temp.mails82('w82 one') where subject || body_text ~* 'zebedee|quillfeather|m82@|\{\{') then 'PASS' else 'FAIL' end
  as "T2 Item189 the e-mail does not name the member and has no slot left open";
select case when pg_temp.queue82('w82 one') = 1 then 'PASS' else 'FAIL' end
  as "T3 Item189 the listing is on the list to check at once";

select pg_temp.edit82('w82 one', 'w82 one b');
select case when (select count(*) from pg_temp.mails82('w82 one')) = 1 and pg_temp.queue82('w82 one b') = 1 then 'PASS' else 'FAIL' end
  as "T4 Item189 changing a text that already waits sends no second e-mail, and the list shows the new text";

select public.release_listing_check((select id from public.listings where notes = 'w82 one b'));
select case when (select not held from public.listings where notes = 'w82 one b') and (select count(*) from pg_temp.mails82('w82 one')) = 1 then 'PASS' else 'FAIL' end
  as "T5 Item189 approving it publishes it and sends the Operator nothing more";

select pg_temp.edit82('w82 one b', 'w82 changed');
select case when (select count(*) from pg_temp.mails82('w82 one')) = 2
              and exists (select 1 from pg_temp.mails82('w82 one') where subject like 'A changed text is waiting for your approval: SELL-%, Copper')
            then 'PASS' else 'FAIL' end
  as "T6 Item189 a changed text of a published listing sends its own e-mail";
select public.refuse_listing_check((select id from public.listings where notes = 'w82 one b'));
select pg_temp.edit82('w82 one b', 'w82 changed again');
select case when (select count(*) from pg_temp.mails82('w82 one')) = 3 then 'PASS' else 'FAIL' end
  as "T7 Item189 after a refusal, a new try sends an e-mail again";

select pg_temp.post82('o', 'w82 op');
select case when not exists (select 1 from pg_temp.mails82('w82 op')) and not (select held from public.listings where notes = 'w82 op') then 'PASS' else 'FAIL' end
  as "T8 an Operator's own listing waits for nobody and sends its poster nothing";

-- CONTROL: under the revert the e-mail comes at release, and the list keeps the listing back.
\i sql/revert/109_listing_waiting_revert.sql
select pg_temp.post82('m', 'w82 two');
insert into res82 select 'before', count(*), null from pg_temp.mails82('w82 two');
insert into res82 values ('queue', pg_temp.queue82('w82 two'), null);
select public.release_listing_check((select id from public.listings where notes = 'w82 two'));
select case when (select n from res82 where k = 'before') = 0 and (select n from res82 where k = 'queue') = 0
              and (select count(*) from pg_temp.mails82('w82 two')) = 1
              and not exists (select 1 from public.email_templates where template_key = 'listing_waiting') then 'PASS' else 'FAIL' end
  as "T9 CONTROL the revert: nothing while it waits, the old e-mail at release";
\i sql/109_listing_waiting.sql
\i sql/109_listing_waiting.sql
select pg_temp.post82('m', 'w82 three');
select case when (select count(*) from pg_temp.mails82('w82 three')) = 1 then 'PASS' else 'FAIL' end
  as "T10 applied twice, one e-mail still";
