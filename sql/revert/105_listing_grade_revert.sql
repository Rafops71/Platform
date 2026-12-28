-- Revert of sql/105: only the form asks for the grade again. No listing is touched.
begin;
drop trigger if exists trg_enforce_listing_grade on public.listings;
drop function if exists public.enforce_listing_grade();
commit;
