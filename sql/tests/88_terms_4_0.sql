-- 88_terms_4_0.sql
--
-- Proves sql/115 and its revert (Terms 4.0, the owner's words of 29 Dec 2026; docs/AGREED-2026-12-29-terms-operator-role.md):
-- what the Operator does with a message, contact details, respectful communication, and who answers for what in a listing.

\set QUIET on
\pset pager off

\echo
\echo '=========== TERMS 4.0 ==========='

create temp table t88_before as
  select version, language, sha256, change_summary from public.terms_versions where version in ('3.9','4.0');

select case when (select count(*) from public.terms_versions where version = '4.0') = 2
             and (select count(*) from public.terms_versions where version = '4.0' and coalesce(btrim(change_summary), '') <> '') = 2
            then 'PASS' else 'FAIL' end
  as "T1 Terms 4.0 is published in English and Spanish, each with a change summary";

-- Whole paragraphs, so that a lost or reworded one fails here.
select case when (select bool_and(position(p in v.text) > 0) from public.terms_versions v, unnest(array[
    'The Operator does not write, edit, curate, amend or alter any message sent by a Participant. The Operator has no authority to do so, and the Platform gives the Operator no tool to do so.',
    'Each message is either forwarded exactly as submitted or not forwarded. No message is forwarded in part. Forwarding a message is not an approval, endorsement or verification of its content.',
    'the Operator may withhold a message only if it contains, offers, requests or seeks to obtain Contact Details, arranges communication outside the Platform, or breaches the rule on respectful communication.',
    'Personal insults and derogatory personal accusations, including calling another Participant a liar, abusive language, threats or intimidation directed at any person, including the Operator, are prohibited.',
    'Any statement about documents in a listing is made by the Participant alone. The Operator does not receive or review those documents and gives no assurance as to their authenticity.',
    'A mandated intermediary or broker who passes on, in good faith, a statement of their source that proves to be false does not breach these Terms by doing so.',
    'or reports a serious threat to the competent authorities as set out in section 7.']) p
    where v.version = '4.0' and v.language = 'en') then 'PASS' else 'FAIL' end
  as "T2 the owner's approved sentences are in the English text, word for word";

select case when not exists (select 1 from public.terms_versions where version = '4.0' and language = 'en'
                               and (text like '%decide what is passed on%' or text like '%decides what is passed on%' or text like '%This review is not%' or text like '%reported to the relevant authorities%'))
             and not exists (select 1 from public.terms_versions where version = '4.0' and language = 'es'
                               and (text like '%decidir qué se transmite%' or text like '%decide qué se traslada%' or text like '%Esta revisión no es%'))
            then 'PASS' else 'FAIL' end
  as "T3 the older sentences that said the Operator decides or reviews are gone, in both languages";

select case when (select array_length(string_to_array(text, E'\n\n'), 1) from public.terms_versions where version = '4.0' and language = 'en')
                 = (select array_length(string_to_array(text, E'\n\n'), 1) from public.terms_versions where version = '4.0' and language = 'es')
             and (select array_length(string_to_array(text, E'\n\n'), 1) from public.terms_versions where version = '4.0' and language = 'en')
                 = (select array_length(string_to_array(text, E'\n\n'), 1) + 10 from public.terms_versions where version = '3.9' and language = 'en')
            then 'PASS' else 'FAIL' end
  as "T4 ten paragraphs more than 3.9, and as many in Spanish as in English";

-- Everything 3.9 said that 4.0 does not repeat word for word is one of the six paragraphs the owner changed.
select case when (select count(*) from unnest((select string_to_array(text, E'\n\n') from public.terms_versions where version = '3.9' and language = 'en')) old(p)
                   where p not in (select unnest(string_to_array(text, E'\n\n')) from public.terms_versions where version = '4.0' and language = 'en')) = 7
            then 'PASS' else 'FAIL' end
  as "T5 only the version line and six paragraphs of 3.9 were changed (sections 1, 4, 5, 7, and two in 10)";

\i sql/revert/115_terms_4_0_revert.sql

select case when not exists (select 1 from public.terms_versions where version = '4.0')
             and (select count(*) from public.terms_versions where version = '3.9') = 2
             and not exists (select 1 from t88_before b where b.version = '3.9'
                              and not exists (select 1 from public.terms_versions v
                                               where v.version = b.version and v.language = b.language and v.sha256 = b.sha256))
            then 'PASS' else 'FAIL' end
  as "T6 the revert removes only 4.0 and leaves 3.9 exactly as it was";

\i sql/115_terms_4_0.sql
\i sql/115_terms_4_0.sql

select case when not exists (select 1 from t88_before b where b.version = '4.0'
                              and not exists (select 1 from public.terms_versions v
                                               where v.version = b.version and v.language = b.language and v.sha256 = b.sha256))
             and (select count(*) from public.terms_versions where version = '4.0') = 2
            then 'PASS' else 'FAIL' end
  as "T7 after revert and applying it twice 4.0 holds exactly the same text (same sha256)";
