-- 80_database_tidy.sql
--
-- Proves sql/107 and its revert: the two functions have a fixed search_path and answer as before, and the foreign key has its index.

\set QUIET on
\pset pager off

\echo
\echo '=========== DATABASE TIDY ==========='

\i sql/revert/107_database_tidy_revert.sql
create temp table t80 as select public.held_notice_reply_to() a, public.clean_notice_reason(E' a {{x}}\n{{{{ b ') b;
select case when to_regclass('public.profiles_appointed_by') is null then 'PASS' else 'FAIL' end as "T1 CONTROL the revert takes the index away";
\i sql/107_database_tidy.sql
\i sql/107_database_tidy.sql
select case when (select a = public.held_notice_reply_to() and b = public.clean_notice_reason(E' a {{x}}\n{{{{ b ') from t80) then 'PASS' else 'FAIL' end
  as "T2 both functions answer exactly as before";
select case when not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
                              and p.proname not like 'test\_%' and p.prosrc is not null and p.proname in ('held_notice_reply_to','clean_notice_reason')
                              and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%'))
             and to_regclass('public.profiles_appointed_by') is not null then 'PASS' else 'FAIL' end
  as "T3 both have a fixed search_path, and the index is there";
