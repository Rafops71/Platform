-- 080: the member's previous sign-in (owner, 1 Dec 2026; docs/AGREED-2026-11-30-listing-documents-lines.md, items 43, 45 -
-- "Your Activity: Active Listings, Unread Messages, Last Login" on the member's Home page).
-- applied-probe: select exists (select 1 from pg_proc where proname = 'my_previous_login')
--
-- WHAT CHANGES (additive; nothing existing is changed)
--   my_previous_login(): the time of the calling member's sign-in BEFORE the current one, read from the 'login' rows the platform
--   already records in activity_log (js/auth.js, through record_activity()). activity_log is Operator-read only, so a member cannot
--   read those rows; this function hands a member back one timestamp of their OWN logins and nothing else. SECURITY DEFINER for
--   that reason, with a fixed search_path; it takes no argument, so it can only ever answer for the caller. A member with fewer
--   than two recorded sign-ins gets NULL.
--   LIMIT, by design: the platform records a sign-in when a password is entered (js/auth.js), not when a session resumes. So "the
--   sign-in before the newest" is the previous password sign-in, from whichever device; a sign-in made on a second device after
--   this session started would be counted as the newest. If the platform's own record of a sign-in fails to be written (js/auth.js
--   logs it after the password is accepted and does not stop the sign-in if that write fails), the newest row is the PREVIOUS sign-in and
--   this function skips it: Home then shows the one before, or nothing.
begin;

create or replace function public.my_previous_login()
returns timestamptz
language sql
stable
security definer
set search_path to 'public'
as $$
  select a.created_at
    from public.activity_log a
   where a.user_id = public.current_profile_id()
     and a.action = 'login'
   order by a.created_at desc
   offset 1 limit 1;
$$;

revoke execute on function public.my_previous_login() from public, anon;
grant  execute on function public.my_previous_login() to authenticated, service_role;

commit;
