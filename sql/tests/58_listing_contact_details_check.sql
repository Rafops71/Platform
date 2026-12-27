-- 58_listing_contact_details_check.sql
--
-- Proves sql/086 and its revert (8 Dec 2026, docs/AGREED-2026-12-08-listing-contact-block.md): a listing's specification, price_conditions and notes
-- may not hold an email address, a web address or a phone number.
--   * T1 each of the three kinds is refused in each of the three fields, on insert, with the exact sentence and SQLSTATE CD001;
--   * T2 ordinary trade text (dates, 1 000 000, a ten-day term, an incoterm line) is still accepted;
--   * T3 an update that puts a contact detail in is refused; an update of something else on a listing that already holds old text is accepted;
--   * T4 a refused listing leaves no row and queues no email to the other members, while an accepted one does queue one;
--   * T5 the revert lets contact details in again and applying 086 again shuts them out.
-- The patterns are those of findContacts (js/operator.js); the digit count for a phone number is 10.

\set QUIET on
\pset pager off

\echo
\echo '=========== CONTACT DETAILS IN A LISTING ARE REFUSED ==========='

select public.test_invite('cd-poster@example.invalid');
select public.test_invite('cd-reader@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
 ('c5c5c5c5-0058-0058-0058-000000000001'::uuid, 'cd-poster@example.invalid',
  jsonb_build_object('first_name','Pia','last_name','Poster','phone','+3200000580','country','Chile','language','en')),
 ('c5c5c5c5-0058-0058-0058-000000000002'::uuid, 'cd-reader@example.invalid',
  jsonb_build_object('first_name','Rob','last_name','Reader','phone','+3200000581','country','Chile','language','en'));
update public.profiles set status = 'approved' where email in ('cd-poster@example.invalid', 'cd-reader@example.invalid');
select public.test_sign_approved();
insert into public.saved_searches (user_id, listing_type) select id, 'sell' from public.profiles where email = 'cd-reader@example.invalid';   -- sql/099: a member is mailed only for an alert of their own

create temp table t58 (label text, msg text);
grant all on t58 to authenticated;

-- Tests 54 and others may have replayed older state; start from the migrated state.
\i sql/086_listing_contact_details_check.sql

-- T1 and T2: one insert per case; the outcome is the message or 'accepted'.
create or replace function pg_temp.try_insert(p_label text, p_spec text, p_price text, p_notes text) returns void language plpgsql as $$
begin
  insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, reference_number, poster_role, principal_kind, docs_seen,
                               truth_confirmed_at, specification, price_conditions, notes)
  select id, 'sell', 'Copper', 10, 'Metric tons', 'FOB', 'Chile', 'SELL-CD-' || p_label, 'principal', 'producer', 'held', now(), p_spec, p_price, p_notes
  from public.profiles where email = 'cd-poster@example.invalid';
  insert into t58 values (p_label, 'accepted');
exception when others then insert into t58 values (p_label, sqlstate || ' ' || sqlerrm);
end $$;

select pg_temp.try_insert('mail-spec',  'write to john.doe@example.com', null, null);
select pg_temp.try_insert('mail-price', null, 'ask Bob@Example.CO.UK', null);
select pg_temp.try_insert('mail-notes', null, null, 'sales@firm.org please');
select pg_temp.try_insert('web-spec',   'see www.firm.com/offer', null, null);
select pg_temp.try_insert('web-price',  null, 'HTTPS://firm.com', null);
select pg_temp.try_insert('web-notes',  null, null, 'http://x.io/y');
select pg_temp.try_insert('tel-spec',   '+32 475 12 34 56', null, null);
select pg_temp.try_insert('tel-price',  null, 'call 0032475123456', null);
select pg_temp.try_insert('tel-notes',  null, null, 'phone (0475) 12.34.56 after five');
select pg_temp.try_insert('ok-1', 'Cathode grade A, 99.9% Cu', 'Price FOB, payment 30 days, 2026-11-04 shipment', 'Quantity 1 000 000 kg total, 10 days to load');
select pg_temp.try_insert('ok-2', null, null, null);
select pg_temp.try_insert('ok-3', 'Lots of 5.000 mt, ref 12/2026', 'USD 8.450,00 per mt', 'Incoterms 2020; no sample');

select case when (select count(*) from t58 where label ~ '^(mail|web|tel)-'
                    and msg = 'CD001 Contact details are not allowed. The Operator connects you.') = 9 then 'PASS'
            else 'FAIL ' || (select string_agg(label || '=' || msg, ' | ') from t58 where label ~ '^(mail|web|tel)-' and msg <> 'CD001 Contact details are not allowed. The Operator connects you.') end
  as "T1 an email, a web address and a phone number are each refused in specification, price conditions and notes, with the exact sentence";
