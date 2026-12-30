-- Is a restored NEW PROJECT safe and complete? Run by scripts/restore-to-new-project.sh after scripts/verify-restore.sql.
-- verify-restore.sql asks whether the DATA came back; this asks whether the RULES around it are in place: the nightly backup is taken without
-- privileges, so a copy made from it alone has none. Raises when something is missing. Words only, never a count (public run logs).
\set ON_ERROR_STOP on

do $$
declare v text;
begin
  select string_agg(relname, ', ' order by relname) into v from pg_class
   where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity;
  if v is not null then raise exception 'Row protection is OFF on: %. Do not open this platform.', v; end if;

  -- What a member needs, and what nobody outside may read.
  if not has_table_privilege('authenticated', 'public.listings', 'select') or not has_column_privilege('authenticated', 'public.messages', 'body', 'select')
     or not has_function_privilege('authenticated', 'public.get_public_listings()', 'execute') then
    raise exception 'Members have no access to the listings or the messages: the privileges did not come with the structure. Run scripts/apply-sql.js on a new project.';
  end if;
  if has_column_privilege('authenticated', 'public.messages', 'sender_id', 'select') then
    raise exception 'Members can read who wrote a message (sql/120 is missing). Run scripts/apply-sql.js, then this check again.';
  end if;
  if has_table_privilege('anon', 'public.email_outbox', 'select') or has_table_privilege('authenticated', 'public.email_outbox', 'select')
     or has_function_privilege('authenticated', 'public.run_email_timer()', 'execute') then
    raise exception 'Members can reach the email queue. Do not open this platform.';
  end if;
  raise notice 'Row protection and privileges: in place.';

  if not exists (select 1 from pg_trigger t where t.tgrelid = 'auth.users'::regclass and t.tgname = 'on_auth_user_created' and t.tgenabled = 'O') then
    raise exception 'A new registration would get no profile: the trigger on the sign-in table is missing.';
  end if;
  raise notice 'Registration trigger: in place.';
end $$;

do $$
declare v text;
begin
  if to_regclass('cron.job') is null then
    raise warning 'NO TIMERS: pg_cron is not switched on in this database, so no email leaves by itself. Switch it on and apply sql files 061, 093, 100, 102 and 113 again.';
    return;
  end if;
  execute $q$select string_agg(t, ', ') from unnest(array['send-emails', 'purge-removed-members', 'purge-closed-candidate-recommendations']) t
              where not exists (select 1 from cron.job j where j.jobname = t and j.active)$q$ into v;
  if v is not null then raise exception 'These timers are missing: %', v; end if;
  raise notice 'The three timers: in place.';
end $$;

do $$
declare v boolean := false;
begin
  if to_regclass('vault.secrets') is not null then
    execute $q$select count(*) = 2 from vault.secrets where name in ('resend_api_key', 'listing_email_from')$q$ into v;
  end if;
  if v then raise notice 'The email key: in place.';
  else raise warning 'NO EMAIL KEY yet: waiting emails stay in the queue. Look at the queue first, then run email-timer-key.yml (see the recovery document).';
  end if;
end $$;
