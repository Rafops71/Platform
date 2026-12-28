-- 103: the forwarded messages of a deleted member are kept (owner's yes, 28 Dec 2026; docs/AGREED-2026-12-28-stress-fixes.md, fix 1).
-- applied-probe: select to_regclass('public.kept_messages') is not null and exists (select 1 from pg_trigger where tgname = 'trg_keep_forwarded_messages')
--
-- WHY. messages.sender_id and message_forward_log.to_user_id / operator_id go with the profile (ON DELETE CASCADE, sql/018), so deleting a
-- member removed the evidence of the introduction made to or through them.
-- WHAT. Before a profile is deleted, each FORWARDED message it sent, received or passed on is copied, with the names and companies, the
-- dates and the listing it was about. Messages that were never forwarded go, as before. If the copy fails, the delete fails too.
-- WHO SEES IT. The admin seat only: a stand-in must not find a trace of a member on hold (sql/094), and a copy names both sides. Nobody
-- can add, change or delete a copy through the platform. Nothing else changes: messages and the forward log are untouched.
-- Safe to run twice. Revert: sql/revert/103_kept_messages_revert.sql. Proof: sql/tests/76_kept_messages.sql.
begin;

create table if not exists public.kept_messages (
  forward_id       uuid primary key,          -- the forward it copies; no foreign key, because that row goes with the member
  message_id       uuid not null,
  sender_id        uuid not null,             -- ids kept as plain values, so the copy outlives both members
  sender_name      text not null,
  sender_company   text,
  receiver_id      uuid not null,
  receiver_name    text not null,
  receiver_company text,
  listing_ref      text,
  commodity        text,
  subject          text,
  body             text not null,
  translation      text,
  translation_lang text,
  written_at       timestamptz not null,
  forwarded_at     timestamptz not null,
  kept_at          timestamptz not null default now()
);

alter table public.kept_messages enable row level security;
revoke all on public.kept_messages from public, anon, authenticated;
grant select on public.kept_messages to authenticated;
create or replace function public.may_read_kept_messages() returns boolean
language sql stable security definer set search_path = ''
as $$ select public.caller_operator_rank() = 3 $$;
revoke all on function public.may_read_kept_messages() from public, anon;
grant execute on function public.may_read_kept_messages() to authenticated;
drop policy if exists kept_messages_select on public.kept_messages;
create policy kept_messages_select on public.kept_messages for select
  using ((select public.may_read_kept_messages()));

create or replace function public.keep_forwarded_messages()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.kept_messages (forward_id, message_id, sender_id, sender_name, sender_company, receiver_id, receiver_name,
                                    receiver_company, listing_ref, commodity, subject, body, translation, translation_lang,
                                    written_at, forwarded_at)
  select f.id, m.id, s.id, concat_ws(' ', s.first_name, s.last_name), s.company, r.id, concat_ws(' ', r.first_name, r.last_name),
         r.company, l.reference_number, l.commodity, m.subject, m.body, f.translation, f.translation_lang, m.created_at, f.sent_at
    from public.message_forward_log f
    join public.messages m on m.id = f.message_id
    join public.profiles s on s.id = m.sender_id
    join public.profiles r on r.id = f.to_user_id
    left join public.listings l on l.id = m.listing_id
   where m.sender_id = old.id or f.to_user_id = old.id or f.operator_id = old.id
  on conflict (forward_id) do nothing;
  return old;
end;
$$;
revoke all on function public.keep_forwarded_messages() from public, anon, authenticated;

drop trigger if exists trg_keep_forwarded_messages on public.profiles;
create trigger trg_keep_forwarded_messages
  before delete on public.profiles
  for each row execute function public.keep_forwarded_messages();

commit;
