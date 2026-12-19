-- revert of 095: put back the 094 definition of messages_select, and drop the two functions 095 added.
-- message_on_hold_for_stand_in() is not touched (it was never dropped by 095).

alter policy messages_select on public.messages
  using (
    not (select public.message_on_hold_for_stand_in(public.messages.id))
    and (
      (select public.is_operator())
      or exists (
        select 1 from public.message_forward_log f
        where f.message_id = public.messages.id
          and f.to_user_id = (select public.current_profile_id())
      )
    )
  );

drop function if exists public.my_held_message_stubs();
drop function if exists public.message_hidden_from_caller(uuid);
