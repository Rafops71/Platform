-- 093: stand-in Operators (owner, 19 Dec 2026; docs/AGREED-2026-12-19-stand-in-operators.md).
-- applied-probe: select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'operator_tier')
--
-- Three seats, no more: admin (the owner's account), one senior stand-in, one junior stand-in. profiles.operator_tier names the seat.
-- is_operator() is NOT changed: every Operator, whatever the seat, keeps the day-to-day work. What changes is who may touch whom, and how a seat is filled:
--   * the cap of three is three unique partial indexes (one admin, one senior, one junior): a fourth seat cannot exist;
--   * role and operator_tier change only through appoint_stand_in() / demote_stand_in(); a direct UPDATE of either is refused for every
--     signed-in caller, the admin included (a direct database connection with no end-user session is exempt, as it always was);
--   * an Operator cannot change a profile of an equal or higher seat, and cannot change their own status;
--   * authorize_member_delete() and authorize_recovery_link() are the rule for the two jobs the edge functions do with the service key;
--   * the activity log refuses any update or delete from a signed-in session (belt and braces over the missing grants of sql/074), and
--     purge_orphaned_activity() no longer deletes log rows (owner, 19 Dec 2026); it still clears orphaned notifications and unsent test mail;
--   * the admin's profile cannot be deleted.
-- An Operator with no seat (operator_tier null: the test accounts and any older Operator) is treated as the lowest rank, never higher.
-- Owner, 19 Dec 2026 (second round): the admin appoints up to 2 seniors; a senior appoints the junior; seniors cannot act on each other;
--   a SENIOR's member delete looks instant and final but keeps the member restorable by the admin only for 30 days (status 'removed',
--   hidden from everybody but the admin, login blocked by the edge function); purge_removed_members() makes it final after 30 days.
--   The admin's own deletes stay instant and final. Nothing in a senior's view shows the hold.
-- Revert: sql/revert/093_stand_in_operators_revert.sql.
begin;

-- ---------------------------------------------------------------- the seats --
alter table public.profiles add column if not exists operator_tier text;
-- Owner, 19 Dec 2026: a senior acts only on the junior they appointed themselves (the admin on any); null = nobody's but the admin's.
alter table public.profiles add column if not exists appointed_by uuid references public.profiles(id) on delete set null;
alter table public.profiles drop constraint if exists profiles_operator_tier_check;
alter table public.profiles add constraint profiles_operator_tier_check
  check (operator_tier is null or (role = 'operator' and operator_tier in ('admin', 'senior', 'junior')));
alter table public.profiles add column if not exists removed_at timestamptz;
alter table public.profiles add column if not exists removed_by uuid;
alter table public.profiles add column if not exists removed_prev_status text;
alter table public.profiles drop constraint if exists profiles_status_check;
alter table public.profiles add constraint profiles_status_check
  check (status in ('pending','approved','rejected','suspended','removed'));
create unique index if not exists profiles_one_admin  on public.profiles ((true)) where operator_tier = 'admin';
drop index if exists public.profiles_one_senior;   -- two seniors are allowed now (owner, 19 Dec 2026): admin + 2 seniors, or admin + 1 senior + 1 junior
create unique index if not exists profiles_one_junior on public.profiles ((true)) where operator_tier = 'junior';

-- (Named trg_seats_cap so it fires AFTER trg_protect_profile_columns: a refused seat change says 42501 first.)
-- The cap, for every write path (the functions below, a direct UPDATE, the SQL editor): 3 seats in all, at most 2 seniors.
-- An advisory lock makes two simultaneous appointments queue instead of both passing the count.
create or replace function public.trg_operator_seats()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.operator_tier is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.operator_tier is not distinct from new.operator_tier then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('myplatform.operator_seats'));
  if (select count(*) from public.profiles where operator_tier is not null and id <> new.id) >= 3 then
    raise exception 'There are already 3 Operators' using errcode = '23505';
  end if;
  if new.operator_tier = 'senior'
     and (select count(*) from public.profiles where operator_tier = 'senior' and id <> new.id) >= 2 then
    raise exception 'There are already 2 senior stand-ins' using errcode = '23505';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_seats_cap on public.profiles;
