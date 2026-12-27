-- 53_saved_search_side_incoterm.sql
--
-- Proves sql/081 and its revert (owner decisions 50-52, 2 Dec 2026):
--   * a saved search can hold a side and an incoterm; an unknown incoterm is refused; existing searches read as "any";
--   * two searches that differ only by incoterm (or only by side) are both kept, and the same one twice is still refused;
--   * a new listing notifies a member whose search names its incoterm, and nobody whose search names another;
--   * the notice names the incoterm in the saved search's line and in payload.search;
--   * the revert puts the 079 function back (incoterm no longer looked at), keeps the column, check and wider index, and rebuilds the
--     narrower index only when no two searches differ by incoterm alone; 081 applied again restores everything.
-- Ends with 081 applied, as the rest of the suite expects.

\set QUIET on
\pset pager off

\echo
\echo '=========== A SAVED SEARCH KEEPS ITS SIDE AND ITS INCOTERM ==========='

\i sql/081_saved_search_side_incoterm.sql

select public.test_invite('si-poster@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('53530000-0053-4053-8053-00000000000a'::uuid, 'si-poster@example.invalid', jsonb_build_object('first_name','Pat','last_name','Poster'));
select public.test_invite('si-cif@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('53530000-0053-4053-8053-00000000000b'::uuid, 'si-cif@example.invalid', jsonb_build_object('first_name','Cis','last_name','Cif'));
select public.test_invite('si-fob@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('53530000-0053-4053-8053-00000000000c'::uuid, 'si-fob@example.invalid', jsonb_build_object('first_name','Fob','last_name','Fob'));
select public.test_invite('si-any@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('53530000-0053-4053-8053-00000000000d'::uuid, 'si-any@example.invalid', jsonb_build_object('first_name','Ann','last_name','Any'));
update public.profiles set status = 'approved' where email like 'si-%@example.invalid';
select public.test_sign_approved();

create temp table t53_p as select id, email from public.profiles where email like 'si-%@example.invalid'; grant all on t53_p to authenticated;
create temp view t53_n as select n.* from public.notifications n where n.type = 'saved_search_match' and n.user_id in (select id from t53_p);

-- T1: the column exists, an existing-style search (no incoterm) is "any", and an unknown incoterm is refused
insert into public.saved_searches (user_id, commodity, listing_type)
select id, 'Brass', 'sell' from t53_p where email = 'si-any@example.invalid';
create temp table t53_r (msg text); grant all on t53_r to authenticated;
do $$ begin
  begin
    insert into public.saved_searches (user_id, commodity, incoterm) select id, 'Brass', 'XYZ' from t53_p where email = 'si-any@example.invalid';
    insert into t53_r values ('ACCEPTED');
  exception when check_violation then insert into t53_r values ('REFUSED'); end;
end $$;
select case when (select incoterm is null from public.saved_searches where commodity = 'Brass' and user_id = (select id from t53_p where email = 'si-any@example.invalid'))
             and (select msg from t53_r) = 'REFUSED'
            then 'PASS' else 'FAIL' end
  as "T1 Item131 a saved search without an incoterm means any incoterm, and an incoterm that is not on the list is refused";

-- T2: searches that differ only by incoterm, or only by side, are all kept; the same one twice is refused
insert into public.saved_searches (user_id, commodity, listing_type, incoterm)
select id, 'Tin', v.t, v.i from t53_p, (values ('sell', 'CIF'), ('sell', 'FOB'), ('buy', 'CIF'), ('sell', null::text)) as v(t, i) where email = 'si-cif@example.invalid';
create temp table t53_d (msg text); grant all on t53_d to authenticated;
do $$ begin
  begin
    insert into public.saved_searches (user_id, commodity, listing_type, incoterm) select id, 'Tin', 'sell', 'CIF' from t53_p where email = 'si-cif@example.invalid';
    insert into t53_d values ('ACCEPTED');
  exception when unique_violation then insert into t53_d values ('REFUSED'); end;
end $$;
select case when (select count(*) from public.saved_searches where commodity = 'Tin') = 4 and (select msg from t53_d) = 'REFUSED'
            then 'PASS' else 'FAIL' end
  as "T2 Item131 searches that differ only by incoterm or only by side are all kept, and the same search saved twice is still refused";

-- T3-T5: notices follow the incoterm
delete from public.saved_searches where commodity = 'Tin';
insert into public.saved_searches (user_id, commodity, listing_type, incoterm)
select id, 'Lead', 'sell', 'CIF' from t53_p where email = 'si-cif@example.invalid';
insert into public.saved_searches (user_id, commodity, listing_type, incoterm)
select id, 'Lead', 'sell', 'FOB' from t53_p where email = 'si-fob@example.invalid';
insert into public.saved_searches (user_id, commodity, listing_type)
select id, 'Lead', 'sell' from t53_p where email = 'si-any@example.invalid';

create or replace function pg_temp.si_listing(p_ref text, p_incoterm text, p_type text default 'sell') returns void
language plpgsql as $$
begin
  insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, destination, status, reference_number, truth_confirmed_at)
  select id, p_type, 'Lead Ingots', 50, 'Metric tons', p_incoterm, 'Chile', 'Chile', 'available', p_ref, now() from t53_p where email = 'si-poster@example.invalid';
end $$;
create or replace function pg_temp.si_notices_for(p_ref text, p_email text) returns bigint language sql as $$
  select count(*) from t53_n n where n.payload->'listing'->>'reference_number' = p_ref
     and n.user_id = (select id from t53_p where email = p_email) $$;

select pg_temp.si_listing('SELL-SI-1', 'CIF');
select case when pg_temp.si_notices_for('SELL-SI-1', 'si-cif@example.invalid') = 1
             and pg_temp.si_notices_for('SELL-SI-1', 'si-fob@example.invalid') = 0
             and pg_temp.si_notices_for('SELL-SI-1', 'si-any@example.invalid') = 1
            then 'PASS' else 'FAIL' end
  as "T3 Item131 a listing tells the member whose search names its incoterm and the member whose search names none, and not the member whose search names another";
select case when exists (select 1 from t53_n n where n.payload->'search'->>'incoterm' = 'CIF'
                           and n.message like 'New listing matches your saved search "Lead · Sell Offer · CIF"' || E'\n' || 'SELL-SI-1%')
             and exists (select 1 from t53_n n where n.payload->'search'->>'incoterm' is null and n.payload->'search' ? 'incoterm')
            then 'PASS' else 'FAIL ' || coalesce((select string_agg(message, ' | ') from t53_n), '') end
  as "T4 Item131 the notice names the search's incoterm in its line and in payload.search (null when the search names none)";
select pg_temp.si_listing('BUY-SI-1', 'CIF', 'buy');
select case when pg_temp.si_notices_for('BUY-SI-1', 'si-cif@example.invalid') = 0 and pg_temp.si_notices_for('BUY-SI-1', 'si-any@example.invalid') = 0
            then 'PASS' else 'FAIL' end
  as "T5 Item131 a Buy request tells nobody whose search names the Sell side";

-- ---- the revert ----
\i sql/revert/081_saved_search_side_incoterm_revert.sql
select pg_temp.si_listing('SELL-SI-2', 'CFR');
select case when pg_temp.si_notices_for('SELL-SI-2', 'si-fob@example.invalid') = 1 and pg_temp.si_notices_for('SELL-SI-2', 'si-cif@example.invalid') = 1
             and exists (select 1 from information_schema.columns where table_name = 'saved_searches' and column_name = 'incoterm')
             and exists (select 1 from pg_indexes where indexname = 'idx_saved_searches_unique')
             and not exists (select 1 from pg_indexes where indexname = 'idx_saved_searches_unique_v2')
            then 'PASS' else 'FAIL' end
  as "T6 Item131 AFTER THE REVERT the incoterm is no longer looked at, the column is kept and the narrower index is back (no two searches differ by incoterm alone here)";

\i sql/081_saved_search_side_incoterm.sql
-- two searches that differ only by incoterm: the revert cannot rebuild the narrow index, and says so instead of deleting anything
insert into public.saved_searches (user_id, commodity, listing_type, incoterm)
select id, 'Lead', 'sell', 'CFR' from t53_p where email = 'si-any@example.invalid';
\i sql/revert/081_saved_search_side_incoterm_revert.sql
select case when exists (select 1 from pg_indexes where indexname = 'idx_saved_searches_unique_v2')
             and (select count(*) from public.saved_searches where commodity = 'Lead' and user_id = (select id from t53_p where email = 'si-any@example.invalid')) = 2
            then 'PASS' else 'FAIL' end
  as "T7 Item131 THE REVERT with searches that differ by incoterm alone keeps the wider index and deletes nothing";
\i sql/081_saved_search_side_incoterm.sql
select pg_temp.si_listing('SELL-SI-3', 'CIF');
select case when pg_temp.si_notices_for('SELL-SI-3', 'si-fob@example.invalid') = 0 and pg_temp.si_notices_for('SELL-SI-3', 'si-cif@example.invalid') = 1
            then 'PASS' else 'FAIL' end
  as "T8 Item131 APPLIED AGAIN the incoterm is looked at once more";
\i sql/099_alerts.sql
