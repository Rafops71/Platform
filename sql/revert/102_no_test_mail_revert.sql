-- Revert of sql/102: the email timer as sql/100 left it. No email is touched. Undo the change in scripts/send-listing-emails.js with it:
-- the backup sender calls is_test_address(). Safe to run twice.
begin;

create or replace function public.run_email_timer()
returns text
language plpgsql
set search_path = ''
as $$
declare
  r record;
  v_key text;
  v_from text;
  v_sent int := 0;
  v_paused timestamptz;
begin
  if to_regclass('net._http_response') is null or to_regclass('vault.decrypted_secrets') is null then return 'not available'; end if;
  if not pg_try_advisory_xact_lock(hashtext('run_email_timer')) then return 'busy'; end if;

  -- 1. The answers.
  for r in
    select o.id, o.attempts, o.claimed_at, a.id as answer, a.status_code as code, coalesce(a.content, a.error_msg, 'no answer') as said
      from public.email_outbox o left join net._http_response a on a.id = o.request_id and a.created >= o.claimed_at
     where o.request_id is not null and o.sent_at is null and o.failed_at is null
  loop
    if r.answer is null then
      -- Still under way. After 10 minutes the answer is lost (pg_net keeps its tables unlogged): try again under the same key.
      if r.claimed_at < now() - interval '10 minutes' then
        update public.email_outbox set request_id = null where id = r.id;
      end if;
    elsif r.code between 200 and 299 or (r.code = 409 and r.said like '%invalid_idempotent_request%') then
      -- That 409 means the provider already took an email under this row's key, from the backup sender.
      update public.email_outbox set sent_at = now(), attempts = attempts + 1, error = null, request_id = null where id = r.id;
    elsif r.code = 429 or r.code = 401 or (r.code = 409 and r.said like '%concurrent_idempotent_requests%') then
      -- Says nothing about this email: it keeps its tries and goes out later.
      update public.email_outbox set request_id = null, claimed_at = null, error = left('HTTP ' || r.code || ': ' || r.said, 2000) where id = r.id;
      if r.code = 401 then
        update public.email_timer_state set paused_until = now() + interval '1 hour', note = 'the provider refused the key';
      elsif r.code = 429 and r.said not like '%rate_limit_exceeded%' then
        update public.email_timer_state set paused_until = (date_trunc('day', now() at time zone 'UTC') + interval '1 day 1 minute') at time zone 'UTC', note = 'allowance used up';
      end if;
    else
      update public.email_outbox
         set attempts = attempts + 1, request_id = null, error = left('HTTP ' || coalesce(r.code::text, '-') || ': ' || r.said, 2000),
             failed_at = case when attempts + 1 >= 5 or (r.code between 400 and 499 and r.code not in (403, 408)) then now() end
       where id = r.id;
    end if;
  end loop;

  -- 2. The next ones.
  select paused_until into v_paused from public.email_timer_state;
  if v_paused > now() then return 'paused until ' || v_paused; end if;
  execute 'select max(decrypted_secret) filter (where name = ''resend_api_key''), max(decrypted_secret) filter (where name = ''listing_email_from'') from vault.decrypted_secrets'
    into v_key, v_from;
  if v_key is null or v_from is null then return 'no key'; end if;

  for r in
    select o.id, o.to_email, o.subject, o.body_text, o.body_html, o.reply_to
      from public.email_outbox o
     where o.sent_at is null and o.failed_at is null and o.request_id is null
       and o.to_email !~* '\.invalid\s*$'
       and (o.claimed_at is null or o.claimed_at < now() - greatest(interval '10 minutes' * (o.attempts = 0)::int, interval '5 minutes' * o.attempts * o.attempts))
       and (o.allow_to_held or not exists (select 1 from public.profiles p where p.status = 'removed' and lower(p.email) = lower(o.to_email)))
     order by (o.related_listing_id is not null), o.created_at
     limit 8
     for update of o skip locked
  loop
    update public.email_outbox
       set claimed_at = now(),
           request_id = net.http_post(
             url := 'https://api.resend.com/emails',
             body := jsonb_strip_nulls(jsonb_build_object('from', v_from, 'to', r.to_email, 'subject', r.subject, 'text', r.body_text, 'html', r.body_html, 'reply_to', r.reply_to)),
             headers := jsonb_build_object('Content-Type', 'application/json', 'User-Agent', 'myplatform/1.0', 'Authorization', 'Bearer ' || v_key, 'Idempotency-Key', 'email-outbox/' || r.id),
             timeout_milliseconds := 15000)
     where id = r.id;
    v_sent := v_sent + 1;
  end loop;

  -- pg_cron writes a line for every minute; a week of them is enough.
  if extract(minute from now()) = 7 and to_regclass('cron.job_run_details') is not null then
    begin
      delete from cron.job_run_details d using cron.job j where j.jobid = d.jobid and j.jobname = 'send-emails' and d.end_time < now() - interval '7 days';
    exception when others then null;   -- tidying never stops the sending
    end;
  end if;
  return v_sent || ' handed over';
end $$;
revoke all on function public.run_email_timer() from public, anon, authenticated, service_role;
drop function if exists public.is_test_address(text);

commit;
