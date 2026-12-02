-- Revert of sql/082: puts the function back exactly as sql/002_updates.sql wrote it (no lock on the Operator rows it notifies).
-- Nothing else was changed by 082, so nothing else is reverted. Safe to run twice.
begin;

create or replace function public.notify_operators(p_type text, p_message text, p_related_id uuid default null)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.notifications (user_id, type, message, related_id)
  select p.id, p_type, p_message, p_related_id
  from public.profiles p
  where p.role = 'operator' and p.status = 'approved';
$$;

commit;
