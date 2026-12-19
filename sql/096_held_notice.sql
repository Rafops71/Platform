-- 096: a senior's delete needs a reason; it is kept with the hold, the admin can read it, and the held member gets one notice (owner decision, 19 Dec 2026; Item 168).
-- applied-probe: select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'removed_reason')
--
--
--   * profiles.removed_reason holds the reason a senior typed when putting a member on hold; cleared again by restore_member().
--   * soft_remove_member(p_profile, p_reason) replaces the one-argument version. The reason is cleaned, then checked (22023 if blank or over 500 characters).
--     Validation happens before any change. The admin's own delete is not affected (authorize_member_delete still says hard = true, and the call is refused 42501).
--   * exactly one e-mail goes to the held member: the 'held_notice' template, Reply-To the owner's platform address (held_notice_reply_to()),
--     allow_to_held = true, which is the only row trg_no_mail_to_held lets through. Every other row to a held member is still dropped.
--   * no e-mail on restore, and none for the admin's own delete.

-- (1) columns
alter table public.profiles add column if not exists removed_reason text;
alter table public.email_outbox add column if not exists reply_to text, add column if not exists allow_to_held boolean not null default false;

-- (2) the one place that says where replies to a held-member notice go
create or replace function public.held_notice_reply_to()
returns text
language sql
immutable
as $$
  select 'operator@myplatform.trade'::text;
$$;
revoke execute on function public.held_notice_reply_to() from public, anon;

-- (3) the hold block, with one exemption: a row marked allow_to_held is let through. Otherwise as sql/094.
create or replace function public.trg_no_mail_to_held()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.allow_to_held then
    return new;
  end if;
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

-- (4) protect_profile_columns: as sql/093, plus removed_reason. Only the delete and restore functions (the stand-in GUC) may change it.
-- NOTE: sql/093 does not protect removed_at with any check; removed_reason gets an explicit check instead (see the report).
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

  -- The reason for a hold is written only by soft_remove_member() and cleared only by restore_member(), by nobody's direct UPDATE.
  if new.removed_reason is distinct from old.removed_reason then
    raise exception 'The reason for a hold is set only through the delete and restore functions' using errcode = '42501';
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

-- (5) the senior's delete, with a reason. Two arguments replace the one-argument version of sql/093.
drop function if exists public.soft_remove_member(uuid);

create or replace function public.soft_remove_member(p_profile uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me     uuid := public.current_profile_id();
  v_t      public.profiles%rowtype;
  v_auth   jsonb;
  v_reason text;
  v_subject text;
  v_body    text;
begin
  v_auth := public.authorize_member_delete(p_profile);   -- the same rule, in the same session
  if (v_auth->>'hard')::boolean then
    raise exception 'The admin deletes for good, not by hold' using errcode = '42501';
  end if;

  -- The reason, cleaned: control characters and newlines become spaces; the template markers {{ and }} are removed
  -- (repeatedly, so none can be rebuilt by removing another); runs of spaces collapse; the ends are trimmed.
  v_reason := regexp_replace(coalesce(p_reason, ''), '[[:cntrl:]]', ' ', 'g');
  loop
    v_reason := replace(replace(v_reason, '{{', ''), '}}', '');
    exit when position('{{' in v_reason) = 0 and position('}}' in v_reason) = 0;
  end loop;
  v_reason := btrim(regexp_replace(v_reason, ' +', ' ', 'g'));

  if v_reason = '' then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'The reason is too long (500 characters at most)' using errcode = '22023';
  end if;

  select * into v_t from public.profiles where id = p_profile for update;
  perform set_config('myplatform.stand_in_change', 'on', true);
  update public.profiles
     set removed_prev_status = status, status = 'removed', removed_at = now(), removed_by = v_me,
         removed_reason = v_reason
   where id = p_profile;
  perform set_config('myplatform.stand_in_change', 'off', true);
  -- The same words as the admin's delete, so the log looks the same to a senior.
  insert into public.activity_log (user_id, action, details)
    values (v_me, 'member_deleted', jsonb_build_object('profile', p_profile));

  -- The one e-mail to the held member. allow_to_held lets it past trg_no_mail_to_held; Reply-To is the owner's address, never the stand-in's.
  if v_t.email is not null then
    select r.subject, r.body_text into v_subject, v_body
      from public.render_email('held_notice', coalesce(v_t.language, 'en'),
             jsonb_build_object('reason', v_reason)) r;
    insert into public.email_outbox (to_email, subject, body_text, reply_to, allow_to_held)
    values (v_t.email, v_subject, v_body, public.held_notice_reply_to(), true);
  end if;
end;
$$;

revoke execute on function public.soft_remove_member(uuid, text) from public, anon;
grant  execute on function public.soft_remove_member(uuid, text) to authenticated, service_role;

-- (6) restore: as sql/093, plus the reason is cleared.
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
     set status = coalesce(removed_prev_status, 'suspended'), removed_prev_status = null, removed_at = null, removed_by = null,
         removed_reason = null
   where id = p_profile;
  perform set_config('myplatform.stand_in_change', 'off', true);
  insert into public.activity_log (user_id, action, details)
    values (v_me, 'member_restored', jsonb_build_object('profile', p_profile));
  return v_t.user_id;
end;
$$;

-- (7) the notice. The subject is a placeholder until the owner chooses it.
-- TEMPORARY SUBJECT: the owner chooses (three options are with the Overseer)
insert into public.email_templates (template_key, lang, subject, body_text) values
('held_notice', 'en',
 'MyPlatform account notice',
 'Your MyPlatform account is under review because: {{reason}}. If you wish to contest this, reply to this email within 30 days.'),
-- TEMPORARY SUBJECT: the owner chooses (three options are with the Overseer)
('held_notice', 'es',
 'Aviso sobre su cuenta de MyPlatform',
 'Su cuenta de MyPlatform está en revisión porque: {{reason}}. Si desea impugnarlo, responda a este correo en un plazo de 30 días.')
on conflict (template_key, lang) do update
  set subject = excluded.subject, body_text = excluded.body_text;
