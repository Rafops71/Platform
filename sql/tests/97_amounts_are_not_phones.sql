-- 97_amounts_are_not_phones.sql
-- Proves sql/125 and its revert (Item 213): amounts and written dates pass, phone numbers are refused, also next to an amount or a date.
-- The two lists are those of tests/contact-numbers.json; scripts/check-contact-numbers.js fails when they differ.
\set QUIET on
\pset pager off
\echo
\echo '=========== AMOUNTS ARE NOT PHONES ==========='

\i sql/125_amounts_are_not_phones.sql

create temp table allowed97(t text);
create temp table refused97(t text);
insert into allowed97 values
  ('10000-15000 MT per month'),
  ('10000 - 15000 per month'),
  ('between 1 000 000 - 2 000 000 barrels'),
  ('1 000 000 - 2 000 000 bbls per lift'),
  ('Lots 25000 - 50000 - 75000 MT'),
  ('10.000 - 15.000 MT'),
  ('10,000-15,000 MT per month'),
  ('12500-13750 metric tons, 12 months'),
  ('10000-15000 M/T'),
  ('10000-15000MT'),
  ('(10000-15000 MT)'),
  ('12500-13750 toneladas por mes'),
  ('1200.50 - 1350.75 USD/MT'),
  ('USD 1200.50 - 1350.75 per MT'),
  ('$1250000 - 1500500'),
  ('1 250 000.50 kg'),
  ('Shipment 15.01.2027 - 28.02.2027'),
  ('Shipment 15-01-2027 - 28-02-2027'),
  ('Shipment 15.01.2027-28.02.2027'),
  ('Laycan 15-20.01.2027'),
  ('Laycan 15.01 - 28.02.2027'),
  ('Laycan 15.01.27 - 28.02.27'),
  ('Delivery 01.2027 - 03.2027'),
  ('15.01.2027 1 000 000 kg'),
  ('1 000 000 kg 15.01.2027'),
  ('15.01.2027 10000-15000 MT'),
  ('2026-11-04 1 000 000'),
  ('Laycan 2026-11-04 2026-11-20'),
  ('Laycan 2027-01-15 - 2027-02-28'),
  ('laycan 10-20 January 2027'),
  ('Fe 62, 99.5%, 50000 MT');
insert into refused97 values
  ('+32 475 123 456'),
  ('+32 470 12 34 56'),
  ('call 0032 475 12 34 56 today'),
  ('2026-11-04 call +32 475 123 456'),
  ('0475 12 34 56 78'),
  ('0475123456'),
  ('0475 123 456 MT'),
  ('0475123456 MT'),
  ('32 475 123 456 MT'),
  ('+32 475 123 456 MT'),
  ('+10000-15000 MT'),
  ('212-555-1234 MT'),
  ('(212) 555-1234'),
  ('212.555.1234'),
  ('1 212-555-1234 kg'),
  ('1-800-555-0199'),
  ('98765-43210 MT'),
  ('4751-234567 MT'),
  ('475123456789 MT'),
  ('10000-15000 MT, ring 0475 12 34 56'),
  ('0475 12 34 56 for 10000-15000 MT'),
  ('15.01.2027 0475 123 456'),
  ('0475 123 456 15.01.2027'),
  ('+49 30 15-01-2027'),
  ('+49 30 1501 2027'),
  ('0049 30 15.01.2027'),
  ('06.12.27.10.11.28'),
  ('06-12-27-10-11-28'),
  ('+7 495 000 00 00'),
  ('00971 50 123 4567'),
  ('91 98765 43210'),
  ('8 800 555 35 35'),
  ('USD 0475123456'),
  ('0475 123 000 MT');

select case when count(*) = 0 then 'PASS' else 'FAIL ' || string_agg(t, ' | ') end
  as "T1 every amount and date in the list is accepted"
from allowed97 where public.text_has_contact_details(t);
select case when count(*) = 0 then 'PASS' else 'FAIL ' || string_agg(t, ' | ') end
  as "T2 every phone number in the list is refused, also next to an amount or a date"
from refused97 where not public.text_has_contact_details(t);
select case when public.text_has_contact_details('10000-15000 MT, write to a.b@example.com')
             and public.text_has_contact_details('15.01.2027 - 28.02.2027 see www.example.com')
            then 'PASS' else 'FAIL' end
  as "T3 an email and a web address are still refused next to an amount or a date";

\i sql/revert/125_amounts_are_not_phones_revert.sql
select case when public.text_has_contact_details('10000-15000 MT per month') and not public.text_has_contact_details('2026-11-04 1 000 000')
            then 'PASS' else 'FAIL' end
  as "T4a the revert gives back the reading of sql/089";
\i sql/125_amounts_are_not_phones.sql
select case when not public.text_has_contact_details('10000-15000 MT per month') then 'PASS' else 'FAIL' end
  as "T4b applying 125 again fixes it again";
