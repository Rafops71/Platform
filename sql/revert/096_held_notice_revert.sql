-- revert of 096: back to the 093/094 definitions (each copied from the file that defined it), then drop what 096 added.

-- the senior's delete without a reason: the 093 one-argument version
drop function if exists public.soft_remove_member(uuid, text);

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

revoke execute on function public.soft_remove_member(uuid) from public, anon;
grant  execute on function public.soft_remove_member(uuid) to authenticated, service_role;

-- restore: the 093 version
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

-- protect_profile_columns: the 093 version (no removed_reason check)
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

-- trg_no_mail_to_held: the 094 version (no allow_to_held exemption)
create or replace function public.trg_no_mail_to_held()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.profiles p where p.status = 'removed' and lower(p.email) = lower(new.to_email)) then
    return null;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_no_mail_to_held on public.email_outbox;
create trigger trg_no_mail_to_held before insert on public.email_outbox
  for each row execute function public.trg_no_mail_to_held();
revoke execute on function public.trg_no_mail_to_held() from public, anon, authenticated;

-- the notice, the reply address and the new columns
delete from public.email_templates where template_key = 'held_notice';
drop function if exists public.held_notice_reply_to();
alter table public.email_outbox drop column if exists allow_to_held;
alter table public.email_outbox drop column if exists reply_to;
alter table public.profiles drop column if exists removed_reason;
