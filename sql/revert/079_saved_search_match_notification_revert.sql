-- Revert of sql/079: removes the trigger and its function, so no new match notice is written. KEPT, because dropping them would
-- lose what members were already sent: the notifications.payload column, the notices already written, and the unique index
-- (it only refuses a second notice for the same member and listing). Applying 079 again gives exactly what it produced the
-- first time.
-- Safe to run twice.
begin;

drop trigger if exists trg_notify_saved_search_matches on public.listings;
drop function if exists public.trg_notify_saved_search_matches();

commit;
