-- 119: the Operator's own way to read messages with their writer (docs/AGREED-2026-12-30-mailbox-names.md; Item 201).
-- applied-probe: select to_regprocedure('public.operator_messages()') is not null and to_regprocedure('public.operator_messages_waiting()') is not null
--
-- WHAT. operator_messages(): every message this Operator may read, for the Mailbox of the console. operator_messages_waiting(): how many of them
--       wait for the Operator to act; an answer to an Operator's own message is not one of them.
-- It only adds. The next migration takes the writer's code away from members' logins; it comes separately, once the page that no longer asks for
-- the whole table is published, so that no open Mailbox breaks in between.
-- No row changes. Safe to run twice. Revert: sql/revert/119_operator_messages_revert.sql. Proof: sql/tests/92_operator_messages.sql.
begin;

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
