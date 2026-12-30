-- 86_email_config_waits.sql
--
-- Proves sql/113 and its revert: when the provider refuses the KEY or the SENDER, every email waits and none is given up; a refusal of the
-- email itself is still given up. pg_net and the vault are stood in for, as in 73. The AI count leaves out listings posted by test accounts.

\set QUIET on
\pset pager off

\echo
\echo '=========== A REFUSED KEY LOSES NO EMAIL ==========='

create schema net; create schema vault;
create table net._http_response (id bigint, status_code int, content text, error_msg text, created timestamptz not null default now());
create table net.asked (id bigserial primary key, body jsonb);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 2000)
  returns bigint language sql as $f$ insert into net.asked (body) values (body) returning id $f$;
create table vault.secrets (name text, secret text);
create view vault.decrypted_secrets as select name, secret as decrypted_secret from vault.secrets;
insert into vault.secrets values ('resend_api_key', 'k86'), ('listing_email_from', 'MyPlatform <x@t86.example>');
update public.email_outbox set failed_at = now(), error = 't86 set aside' where sent_at is null and failed_at is null;
update public.email_timer_state set paused_until = null, note = null;
insert into public.email_outbox (to_email, subject, body_text) values ('one@t86.example', 'S', 'B'), ('two@t86.example', 'S', 'B');

create function pg_temp.st86(p_to text) returns public.email_outbox language sql as $f$ select * from public.email_outbox where to_email = p_to || '@t86.example' $f$;
create function pg_temp.answer86(p_to text, p_code int, p_text text) returns void language sql as $f$
  insert into net._http_response (id, status_code, content) select request_id, p_code, p_text from public.email_outbox where to_email = p_to || '@t86.example' and request_id is not null $f$;
create function pg_temp.hour_passes86() returns void language sql as $f$
  update public.email_timer_state set paused_until = now() - interval '1 minute';
  update public.email_outbox set claimed_at = claimed_at - interval '3 hours' where to_email like '%@t86.example' $f$;
-- eight refusals in a row: more than the five tries an email has
create function pg_temp.refused86(p_times int) returns void language plpgsql as $f$
begin
  for i in 1..p_times loop
    perform public.run_email_timer();
    perform pg_temp.answer86('one', 403, '{"name":"validation_error","message":"The domain is not verified."}');
    perform pg_temp.answer86('two', 403, '{"name":"suspended_api_key"}');
    perform public.run_email_timer();
    if i < p_times then perform pg_temp.hour_passes86(); end if;
  end loop;
end $f$;

select pg_temp.refused86(8);
select case when (pg_temp.st86('one')).failed_at is null and (pg_temp.st86('one')).attempts = 0 and (pg_temp.st86('two')).failed_at is null and (pg_temp.st86('two')).attempts = 0
             and (pg_temp.st86('one')).error like 'HTTP 403%' then 'PASS' else 'FAIL ' || (pg_temp.st86('one')).attempts end
  as "T1 eight refusals of the key or the sender: no email is given up and none loses a try";
select case when paused_until between now() + interval '50 minutes' and now() + interval '61 minutes' and note like '%refused%' then 'PASS' else 'FAIL' end
  as "T2 the sending waits an hour and says why" from public.email_timer_state;
select pg_temp.hour_passes86();
select public.run_email_timer();
select pg_temp.answer86('one', 200, '{}'), pg_temp.answer86('two', 422, '{"name":"validation_error"}');
select public.run_email_timer();
select case when (pg_temp.st86('one')).sent_at is not null and (pg_temp.st86('two')).failed_at is not null and (pg_temp.st86('two')).attempts = 1 then 'PASS' else 'FAIL' end
  as "T3 once the key is right the email leaves; an email that is itself refused is still given up at once";

