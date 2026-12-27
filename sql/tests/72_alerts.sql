-- 72_alerts.sql
--
-- Proves sql/099 and its revert (owner's decisions, 26 Dec 2026; docs/AGREED-2026-12-26-alerts.md):
--   * a new listing emails nobody who did not ask: only members whose alert names exactly it, and the Operator;
--   * one listing, one email per member, two listings two emails; the email carries the reference and nothing about the deal;
--   * an alert with its email off still gives the notice; the stop link switches the email off and nothing else;
--   * a near quality or a longer commodity name never matches;
--   * a member can flip the email switch of their own alert, and change nothing else and nobody else's.
-- Ends with 099 applied.

\set QUIET on
\pset pager off

\echo
\echo '=========== ALERTS ==========='

\i sql/099_alerts.sql

create temp table t72_who(n int, email text);
insert into t72_who values (1,'al-poster'),(2,'al-exact'),(3,'al-near'),(4,'al-none'),(5,'al-off'),(6,'al-es'),(7,'al-op');
do $$ declare r record; begin
  for r in select * from t72_who loop
    perform public.test_invite(r.email || '@example.invalid');
    insert into auth.users (id, email, raw_user_meta_data) values (('72720000-0072-4072-8072-00000000000' || r.n)::uuid, r.email || '@example.invalid',
      jsonb_build_object('first_name', 'Al', 'last_name', r.email, 'phone', '+3200007200', 'country', 'Chile', 'language', case when r.n = 6 then 'es' else 'en' end));
  end loop;
end $$;
update public.profiles set status = 'approved' where email like 'al-%@example.invalid';
update public.profiles set language = 'es' where email = 'al-es@example.invalid';
update public.profiles set role = 'operator' where email = 'al-op@example.invalid';
select public.test_sign_approved();
create temp table t72_p as select id, split_part(email,'@',1) as who from public.profiles where email like 'al-%@example.invalid'; grant all on t72_p to authenticated;

insert into public.saved_searches (user_id, commodity, quality, listing_type, email)
select p.id, v.c, v.q, v.t, v.e from (values
  ('al-exact', 'Gold — Doré', '90%', 'sell', true), ('al-exact', 'Gold — Doré', null, null, true),   -- both match: still one email
  ('al-near', 'Gold — Doré', '89%', 'sell', true), ('al-near', 'Gold', null, 'sell', true), ('al-near', 'Gold — Doré', '90%', 'buy', true),
  ('al-off', 'Gold — Doré', '90%', 'sell', false),
  ('al-es', 'gold — doré', '90%', 'sell', true),
  ('al-poster', 'Gold — Doré', '90%', 'sell', true)) v(who, c, q, t, e) join t72_p p using (who);

create or replace function pg_temp.post(p_ref text, p_spec text) returns void language sql as $$
  insert into public.listings (user_id, type, commodity, specification, quantity, unit, incoterm, origin, status, reference_number, price_conditions, truth_confirmed_at)
  select id, 'sell', 'Gold — Doré', p_spec, 120, 'Kilograms', 'CIF', 'Peru', 'available', p_ref, '71234', now() from t72_p where who = 'al-poster' $$;
create or replace function pg_temp.mails(p_ref text, p_who text default null) returns bigint language sql as $$
  select count(*) from public.email_outbox o join public.listings l on l.id = o.related_listing_id
   where l.reference_number = p_ref and o.to_email like coalesce(p_who, 'al-%') || '@%' $$;
create or replace function pg_temp.bells(p_ref text, p_who text default '%') returns bigint language sql as $$
  select count(*) from public.notifications n join t72_p p on p.id = n.user_id
   where n.type = 'saved_search_match' and p.who like p_who and n.payload->'listing'->>'reference_number' = p_ref $$;

select pg_temp.post('SELL-AL-1', '90%');
select case when pg_temp.mails('SELL-AL-1') = 3 and pg_temp.mails('SELL-AL-1','al-exact') = 1 and pg_temp.mails('SELL-AL-1','al-es') = 1 and pg_temp.mails('SELL-AL-1','al-op') = 1
             and pg_temp.mails('SELL-AL-1','al-none') = 0 and pg_temp.mails('SELL-AL-1','al-near') = 0 and pg_temp.mails('SELL-AL-1','al-poster') = 0
            then 'PASS' else 'FAIL ' || pg_temp.mails('SELL-AL-1') end
  as "T1 Item174 a new listing emails only the members whose alert it matches, once each, and the Operator";
select case when pg_temp.bells('SELL-AL-1') = 3 and pg_temp.bells('SELL-AL-1','al-off') = 1 and pg_temp.bells('SELL-AL-1','al-near') = 0
             and pg_temp.mails('SELL-AL-1','al-off') = 0
            then 'PASS' else 'FAIL' end
  as "T2 Item175 an alert with its email off gives the notice and no email";
select case when pg_temp.bells('SELL-AL-1','al-near') = 0 and pg_temp.mails('SELL-AL-1','al-near') = 0 then 'PASS' else 'FAIL' end
  as "T3 Item176 a near quality, a shorter commodity name or the other side never matches";
select case when o.subject = 'New listing for your alert on MyPlatform' and o.body_text like 'A new listing matches one of your alerts: SELL-AL-1.%'
             and o.body_html like '%<strong>SELL-AL-1</strong>%' and o.body_html like '%Stop emails for this alert%'
             -- the ids in the links are random and now and then hold "120" by chance: they are taken out before looking
             and regexp_replace(o.subject || o.body_text || o.body_html, '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}', '', 'g') !~* 'gold|dor|90%|120|71234|peru|cif|kilogram|poster|\{\{'
            then 'PASS' else 'FAIL ' || o.body_text end
  as "T4 Item177 the alert email names the reference and nothing else about the listing or its poster"
  from public.email_outbox o where o.to_email = 'al-exact@example.invalid' and o.related_listing_id = (select id from public.listings where reference_number = 'SELL-AL-1');
select case when o.subject like 'Nueva publicación%' and o.body_text !~ 'A new listing|Sign in' then 'PASS' else 'FAIL ' || o.subject || ' | ' || o.body_text end
  as "T5 the alert email follows the member language"
  from public.email_outbox o where o.to_email = 'al-es@example.invalid' and o.related_listing_id = (select id from public.listings where reference_number = 'SELL-AL-1');
select pg_temp.post('SELL-AL-2', '90%');
select case when pg_temp.mails('SELL-AL-2','al-exact') = 1 and pg_temp.mails('SELL-AL-1','al-exact') = 1 then 'PASS' else 'FAIL' end
  as "T6 Item174 a second matching listing is a second email";

-- the stop link, used by somebody who is not signed in
create temp table t72_tok as select substring(body_text from 'stop-alert=([0-9a-f-]{36})')::uuid tok from public.email_outbox
 where to_email = 'al-es@example.invalid' and related_listing_id = (select id from public.listings where reference_number = 'SELL-AL-2'); grant all on t72_tok to anon;
create temp table t72_before as select id, email from public.saved_searches;
set role anon; select public.stop_alert_emails(tok) from t72_tok; select public.stop_alert_emails(gen_random_uuid()); reset role;
select case when (select count(*) from public.saved_searches s join t72_before b using (id) where s.email is distinct from b.email) = 1
             and not (select email from public.saved_searches where stop_token = (select tok from t72_tok))
            then 'PASS' else 'FAIL' end
  as "T7 Item175 the stop link switches off the email of that one alert, without signing in, and nothing else";
select pg_temp.post('SELL-AL-3', '90%');
select case when pg_temp.mails('SELL-AL-3','al-es') = 0 and pg_temp.bells('SELL-AL-3','al-es') = 1 then 'PASS' else 'FAIL' end
  as "T8 Item175 after the stop link the notice still comes and the email does not";

-- the member's own switch
create temp table t72_offid as select id from public.saved_searches where user_id = (select id from t72_p where who = 'al-off'); grant all on t72_offid to authenticated;
create temp table t72_r(k text, msg text); grant all on t72_r to authenticated;
set role authenticated; set test.uid = '72720000-0072-4072-8072-000000000002';
select public.set_alert_email(id, false) from public.saved_searches where user_id = (select id from t72_p where who = 'al-exact');
select public.set_alert_email(id, true) from t72_offid;
do $$ begin begin update public.saved_searches set commodity = 'Zinc'; insert into t72_r values ('c','ACCEPTED');
  exception when insufficient_privilege then insert into t72_r values ('c','REFUSED'); end; end $$;
do $$ begin begin update public.saved_searches set stop_token = gen_random_uuid(); insert into t72_r values ('t','ACCEPTED');
  exception when insufficient_privilege then insert into t72_r values ('t','REFUSED'); end; end $$;
reset role; reset test.uid;
select case when not exists (select 1 from public.saved_searches where user_id = (select id from t72_p where who = 'al-exact') and email)
             and not (select email from public.saved_searches where user_id = (select id from t72_p where who = 'al-off'))
             and (select bool_and(msg = 'REFUSED') from t72_r)
            then 'PASS' else 'FAIL' end
  as "T9 Item175 a member switches the email of their own alerts, not another member alert, and can change nothing else in one";
create temp table t72_d(msg text);
do $$ begin
  begin insert into public.saved_searches (user_id, commodity, quality, listing_type) select id, 'Gold — Doré', '90%', 'sell' from t72_p where who = 'al-exact';
    insert into t72_d values ('ACCEPTED'); exception when unique_violation then insert into t72_d values ('REFUSED'); end;
  insert into public.saved_searches (user_id, commodity, quality, listing_type) select id, 'Gold — Doré', '91%', 'sell' from t72_p where who = 'al-exact';
end $$;
select case when (select msg from t72_d) = 'REFUSED' then 'PASS' else 'FAIL' end
  as "T10 the same alert twice is refused, one with another quality is its own alert";

\i sql/revert/099_alerts_revert.sql
select pg_temp.post('SELL-AL-4', '90%');
select case when pg_temp.mails('SELL-AL-4','al-none') = 1 and pg_temp.bells('SELL-AL-4','al-near') = 1 and to_regprocedure('public.stop_alert_emails(uuid)') is null
             and (select count(*) from public.saved_searches s join t72_p p on p.id = s.user_id) = 9
            then 'PASS' else 'FAIL' end
  as "T11 AFTER THE REVERT every member is mailed again, matching is as in 085, and no alert was lost";
\i sql/099_alerts.sql
\i sql/099_alerts.sql
select pg_temp.post('SELL-AL-5', '90%');
select case when pg_temp.mails('SELL-AL-5','al-none') = 0 and pg_temp.mails('SELL-AL-5','al-op') = 1 and pg_temp.bells('SELL-AL-5','al-off') = 1 then 'PASS' else 'FAIL' end
  as "T12 APPLIED AGAIN, twice, only those who asked are told";
