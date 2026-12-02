-- 082: notify_operators() locks the Operator rows it notifies, so deleting an Operator at that moment waits for the insert instead of breaking it.
-- applied-probe: select exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'notify_operators' and p.prosrc ilike '%for key share%')
--
-- THE PROBLEM (found 2 Dec 2026 by the first sharded browser run of PR #185, shown by scripts/operator-fanout-race-test.js)
--   A member's message fires trg_notify_new_message, which calls notify_operators(): ONE statement that reads every approved Operator profile and inserts
--   one notification for each. notifications.user_id -> profiles(id) is checked at the END of that statement. If another session deletes one of those
--   Operator profiles (and commits) between the read and the check, the whole insert fails with "notifications_user_id_fkey", and the message that
--   fired the trigger is not saved. The same function is called when a registration, a listing or a document-request answer is saved.
--
-- WHAT CHANGES (nothing else; every other line of the function, its owner, its search_path and who may run it are as they were)
--   `for key share of p` is added to the SELECT. It takes a shared "key" lock on each Operator profile row the statement is about to notify, held until
--   the statement's transaction ends. A DELETE of that Operator needs a stronger lock, so it WAITS for the insert (milliseconds) and then proceeds;
--   it is not refused and does not fail. Two members' inserts at once do not block each other (key share locks are compatible). Whether the Operator
--   is deleted just before or just after the insert, the result is what it was before: the notification disappears with the profile (cascade).
--   The lock lasts until the caller's transaction ends. Every caller is a trigger on one member action (one request, one transaction); a longer
--   transaction that fired one of them early would hold an Operator delete for as long as it ran.
--   No data is read, written or deleted by this migration; create or replace function keeps the function's grants (sql/017: nobody may call it directly).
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
  where p.role = 'operator' and p.status = 'approved'
  for key share of p;
$$;

commit;