create trigger trg_seats_cap
  before insert or update of operator_tier on public.profiles
  for each row execute function public.trg_operator_seats();

-- The earliest approved Operator becomes the admin, once. CHECK THE LIVE ROW IS THE OWNER'S BEFORE APPLYING (read-only query in the PR).
update public.profiles p set operator_tier = 'admin'
 where p.id = (select o.id from public.profiles o where o.role = 'operator' and o.status = 'approved' order by o.created_at, o.id limit 1)
   and not exists (select 1 from public.profiles a where a.operator_tier = 'admin');

-- ------------------------------------------------------------------- ranks --
-- 3 admin, 2 senior, 1 any other approved Operator, 0 not an Operator.
create or replace function public.caller_operator_rank()
returns integer
language sql
stable security definer
set search_path = public
as $$
  select coalesce((select case p.operator_tier when 'admin' then 3 when 'senior' then 2 else 1 end
                     from public.profiles p
                    where p.user_id = auth.uid() and p.role = 'operator' and p.status = 'approved'), 0);
$$;

-- ------------------------------------------- a profile row's columns, by seat --
create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor  integer;
  v_target integer;
begin
  -- A direct database connection with NO end-user session is exempt (see sql/011 for why this is auth.uid() and not current_user).
  if auth.uid() is null then
    new.updated_at := now();
    return new;
  end if;

  -- The stand-in functions below set this for the one statement they run, after checking who is asking (same pattern as jericho.email_sync).
  -- A signed-in caller has no SQL surface to set it: only RPCs to functions that exist.
  if coalesce(current_setting('myplatform.stand_in_change', true), '') = 'on' then
    new.updated_at := now();
    return new;
  end if;

  v_actor := public.caller_operator_rank();

  -- 'removed' is entered and left only through soft_remove_member() / restore_member(), by nobody's direct UPDATE.
  if (new.status = 'removed') is distinct from (old.status = 'removed') then
    if v_actor = 0 then
      new.status := old.status;
    else
      raise exception 'A member is removed or restored only through the delete and restore functions' using errcode = '42501';
    end if;
  end if;

  if v_actor = 0 then
    new.role := old.role;
    new.status := old.status;
    new.user_id := old.user_id;
    new.operator_tier := old.operator_tier;
    if coalesce(current_setting('jericho.email_sync', true), '') <> 'on' then
      new.email := old.email;
    end if;
    new.updated_at := now();
    return new;
  end if;

  -- An Operator, whatever the seat.
  if new.role is distinct from old.role or new.operator_tier is distinct from old.operator_tier then
    raise exception 'Operator seats change only through appoint_stand_in() and demote_stand_in()' using errcode = '42501';
  end if;

  if old.user_id is distinct from auth.uid() then
    v_target := case when old.role = 'operator'
                     then (case old.operator_tier when 'admin' then 3 when 'senior' then 2 else 1 end)
                     else 0 end;
    if v_target >= v_actor then
      raise exception 'You cannot change an account of your own rank or above' using errcode = '42501';
    end if;
    -- a senior changes only the junior they appointed; any other Operator seat is the admin's
    if v_target = 1 and v_actor = 2 and old.appointed_by is distinct from public.current_profile_id() then
      raise exception 'You can only act on the junior stand-in you appointed' using errcode = '42501';
    end if;
  elsif new.status is distinct from old.status then
    raise exception 'An Operator cannot change their own status' using errcode = '42501';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------- appoint and demote --
