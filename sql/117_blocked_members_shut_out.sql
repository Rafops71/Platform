-- 117: a suspended member, or one on hold, is shut out at once, also from a page they still have open
-- (docs/AGREED-2026-12-30-lock-open-page.md; Item 202).
-- applied-probe: select pg_get_functiondef('public.current_profile_id()'::regprocedure) like '%suspended%'
--
-- WHY. A window that was open keeps its session for up to an hour. In that hour a suspended member could still read, change and DELETE their own
-- listings and read the messages they had received: every rule that says "your own" asks current_profile_id(), and it answered them.
-- WHAT. current_profile_id() gives no answer to a caller who is suspended or on hold, so every "your own" rule closes with it. Their own profile
-- row stays readable, because the page reads there why it must sign them out; it can no longer be changed by them.
-- Pending and rejected accounts are as before. No member's data is changed: after a reinstatement or a restore all of it is theirs again.
-- Safe to run twice. Revert: sql/revert/117_blocked_members_shut_out_revert.sql. Proof: sql/tests/90_blocked_members_shut_out.sql.
begin;

create or replace function public.current_profile_id()
returns uuid
language sql
stable security definer
set search_path = public
as $$
  select id from public.profiles where user_id = auth.uid() and status not in ('suspended', 'removed');
$$;

alter policy profiles_update on public.profiles
  using ((user_id = (select auth.uid()) and (select public.current_profile_id()) is not null)
         or ((select public.is_operator()) and (status <> 'removed' or (select public.caller_operator_rank()) = 3)));

-- renew_listing() as sql/064 wrote it, less its first check, whose vaguer words would now come before "Your account is not active".
create or replace function public.renew_listing(p_listing_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_profile_id uuid := public.current_profile_id();
  v_updated timestamptz;
begin
  -- Null for a suspended or held member since 117: refused here, in the same words.
  -- Added by 026. A suspended member could otherwise keep their listings
  -- looking fresh indefinitely.
  if not exists (select 1 from public.profiles p
                  where p.id = v_profile_id and p.status = 'approved') then
    raise exception 'Your account is not active on this platform.'
      using errcode = '42501';
  end if;

  -- Ownership is checked here rather than left to RLS, because this is a
  -- definer function and RLS does not stand behind it. An unowned id must not
  -- silently renew somebody else's listing, and must not quietly do nothing
  -- either: the caller is told.
  -- Added by 064: the flag tells enforce_listing_statements that this update is the poster
  -- re-confirming their statements. It lasts for this transaction only and is cleared below.
  perform set_config('myplatform.reconfirm_listing', p_listing_id::text, true);

  update public.listings
     set updated_at = now()
   where id = p_listing_id
     and user_id = v_profile_id
  returning updated_at into v_updated;

  perform set_config('myplatform.reconfirm_listing', '', true);

  if v_updated is null then
    raise exception 'Listing not found, or not yours';
  end if;

  insert into public.activity_log (user_id, action, details)
    values (v_profile_id, 'listing_renewed',
            jsonb_build_object('listing_id', p_listing_id));

  return v_updated;
end;
$$;

commit;
