-- Revert of sql/101: messages can again be updated by an Operator account in every column, as before. No message is touched.
begin;
drop trigger if exists trg_lock_message on public.messages;
drop function if exists public.trg_lock_message();
revoke update (status) on public.messages from authenticated;
grant update on public.messages to anon, authenticated;
commit;
