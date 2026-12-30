-- Takes sql/117 back: current_profile_id() as sql/rls_policies.sql wrote it, profiles_update as sql/093 left it, renew_listing() as sql/064 wrote it.
begin;

create or replace function public.current_profile_id()
returns uuid
language sql
stable security definer
set search_path = public
as $$
  select id from public.profiles where user_id = auth.uid();
$$;

alter policy profiles_update on public.profiles
  using (user_id = (select auth.uid())
         or ((select public.is_operator()) and (status <> 'removed' or (select public.caller_operator_rank()) = 3)));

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
  if v_profile_id is null then
    raise exception 'No profile for the current session';
  end if;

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
