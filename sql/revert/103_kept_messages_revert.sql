-- Revert of sql/103: a deleted member's forwarded messages are no longer kept. The copies made so far are evidence, so the table is only
-- dropped when it is empty; otherwise it stays, still readable by the admin seat, and nothing is added to it any more.
begin;
drop trigger if exists trg_keep_forwarded_messages on public.profiles;
drop function if exists public.keep_forwarded_messages();
do $$
declare v_any boolean;
begin
  if to_regclass('public.kept_messages') is null then return; end if;
  execute 'select exists (select 1 from public.kept_messages)' into v_any;
  if not v_any then
    execute 'drop table public.kept_messages';
    execute 'drop function if exists public.may_read_kept_messages()';
  end if;
end $$;
commit;
