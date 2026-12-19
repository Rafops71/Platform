-- revert of 097: back to the 096 definitions (each copied from the file that defined it), then drop what 097 added.

-- the admin's delete notice
drop function if exists public.queue_admin_delete_notice(uuid, text);

-- the senior's delete: the 096 version, with the cleaning inline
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

-- the restore: the 096 version (no e-mail)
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

-- trg_email_profile_decision: the sql/008 version (no restore exemption)
create or replace function public.trg_email_profile_decision()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key     text;
  v_subject text;
  v_body    text;
begin
  if new.status is not distinct from old.status or new.email is null then
    return new;
  end if;

  if new.status = 'approved' then
    v_key := 'registration_approved';
  elsif new.status = 'rejected' then
    v_key := 'registration_rejected';
  else
    return new;
  end if;

  select r.subject, r.body_text into v_subject, v_body
    from public.render_email(v_key, new.language,
           jsonb_build_object('first_name', coalesce(new.first_name, ''))) r;

  insert into public.email_outbox (to_email, subject, body_text)
  values (new.email, v_subject, v_body);

  return new;
end;
$$;

drop trigger if exists trg_email_profile_decision on public.profiles;
create trigger trg_email_profile_decision
  after update on public.profiles
  for each row execute function public.trg_email_profile_decision();

-- trg_notify_profile_approved: the sql/002 version (no restore exemption)
create or replace function public.trg_notify_profile_approved()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status and new.status = 'approved' then
    insert into public.notifications (user_id, type, message, related_id)
      values (new.id, 'registration_approved',
              'Your registration has been approved. You can now sign in.', new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_notify_profile_approved on public.profiles;
create trigger trg_notify_profile_approved
  after update on public.profiles
  for each row execute function public.trg_notify_profile_approved();

-- the one cleaner, and the notice templates
drop function if exists public.clean_notice_reason(text);
delete from public.email_templates where template_key in ('member_restored', 'member_removed');
