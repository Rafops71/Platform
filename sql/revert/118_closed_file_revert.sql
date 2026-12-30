-- Takes sql/118 back: no new closed files. Files that exist are evidence and stay; an empty table is dropped.
begin;
drop trigger if exists trg_keep_closed_file on public.profiles;
drop function if exists public.keep_closed_file();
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

drop table if exists public.closed_file_reasons;
do $$
begin
  if to_regclass('public.closed_files') is not null and not exists (select 1 from public.closed_files) then
    drop table public.closed_files;
    drop function if exists public.may_read_closed_files();
  end if;
end $$;
commit;
