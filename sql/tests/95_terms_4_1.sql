-- 95_terms_4_1.sql
--
-- Proves sql/122 and its revert (Terms 4.1, the owner's yes to each sentence, 30 Dec 2026;
-- docs/AGREED-2026-12-30-terms-4-1.md).

\set QUIET on
\pset pager off

\echo
\echo '=========== TERMS 4.1 ==========='

create temp table t95_before as
  select version, language, sha256, change_summary from public.terms_versions where version in ('4.0','4.1');

select case when (select count(*) from public.terms_versions where version = '4.1') = 2
             and (select count(*) from public.terms_versions where version = '4.1' and coalesce(btrim(change_summary), '') <> '') = 2
            then 'PASS' else 'FAIL' end
  as "T1 Terms 4.1 is published in English and Spanish, each with a change summary";

-- Whole paragraphs, so that a lost or reworded one fails here.
select case when (select bool_and(position(p in v.text) > 0) from public.terms_versions v, unnest(array[
    'A mandated intermediary or broker who passes on a statement of their source in good faith, as described in section 5, does not breach this rule.',
    'Where a message is withheld because of Contact Details, the Operator will inform the sender of the reason and invite the sender to submit a revised message without them.',
    'You may, however, share such information, to the extent necessary to evaluate or carry out the potential transaction, with your own employees, professional advisers, banks and insurers and, where you act as a mandated intermediary or broker, with the principal or source you represent, provided that they keep it confidential. You are responsible if they do not. You may also disclose information where the law requires it.',
    'GitHub Actions runs its scheduled tasks, and Cloudflare delivers the Platform''s web pages, translates the text of listings and messages, and checks the text of listings automatically.',
    'Text sent to Cloudflare for translation or checking may also be processed outside the United Kingdom and the European Economic Area.',
    'Legal basis. The Operator uses your data on the following grounds. To perform its agreement with you: your account, your listings, messages, introductions and the emails that belong to them. For its legitimate interests, namely keeping the Platform secure, preventing misuse, checking listings, considering recommended candidates, recording how introductions progressed, and establishing or defending legal claims: activity records, outcome records and records kept after your membership ends. To comply with the law: where a legal obligation requires it.',
    'You may also object to the use of your data where it is based on legitimate interests, ask for its use to be restricted, and ask for a copy of the data you provided in a form you can take elsewhere.',
    'After an introduction, the parties may communicate with each other directly, by any means, provided that they include the Operator in that communication, for example by copying the Operator into every email, until the transaction is concluded or abandoned.',
    'so that you can deal with each other directly, with the Operator included as set out in section 8.',
    'Where an account is deleted, the Operator also keeps a closed file with the member''s details, the reason for the deletion, their listings and the messages that were not forwarded, for the same period and for the same purpose.']) p
    where v.version = '4.1' and v.language = 'en') then 'PASS' else 'FAIL' end
  as "T2 the owner's approved sentences are in the English text, word for word";

select case when not exists (select 1 from public.terms_versions where version = '4.1' and language = 'en'
                               and (text like '%remains part of the communication between the parties%' or text like '%so that you can deal directly%'))
             and not exists (select 1 from public.terms_versions where version = '4.1' and language = 'es'
                               and (text like '%sigue formando parte de la comunicación%' or text like '%puedan tratar directamente.%'))
            then 'PASS' else 'FAIL' end
  as "T3 the two older sentences on contact after an introduction are gone, in both languages";

select case when (select array_length(string_to_array(text, E'\n\n'), 1) from public.terms_versions where version = '4.1' and language = 'en')
                 = (select array_length(string_to_array(text, E'\n\n'), 1) from public.terms_versions where version = '4.1' and language = 'es')
             and (select array_length(string_to_array(text, E'\n\n'), 1) from public.terms_versions where version = '4.1' and language = 'en')
                 = (select array_length(string_to_array(text, E'\n\n'), 1) + 1 from public.terms_versions where version = '4.0' and language = 'en')
            then 'PASS' else 'FAIL' end
  as "T4 one paragraph more than 4.0, and as many in Spanish as in English";

-- Everything 4.0 said that 4.1 does not repeat word for word is one of the eight paragraphs the owner changed.
select case when (select count(*) from unnest((select string_to_array(text, E'\n\n') from public.terms_versions where version = '4.0' and language = 'en')) old(p)
                   where p not in (select unnest(string_to_array(text, E'\n\n')) from public.terms_versions where version = '4.1' and language = 'en')) = 9
            then 'PASS' else 'FAIL' end
  as "T5 only the version line and eight paragraphs of 4.0 were changed (two in 7, 8, 9, four in 10)";

\i sql/revert/122_terms_4_1_revert.sql

select case when not exists (select 1 from public.terms_versions where version = '4.1')
             and (select count(*) from public.terms_versions where version = '4.0') = 2
             and not exists (select 1 from t95_before b where b.version = '4.0'
                              and not exists (select 1 from public.terms_versions v
                                               where v.version = b.version and v.language = b.language and v.sha256 = b.sha256))
            then 'PASS' else 'FAIL' end
  as "T6 the revert removes only 4.1 and leaves 4.0 exactly as it was";

\i sql/122_terms_4_1.sql
\i sql/122_terms_4_1.sql

select case when not exists (select 1 from t95_before b where b.version = '4.1'
                              and not exists (select 1 from public.terms_versions v
                                               where v.version = b.version and v.language = b.language and v.sha256 = b.sha256))
             and (select count(*) from public.terms_versions where version = '4.1') = 2
            then 'PASS' else 'FAIL' end
  as "T7 after revert and applying it twice 4.1 holds exactly the same text (same sha256)";
