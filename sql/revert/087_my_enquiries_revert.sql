-- Revert of sql/087: removes my_enquiries(). No data is touched.
begin;
drop function if exists public.my_enquiries();
commit;
