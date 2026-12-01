-- 078: which received messages a member has read (owner, 1 Dec 2026; docs/AGREED-2026-11-30-listing-documents-lines.md,
-- items 24, 25, 26, 30 and 45 - the unread count on "Mailbox" in the menu, and later the unread rows of the Mailbox).
-- applied-probe: select exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'message_reads') and exists (select 1 from pg_proc where proname = 'my_unread_message_count')
--
-- WHAT CHANGES (additive; nothing existing is changed, deleted or rewritten)
--   1. message_reads: one row per member and message the member has read. Own rows only, in every direction (RLS), and a
--      member can record a read only for a message they can themselves see. No Operator policy: what a member has read is
--      the member's own business. There is no update policy; a read is recorded once.
--   2. my_unread_message_count(): how many messages forwarded TO the calling member (the same rows the Mailbox shows as
--      received, denied ones left out) have no read row. SECURITY INVOKER: it reads through the caller's own RLS.
--   Every message that exists when this is applied reads as unread until the member opens the Mailbox: no rows are
--   seeded, because the platform has no real members yet (owner, 30 Nov) and a seed would be a guess.
begin;

create table if not exists public.message_reads (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  read_at    timestamptz not null default now(),
  primary key (user_id, message_id)
);

-- The primary key covers user_id; the foreign key to messages needs its own index (sql/020).
create index if not exists idx_message_reads_message on public.message_reads(message_id);

alter table public.message_reads enable row level security;

drop policy if exists message_reads_select on public.message_reads;
create policy message_reads_select on public.message_reads for select
  using (user_id = public.current_profile_id());

-- Own row, and only for a message the member's own RLS lets them read (the subquery runs as the caller).
drop policy if exists message_reads_insert on public.message_reads;
create policy message_reads_insert on public.message_reads for insert
  with check (
    user_id = public.current_profile_id()
    and exists (select 1 from public.messages m where m.id = message_reads.message_id)
  );

drop policy if exists message_reads_delete on public.message_reads;
create policy message_reads_delete on public.message_reads for delete
  using (user_id = public.current_profile_id());

-- Supabase grants ALL on new public tables to anon/authenticated by default; the revoke removes UPDATE (same pattern as sql/012).
revoke all on public.message_reads from anon, authenticated;
grant select, insert, delete on public.message_reads to authenticated;

create or replace function public.my_unread_message_count()
returns integer
language sql
stable
security invoker
set search_path to 'public'
as $$
  select count(distinct f.message_id)::integer
    from public.message_forward_log f
    join public.messages m on m.id = f.message_id
   where f.to_user_id = public.current_profile_id()
     and m.status <> 'denied'
     and not exists (select 1 from public.message_reads r
                      where r.user_id = f.to_user_id and r.message_id = f.message_id);
$$;

revoke execute on function public.my_unread_message_count() from public, anon;
grant  execute on function public.my_unread_message_count() to authenticated, service_role;

commit;
