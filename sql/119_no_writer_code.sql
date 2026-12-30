-- 119: a member is never sent the code of the member who wrote to them (owner, 30 Dec 2026: "make sure member dont get any glimpse of each
-- others id"; docs/AGREED-2026-12-30-mailbox-names.md; Items 29 and 205).
-- applied-probe: select not has_column_privilege('authenticated', 'public.messages', 'sender_id', 'select') and to_regprocedure('public.operator_messages()') is not null
--
-- WHY. A forwarded message reached its receiver with sender_id in it: a random code, never shown and leading to no name, but the same on every
-- message of one writer.
-- WHAT. 1. Nobody signed in to the app can read messages.sender_id any more: SELECT is granted per column. Which rows a caller may read does not
--          change (messages_select stays as it is). A column added to messages later is unreadable until it is granted here.
--       2. operator_messages(): every message this Operator may read, the writer included, for the Mailbox of the console.
--       3. operator_messages_waiting(): how many of them wait for the Operator to act. An answer to an Operator's own message is not one of them.
-- No row changes. Safe to run twice. Revert: sql/revert/119_no_writer_code_revert.sql. Proof: sql/tests/92_no_writer_code.sql.
begin;

revoke select on public.messages from anon, authenticated;
grant select (id, listing_id, in_reply_to, subject, body, status, created_at, reviewed_at) on public.messages to anon, authenticated;

-- The same two conditions as messages_select has for an Operator (sql/095).
create or replace function public.operator_messages()
returns setof public.messages
language sql
stable
security definer
set search_path = ''
as $$
  select m.*
    from public.messages m
   where (select public.is_operator())
     and not (select public.message_hidden_from_caller(m.id))
   order by m.created_at desc;
$$;
revoke all on function public.operator_messages() from public, anon;
grant execute on function public.operator_messages() to authenticated;

create or replace function public.operator_messages_waiting()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
    from public.operator_messages() m
   where m.status = 'pending_review'
     and not exists (select 1 from public.messages q join public.profiles p on p.id = q.sender_id
                      where q.id = m.in_reply_to and p.role = 'operator');
$$;
revoke all on function public.operator_messages_waiting() from public, anon;
grant execute on function public.operator_messages_waiting() to authenticated;

commit;