select case when (select count(*) from t58 where label like 'ok-%' and msg = 'accepted') = 3 then 'PASS'
            else 'FAIL ' || (select string_agg(label || '=' || msg, ' | ') from t58 where label like 'ok-%') end
  as "T2 ordinary trade text (dates, 1 000 000, ten days, 5.000 mt, a price) is still accepted";

-- T3: an update. A legacy row that already holds old text is made with the check switched off for this one step.
alter table public.listings disable trigger trg_block_listing_contacts;
insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, reference_number, poster_role, principal_kind, docs_seen, truth_confirmed_at, notes)
select id, 'sell', 'Copper', 10, 'Metric tons', 'FOB', 'Chile', 'SELL-CD-OLD', 'principal', 'producer', 'held', now(), 'Old text: john@example.com'
from public.profiles where email = 'cd-poster@example.invalid';
alter table public.listings enable trigger trg_block_listing_contacts;

do $$
begin
  begin update public.listings set status = 'closed' where reference_number = 'SELL-CD-OLD'; insert into t58 values ('upd-status', 'accepted');
  exception when others then insert into t58 values ('upd-status', sqlstate); end;
  begin update public.listings set notes = notes where reference_number = 'SELL-CD-OLD'; insert into t58 values ('upd-same', 'accepted');
  exception when others then insert into t58 values ('upd-same', sqlstate); end;
  begin update public.listings set specification = 'ring +34 600 123 456' where reference_number = 'SELL-CD-OLD'; insert into t58 values ('upd-new', 'accepted');
  exception when others then insert into t58 values ('upd-new', sqlstate); end;
  begin update public.listings set notes = 'new text with www.a.com' where reference_number = 'SELL-CD-OLD'; insert into t58 values ('upd-edit', 'accepted');
  exception when others then insert into t58 values ('upd-edit', sqlstate); end;
  begin update public.listings set notes = 'clean text now' where reference_number = 'SELL-CD-OLD'; insert into t58 values ('upd-clean', 'accepted');
  exception when others then insert into t58 values ('upd-clean', sqlstate); end;
end $$;

select case when (select msg from t58 where label = 'upd-new') = 'CD001' and (select msg from t58 where label = 'upd-edit') = 'CD001' then 'PASS'
            else 'FAIL ' || (select string_agg(label || '=' || msg, ' | ') from t58 where label like 'upd-%') end
  as "T3a an update that puts a contact detail into a field is refused";
select case when (select msg from t58 where label = 'upd-status') = 'accepted' and (select msg from t58 where label = 'upd-same') = 'accepted'
              and (select msg from t58 where label = 'upd-clean') = 'accepted' then 'PASS'
            else 'FAIL ' || (select string_agg(label || '=' || msg, ' | ') from t58 where label like 'upd-%') end
  as "T3b an update that leaves the text alone (or cleans it) is accepted on a listing that held old text";

-- T4: a refused listing leaves no row and queues no email; an accepted one queues one for the other member.
select case when not exists (select 1 from public.listings where reference_number ~ '^SELL-CD-(mail|web|tel)-')
              and not exists (select 1 from public.email_outbox o where o.body_text ~* 'john\.doe@|bob@example|sales@firm|firm\.com|x\.io/y|475 12 34|0032475|0475\) 12')
              and exists (select 1 from public.email_outbox o join public.listings l on l.id = o.related_listing_id
                          where l.reference_number = 'SELL-CD-ok-1' and o.to_email = 'cd-reader@example.invalid') then 'PASS'
            else 'FAIL' end
  as "T4 a refused listing leaves no row and no email carries its text; an accepted one is emailed to the member whose alert it matches";

-- T5: the revert lets them in, 086 again shuts them out.
\i sql/revert/086_listing_contact_details_check_revert.sql
select pg_temp.try_insert('rev-mail', 'x@y.com', null, null);
select case when (select msg from t58 where label = 'rev-mail') = 'accepted'
              and not exists (select 1 from pg_proc where proname in ('text_has_contact_details','block_listing_contacts')) then 'PASS'
            else 'FAIL ' || (select msg from t58 where label = 'rev-mail') end
  as "T5a after the revert, contact details are accepted again and the two functions are gone";
select case when exists (select 1 from public.email_outbox o join public.listings l on l.id = o.related_listing_id
                         where l.reference_number = 'SELL-CD-rev-mail' and o.body_text like '%x@y.com%') then 'PASS' else 'FAIL' end
  as "T5c with the check removed the new-listing email does carry the text (so T4 is the check's doing)";
\i sql/086_listing_contact_details_check.sql
select pg_temp.try_insert('again-mail', 'x@y.com', null, null);
select case when (select msg from t58 where label = 'again-mail') like 'CD001 %' then 'PASS'
            else 'FAIL ' || (select msg from t58 where label = 'again-mail') end
  as "T5b applying 086 again shuts them out";
