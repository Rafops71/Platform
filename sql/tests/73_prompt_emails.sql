-- 73_prompt_emails.sql
--
-- Proves sql/100 and its revert: the database empties the email queue itself, once a minute. pg_cron, pg_net and the vault are NOT in this
-- server, so they are stood in for by the few objects sql/100 uses, shaped as Supabase documents them. Real ones: staging, 27 Dec 2026.
-- Ends with 100 and 102 applied and the stand-ins gone.

\set QUIET on
\pset pager off

\echo
\echo '=========== PROMPT EMAILS ==========='

select case when public.run_email_timer() = 'not available' and to_regclass('net._http_response') is null and to_regclass('cron.job') is null then 'PASS' else 'FAIL' end
  as "T1 without pg_net and the vault the timer does nothing and the migration made no schedule";

create schema cron; create schema net; create schema vault;
create table cron.job (jobid bigserial primary key, jobname text unique, schedule text, command text);
create table cron.job_run_details (jobid bigint, end_time timestamptz);
create function cron.schedule(text, text, text) returns bigint language sql as $f$ insert into cron.job (jobname, schedule, command) values ($1, $2, $3) returning jobid $f$;
create function cron.unschedule(bigint) returns boolean language sql as $f$ delete from cron.job where jobid = $1 returning true $f$;
create table net._http_response (id bigint, status_code int, content text, error_msg text, created timestamptz not null default now());
create table net.asked (id bigserial primary key, url text, body jsonb, headers jsonb);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 2000)
  returns bigint language sql as $f$ insert into net.asked (url, body, headers) values (url, body, headers) returning id $f$;
create table vault.secrets (name text, secret text);
create view vault.decrypted_secrets as select name, secret as decrypted_secret from vault.secrets;
insert into cron.job (jobname, schedule, command) values ('someone-elses-job', '0 1 * * *', 'select 1');

\i sql/100_prompt_emails.sql
\i sql/100_prompt_emails.sql
select case when (select count(*) from cron.job where jobname = 'send-emails' and schedule = '* * * * *' and command = 'select public.run_email_timer();') = 1
             and (select count(*) from cron.job) = 2 then 'PASS' else 'FAIL' end
  as "T2 applied twice, one job runs every minute and nobody else's job is touched";

update public.email_outbox set failed_at = now(), error = 't73 set aside' where sent_at is null and failed_at is null;   -- what earlier files queued
create temp table t73_l as select id from public.listings limit 1;
create function pg_temp.mail(p_to text, p_age int, p_listing boolean default false) returns void language sql as $f$
  insert into public.email_outbox (to_email, subject, body_text, body_html, related_listing_id, created_at)
  values (p_to || '@t73.example', 'Subject', 'Hello', case when p_listing then '<p>Hello</p>' end, case when p_listing then (select id from t73_l) end, now() - make_interval(mins => p_age)) $f$;
create function pg_temp.st(p_to text) returns public.email_outbox language sql as $f$ select * from public.email_outbox where to_email = p_to || '@t73.example' $f$;
create function pg_temp.answer(p_to text, p_code int, p_text text default '{}') returns void language sql as $f$
  insert into net._http_response (id, status_code, content) select request_id, p_code, p_text from public.email_outbox where to_email = p_to || '@t73.example' $f$;
create function pg_temp.asked(p_to text) returns bigint language sql as $f$ select count(*) from net.asked where body ->> 'to' = p_to || '@t73.example' $f$;

select pg_temp.mail('listing' || n, 60 - n, true) from generate_series(1, 9) n;
select pg_temp.mail('person', 1);
select pg_temp.mail('held', 5);
insert into public.email_outbox (to_email, subject, body_text) values ('robot@example.invalid', 'Subject', 'Hello');
do $$ begin perform public.test_invite('t73-held@example.invalid'); insert into auth.users (id, email, raw_user_meta_data) values ('73730000-0073-4073-8073-000000000001', 't73-held@example.invalid',
  '{"first_name":"T","last_name":"Held","phone":"+3200007300","country":"Chile"}'); end $$;
alter table public.profiles disable trigger user;
update public.profiles set email = 'held@t73.example', status = 'removed' where email = 't73-held@example.invalid';
alter table public.profiles enable trigger user;

select case when public.run_email_timer() = 'no key' and (select count(*) from net.asked) = 0 then 'PASS' else 'FAIL' end as "T3 without the key nothing is sent";
insert into vault.secrets values ('resend_api_key', 'k73'), ('listing_email_from', 'MyPlatform <x@t73.example>');
select case when public.run_email_timer() = '8 handed over' and pg_temp.asked('person') = 1 and pg_temp.asked('listing7') = 1 and pg_temp.asked('listing8') = 0 then 'PASS' else 'FAIL' end
  as "T4 eight at most in one minute, what is addressed to one person first, then the oldest";
select case when bool_and(url = 'https://api.resend.com/emails' and headers ->> 'Authorization' = 'Bearer k73' and headers ? 'User-Agent' and body ->> 'from' = 'MyPlatform <x@t73.example>'
               and headers ->> 'Idempotency-Key' = 'email-outbox/' || (select o.id from public.email_outbox o where o.to_email = body ->> 'to'))
             and (select body ? 'html' from net.asked where body ->> 'to' = 'listing1@t73.example') and not (select body ? 'html' or body ? 'reply_to' from net.asked where body ->> 'to' = 'person@t73.example')
            then 'PASS' else 'FAIL' end
  as "T5 each request carries the key, the sender and the row's own Idempotency-Key, and the formatted text only where there is one" from net.asked;
