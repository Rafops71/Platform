-- Takes sql/119 back: the whole messages table is readable again, row by row as messages_select allows, and the two functions go.
begin;
drop function if exists public.operator_messages_waiting();
drop function if exists public.operator_messages();
revoke select (id, listing_id, in_reply_to, subject, body, status, created_at, reviewed_at) on public.messages from anon, authenticated;
grant select on public.messages to anon, authenticated;
commit;