create or replace function public.appoint_stand_in(p_profile uuid, p_tier text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor integer := public.caller_operator_rank();
  v_me    uuid    := public.current_profile_id();
  v_t     public.profiles%rowtype;
begin
  if p_tier not in ('senior', 'junior') then
    raise exception 'A stand-in is senior or junior' using errcode = '22023';
  end if;
  if p_tier = 'senior' and v_actor < 3 then
    raise exception 'Only the admin appoints the senior stand-in' using errcode = '42501';
  end if;
  -- Owner, 19 Dec 2026: the admin appoints seniors only; a senior appoints the junior; a senior can never make a senior or an admin.
  if p_tier = 'junior' and v_actor <> 2 then
    raise exception 'Only a senior stand-in appoints the junior stand-in' using errcode = '42501';
  end if;

  select * into v_t from public.profiles where id = p_profile for update;
  if not found then
    raise exception 'No such member' using errcode = '22023';
  end if;
  if v_t.id = v_me or v_t.role <> 'participant' or v_t.status <> 'approved' then
    raise exception 'Only an approved member who is not already an Operator can be appointed' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('myplatform.operator_seats'));
  if (select count(*) from public.profiles where operator_tier is not null) >= 3 then
    raise exception 'There are already 3 Operators' using errcode = '23505';
  end if;
  if p_tier = 'senior' and (select count(*) from public.profiles where operator_tier = 'senior') >= 2 then
    raise exception 'There are already 2 senior stand-ins' using errcode = '23505';
  end if;
  if p_tier = 'junior' and exists (select 1 from public.profiles where operator_tier = 'junior') then
    raise exception 'The junior stand-in seat is taken' using errcode = '23505';
  end if;

  perform set_config('myplatform.stand_in_change', 'on', true);
  update public.profiles set role = 'operator', operator_tier = p_tier,
         appointed_by = case when p_tier = 'junior' then v_me else null end where id = p_profile;
  perform set_config('myplatform.stand_in_change', 'off', true);

  insert into public.activity_log (user_id, action, details)
    values (v_me, 'stand_in_appointed', jsonb_build_object('profile_id', p_profile, 'tier', p_tier));
end;
$$;

