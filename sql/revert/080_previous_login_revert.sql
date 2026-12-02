-- Revert of sql/080: removes the function. Nothing is stored by it, so nothing is kept.
-- Safe to run twice.
begin;

drop function if exists public.my_previous_login();

commit;
