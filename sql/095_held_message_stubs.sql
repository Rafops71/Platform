-- 095: a message from a member on hold is hidden from everyone but the admin; a member who was forwarded it sees a placeholder (owner, 19 Dec 2026; docs/AGREED-2026-12-19-stand-in-operators.md).
-- applied-probe: select exists (select 1 from pg_proc where proname = 'message_hidden_from_caller')
--
--   * message_hidden_from_caller(message): never hides a message from the admin. For everyone else it hides the message when its
--     sender is on hold; a stand-in (rank 1 or 2) also hides it when the listing's owner or any forward recipient is on hold.
--   * messages_select uses it, so a message from a held sender is not shown to its forward recipient either, a plain member included.
--   * my_held_message_stubs(): for a member who was forwarded a message from a held sender, the id, the listing and the date only.
--     No body, no subject, no sender. Only a plain member gets any: the admin and every stand-in get none.
--   * message_on_hold_for_stand_in() is kept unchanged (no longer used by messages_select).
begin;

create or replace function public.message_hidden_from_caller(p_message uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
           when (select public.caller_operator_rank()) = 3 then false
           else exists (
                  select 1 from public.messages m
                   where m.id = p_message
                     and public.profile_on_hold(m.sender_id))
             or ((select public.caller_operator_rank()) in (1, 2) and exists (
                  select 1 from public.messages m
                    join public.listings l on l.id = m.listing_id
                   where m.id = p_message
                     and public.profile_on_hold(l.user_id)))
             or ((select public.caller_operator_rank()) in (1, 2) and exists (
                  select 1 from public.message_forward_log f
                   where f.message_id = p_message
                     and public.profile_on_hold(f.to_user_id)))
         end;
$$;
revoke execute on function public.message_hidden_from_caller(uuid) from public, anon;
grant  execute on function public.message_hidden_from_caller(uuid) to authenticated, service_role;

-- from sql/094_hold_traces.sql (messages_select), with the hold check moved into message_hidden_from_caller()
alter policy messages_select on public.messages
  using (
    not (select public.message_hidden_from_caller(public.messages.id))
    and (
      (select public.is_operator())
      or exists (
        select 1 from public.message_forward_log f
        where f.message_id = public.messages.id
          and f.to_user_id = (select public.current_profile_id())
      )
    )
  );

create or replace function public.my_held_message_stubs()
returns table (id uuid, listing_id uuid, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select m.id, m.listing_id, m.created_at
    from public.messages m
   where (select public.caller_operator_rank()) = 0
     and m.status <> 'denied'
     and public.profile_on_hold(m.sender_id)
     and exists (
           select 1 from public.message_forward_log f
            where f.message_id = m.id
              and f.to_user_id = (select public.current_profile_id()))
   order by m.created_at;
$$;
revoke execute on function public.my_held_message_stubs() from public, anon;
grant  execute on function public.my_held_message_stubs() to authenticated, service_role;

commit;
