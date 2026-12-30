-- 121: a member can ask to close their account (owner, 30 Dec 2026: "Add the close my account button", "Build it like this";
-- docs/AGREED-2026-12-30-close-my-account.md; Items 206 and 207).
-- applied-probe: select to_regclass('public.account_closure_requests') is not null and to_regprocedure('public.request_account_closure(text)') is not null
--
-- WHY. Section 14 of the Terms says a member may close their account; the app had no way to ask.
-- WHAT. 1. account_closure_requests: one row per member, with the date, their reason if they gave one, and whether they took it back.
--       2. request_account_closure() and withdraw_account_closure(): the member's own two buttons. A request closes nothing: it e-mails the
--          Operators (at most once an hour for one member, no member's name in it) and marks the member in the console.
--       3. The closed file (sql/118) says first that the account was closed at the member's own request. The rest of that function is unchanged.
-- Safe to run twice. Revert: sql/revert/121_close_my_account_revert.sql. Proof: sql/tests/94_close_my_account.sql.
begin;

create table if not exists public.account_closure_requests (
  profile_id   uuid primary key references public.profiles(id) on delete cascade,
  reason       text check (char_length(reason) <= 500),
  requested_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  mailed_at    timestamptz
);
alter table public.account_closure_requests enable row level security;
revoke all on public.account_closure_requests from public, anon, authenticated;
grant select on public.account_closure_requests to authenticated;

-- The member's own, and the Operators'; a member on hold leaves no trace for a stand-in (sql/094).
create or replace function public.may_see_closure_request(p_profile uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_profile = public.current_profile_id()
      or (public.is_operator() and (not public.profile_on_hold(p_profile) or public.caller_operator_rank() = 3));
$$;
revoke all on function public.may_see_closure_request(uuid) from public, anon;
grant execute on function public.may_see_closure_request(uuid) to authenticated;
drop policy if exists account_closure_requests_select on public.account_closure_requests;
create policy account_closure_requests_select on public.account_closure_requests for select
  using (public.may_see_closure_request(profile_id));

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

-- As sql/118 wrote it; the one addition is marked.
create or replace function public.keep_closed_file()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
  v_by     uuid;
  v_at     timestamptz;
  v_request text;
begin
  select n.reason, n.noted_by, n.noted_at into v_reason, v_by, v_at
    from public.closed_file_reasons n where n.profile_id = old.id and n.noted_at > now() - interval '1 hour';
  if old.status = 'removed' and old.removed_reason is not null then
    if v_reason is null then
      v_reason := old.removed_reason; v_by := old.removed_by; v_at := old.removed_at;
    elsif v_reason <> old.removed_reason then      -- on hold first, then deleted for good: both reasons stay
      v_reason := v_reason || E'\nEarlier, when put on hold: ' || old.removed_reason;
    end if;
  end if;
  if v_reason is null then
    return old;
  end if;
  -- sql/121: the member asked for it themselves. That goes first, so the file never reads as if they were put out.
  select 'Closed at the member''s own request of ' || to_char(q.requested_at at time zone 'UTC', 'DD/MM/YYYY') || '.'
         || coalesce(E'\nTheir reason: ' || q.reason, '') || E'\n' || v_reason
    into v_request
    from public.account_closure_requests q where q.profile_id = old.id and q.withdrawn_at is null;
  v_reason := coalesce(v_request, v_reason);

  insert into public.closed_files (profile_id, name, company, email, country, role, registered_at, reason, deleted_by, deleted_at,
                                   listings, messages, deals)
  values (old.id, concat_ws(' ', old.first_name, old.last_name), old.company, old.email, old.country, old.role, old.created_at,
          v_reason, v_by, coalesce(v_at, now()),
          coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at) from public.listings l where l.user_id = old.id), '[]'::jsonb),
          coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'listing_ref', l.reference_number, 'commodity', l.commodity, 'subject', m.subject,
                                                        'body', m.body, 'status', m.status, 'written_at', m.created_at) order by m.created_at)
                      from public.messages m left join public.listings l on l.id = m.listing_id
                     where m.sender_id = old.id
                       and not exists (select 1 from public.message_forward_log f where f.message_id = m.id)), '[]'::jsonb),
          coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'listing_ref', d.listing_ref, 'stage', d.stage, 'opened_at', d.opened_at,
                                                        'side', case when d.owner_id = old.id then 'poster' else 'other side' end) order by d.opened_at)
                      from public.deals d where old.id in (d.owner_id, d.counterparty_id)), '[]'::jsonb))
  on conflict (profile_id) do nothing;
  return old;
end;
$$;
revoke all on function public.keep_closed_file() from public, anon, authenticated;

commit;