-- the AI count
create temp table t86 (k text, id uuid);
insert into t86 values ('ta', '86000000-0000-0000-0000-000000000001'), ('real', '86000000-0000-0000-0000-000000000002'), ('op', '86000000-0000-0000-0000-000000000003');
select public.test_invite(k || '86@t86.example') from t86;
insert into auth.users (id, email, raw_user_meta_data) select id, k || '86@t86.example', '{"first_name":"P","last_name":"Q","phone":"+32","country":"Chile","language":"en"}' from t86;
update public.profiles set status = 'approved' where user_id in (select id from t86);
update public.profiles set operator_tier = null, role = 'participant', appointed_by = null where operator_tier is not null;
update public.profiles set role = 'operator', operator_tier = 'admin' where user_id = '86000000-0000-0000-0000-000000000003';
select public.test_sign_approved();
create function pg_temp.post86(p_n int) returns void language plpgsql as $f$
declare v uuid; h text; u uuid := ('86000000-0000-0000-0000-00000000000' || p_n)::uuid;
begin
  perform set_config('test.uid', u::text, true);
  insert into public.listings (user_id, reference_number, type, commodity, specification, quantity, unit, incoterm, origin, price_conditions, currency, price_unit, poster_role,
      principal_kind, docs_seen, readiness, truth_confirmed)
    values ((select id from public.profiles where user_id = u), 'x', 'sell', 'Iron Ore — Fines', 'Words of ' || p_n, 100, 'Metric tons', 'FOB', 'Chile', '9500', 'USD', 'Metric tons',
      'principal', 'producer', 'held', '{own_available}', true) returning id into v;
  select text_hash into h from public.listing_check_texts(v);
  perform set_config('test.uid', '', true);
  perform public.listing_opinion_take(v, u, 1000000);
  perform public.listing_opinion_record(v, 'clear', h);
  perform set_config('test.uid', '86000000-0000-0000-0000-000000000003', true);
  perform public.operator_decide_listing_check(v, true, h);
  perform set_config('test.uid', '', true);
end $f$;
alter table public.profiles disable trigger user;
update public.profiles set email = 'myplatform-e2e-robot@t86.example' where user_id = '86000000-0000-0000-0000-000000000001';
alter table public.profiles enable trigger user;
delete from public.ai_opinion_results;
select pg_temp.post86(1);
select case when (select count(*) from public.ai_opinion_results) = 0 and exists (select 1 from public.listing_checks c join public.listings l on l.id = c.listing_id
             where l.specification = 'Words of 1' and c.decided_at is not null and c.ai_opinion = 'clear') then 'PASS' else 'FAIL' end
  as "T4 the Operator's decision about a listing a test account posted works and is not counted";
select pg_temp.post86(2);
select case when (select string_agg(opinion || ' ' || approved, ',') from public.ai_opinion_results) = 'clear true' then 'PASS' else 'FAIL' end
  as "T5 CONTROL a member's listing is counted";

\i sql/revert/113_email_config_waits_revert.sql
insert into public.email_outbox (to_email, subject, body_text) values ('three@t86.example', 'S', 'B');
create function pg_temp.refused386() returns void language plpgsql as $f$
begin
  for i in 1..12 loop   -- one round sends, the next reads the answer
    update public.email_outbox set claimed_at = claimed_at - interval '3 hours' where to_email = 'three@t86.example' and request_id is null;
    perform public.run_email_timer();
    perform pg_temp.answer86('three', 403, '{"name":"suspended_api_key"}');
  end loop;
  perform public.run_email_timer();
end $f$;
update public.email_timer_state set paused_until = null, note = null;
select pg_temp.refused386();
select case when (pg_temp.st86('three')).failed_at is not null then 'PASS' else 'FAIL' end
  as "T6 CONTROL after the revert the same refusals give the email up, so T1 proves the change";
\i sql/113_email_config_waits.sql
\i sql/113_email_config_waits.sql
select case when position('401, 403, 429' in pg_get_functiondef('public.run_email_timer()'::regprocedure)) > 0
             and not has_function_privilege('authenticated', 'public.run_email_timer()', 'execute') then 'PASS' else 'FAIL' end as "T7 applied twice, in place, and still closed to members";
drop schema net cascade; drop schema vault cascade;
update public.email_timer_state set paused_until = null, note = null;
delete from public.ai_opinion_results;
delete from public.email_outbox where to_email like '%@t86.example';
delete from public.listings where specification like 'Words of _';
update public.profiles set operator_tier = null, role = 'participant' where user_id in (select id from t86);
delete from auth.users where id in (select id from t86);
update public.email_outbox set failed_at = null, error = null where error = 't86 set aside';
