-- 61_phone_pattern_skips_dates.sql
-- Proves sql/089 and its revert: a date next to a number is not a phone number; real phone numbers, emails and web addresses are still refused.
\set QUIET on
\pset pager off
\echo
\echo '=========== PHONE PATTERN SKIPS DATES ==========='

\i sql/089_phone_pattern_skips_dates.sql

select case when not public.text_has_contact_details('2026-11-04 1 000 000')
             and not public.text_has_contact_details('Shipment 2026-11-04, 1 000 000 kg in all')
             and not public.text_has_contact_details('Laycan 2026-11-04 2026-11-20')
            then 'PASS' else 'FAIL' end
  as "T1 a date next to a number, or two dates, is accepted";
select case when public.text_has_contact_details('+32 475 123 456')
             and public.text_has_contact_details('+32 470 12 34 56')
             and public.text_has_contact_details('call 0032 475 12 34 56 today')
             and public.text_has_contact_details('2026-11-04 call +32 475 123 456')
            then 'PASS' else 'FAIL' end
  as "T2 real phone numbers are still refused, also next to a date";
select case when public.text_has_contact_details('write to a.b@example.com 2026-11-04')
             and public.text_has_contact_details('see www.example.com 2026-11-04')
            then 'PASS' else 'FAIL' end
  as "T3 an email and a web address are still refused";

\i sql/revert/089_phone_pattern_skips_dates_revert.sql
select case when public.text_has_contact_details('2026-11-04 1 000 000') then 'PASS' else 'FAIL' end
  as "T4a the revert gives back the earlier reading";
\i sql/089_phone_pattern_skips_dates.sql
select case when not public.text_has_contact_details('2026-11-04 1 000 000') then 'PASS' else 'FAIL' end
  as "T4b applying 089 again fixes it again";
