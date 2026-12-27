-- 101: a message cannot be changed after it is sent (owner's decision, 27 Dec 2026; docs/AGREED-2026-12-27-message-lock.md).
-- applied-probe: select exists (select 1 from pg_trigger where tgname = 'trg_lock_message' and tgrelid = 'public.messages'::regclass) and not has_column_privilege('authenticated', 'public.messages', 'body', 'update')
--
-- WHY. The Operator's screens have no way to edit a message, but the update policy (rls_policies.sql) let an Operator account change any
-- column of any message through the database interface, without a trace. The platform must be able to show that nobody can.
-- WHAT IT DOES
--   1. Signed-in accounts keep the right to change ONE column, status (forward, ignore, hold, deny, answered). Row-level security still
--      gives that to the Operator only.
--   2. A trigger refuses any change of the text, subject, sender, listing, parent or time, whoever asks, the service key included.
--      Only the database's own clean-up may empty the listing or the parent when that row is deleted (ON DELETE SET NULL).
-- WHAT IT CANNOT DO. Whoever manages the database account can remove any lock. This proves what the PLATFORM allows, no more.
-- Nothing stored is changed. Safe to run twice. Revert: sql/revert/101_message_lock_revert.sql. Proof: sql/tests/74_message_lock.sql.
begin;

revoke update on public.messages from public, anon, authenticated;
grant update (status) on public.messages to authenticated;

create or replace function public.trg_lock_message()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id or new.body is distinct from old.body or new.subject is distinct from old.subject
     or new.sender_id is distinct from old.sender_id or new.created_at is distinct from old.created_at
     or (new.listing_id is distinct from old.listing_id and new.listing_id is not null)
     or (new.in_reply_to is distinct from old.in_reply_to and new.in_reply_to is not null) then
    raise exception 'A message cannot be changed after it is sent.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.trg_lock_message() from public, anon, authenticated;

drop trigger if exists trg_lock_message on public.messages;
create trigger trg_lock_message before update on public.messages for each row execute function public.trg_lock_message();

commit;
