-- 118: the closed file of a deleted member (owner's yes, 30 Dec 2026: "Build the closed file"; docs/AGREED-2026-12-30-closed-file.md; Item 203).
-- applied-probe: select to_regclass('public.closed_files') is not null and exists (select 1 from pg_trigger where tgname = 'trg_keep_closed_file')
--
-- WHY. Deleting a member for good left no record of why (the reason lived only in the e-mail to them), of what their listings said (the log has
-- the number only), or of the messages the Operator had not forwarded. In a dispute those are the proof.
-- WHAT. Before a profile that was deleted WITH A REASON goes, one row is written: who it was, the reason, who deleted them and when, their
-- listings in full, their messages that were never forwarded, and which deal files were theirs. Every delete through the platform needs a reason
-- (sql/096, 097), so each one leaves a file; an account removed by hand in the database, without a reason, leaves none. If the file cannot be
-- written the delete fails. Forwarded messages are kept as before (sql/103).
-- The admin's reason is noted in closed_file_reasons by queue_admin_delete_notice(), in the same call that queues the e-mail; a hold already has
-- it on the profile. A noted reason counts for one hour, so a delete that failed cannot lend its reason to a later one.
-- WHO SEES IT. The admin seat only, as for kept_messages: a stand-in must not find a trace of a member on hold (sql/094). Nobody can add,
-- change or remove a file through the platform.
-- Safe to run twice. Revert: sql/revert/118_closed_file_revert.sql. Proof: sql/tests/91_closed_file.sql.
begin;

create table if not exists public.closed_files (
  profile_id    uuid primary key,      -- plain values, no foreign keys: the file outlives everyone in it
  name          text not null,
  company       text,
  email         text,
  country       text,
  role          text not null,
  registered_at timestamptz,
  reason        text not null,
  deleted_by    uuid,
  deleted_at    timestamptz not null,  -- when the member was deleted; for a hold, the day it began
  listings      jsonb not null default '[]'::jsonb,
  messages      jsonb not null default '[]'::jsonb,   -- never forwarded, each with its status
  deals         jsonb not null default '[]'::jsonb,
  kept_at       timestamptz not null default now()
);
alter table public.closed_files enable row level security;
revoke all on public.closed_files from public, anon, authenticated;
grant select on public.closed_files to authenticated;
create or replace function public.may_read_closed_files() returns boolean
language sql stable security definer set search_path = ''
as $$ select public.caller_operator_rank() = 3 $$;
revoke all on function public.may_read_closed_files() from public, anon;
grant execute on function public.may_read_closed_files() to authenticated;
drop policy if exists closed_files_select on public.closed_files;
create policy closed_files_select on public.closed_files for select
  using ((select public.may_read_closed_files()));

create table if not exists public.closed_file_reasons (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  reason     text not null,
  noted_by   uuid,
  noted_at   timestamptz not null default now()
);
alter table public.closed_file_reasons enable row level security;
revoke all on public.closed_file_reasons from public, anon, authenticated;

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

drop trigger if exists trg_keep_closed_file on public.profiles;
create trigger trg_keep_closed_file
  before delete on public.profiles
  for each row execute function public.keep_closed_file();

-- As sql/097 wrote it; the one addition is marked.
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

  -- sql/118: the reason, for the closed file. The delete that follows is another call, so it is noted here.
  insert into public.closed_file_reasons as n (profile_id, reason, noted_by) values (p_profile, v_reason, public.current_profile_id())
  on conflict (profile_id) do update set reason = excluded.reason, noted_by = excluded.noted_by, noted_at = now();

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

commit;
