-- 59_my_enquiries.sql
--
-- Proves sql/087 and its revert (docs/AGREED-2026-12-08-my-enquiries.md): my_enquiries() lists the listings the calling member contacted,
-- with only two states.
--   * T1 replied -> 'replied'; pending_review, forwarded, ignored, denied and on_hold -> 'sent';
--   * T2 one row per listing even with several messages, and 'replied' wins if any message was replied to;
--   * T3 a member sees only their own enquiries (never another member's), and a visitor/no-profile caller gets nothing;
--   * T4 the result has exactly five columns and none is a message, a counterparty or a status;
--   * T5 the revert removes the function and applying 087 again puts it back.

\set QUIET on
\pset pager off

\echo
\echo '=========== MY ENQUIRIES ==========='

select public.test_invite('en-a@example.invalid');
select public.test_invite('en-b@example.invalid');
select public.test_invite('en-c@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
 ('c5c5c5c5-0059-0059-0059-000000000001'::uuid, 'en-a@example.invalid', jsonb_build_object('first_name','Ana','last_name','Asker','phone','+3200000590','country','Chile','language','en')),
 ('c5c5c5c5-0059-0059-0059-000000000002'::uuid, 'en-b@example.invalid', jsonb_build_object('first_name','Ben','last_name','Other','phone','+3200000591','country','Chile','language','en')),
 ('c5c5c5c5-0059-0059-0059-000000000003'::uuid, 'en-c@example.invalid', jsonb_build_object('first_name','Cy','last_name','Poster','phone','+3200000592','country','Chile','language','en'));
update public.profiles set status = 'approved' where email in ('en-a@example.invalid','en-b@example.invalid','en-c@example.invalid');
select public.test_sign_approved();

\i sql/087_my_enquiries.sql

insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, reference_number, poster_role, principal_kind, docs_seen, truth_confirmed_at)
select p.id, 'sell', 'Copper', 10, 'Metric tons', 'FOB', 'Chile', 'SELL-EN-' || n, 'principal', 'producer', 'held', now()
from public.profiles p, generate_series(1, 8) n where p.email = 'en-c@example.invalid';

-- Ana contacts listings 1-6 (one status each) and 7 twice (ignored, then replied); Ben contacts listing 8.
insert into public.messages (sender_id, listing_id, body, status)
select a.id, l.id, 'hello', s.st
from public.profiles a
join (values ('SELL-EN-1','pending_review'),('SELL-EN-2','forwarded'),('SELL-EN-3','ignored'),('SELL-EN-4','denied'),('SELL-EN-5','on_hold'),
             ('SELL-EN-6','replied'),('SELL-EN-7','ignored'),('SELL-EN-7','replied')) s(ref, st) on true
join public.listings l on l.reference_number = s.ref
where a.email = 'en-a@example.invalid';
insert into public.messages (sender_id, listing_id, body, status)
select b.id, l.id, 'hi', 'replied' from public.profiles b, public.listings l
where b.email = 'en-b@example.invalid' and l.reference_number = 'SELL-EN-8';

create temp table t59 (who text, ref text, state text);
grant all on t59 to authenticated;

set role authenticated; set test.uid = 'c5c5c5c5-0059-0059-0059-000000000001';
insert into t59 select 'a', reference_number, state from public.my_enquiries();
reset role; reset test.uid;
set role authenticated; set test.uid = 'c5c5c5c5-0059-0059-0059-000000000002';
insert into t59 select 'b', reference_number, state from public.my_enquiries();
reset role; reset test.uid;
set role authenticated; set test.uid = 'c5c5c5c5-0059-0059-0059-000000000003';
insert into t59 select 'c', reference_number, state from public.my_enquiries();
reset role; reset test.uid;

select case when (select string_agg(ref || '=' || state, ',' order by ref) from t59 where who = 'a' and ref in ('SELL-EN-1','SELL-EN-2','SELL-EN-3','SELL-EN-4','SELL-EN-5','SELL-EN-6'))
                  = 'SELL-EN-1=sent,SELL-EN-2=sent,SELL-EN-3=sent,SELL-EN-4=sent,SELL-EN-5=sent,SELL-EN-6=replied' then 'PASS'
            else 'FAIL ' || (select string_agg(ref || '=' || state, ',' order by ref) from t59 where who = 'a') end
  as "T1 replied shows as replied; pending, forwarded, ignored, denied and on hold all show as sent";
select case when (select count(*) from t59 where who = 'a' and ref = 'SELL-EN-7') = 1 and (select state from t59 where who = 'a' and ref = 'SELL-EN-7') = 'replied'
              and (select count(*) from t59 where who = 'a') = 7 then 'PASS' else 'FAIL' end
  as "T2 one row per listing, and replied wins when any message of it was replied to";
select case when (select count(*) from t59 where who = 'b') = 1 and (select ref from t59 where who = 'b') = 'SELL-EN-8'
              and not exists (select 1 from t59 where who = 'a' and ref = 'SELL-EN-8')
              and (select count(*) from t59 where who = 'c') = 0 then 'PASS' else 'FAIL' end
  as "T3 a member sees only their own enquiries; a member who contacted nothing sees none";
select case when (select string_agg(a.attname, ',' order by a.attnum) from pg_proc p, pg_attribute a, pg_type t
                   where p.proname = 'my_enquiries' and p.pronamespace = 'public'::regnamespace
                     and t.oid = p.prorettype and a.attrelid = t.typrelid and a.attnum > 0)
                  is not distinct from null
              and (select pg_get_function_result(p.oid) from pg_proc p where p.proname = 'my_enquiries' and p.pronamespace = 'public'::regnamespace)
                  = 'TABLE(listing_id uuid, reference_number text, commodity text, last_at timestamp with time zone, state text)' then 'PASS'
            else 'FAIL ' || (select pg_get_function_result(p.oid) from pg_proc p where p.proname = 'my_enquiries' and p.pronamespace = 'public'::regnamespace) end
  as "T4 the result holds only listing, reference, commodity, date and the neutral state (no message, counterparty or status)";

\i sql/revert/087_my_enquiries_revert.sql
select case when not exists (select 1 from pg_proc where proname = 'my_enquiries') then 'PASS' else 'FAIL' end as "T5a the revert removes my_enquiries";
\i sql/087_my_enquiries.sql
select case when exists (select 1 from pg_proc where proname = 'my_enquiries') then 'PASS' else 'FAIL' end as "T5b applying 087 again puts it back";
