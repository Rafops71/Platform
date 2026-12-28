-- 105: the Specification / Grade is required by the database too (owner's yes, 28 Dec 2026; docs/AGREED-2026-12-28-stress-fixes.md, fix 3).
-- applied-probe: select exists (select 1 from pg_trigger where tgname = 'trg_enforce_listing_grade')
--
-- WHY. Only the form asked for it (Item 173), so a member who skipped the form could post without one.
-- WHAT. A member's new listing, or a change to a listing's commodity or grade, is refused when the grade is empty. Only Aluminum A7 and A8
-- may leave it empty: the name says it (js/app.js, GRADE_IN_NAME). A change of status, a renewal and a removal are not looked at. Like
-- enforce_listing_statements(), it does not judge an Operator or the server itself.
-- Safe to run twice. Revert: sql/revert/105_listing_grade_revert.sql. Proof: sql/tests/78_listing_grade.sql.
begin;

create or replace function public.enforce_listing_grade()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or public.is_operator() then return new; end if;
  if tg_op = 'UPDATE' and new.commodity is not distinct from old.commodity and new.specification is not distinct from old.specification then
    return new;
  end if;
  if regexp_replace(coalesce(new.specification, ''), '\s', '', 'g') = ''
     and new.commodity not in ('Aluminum Ingots — A7', 'Aluminum Ingots — A8') then
    raise exception 'Please fill in the Specification / Grade.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_listing_grade() from public, anon, authenticated;

drop trigger if exists trg_enforce_listing_grade on public.listings;
create trigger trg_enforce_listing_grade
  before insert or update on public.listings
  for each row execute function public.enforce_listing_grade();

commit;
