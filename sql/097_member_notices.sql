-- 097: the notices that go with a hold, a restore and the admin's delete: one shared reason cleaner, a restore e-mail to a member who was approved, and one e-mail to a member the admin deletes for good (Item 169, Item 170).
-- applied-probe: select exists (select 1 from public.email_templates where template_key = 'member_restored')
--
--   * clean_notice_reason(p_reason) is the one place that cleans and checks a reason (22023 if blank or over 500 characters).
--     soft_remove_member() uses it, and so does queue_admin_delete_notice(). Behaviour is unchanged from sql/096.
--   * restore_member() sends one 'member_restored' e-mail, only when the member was approved before the hold. The approval e-mail and
--     notice that trg_email_profile_decision and trg_notify_profile_approved would otherwise write on the removed -> approved change
--     are skipped, because restore_member() sets myplatform.member_restore for that one statement.
--   * queue_admin_delete_notice(p_profile, p_reason) is for the admin's delete only. It queues one 'member_removed' e-mail with the cleaned reason.
--     It runs BEFORE the auth user is deleted, so the address is still known. The row has no foreign key to the profile, so it survives the delete.
--   * the subjects below are placeholders until the owner chooses them.

-- (1) the one cleaner for a reason that a member or a senior reads
create or replace function public.clean_notice_reason(p_reason text)
returns text
language plpgsql
immutable
as $$
declare
  v_reason text;
begin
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
  return v_reason;
end;
$$;
revoke execute on function public.clean_notice_reason(text) from public, anon, authenticated;
grant  execute on function public.clean_notice_reason(text) to service_role;

-- (2) the senior's delete: as sql/096, the cleaning and checking now come from clean_notice_reason()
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

  v_reason := public.clean_notice_reason(p_reason);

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

-- (3) the approval e-mail and notice are skipped for one restore. Each body is sql/008 / sql/002 with one added line after begin.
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
  if coalesce(current_setting('myplatform.member_restore', true), '') = 'on' then return new; end if;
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

create or replace function public.trg_notify_profile_approved()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('myplatform.member_restore', true), '') = 'on' then return new; end if;
  if new.status is distinct from old.status and new.status = 'approved' then
    insert into public.notifications (user_id, type, message, related_id)
      values (new.id, 'registration_approved',
              'Your registration has been approved. You can now sign in.', new.id);
  end if;
  return new;
end;
$$;

-- (4) the admin's restore: as sql/096, plus one e-mail to a member who was approved before the hold
create or replace function public.restore_member(p_profile uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me      uuid := public.current_profile_id();
  v_t       public.profiles%rowtype;
  v_subject text;
  v_body    text;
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
  perform set_config('myplatform.member_restore', 'on', true);
  update public.profiles
     set status = coalesce(removed_prev_status, 'suspended'), removed_prev_status = null, removed_at = null, removed_by = null,
         removed_reason = null
   where id = p_profile;
  perform set_config('myplatform.member_restore', 'off', true);
  perform set_config('myplatform.stand_in_change', 'off', true);
  insert into public.activity_log (user_id, action, details)
    values (v_me, 'member_restored', jsonb_build_object('profile', p_profile));

  -- One e-mail, and only to a member who was approved before the hold (a suspended member gets none).
  if v_t.email is not null and coalesce(v_t.removed_prev_status, 'suspended') = 'approved' then
    select r.subject, r.body_text into v_subject, v_body
      from public.render_email('member_restored', coalesce(v_t.language, 'en'), '{}'::jsonb) r;
    insert into public.email_outbox (to_email, subject, body_text, reply_to, allow_to_held)
    values (v_t.email, v_subject, v_body, public.held_notice_reply_to(), false);
  end if;
  return v_t.user_id;
end;
$$;

-- (5) the admin's delete for good: one notice, queued before the auth user is deleted. Only the admin passes.
create or replace function public.queue_admin_delete_notice(p_profile uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_auth    jsonb;
  v_reason  text;
  v_t       public.profiles%rowtype;
  v_subject text;
  v_body    text;
  v_id      uuid;
begin
  v_auth := public.authorize_member_delete(p_profile);   -- raises for anyone not allowed to delete this account
  if not (v_auth->>'hard')::boolean then
    raise exception 'Only the admin deletes for good' using errcode = '42501';
  end if;

  v_reason := public.clean_notice_reason(p_reason);

  select * into v_t from public.profiles where id = p_profile;
  if v_t.email is null then
    return null;
  end if;

  select r.subject, r.body_text into v_subject, v_body
    from public.render_email('member_removed', coalesce(v_t.language, 'en'),
           jsonb_build_object('reason', v_reason)) r;

  -- Written BEFORE the auth user is deleted, so the address is still known. No foreign key to the profile: the row survives the delete.
  insert into public.email_outbox (to_email, subject, body_text, reply_to)
  values (v_t.email, v_subject, v_body, public.held_notice_reply_to())
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.queue_admin_delete_notice(uuid, text) from public, anon;
grant  execute on function public.queue_admin_delete_notice(uuid, text) to authenticated, service_role;

-- (6) templates. The subjects are placeholders until the owner chooses them.
-- subject chosen by the owner, 19 Dec 2026
insert into public.email_templates (template_key, lang, subject, body_text) values
('member_restored', 'en',
 'Your MyPlatform account: access restored',
 'Good news: your MyPlatform account review is closed and your access is restored. You can log in again now.'),
-- subject chosen by the owner, 19 Dec 2026
('member_restored', 'es',
 'Su cuenta de MyPlatform: acceso restablecido',
 'Buenas noticias: la revisión de su cuenta de MyPlatform ha concluido y su acceso ha sido restablecido. Ya puede iniciar sesión de nuevo.'),
-- subject chosen by the owner, 19 Dec 2026
('member_removed', 'en',
 'Your MyPlatform account: access ended',
 'Your access to MyPlatform has ended because: {{reason}}. Your account has been removed.'),
-- subject chosen by the owner, 19 Dec 2026
('member_removed', 'es',
 'Su cuenta de MyPlatform: acceso finalizado',
 'Su acceso a MyPlatform ha finalizado porque: {{reason}}. Su cuenta ha sido eliminada.')
on conflict (template_key, lang) do update
  set subject = excluded.subject, body_text = excluded.body_text;
