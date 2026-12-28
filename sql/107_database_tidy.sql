-- 107: three small gaps the stress test of 26 to 28 Dec 2026 found (docs/AGREED-2026-12-28-stress-fixes.md, fix 6).
-- applied-probe: select to_regclass('public.profiles_appointed_by') is not null
--
-- WHAT. Two functions get a fixed search_path, as every other function has; the bodies are not touched. profiles.appointed_by, a foreign
-- key to profiles, gets an index, so deleting a profile does not read the whole table for it. Nobody sees a difference.
-- Safe to run twice. Revert: sql/revert/107_database_tidy_revert.sql. Proof: sql/tests/80_database_tidy.sql.
begin;
alter function public.held_notice_reply_to() set search_path = '';
alter function public.clean_notice_reason(text) set search_path = '';
create index if not exists profiles_appointed_by on public.profiles (appointed_by) where appointed_by is not null;
commit;
