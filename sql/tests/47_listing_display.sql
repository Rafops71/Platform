-- 47_listing_display.sql
--
-- Proves sql/076 and its revert (owner, 30 Nov 2026; docs/AGREED-2026-11-30-listing-documents-lines.md items 6 and 14):
--   * a CLOSED listing is never returned by Browse's feed (get_public_listings), whoever asks; the row is still there;
--   * an available listing still is; the feed keeps the same columns;
--   * the checklist table accepts all fourteen names of the new "Documentation Available" list, and still accepts every
--     name it accepted before, and refuses a name that is on neither list;
--   * the revert returns closed listings to the feed and KEEPS the widened check (a row saved under a new name survives);
--     re-applying gives exactly what 076 produced.
-- Ends with 076 applied, as the rest of the suite expects.

\set QUIET on
\pset pager off

\echo
\echo '=========== THE LISTING DISPLAY AND THE DOCUMENT LIST ==========='

-- The suite applies every migration first, so a later migration (077) may already have widened the feed. 076 puts the
-- feed back to its own 21 columns with create or replace, which cannot change a return type; so the feed is dropped first.
drop function if exists public.get_public_listings();
\i sql/076_listing_display.sql

select public.test_invite('ld-a@example.invalid');
select public.test_invite('ld-b@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
 ('47474747-0047-0047-0047-000000000001'::uuid, 'ld-a@example.invalid',
  jsonb_build_object('first_name','Lena','last_name','Display','phone','+3200004701','country','Chile','language','en')),
 ('47474747-0047-0047-0047-000000000002'::uuid, 'ld-b@example.invalid',
  jsonb_build_object('first_name','Bram','last_name','Viewer','phone','+3200004702','country','Chile','language','en'));
update public.profiles set status = 'approved' where email in ('ld-a@example.invalid', 'ld-b@example.invalid');
select public.test_sign_approved();

insert into public.listings (user_id, type, commodity, incoterm, origin, reference_number, status)
select id, 'sell', 'Display Copper', 'FOB', 'Chile', 'SELL-LD-OPEN', 'available' from public.profiles where email = 'ld-a@example.invalid';
insert into public.listings (user_id, type, commodity, incoterm, origin, reference_number, status)
select id, 'sell', 'Display Copper', 'FOB', 'Chile', 'SELL-LD-CLOSED', 'closed' from public.profiles where email = 'ld-a@example.invalid';

create temp table t47_seen (who text, ref text); grant all on t47_seen to authenticated;
-- the poster and another member both ask Browse's feed
set role authenticated; set test.uid = '47474747-0047-0047-0047-000000000001';
insert into t47_seen select 'poster', reference_number from public.get_public_listings() where reference_number like 'SELL-LD-%';
reset role; reset test.uid;
set role authenticated; set test.uid = '47474747-0047-0047-0047-000000000002';
insert into t47_seen select 'other', reference_number from public.get_public_listings() where reference_number like 'SELL-LD-%';
reset role; reset test.uid;

select case when not exists (select 1 from t47_seen where ref = 'SELL-LD-CLOSED')
            then 'PASS' else 'FAIL' end
  as "T1 Item104 a closed listing is never returned by Browse's feed, to the member who posted it or to anyone else";
select case when (select count(*) from t47_seen where ref = 'SELL-LD-OPEN') = 2
            then 'PASS' else 'FAIL' end
  as "T2 Item104 an available listing is still returned";
select case when exists (select 1 from public.listings where reference_number = 'SELL-LD-CLOSED' and status = 'closed')
            then 'PASS' else 'FAIL' end
  as "T3 Item104 the closed listing's record is kept, not deleted or changed";
select case when (select count(*) from json_object_keys(to_json((select l from public.get_public_listings() l limit 1)))) = 21
            then 'PASS' else 'FAIL' end
  as "T4 Item104 the feed has the same 21 columns as before";

-- the document list
create temp table t47_doc (name text, ok boolean); grant all on t47_doc to authenticated;
do $$
declare v_listing uuid; v_name text;
begin
  select id into v_listing from public.listings where reference_number = 'SELL-LD-OPEN';
  foreach v_name in array array[
    'Certificate of Analysis (COA) / Assay Report', 'Certificate of Origin', 'Proof of Title / Ownership Documentation',
    'Warehouse Receipt, where applicable', 'Bill of Lading / Shipping Documentation, where applicable',
    'Packing List, where applicable', 'Export / Import Permits or Licences, where applicable',
    'Other Relevant Product / Material Documentation', 'Photographs', 'Videos',
    'Company Registration / Corporate Documents', 'KYC Documentation', 'CIS (Customer Information Sheet)',
    'Written Mandate / Authorisation'] loop
    begin
      insert into public.document_checklist (listing_id, doc_type, indicated) values (v_listing, v_name, true);
      insert into t47_doc values (v_name, true);
    exception when check_violation then insert into t47_doc values (v_name, false); end;
  end loop;
end $$;
select case when (select count(*) from t47_doc) = 14 and (select count(*) from t47_doc where ok) = 14
            then 'PASS' else 'FAIL ' || coalesce((select string_agg(name, '; ') from t47_doc where not ok), '') end
  as "T5 Item106 the table accepts all fourteen names of the Documentation Available list";

create temp table t47_old (name text, ok boolean); grant all on t47_old to authenticated;
do $$
declare v_listing uuid; v_name text;
begin
  select id into v_listing from public.listings where reference_number = 'SELL-LD-CLOSED';
  foreach v_name in array array[
    'Certificate of Analysis (COA)', 'Assay Report', 'Photos', 'Other relevant product/material documentation', 'Other'] loop
    begin
      insert into public.document_checklist (listing_id, doc_type, indicated) values (v_listing, v_name, true);
      insert into t47_old values (v_name, true);
    exception when check_violation then insert into t47_old values (v_name, false); end;
  end loop;
  begin
    insert into public.document_checklist (listing_id, doc_type, indicated) values (v_listing, 'Gold Plated Letter', true);
    insert into t47_old values ('bad', true);
  exception when check_violation then insert into t47_old values ('bad', false); end;
end $$;
select case when (select count(*) from t47_old where name <> 'bad' and ok) = 5 and (select not ok from t47_old where name = 'bad')
            then 'PASS' else 'FAIL' end
  as "T6 Item106 every older name is still accepted, and a name on neither list is refused";

-- ---- the revert ----
\i sql/revert/076_listing_display_revert.sql
create temp table t47_rev (ref text); grant all on t47_rev to authenticated;
set role authenticated; set test.uid = '47474747-0047-0047-0047-000000000002';
insert into t47_rev select reference_number from public.get_public_listings() where reference_number like 'SELL-LD-%';
reset role; reset test.uid;
select case when exists (select 1 from t47_rev where ref = 'SELL-LD-CLOSED') then 'PASS' else 'FAIL' end
  as "T7 AFTER THE REVERT a closed listing is returned by the feed again (the 064 function is back)";
select case when (select count(*) from public.document_checklist where doc_type = 'Photographs') = 1
             and pg_get_constraintdef((select oid from pg_constraint where conname = 'document_checklist_doc_type_check')) like '%Proof of Title%'
            then 'PASS' else 'FAIL' end
  as "T8 Item106 the revert keeps the widened check and the rows saved under the new names";

-- ---- re-apply ----
\i sql/076_listing_display.sql
create temp table t47_again (ref text); grant all on t47_again to authenticated;
set role authenticated; set test.uid = '47474747-0047-0047-0047-000000000002';
insert into t47_again select reference_number from public.get_public_listings() where reference_number like 'SELL-LD-%';
reset role; reset test.uid;
select case when not exists (select 1 from t47_again where ref = 'SELL-LD-CLOSED') and exists (select 1 from t47_again where ref = 'SELL-LD-OPEN')
            then 'PASS' else 'FAIL' end
  as "T9 Item104 re-applying 076 hides closed listings from the feed again";
