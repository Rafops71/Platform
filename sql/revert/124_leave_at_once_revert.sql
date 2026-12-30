-- Revert of 124: the request of sql/121 comes back word for word, and close_my_account() goes. Accounts already closed stay closed.
begin;

drop function if exists public.close_my_account(text);
delete from public.email_templates where template_key = 'operator_member_left';

insert into public.email_templates (template_key, lang, subject, body_text) values
('operator_closure_request', 'en',
 'A member asks to close their account',
 'A member of MyPlatform has asked to close their account.' || E'\n\n' ||
 'Sign in to the Operator console and open Users to see who it is. The account stays open until you close it.')
on conflict do nothing;

create or replace function public.request_account_closure(p_reason text default null)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me   public.profiles%rowtype;
  v_row  public.account_closure_requests%rowtype;
  v_text text := nullif(btrim(regexp_replace(coalesce(p_reason, ''), '[[:cntrl:]]+', ' ', 'g')), '');
begin
  select * into v_me from public.profiles where id = public.current_profile_id();
  if v_me.id is null or v_me.status <> 'approved' then
    raise exception 'Your account is not active on this platform.' using errcode = '42501';
  end if;
  if v_me.role <> 'participant' then
    raise exception 'Only a member can ask to close their account' using errcode = '42501';
  end if;
  if char_length(v_text) > 500 then
    raise exception 'The reason is too long (500 characters at most)' using errcode = '22023';
  end if;

  insert into public.account_closure_requests as q (profile_id, reason) values (v_me.id, v_text)
  on conflict (profile_id) do update
     set reason = excluded.reason, requested_at = now(), withdrawn_at = null
   where q.withdrawn_at is not null;            -- a second press while one is open changes nothing
  select * into v_row from public.account_closure_requests where profile_id = v_me.id for update;

  -- One mail per request (mailed_at is later than requested_at once it went), and never two within an hour.
  if (v_row.mailed_at is null or (v_row.mailed_at < v_row.requested_at and v_row.mailed_at < now() - interval '1 hour'))
     and not public.is_test_address(v_me.email) then
    insert into public.email_outbox (to_email, subject, body_text)
      select o.email, t.subject, t.body_text
        from public.profiles o, public.render_email('operator_closure_request', 'en', '{}'::jsonb) t
       where o.role = 'operator' and o.status = 'approved' and o.email is not null;
    update public.account_closure_requests set mailed_at = now() where profile_id = v_me.id;
  end if;
  return v_row.requested_at;
end;
$$;
revoke all on function public.request_account_closure(text) from public, anon;
grant execute on function public.request_account_closure(text) to authenticated;

create or replace function public.withdraw_account_closure()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_me uuid := public.current_profile_id();
begin
  if v_me is null then
    raise exception 'Your account is not active on this platform.' using errcode = '42501';
  end if;
  update public.account_closure_requests set withdrawn_at = now() where profile_id = v_me and withdrawn_at is null;
end;
$$;
revoke all on function public.withdraw_account_closure() from public, anon;
grant execute on function public.withdraw_account_closure() to authenticated;

commit;
