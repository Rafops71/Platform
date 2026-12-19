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
-- Revert: sql/revert/093_stand_in_operators_revert.sql.
begin;

-- ---------------------------------------------------------------- the seats --
alter table public.profiles add column if not exists operator_tier text;
alter table public.profiles drop constraint if exists profiles_operator_tier_check;
alter table public.profiles add constraint profiles_operator_tier_check
  check (operator_tier is null or (role = 'operator' and operator_tier in ('admin', 'senior', 'junior')));
create unique index if not exists profiles_one_admin  on public.profiles ((true)) where operator_tier = 'admin';
create unique index if not exists profiles_one_senior on public.profiles ((true)) where operator_tier = 'senior';
create unique index if not exists profiles_one_junior on public.profiles ((true)) where operator_tier = 'junior';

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
  if p_tier = 'junior' and v_actor < 2 then
    raise exception 'Only the admin or the senior stand-in appoints the junior stand-in' using errcode = '42501';
  end if;

  select * into v_t from public.profiles where id = p_profile for update;
  if not found then
    raise exception 'No such member' using errcode = '22023';
  end if;
  if v_t.id = v_me or v_t.role <> 'participant' or v_t.status <> 'approved' then
    raise exception 'Only an approved member who is not already an Operator can be appointed' using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles where operator_tier = p_tier) then
    raise exception 'The % stand-in seat is taken', p_tier using errcode = '23505';
  end if;
  if (select count(*) from public.profiles where operator_tier is not null) >= 3 then
    raise exception 'There are already 3 Operators' using errcode = '23505';
  end if;

  perform set_config('myplatform.stand_in_change', 'on', true);
  update public.profiles set role = 'operator', operator_tier = p_tier where id = p_profile;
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

  perform set_config('myplatform.stand_in_change', 'on', true);
  update public.profiles set role = 'participant', operator_tier = null where id = p_profile;
  perform set_config('myplatform.stand_in_change', 'off', true);

  insert into public.activity_log (user_id, action, details)
    values (v_me, 'stand_in_demoted', jsonb_build_object('profile_id', p_profile, 'tier', v_t.operator_tier));
end;
$$;

-- ------------------------- the rule for the two jobs the edge functions do --
-- Called by the edge function with the CALLER's own session, before it uses the service key. Returns what the function needs; raises when refused.
create or replace function public.authorize_member_delete(p_profile uuid)
returns uuid
language plpgsql
stable security definer
set search_path = public
as $$
declare
  v_actor integer := public.caller_operator_rank();
  v_t     public.profiles%rowtype;
begin
  if v_actor < 2 then
    raise exception 'Only the admin or the senior stand-in can delete a member' using errcode = '42501';
  end if;
  select * into v_t from public.profiles where id = p_profile;
  if not found then
    raise exception 'No such member' using errcode = '22023';
  end if;
  if v_t.user_id = auth.uid()
     or v_t.operator_tier = 'admin'
     or (v_t.role = 'operator' and (case v_t.operator_tier when 'senior' then 2 else 1 end) >= v_actor) then
    raise exception 'That account cannot be deleted by you' using errcode = '42501';
  end if;
  return v_t.user_id;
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
  if not found then
    return null;
  end if;
  v_trank := case when v_t.role <> 'operator' then 0
                  else (case v_t.operator_tier when 'admin' then 3 when 'senior' then 2 else 1 end) end;
  if v_trank = 3 or (v_trank > 0 and v_trank >= v_actor) then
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

-- ------------------------------------------------------------------ doors --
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

commit;
