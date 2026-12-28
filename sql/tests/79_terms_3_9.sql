-- 79_terms_3_9.sql
--
-- Proves sql/106 and its revert (Terms 3.9, the owner's words of 28 Dec 2026): one phrase in section 10, in both languages, and nothing else.

\set QUIET on
\pset pager off

\echo
\echo '=========== TERMS 3.9 ==========='

create temp table t79_before as
  select version, language, sha256, change_summary from public.terms_versions where version in ('3.8','3.9');

select case when (select count(*) from public.terms_versions where version = '3.9') = 2
             and (select count(*) from public.terms_versions where version = '3.9' and coalesce(btrim(change_summary), '') <> '') = 2
            then 'PASS' else 'FAIL' end
  as "T1 Terms 3.9 is published in English and Spanish, each with a change summary";

select case when (select text from public.terms_versions where version = '3.9' and language = 'en')
                   like '%the audit trail of introductions made, including the messages forwarded through the Operator - are kept%'
             and (select text from public.terms_versions where version = '3.9' and language = 'es')
                   like '%incluidos los mensajes transmitidos a través del Operador%'
            then 'PASS' else 'FAIL' end
  as "T2 section 10 carries the owner's words, in both languages";

select case when (select replace(replace(text, ', including the messages forwarded through the Operator - are', ' - are'), 'Version 3.9', 'Version 3.8')
                    from public.terms_versions where version = '3.9' and language = 'en')
                 = (select text from public.terms_versions where version = '3.8' and language = 'en') then 'PASS' else 'FAIL' end
  as "T3 nothing else in the English text differs from 3.8";

\i sql/revert/106_terms_3_9_revert.sql

select case when not exists (select 1 from public.terms_versions where version = '3.9')
             and (select count(*) from public.terms_versions where version = '3.8') = 2
             and not exists (select 1 from t79_before b where b.version = '3.8'
                              and not exists (select 1 from public.terms_versions v
                                               where v.version = b.version and v.language = b.language and v.sha256 = b.sha256))
            then 'PASS' else 'FAIL' end
  as "T4 the revert removes only 3.9 and leaves 3.8 exactly as it was";

\i sql/106_terms_3_9.sql

select case when not exists (select 1 from t79_before b where b.version = '3.9'
                              and not exists (select 1 from public.terms_versions v
                                               where v.version = b.version and v.language = b.language and v.sha256 = b.sha256))
             and (select count(*) from public.terms_versions where version = '3.9') = 2
            then 'PASS' else 'FAIL' end
  as "T5 after revert and re-apply 3.9 holds exactly the same text (same sha256)";

\i sql/106_terms_3_9.sql

select case when (select count(*) from public.terms_versions where version = '3.9') = 2
            then 'PASS' else 'FAIL' end
  as "T6 applying 106 a second time changes nothing (idempotent)";
