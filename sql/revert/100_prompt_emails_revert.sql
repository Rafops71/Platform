-- Revert of sql/100: the database stops sending; send-emails.yml empties the queue alone again. The key and the sender leave the vault, and
-- pg_net goes (nothing else here uses it). No queued email is lost: one under way is marked by nobody and is sent again under the same
-- Idempotency-Key, which the provider does not deliver twice within 24 hours. Safe to run twice.
begin;
do $$ begin
  if to_regclass('cron.job') is not null then perform cron.unschedule(jobid) from cron.job where jobname = 'send-emails'; end if;
  if to_regclass('vault.secrets') is not null then delete from vault.secrets where name in ('resend_api_key', 'listing_email_from'); end if;
end $$;
drop function if exists public.run_email_timer();
drop table if exists public.email_timer_state;
drop extension if exists pg_net;
alter table public.email_outbox drop column if exists request_id, drop column if exists claimed_at;
commit;
