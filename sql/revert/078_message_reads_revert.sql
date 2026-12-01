-- Revert of sql/078: removes the unread-count function. The message_reads table is KEPT with its rows and policies: nothing
-- reads it once the function is gone, dropping it would lose what members have marked as read, and applying 078 again
-- then gives exactly what it produced the first time.
-- Safe to run twice.
begin;

drop function if exists public.my_unread_message_count();

commit;