select case when public.run_email_timer() = '2 handed over' and pg_temp.asked('person') = 1 and pg_temp.asked('held') = 0 and (select count(*) from net.asked where body ->> 'to' like '%invalid') = 0 then 'PASS' else 'FAIL' end
  as "T6 what is under way is not sent again; a member on hold and a test address get nothing";

select pg_temp.answer('person', 200), pg_temp.answer('listing1', 500), pg_temp.answer('listing2', 422), pg_temp.answer('listing3', 409, '{"name":"invalid_idempotent_request"}'),
       pg_temp.answer('listing4', 429, '{"name":"rate_limit_exceeded"}'), pg_temp.answer('listing5', null);
select case when public.run_email_timer() = '1 handed over' and (pg_temp.st('person')).sent_at is not null and (pg_temp.st('listing3')).sent_at is not null
             and (pg_temp.st('listing2')).failed_at is not null and (pg_temp.st('listing1')).attempts = 1 and (pg_temp.st('listing1')).failed_at is null and (pg_temp.st('listing5')).attempts = 1
             and pg_temp.asked('listing4') = 2 and (pg_temp.st('listing4')).attempts = 0 then 'PASS' else 'FAIL' end
  as "T7 accepted is sent, refused is given up, provider trouble waits, too many a second goes again at once and costs no try";
update public.email_outbox set claimed_at = now() - interval '6 minutes' where to_email in ('listing1@t73.example', 'listing5@t73.example', 'listing6@t73.example');
update public.email_outbox set claimed_at = now() - interval '11 minutes' where to_email = 'listing7@t73.example';
select case when public.run_email_timer() = '3 handed over' and pg_temp.asked('listing1') = 2 and pg_temp.asked('listing5') = 2 and pg_temp.asked('listing6') = 1 and pg_temp.asked('listing7') = 2
             and (select count(distinct headers ->> 'Idempotency-Key') from net.asked where body ->> 'to' = 'listing7@t73.example') = 1 then 'PASS' else 'FAIL' end
  as "T8 after five minutes provider trouble is tried again; an answer lost for ten minutes is asked again under the same key";

select pg_temp.answer('listing1', 429, '{"name":"daily_quota_exceeded"}');
select pg_temp.mail('late', 0);
create temp table t73_q as select public.run_email_timer() said;   -- its own statement: the next one reads what it wrote
select case when (select said from t73_q) like 'paused until%' and pg_temp.asked('late') = 0 and (pg_temp.st('listing1')).attempts = 1 and (pg_temp.st('listing1')).failed_at is null
             and (select paused_until > now() and paused_until <= now() + interval '1 day 1 minute' from public.email_timer_state) then 'PASS' else 'FAIL' end
  as "T9 the day's allowance used up: nothing goes out until midnight UTC and no email loses a try";
update public.email_timer_state set paused_until = now() - interval '1 minute';
select case when public.run_email_timer() = '2 handed over' and pg_temp.asked('late') = 1 and pg_temp.asked('listing1') = 3 then 'PASS' else 'FAIL' end as "T10 the next day what waited goes out";
update public.email_outbox set attempts = 4 where to_email = 'late@t73.example';
select pg_temp.answer('late', 503);
select public.run_email_timer();
select case when (pg_temp.st('late')).failed_at is not null and (pg_temp.st('late')).attempts = 5 then 'PASS' else 'FAIL' end as "T11 the fifth failure gives the email up";
select pg_temp.answer('listing1', 401, '{"message":"API key is invalid"}');
create temp table t73_k as select public.run_email_timer() said;
select case when (select said from t73_k) like 'paused until%' and (pg_temp.st('listing1')).attempts = 1 and (pg_temp.st('listing1')).failed_at is null and (pg_temp.st('listing1')).error like 'HTTP 401%' then 'PASS' else 'FAIL' end
  as "T14 a refused key pauses the sending for an hour and costs no email a try";
select case when not has_function_privilege('anon', 'public.run_email_timer()', 'execute') and not has_function_privilege('authenticated', 'public.run_email_timer()', 'execute')
             and not has_table_privilege('authenticated', 'public.email_timer_state', 'select') and not has_table_privilege('anon', 'public.email_timer_state', 'select') then 'PASS' else 'FAIL' end
  as "T12 no member and no stranger can run the timer or read its state";

create temp table t73_n as select count(*) n from public.email_outbox;
\i sql/revert/100_prompt_emails_revert.sql
\i sql/revert/100_prompt_emails_revert.sql
select case when to_regprocedure('public.run_email_timer()') is null and (select count(*) from cron.job) = 1 and (select count(*) from vault.secrets) = 0
             and (select count(*) from public.email_outbox) = (select n from t73_n) then 'PASS' else 'FAIL' end
  as "T13 AFTER THE REVERT the job, the timer and the key are gone and no email is lost";
drop schema cron cascade; drop schema net cascade; drop schema vault cascade;
delete from public.email_outbox where to_email like '%@t73.example' or to_email = 'robot@example.invalid';
update public.email_outbox set failed_at = null, error = null where error = 't73 set aside';
\i sql/100_prompt_emails.sql
-- 100 brought back its own version of the timer; 102 is the one in force
\i sql/102_no_test_mail.sql
\i sql/113_email_config_waits.sql
