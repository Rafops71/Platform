-- 75_no_test_mail.sql
--
-- Proves sql/102 and its revert: an email caused by a test account never leaves, and every other email still does. The stand-ins for
-- pg_net and the vault are those of 73_prompt_emails.sql. Ends with 102 applied and the stand-ins gone.

\set QUIET on
\pset pager off

\echo
\echo '=========== NO TEST MAIL ==========='

create schema net; create schema vault;
create table net._http_response (id bigint, status_code int, content text, error_msg text, created timestamptz not null default now());
create table net.asked (id bigserial primary key, body jsonb);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 2000)
  returns bigint language sql as $f$ insert into net.asked (body) values (body) returning id $f$;
create view vault.decrypted_secrets as select * from (values ('resend_api_key', 'k75'), ('listing_email_from', 'x@t75.example')) v(name, decrypted_secret);
update public.email_outbox set failed_at = now(), error = 't75 set aside' where sent_at is null and failed_at is null;
update public.email_timer_state set paused_until = null;

do $$ begin
  perform public.test_invite('t75-robot@example.invalid'); perform public.test_invite('t75-real@example.invalid');
  insert into auth.users (id, email, raw_user_meta_data) values
    ('75750000-0075-4075-8075-000000000001', 't75-robot@example.invalid', '{"first_name":"T","last_name":"Robot","phone":"+3200007501","country":"Chile"}'),
    ('75750000-0075-4075-8075-000000000002', 't75-real@example.invalid', '{"first_name":"T","last_name":"Real","phone":"+3200007502","country":"Chile"}');
end $$;
alter table public.profiles disable trigger user;
update public.profiles set email = 'real@t75.example' where email = 't75-real@example.invalid';
alter table public.profiles enable trigger user;
update public.email_outbox set failed_at = now(), error = 't75 set aside' where sent_at is null and failed_at is null;

-- One listing posted by the test account and one by the real member.
alter table public.listings disable trigger user;
insert into public.listings (user_id, type, commodity, specification, quantity, unit, incoterm, origin, status, reference_number, price_conditions, truth_confirmed_at)
  select id, 'sell', 'Gold — Doré', '90%', 120, 'Kilograms', 'CIF', 'Peru', 'available', 'T75-' || split_part(email, '@', 1), '71234', now()
    from public.profiles where email in ('t75-robot@example.invalid', 'real@t75.example');
create temp table t75_two as select case when reference_number = 'T75-real' then 'real' else 'robot' end who, id from public.listings where reference_number like 'T75-%';
alter table public.listings enable trigger user;

insert into public.email_outbox (to_email, subject, body_text, related_listing_id)
  select v.t, 'S', 'B', (select id from t75_two where who = v.w) from (values
    ('operator-a@t75.example', 'robot'), ('operator-b@t75.example', 'real'), ('person@t75.example', null),
    ('robot@example.invalid', null), ('myplatform-e2e-ci1-x@t75.example', null), ('Jericho-E2E-x@t75.example', null), ('e2e-friend@t75.example', null)) v(t, w);
create function pg_temp.asked() returns text language sql as $f$ select string_agg(split_part(body ->> 'to', '@', 1), ' ' order by body ->> 'to') from net.asked $f$;

create temp table t75_r as select public.run_email_timer() said;
select case when (select said from t75_r) = '3 handed over' and pg_temp.asked() = 'e2e-friend operator-b person' then 'PASS' else 'FAIL: ' || (select said from t75_r) || ': ' || coalesce(pg_temp.asked(), 'none') end
  as "T1 Item179 an email about a listing a test account posted, and one to a test account, never leave; every other email does";
select case when public.is_test_address(null) is false and public.is_test_address('a@b.example') is false and public.is_test_address(' MyPlatform-e2e-1@b.example') and public.is_test_address('A@B.INVALID ') then 'PASS' else 'FAIL' end
  as "T2 Item179 what counts as a test address, and an email with no address counts as none";
select case when not has_function_privilege('anon', 'public.is_test_address(text)', 'execute') and not has_function_privilege('authenticated', 'public.is_test_address(text)', 'execute')
             and not has_function_privilege('anon', 'public.run_email_timer()', 'execute') and not has_function_privilege('authenticated', 'public.run_email_timer()', 'execute') then 'PASS' else 'FAIL' end
  as "T3 no member and no stranger can run either function";

\i sql/revert/102_no_test_mail_revert.sql
\i sql/revert/102_no_test_mail_revert.sql
create temp table t75_s as select public.run_email_timer() said;
select case when to_regprocedure('public.is_test_address(text)') is null and pg_temp.asked() like '%operator-a%' then 'PASS' else 'FAIL' end
  as "T4 CONTROL after the revert the email about the test listing leaves again, so T1 proves the change";
\i sql/102_no_test_mail.sql
\i sql/102_no_test_mail.sql
\i sql/113_email_config_waits.sql
select case when to_regprocedure('public.is_test_address(text)') is not null then 'PASS' else 'FAIL' end as "T5 applied twice, in place";

drop schema net cascade; drop schema vault cascade;
delete from public.email_outbox where to_email like '%@t75.example' or to_email = 'robot@example.invalid';
delete from public.listings where id in (select id from t75_two);
delete from auth.users where id in ('75750000-0075-4075-8075-000000000001', '75750000-0075-4075-8075-000000000002');
update public.email_outbox set failed_at = null, error = null where error = 't75 set aside';
