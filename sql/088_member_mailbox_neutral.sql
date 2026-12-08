-- 088: a member's own sent messages show only a neutral state (owner, 8 Dec 2026, Q1 = A; Block 3, closes the status leak).
-- applied-probe: select exists (select 1 from pg_proc where proname = 'my_sent_messages' and pronamespace = 'public'::regnamespace)
--
-- WHAT IT DOES:
--   1. my_sent_messages(): the calling member's own sent messages (denied ones left out, as the Mailbox always did), with state
--      'replied' when the Operator replied and 'sent' for every other status (pending_review, forwarded, ignored, on_hold). It returns no status.
--   2. messages_select: a member can no longer read rows they SENT straight from the table (which exposed ignored / on_hold / denied).
--      They still read messages forwarded to them; Operators still read everything. Inserting a message needs no read access.
-- Nothing is deleted or changed in any row. Revert: sql/revert/088_member_mailbox_neutral_revert.sql. Proof: sql/tests/60_member_mailbox_neutral.sql.
begin;

create or replace function public.my_sent_messages()
returns table (id uuid, listing_id uuid, subject text, body text, created_at timestamptz, state text)
language sql
stable
security definer
set search_path to 'public'
as $$
  select m.id, m.listing_id, m.subject, m.body, m.created_at,
         case when m.status = 'replied' then 'replied' else 'sent' end
    from public.messages m
   where m.sender_id = public.current_profile_id()
     and m.status <> 'denied'
   order by m.created_at desc;
$$;

revoke all on function public.my_sent_messages() from public, anon;
grant execute on function public.my_sent_messages() to authenticated, service_role;

drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages for select
  using (
    (select public.is_operator())
    or exists (
      select 1 from public.message_forward_log f
      where f.message_id = public.messages.id
        and f.to_user_id = (select public.current_profile_id())
    )
  );

commit;
