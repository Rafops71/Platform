-- 64_documents_in_window.sql
--
-- Proves sql/092 and its revert (owner, 30 Nov 2026 item 39; 11 Dec 2026, docs/AGREED-2026-12-11-documents-in-window.md):
--   * T1 a Sell offer's row in Browse's feed carries the NAMES of the documents the seller ticked, in the email's order, to another member;
--   * T2 a Sell offer with nothing ticked carries none;
--   * T3 a name that is not ticked never appears, and a Buy request carries none even if a row for it were ticked;
--   * T4 another member still cannot read the checklist table itself, nor get a document name from a held listing;
--   * T5 the revert gives the 090 feed (26 columns, no names); applying 092 again gives 27 and the names back.
-- Ends with 092 applied.

\set QUIET on
\pset pager off

\echo
\echo '=========== DOCUMENT NAMES IN BROWSE ==========='

select public.test_invite('dw-poster@example.invalid');
select public.test_invite('dw-reader@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
 ('c6c6c6c6-0064-0064-0064-000000000001'::uuid, 'dw-poster@example.invalid', jsonb_build_object('first_name','Pia','last_name','Poster','phone','+3200000640','country','Chile','language','en')),
 ('c6c6c6c6-0064-0064-0064-000000000002'::uuid, 'dw-reader@example.invalid', jsonb_build_object('first_name','Rob','last_name','Reader','phone','+3200000641','country','Chile','language','en'));
update public.profiles set status = 'approved' where email in ('dw-poster@example.invalid','dw-reader@example.invalid');
select public.test_sign_approved();

-- earlier suites leave an older feed in place; start from 090's, then apply 092
\i sql/090_ai_listing_check.sql
\i sql/092_documents_in_window.sql

insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, destination, reference_number, status, held)
select p.id, r.t, 'Copper', 10, 'Metric tons', 'FOB', case when r.t = 'sell' then 'Chile' end, case when r.t = 'buy' then 'Chile' end, r.ref, 'available', false
  from public.profiles p, (values ('sell','SELL-DW-1'),('sell','SELL-DW-2'),('buy','BUY-DW-1'),('sell','SELL-DW-HELD')) r(t, ref)
 where p.email = 'dw-poster@example.invalid';
update public.listings set held = true where reference_number = 'SELL-DW-HELD';
insert into public.document_checklist (listing_id, doc_type, indicated)
select l.id, d.doc, d.ind from public.listings l,
  (values ('Photographs', true), ('Certificate of Origin', true), ('Assay Report', false)) d(doc, ind)
 where l.reference_number in ('SELL-DW-1', 'BUY-DW-1', 'SELL-DW-HELD');

create temp table t64 (name text, docs text[], n int);
grant all on t64 to authenticated;
set role authenticated; set test.uid = 'c6c6c6c6-0064-0064-0064-000000000002';
insert into t64 select reference_number, documents, 0 from public.get_public_listings() where reference_number like '%-DW-%';
insert into t64 select 'direct_rows', null, count(*) from public.document_checklist;
reset role; reset test.uid;

select case when (select docs from t64 where name = 'SELL-DW-1') = array['Certificate of Origin','Photographs']
            then 'PASS' else 'FAIL' end
  as "T1 Item147 a Sell offer carries the names of the documents the seller ticked, in the email's order, to another member";
select case when (select docs from t64 where name = 'SELL-DW-2') is null and exists (select 1 from t64 where name = 'SELL-DW-2')
            then 'PASS' else 'FAIL' end
  as "T2 Item147 a Sell offer with nothing ticked carries no names";
select case when not exists (select 1 from t64 where name = 'SELL-DW-1' and 'Assay Report' = any(docs))
              and (select docs from t64 where name = 'BUY-DW-1') is null and exists (select 1 from t64 where name = 'BUY-DW-1')
            then 'PASS' else 'FAIL' end
  as "T3 Item146 a document that is not ticked is never named, and a Buy request never carries a documents line";
select case when (select n from t64 where name = 'direct_rows') = 0 and not exists (select 1 from t64 where name = 'SELL-DW-HELD')
            then 'PASS' else 'FAIL' end
  as "T4 Item146 another member still cannot read the checklist itself, and a held listing shows no names";

\i sql/revert/092_documents_in_window_revert.sql
select case when (select count(*) from json_object_keys(to_json((select l from public.get_public_listings() l limit 1)))) = 26
              and not exists (select 1 from pg_attribute where attrelid = 'public.listings'::regclass and attname = 'documents')
            then 'PASS' else 'FAIL' end
  as "T5a the revert gives the 090 feed: 26 columns, no names";
\i sql/092_documents_in_window.sql
create temp table t64b (docs text[]);
grant all on t64b to authenticated;
set role authenticated; set test.uid = 'c6c6c6c6-0064-0064-0064-000000000002';
insert into t64b select documents from public.get_public_listings() where reference_number = 'SELL-DW-1';
reset role; reset test.uid;
select case when (select count(*) from json_object_keys(to_json((select l from public.get_public_listings() l limit 1)))) = 27
              and (select docs from t64b) = array['Certificate of Origin','Photographs']
            then 'PASS' else 'FAIL' end
  as "T5b applying 092 again gives 27 columns and the names back";
