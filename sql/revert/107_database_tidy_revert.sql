-- Revert of sql/107.
begin;
alter function public.held_notice_reply_to() reset search_path;
alter function public.clean_notice_reason(text) reset search_path;
drop index if exists public.profiles_appointed_by;
commit;
