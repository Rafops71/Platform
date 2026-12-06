-- 55_fk_indexes_deals.sql
--
-- Proves sql/083 and its revert (seven foreign-key indexes, 6 Dec 2026):
--   * each of the seven columns is now the FIRST column of a plain (not partial) index, so a delete that looks for the rows naming it can use one;
--   * the revert drops exactly those seven, and applying 083 again puts them back;
--   * what a delete does is unchanged: deleting a listing keeps the deal file with its listing unset (sql/035 "set null").
-- Ends with 083 applied, as the rest of the suite expects.

\set QUIET on
\pset pager off

\echo
\echo '=========== THE SEVEN FOREIGN-KEY INDEXES EXIST, REVERT, AND CHANGE NOTHING A DELETE DOES ==========='

\i sql/083_fk_indexes_deals.sql

create temp table t55_wanted (tbl regclass, col text);
insert into t55_wanted values
  ('public.deals', 'listing_id'), ('public.deals', 'owner_id'), ('public.deals', 'counterparty_id'),
  ('public.messages', 'in_reply_to'), ('public.deal_history', 'changed_by'),
  ('public.candidate_recommendations', 'referrer_id'), ('public.terms_change_emails', 'profile_id');

-- T1: every wanted column leads a plain index (no WHERE clause)
select case when (select count(*) from t55_wanted w
                   where exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
                                  where i.indrelid = w.tbl and a.attname = w.col and i.indpred is null)) = 7
            then 'PASS' else 'FAIL' end
  as "T1 each of the seven foreign-key columns now leads a plain index";

-- T2: the revert drops the seven, 083 applied again restores them
\i sql/revert/083_fk_indexes_deals_revert.sql
create temp table t55_after_revert as select count(*)::int as n from pg_indexes where schemaname = 'public' and indexname in
  ('idx_deals_listing','idx_deals_owner','idx_deals_counterparty','idx_messages_in_reply_to','idx_deal_history_changed_by','idx_candidate_recommendations_referrer','idx_terms_change_emails_profile');
\i sql/083_fk_indexes_deals.sql
select case when (select n from t55_after_revert) = 0
             and (select count(*) from pg_indexes where schemaname = 'public' and indexname in
                  ('idx_deals_listing','idx_deals_owner','idx_deals_counterparty','idx_messages_in_reply_to','idx_deal_history_changed_by','idx_candidate_recommendations_referrer','idx_terms_change_emails_profile')) = 7
            then 'PASS' else 'FAIL' end
  as "T2 the revert drops the seven indexes and applying 083 again puts them back";

-- T3: deleting a listing still keeps its deal file, with the listing unset
select public.test_invite('fk-owner@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('55550000-0055-4055-8055-00000000000a'::uuid, 'fk-owner@example.invalid', jsonb_build_object('first_name','Fay','last_name','Owner'));
insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number)
select id, 'sell', 'Brass', 10, 'Metric tons', 'FOB', 'Chile', 'available', 'FK-55-1' from public.profiles where email = 'fk-owner@example.invalid';
insert into public.deals (listing_id, listing_ref, owner_id)
select l.id, l.reference_number, l.user_id from public.listings l where l.reference_number = 'FK-55-1';
delete from public.listings where reference_number = 'FK-55-1';
select case when (select count(*) from public.deals where listing_ref = 'FK-55-1' and listing_id is null) = 1
            then 'PASS' else 'FAIL' end
  as "T3 deleting a listing still keeps its deal file with the listing unset";
