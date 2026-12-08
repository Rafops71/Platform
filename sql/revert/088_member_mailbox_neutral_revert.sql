-- Revert of sql/088: puts back the messages_select policy of sql/084 (a sender reads their own rows) and removes my_sent_messages(). No data is touched.
begin;
drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages for select
  using (
    sender_id = (select public.current_profile_id())
    or (select public.is_operator())
    or exists (
      select 1 from public.message_forward_log f
      where f.message_id = public.messages.id
        and f.to_user_id = (select public.current_profile_id())
    )
  );
drop function if exists public.my_sent_messages();
commit;