create or replace function public.demote_stand_in(p_profile uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor  integer := public.caller_operator_rank();
  v_me     uuid    := public.current_profile_id();
  v_t      public.profiles%rowtype;
  v_trank  integer;
begin
  if v_actor < 2 then
    raise exception 'Only the admin or the senior stand-in can demote a stand-in' using errcode = '42501';
  end if;

  select * into v_t from public.profiles where id = p_profile for update;
  if not found or v_t.role <> 'operator' then
    raise exception 'That account is not an Operator' using errcode = '22023';
  end if;
  v_trank := case v_t.operator_tier when 'admin' then 3 when 'senior' then 2 else 1 end;
  if v_t.id = v_me or v_trank >= v_actor then
    raise exception 'You cannot demote an account of your own rank or above' using errcode = '42501';
  end if;
  if v_trank = 1 and v_actor = 2 and v_t.appointed_by is distinct from v_me then
    raise exception 'You can only demote the junior stand-in you appointed' using errcode = '42501';
  end if;

  perform set_config('myplatform.stand_in_change', 'on', true);
  update public.profiles set role = 'participant', operator_tier = null, appointed_by = null where id = p_profile;
  -- a senior leaving the seat leaves their junior to the admin alone
  if v_t.operator_tier = 'senior' then
    update public.profiles set appointed_by = null where appointed_by = p_profile;
  end if;
  perform set_config('myplatform.stand_in_change', 'off', true);

  insert into public.activity_log (user_id, action, details)
    values (v_me, 'stand_in_demoted', jsonb_build_object('profile_id', p_profile, 'tier', v_t.operator_tier));
end;
$$;

-- ------------------------- the rule for the two jobs the edge functions do --
-- Called by the edge function with the CALLER's own session, before it uses the service key. Returns what the function needs; raises when refused.
create or replace function public.authorize_member_delete(p_profile uuid)
returns jsonb
language plpgsql
stable security definer
set search_path = public
as $$
declare
  v_actor integer := public.caller_operator_rank();
  v_t     public.profiles%rowtype;
begin
  if v_actor < 2 then
    raise exception 'Only the admin or a senior stand-in can delete a member' using errcode = '42501';
  end if;
  select * into v_t from public.profiles where id = p_profile;
  -- A member already removed by a senior does not exist as far as a senior can tell.
  if not found or (v_t.status = 'removed' and v_actor < 3) then
    raise exception 'No such member' using errcode = '22023';
  end if;
  if v_t.user_id = auth.uid()
     or v_t.operator_tier = 'admin'
     or (v_t.role = 'operator' and (case v_t.operator_tier when 'senior' then 2 else 1 end) >= v_actor)
     or (v_t.role = 'operator' and v_actor = 2 and v_t.appointed_by is distinct from public.current_profile_id()) then
    raise exception 'That account cannot be deleted by you' using errcode = '42501';
  end if;
  -- hard = the admin's delete: final at once. Otherwise the edge function calls soft_remove_member().
  return jsonb_build_object('user_id', v_t.user_id, 'hard', v_actor = 3);
end;
$$;

-- A senior's delete: the member vanishes at once (status 'removed', hidden from everybody but the admin) and can be restored for 30 days.
create or replace function public.soft_remove_member(p_profile uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := public.current_profile_id();
  v_t  public.profiles%rowtype;
  v_auth jsonb;
begin
  v_auth := public.authorize_member_delete(p_profile);   -- the same rule, in the same session
  if (v_auth->>'hard')::boolean then
    raise exception 'The admin deletes for good, not by hold' using errcode = '42501';
  end if;
  select * into v_t from public.profiles where id = p_profile for update;
  perform set_config('myplatform.stand_in_change', 'on', true);
  update public.profiles
     set removed_prev_status = status, status = 'removed', removed_at = now(), removed_by = v_me
   where id = p_profile;
  perform set_config('myplatform.stand_in_change', 'off', true);
  -- The same words as the admin's delete, so the log looks the same to a senior.
  insert into public.activity_log (user_id, action, details)
    values (v_me, 'member_deleted', jsonb_build_object('profile', p_profile));
end;
$$;

-- Admin only, within 30 days.
create or replace function public.restore_member(p_profile uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := public.current_profile_id();
  v_t  public.profiles%rowtype;
begin
  if public.caller_operator_rank() < 3 then
    raise exception 'Only the admin can restore a member' using errcode = '42501';
  end if;
  select * into v_t from public.profiles where id = p_profile for update;
  if not found or v_t.status <> 'removed' then
    raise exception 'That member is not on hold' using errcode = '22023';
  end if;
  if v_t.removed_at <= now() - interval '30 days' then
    raise exception 'The 30 days are over' using errcode = '22023';
  end if;
  perform set_config('myplatform.stand_in_change', 'on', true);
  update public.profiles
     set status = coalesce(removed_prev_status, 'suspended'), removed_prev_status = null, removed_at = null, removed_by = null
   where id = p_profile;
  perform set_config('myplatform.stand_in_change', 'off', true);
  insert into public.activity_log (user_id, action, details)
    values (v_me, 'member_restored', jsonb_build_object('profile', p_profile));
  return v_t.user_id;
end;
$$;

-- After 30 days the hold becomes a real delete: the login goes, and the profile with it (the same foreign keys as any account delete).
-- Run daily by pg_cron where the server has it; callable by service_role only.
create or replace function public.purge_removed_members()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  delete from auth.users u
   using public.profiles p
   where p.user_id = u.id and p.status = 'removed' and p.removed_at <= now() - interval '30 days';
  get diagnostics v_n = row_count;
  if v_n > 0 then
    insert into public.activity_log (user_id, action, details)
      values (null, 'removed_members_purged', jsonb_build_object('members', v_n));
  end if;
  return v_n;
end;
$$;

-- Returns the target profile id, or null when no member has that address. The admin's account is refused for everyone, the admin included.
create or replace function public.authorize_recovery_link(p_email text)
returns uuid
language plpgsql
stable security definer
set search_path = public
as $$
declare
  v_actor  integer := public.caller_operator_rank();
  v_t      public.profiles%rowtype;
  v_trank  integer;
begin
  if v_actor < 1 then
    raise exception 'Operators only' using errcode = '42501';
  end if;
  select * into v_t from public.profiles where lower(email) = lower(trim(p_email));
  if not found or (v_t.status = 'removed' and v_actor < 3) then
    return null;   -- a member on hold does not exist for anyone but the admin
  end if;
  v_trank := case when v_t.role <> 'operator' then 0
                  else (case v_t.operator_tier when 'admin' then 3 when 'senior' then 2 else 1 end) end;
  if v_trank = 3 or (v_trank > 0 and v_trank >= v_actor)
     or (v_trank = 1 and v_actor = 2 and v_t.appointed_by is distinct from public.current_profile_id()) then
    raise exception 'You cannot make a recovery link for that account' using errcode = '42501';
  end if;
  return v_t.id;
end;
$$;

-- --------------------------------------------- the log and the admin's row --
create or replace function public.trg_activity_log_immutable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null then
    raise exception 'The activity log cannot be edited or deleted' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
drop trigger if exists trg_activity_log_immutable on public.activity_log;
create trigger trg_activity_log_immutable
  before update or delete on public.activity_log
  for each row execute function public.trg_activity_log_immutable();

create or replace function public.trg_protect_admin_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.operator_tier = 'admin' then
    raise exception 'The admin account cannot be deleted' using errcode = '42501';
  end if;
  return old;
end;
$$;
drop trigger if exists trg_protect_admin_profile on public.profiles;
create trigger trg_protect_admin_profile
  before delete on public.profiles
  for each row execute function public.trg_protect_admin_profile();

-- The orphan purge keeps its notification and test-mail clean-up and no longer touches the activity log (owner, 19 Dec 2026). Body = sql/053 less step 1.
create or replace function public.purge_orphaned_activity()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_notifications integer;
  v_mail integer;
  v_total integer;
begin
  -- Operators only, and only Operators who are still active (sql/026).
  if not exists (select 1 from public.profiles p
                  where p.id = public.current_profile_id()
                    and p.role = 'operator'
                    and p.status = 'approved') then
    raise exception 'Operators only' using errcode = '42501';
  end if;

  -- The Operator feed. Unchanged from 023.
  delete from public.notifications n
   where n.related_id is not null
     and not exists (select 1 from public.listings l where l.id = n.related_id)
     and not exists (select 1 from public.profiles p where p.id = n.related_id)
     and not exists (select 1 from public.messages m where m.id = n.related_id);
  get diagnostics v_notifications = row_count;

  -- Mail that was never going to reach anybody. New in 027.
  delete from public.email_outbox e
   where e.sent_at is null
     and (e.to_email like 'myplatform-e2e-%'
       or e.to_email like 'jericho-e2e-%'
       or e.to_email like '%@example.invalid'
       or e.to_email like '%@example.com'
       or e.to_email like '%@example.org'
       or e.to_email like '%@example.net');
  get diagnostics v_mail = row_count;

  v_total := v_notifications + v_mail;

  insert into public.activity_log (user_id, action, details)
    values (public.current_profile_id(), 'activity_log_purged',
            jsonb_build_object('rows_removed', v_total,
                               'notifications', v_notifications,
                               'test_mail', v_mail));

  return v_total;
end;
$$;

-- ------------------------------------------------- who can see a removed member --
-- Only the admin. A member on hold is not in a senior's or junior's list, and cannot be updated by them.
alter policy profiles_select on public.profiles
  using ((user_id = (select auth.uid())) or ((select public.is_operator()) and (status <> 'removed' or (select public.caller_operator_rank()) = 3)));
alter policy profiles_update on public.profiles
  using ((user_id = (select auth.uid())) or ((select public.is_operator()) and (status <> 'removed' or (select public.caller_operator_rank()) = 3)));
-- The restore entry in the log is the admin's to see: a senior's view must not show that a hold exists.
alter policy activity_log_select on public.activity_log
  using ((select public.is_operator()) and (action <> 'member_restored' or (select public.caller_operator_rank()) = 3));

-- ------------------------------------ a member on hold: their listings go too --
-- Owner, 19 Dec 2026 (leak c): get_public_listings(), get_listing_texts() and listings_select all skip the listings of a member on hold,
-- except for the admin. No data changes: restore_member() brings the listings back by itself. Message history stays visible for now.
create or replace function public.profile_on_hold(p_profile uuid)
returns boolean
language sql
stable security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = p_profile and status = 'removed');
$$;
-- Internal: the two feeds are definer functions, so they call it as their owner; nobody signed in can call it to probe for a hold.
revoke execute on function public.profile_on_hold(uuid) from public, anon, authenticated;
grant  execute on function public.profile_on_hold(uuid) to service_role;
-- For the listings policy, which runs as the caller: a member (rank 0) always gets false, so it cannot be used to probe.
create or replace function public.profile_on_hold_op(p_profile uuid)
returns boolean
language sql
stable security definer
set search_path = public
as $$
  select public.caller_operator_rank() > 0 and public.profile_on_hold(p_profile);
$$;
revoke execute on function public.profile_on_hold_op(uuid) from public, anon;
grant  execute on function public.profile_on_hold_op(uuid) to authenticated, service_role;

drop function if exists public.get_public_listings();
create or replace function public.get_public_listings()
returns table(id uuid, reference_number text, type text, commodity text,
              quantity numeric, unit text, incoterm text, region text,
              specification text, price_conditions text, price_unit text,
              currency text, notes text, status text, has_documents boolean,
              created_at timestamp with time zone,
              updated_at timestamp with time zone,
              poster_role text, docs_seen text, principal_kind text,
              truth_confirmed_at timestamp with time zone,
              price_type text, price_reference text, price_direction text,
              price_adjust_kind text, price_adjust numeric,
              documents text[])
language plpgsql
stable security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is not null
     and not exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid() and p.status = 'approved'
  ) then
    raise exception 'Your account is not active on this platform.'
      using errcode = '42501';
  end if;

  if auth.uid() is not null
     and not public.is_operator()
     and not public.has_accepted_current_terms() then
    raise exception 'Please sign the updated Terms & Conditions before continuing.'
      using errcode = '42501';
  end if;

  return query
    select
      l.id, l.reference_number, l.type, l.commodity,
      l.quantity, l.unit, l.incoterm,
      case when l.type = 'sell' then l.origin else l.destination end as region,
      l.specification, l.price_conditions, l.price_unit,
      l.currency, l.notes,
      l.status,
      exists (
        select 1 from public.document_checklist dc
        where dc.listing_id = l.id and dc.indicated = true
      ) as has_documents,
      l.created_at, l.updated_at,
      l.poster_role, l.docs_seen, l.principal_kind,
      l.truth_confirmed_at,
      l.price_type, l.price_reference, l.price_direction, l.price_adjust_kind, l.price_adjust,
      -- 092: the names of the documents the seller ticked, for a Sell offer only (the same list, in the same order, as the new-listing
      -- e-mail, sql/008). A Buy request is never asked about documents and gets none. Names only, never a file.
      case when l.type = 'sell' then
        (select array_agg(dc.doc_type order by dc.doc_type) from public.document_checklist dc
          where dc.listing_id = l.id and dc.indicated = true)
      else null end
    from public.listings l
    where l.status not in ('archived', 'closed')
      and not l.held   -- 090: a listing the AI check has not cleared is not shown to anyone
      -- 093: a member on hold is not shown; only the admin still sees their listings (owner, 19 Dec 2026)
      and (not public.profile_on_hold(l.user_id) or public.caller_operator_rank() = 3);
end;
$function$;

revoke execute on function public.get_public_listings() from public, anon;
grant  execute on function public.get_public_listings() to authenticated, service_role;

create or replace function public.get_listing_texts(p_listing_id uuid)
returns table (specification text, price_conditions text, notes text)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is null
     or not exists (
       select 1 from public.profiles p
        where p.user_id = auth.uid() and p.status = 'approved'
     ) then
    raise exception 'Your account is not active on this platform.'
      using errcode = '42501';
  end if;

  if not public.is_operator() and not public.has_accepted_current_terms() then
    raise exception 'Please sign the updated Terms & Conditions before continuing.'
      using errcode = '42501';
  end if;

  return query
    select l.specification, l.price_conditions, l.notes
      from public.listings l
     where l.id = p_listing_id
       and (l.user_id = public.current_profile_id()
            or (l.status <> 'archived' and not l.held))   -- 090: others never read a held listing
       -- 093: nor a listing of a member on hold, except the admin
       and (not public.profile_on_hold(l.user_id) or public.caller_operator_rank() = 3);
end;
$function$;
revoke execute on function public.get_listing_texts(uuid) from public, anon;
grant  execute on function public.get_listing_texts(uuid) to authenticated;

alter policy listings_select on public.listings
  using ((user_id = (select public.current_profile_id()))
         or ((select public.is_operator()) and (not public.profile_on_hold_op(user_id) or (select public.caller_operator_rank()) = 3)));

-- 093: the same rule for changing or deleting a held member's listing by id
alter policy listings_update on public.listings
  using ((user_id = (select current_profile_id()))
         or ((select is_operator()) and (not public.profile_on_hold_op(user_id) or (select caller_operator_rank()) = 3)));
alter policy listings_delete on public.listings
  using ((user_id = (select current_profile_id()))
         or ((select is_operator()) and (not public.profile_on_hold_op(user_id) or (select caller_operator_rank()) = 3)));

-- ------------------------------------------------------------------ doors --
revoke execute on function public.soft_remove_member(uuid)             from public, anon;
revoke execute on function public.restore_member(uuid)                 from public, anon;
revoke execute on function public.purge_removed_members()              from public, anon, authenticated;
grant  execute on function public.soft_remove_member(uuid)             to authenticated, service_role;
grant  execute on function public.restore_member(uuid)                 to authenticated, service_role;
grant  execute on function public.purge_removed_members()              to service_role;
revoke execute on function public.caller_operator_rank()               from public, anon;
revoke execute on function public.appoint_stand_in(uuid, text)         from public, anon;
revoke execute on function public.demote_stand_in(uuid)                from public, anon;
revoke execute on function public.authorize_member_delete(uuid)        from public, anon;
revoke execute on function public.authorize_recovery_link(text)        from public, anon;
grant  execute on function public.caller_operator_rank()               to authenticated, service_role;
grant  execute on function public.appoint_stand_in(uuid, text)         to authenticated, service_role;
grant  execute on function public.demote_stand_in(uuid)                to authenticated, service_role;
grant  execute on function public.authorize_member_delete(uuid)        to authenticated, service_role;
grant  execute on function public.authorize_recovery_link(text)        to authenticated, service_role;

-- Daily at 03:37 UTC, only where pg_cron's functions exist (the same guard as sql/061); never fails where it is absent.
do $schedule$
begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null
     and to_regprocedure('cron.unschedule(text)') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'purge-removed-members';
    perform cron.schedule('purge-removed-members', '37 3 * * *', 'select public.purge_removed_members();');
  else
    raise notice 'pg_cron is not available here: purge_removed_members() is NOT scheduled';
  end if;
end
$schedule$;

commit;
