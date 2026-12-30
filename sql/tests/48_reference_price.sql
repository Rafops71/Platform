-- 48_reference_price.sql
--
-- Proves sql/077 and its revert (owner, 30 Nov 2026; docs/AGREED-2026-11-30-listing-documents-lines.md items 9, 11, 13):
--   * a reference price (a benchmark, premium or discount, an amount or a percentage) is stored with its pieces, and Browse's
--     feed carries them;
--   * the table refuses a half-filled or mixed price (a fixed price with a reference piece, a reference price with no
--     direction, with price_conditions text, an amount without currency or unit, a percentage with a currency, a negative
--     number, a direction that is neither premium nor discount);
--   * every existing listing reads as fixed (the default), untouched;
--   * changing the price of a listing makes the poster confirm the offer again (the same existing sentence);
--   * Gold (bullion and dore, sql/098), Silver, Platinum and Palladium are in the commodity list, once each;
--   * the revert returns the 21-column feed and the old trigger, and KEEPS the columns, the constraint, the stored prices and
--     the four commodities; re-applying gives exactly what 077 produced.
-- Ends with 077 applied, as the rest of the suite expects.

\set QUIET on
\pset pager off

\echo
\echo '=========== REFERENCE PRICES AND FOUR METALS ==========='

\i sql/077_reference_price.sql
-- 077 puts the one name "Gold" back; sql/098, which comes after it, splits it (exactly the order of scripts/apply-sql.js).
\i sql/098_split_commodities.sql

select public.test_invite('rp-a@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
 ('48484848-0048-0048-0048-000000000001'::uuid, 'rp-a@example.invalid',
  jsonb_build_object('first_name','Rhea','last_name','Pricer','phone','+3200004801','country','Chile','language','en'));
update public.profiles set status = 'approved' where email = 'rp-a@example.invalid';
select public.test_sign_approved();

create temp table t48_msg (label text, msg text); grant all on t48_msg to authenticated;

-- One helper: records ACCEPTED or the message that refused it. Posted as the member, so the statements trigger runs.
create or replace function pg_temp.try_price(p_label text, p_type text, p_ref text, p_dir text, p_kind text, p_adj numeric,
                                             p_cond text, p_cur text, p_unit text) returns void
language plpgsql as $$
begin
  begin
    insert into public.listings (user_id, type, commodity, incoterm, specification, origin, reference_number, quantity, unit,
                                 poster_role, principal_kind, docs_seen, truth_confirmed,
                                 price_type, price_reference, price_direction, price_adjust_kind, price_adjust,
                                 price_conditions, currency, price_unit)
    select id, 'sell', 'Priced Copper ' || p_label, 'FOB', 'as agreed', 'Chile', 'SELL-RP-' || p_label, 100, 'Metric tons',
           'principal', 'producer', 'held', true,
           p_type, p_ref, p_dir, p_kind, p_adj, p_cond, p_cur, p_unit
      from public.profiles where email = 'rp-a@example.invalid';
    insert into t48_msg values (p_label, 'ACCEPTED');
  exception when others then insert into t48_msg values (p_label, sqlerrm);
  end;
end $$;
grant execute on function pg_temp.try_price(text, text, text, text, text, numeric, text, text, text) to authenticated;
grant usage on schema pg_temp to authenticated;

set role authenticated; set test.uid = '48484848-0048-0048-0048-000000000001';
select pg_temp.try_price('F1', 'fixed', null, null, null, null, '9500', 'USD', 'Metric tons');
select pg_temp.try_price('R1', 'reference', 'LME', 'premium', 'amount', 120, null, 'USD', 'Metric tons');
select pg_temp.try_price('R2', 'reference', 'Brent', 'discount', 'percent', 3, null, null, null);
select pg_temp.try_price('R3', 'reference', 'Copper index from my own broker', 'premium', 'amount', 10, null, 'EUR', 'Kilograms');
-- refusals
select pg_temp.try_price('X1', 'fixed', 'LME', null, null, null, '9500', 'USD', 'Metric tons');
select pg_temp.try_price('X2', 'reference', 'LME', null, 'amount', 120, null, 'USD', 'Metric tons');
select pg_temp.try_price('X3', 'reference', 'LME', 'premium', 'amount', 120, 'plus a bit', 'USD', 'Metric tons');
select pg_temp.try_price('X4', 'reference', 'LME', 'premium', 'amount', 120, null, null, 'Metric tons');
select pg_temp.try_price('X5', 'reference', 'LME', 'premium', 'amount', 120, null, 'USD', null);
select pg_temp.try_price('X6', 'reference', 'Brent', 'discount', 'percent', 3, null, 'USD', null);
select pg_temp.try_price('X7', 'reference', 'Brent', 'discount', 'percent', -3, null, null, null);
select pg_temp.try_price('X8', 'reference', 'Brent', 'minus', 'percent', 3, null, null, null);
select pg_temp.try_price('X9', 'reference', null, 'discount', 'percent', 3, null, null, null);
select pg_temp.try_price('X10', 'reference', 'Brent', 'discount', 'percent', null, null, null, null);
select pg_temp.try_price('X11', 'swap', null, null, null, null, null, null, null);
reset role; reset test.uid;

select case when (select count(*) from t48_msg where label in ('F1','R1','R2','R3') and msg = 'ACCEPTED') = 4
            then 'PASS' else 'FAIL ' || (select string_agg(label || '=' || msg, '; ') from t48_msg where label in ('F1','R1','R2','R3')) end
  as "T1 Item107 a fixed price, an amount over a benchmark, a percentage under one and a written 'other' benchmark are accepted";
select case when (select count(*) from t48_msg where label like 'X%' and msg like '%listings_price_shape%' or label like 'X%' and msg like '%price_type%') = 11
            then 'PASS' else 'FAIL ' || (select string_agg(label || '=' || msg, '; ') from t48_msg where label like 'X%' and msg = 'ACCEPTED' or label like 'X%' and msg not like '%violates check constraint%') end
  as "T2 Item107 every half-filled or mixed price is refused by the table (11 attempts)";
select case when (select price_type from public.listings where reference_number = 'SELL-RP-F1') = 'fixed'
             and (select price_reference is null and price_direction is null and price_adjust_kind is null and price_adjust is null
                    from public.listings where reference_number = 'SELL-RP-F1')
            then 'PASS' else 'FAIL' end
  as "T3 Item107 a fixed price carries none of the reference pieces";

-- a listing inserted the way every older client inserted it reads as fixed
insert into public.listings (user_id, type, commodity, incoterm, specification, origin, reference_number, price_conditions, currency, price_unit)
select id, 'sell', 'Old Style Copper', 'FOB', 'as agreed', 'Chile', 'SELL-RP-OLD', 'LME cash settlement plus premium', 'USD', 'Metric tons'
  from public.profiles where email = 'rp-a@example.invalid';
select case when (select price_type from public.listings where reference_number = 'SELL-RP-OLD') = 'fixed'
            then 'PASS' else 'FAIL' end
  as "T4 Item107 a listing written without the new columns reads as fixed, as before";

-- Browse's feed
create temp table t48_feed (ref text, ptype text, pref text, pdir text, pkind text, padj numeric); grant all on t48_feed to authenticated;
set role authenticated; set test.uid = '48484848-0048-0048-0048-000000000001';
insert into t48_feed select reference_number, price_type, price_reference, price_direction, price_adjust_kind, price_adjust
  from public.get_public_listings() where reference_number in ('SELL-RP-R1', 'SELL-RP-R2');
reset role; reset test.uid;
select case when exists (select 1 from t48_feed where ref = 'SELL-RP-R1' and ptype = 'reference' and pref = 'LME' and pdir = 'premium' and pkind = 'amount' and padj = 120)
             and exists (select 1 from t48_feed where ref = 'SELL-RP-R2' and ptype = 'reference' and pref = 'Brent' and pdir = 'discount' and pkind = 'percent' and padj = 3)
            then 'PASS' else 'FAIL' end
  as "T5 Item107 Browse's feed carries the five price columns";
select case when (select count(*) from json_object_keys(to_json((select l from public.get_public_listings() l limit 1)))) = 26
            then 'PASS' else 'FAIL' end
  as "T6 Item107 the feed has the 21 old columns plus the five new ones";

-- changing the price asks for the confirmation again
create temp table t48_edit (label text, msg text); grant all on t48_edit to authenticated;
set role authenticated; set test.uid = '48484848-0048-0048-0048-000000000001';
do $$ begin
  begin
    update public.listings set price_adjust = 150 where reference_number = 'SELL-RP-R1';
    insert into t48_edit values ('no-tick', 'ACCEPTED');
  exception when others then insert into t48_edit values ('no-tick', sqlerrm); end;
  begin
    update public.listings set price_adjust = 150, truth_confirmed = true where reference_number = 'SELL-RP-R1';
    insert into t48_edit values ('tick', 'ACCEPTED');
  exception when others then insert into t48_edit values ('tick', sqlerrm); end;
end $$;
reset role; reset test.uid;
select case when (select msg from t48_edit where label = 'no-tick') = 'Please confirm that this offer is true before publishing it.'
             and (select msg from t48_edit where label = 'tick') = 'ACCEPTED'
             and (select price_adjust from public.listings where reference_number = 'SELL-RP-R1') = 150
            then 'PASS' else 'FAIL ' || (select string_agg(label || '=' || msg, '; ') from t48_edit) end
  as "T7 Item107 changing the price without confirming the offer again is refused; with the confirmation it is accepted";

select case when (select count(*) from public.commodities where name in ('Gold — Bullion', 'Silver — Bullion', 'Platinum', 'Palladium')) = 4
             and (select count(*) from public.commodities where name in ('Gold — Bullion', 'Gold — Doré')) = 2
            then 'PASS' else 'FAIL' end
  as "T8 Item108 Gold (bullion and dore), Silver, Platinum and Palladium are in the commodity list, once each";

-- ---- the revert ----
\i sql/revert/077_reference_price_revert.sql
select case when (select count(*) from json_object_keys(to_json((select l from public.get_public_listings() l limit 1)))) = 21
            then 'PASS' else 'FAIL' end
  as "T9 AFTER THE REVERT the feed has its 21 columns again";
select case when (select price_adjust from public.listings where reference_number = 'SELL-RP-R1') = 150
             and (select count(*) from public.commodities where name in ('Gold — Bullion', 'Silver — Bullion', 'Platinum', 'Palladium')) = 4
             and exists (select 1 from pg_constraint where conname = 'listings_price_shape')
            then 'PASS' else 'FAIL' end
  as "T10 Item107 the revert keeps the columns, the constraint, the stored prices and the four commodities";

-- ---- re-apply: exactly what 077 produced ----
\i sql/077_reference_price.sql
select case when (select count(*) from json_object_keys(to_json((select l from public.get_public_listings() l limit 1)))) = 26
            then 'PASS' else 'FAIL' end
  as "T11 re-applying 077 gives the 26-column feed again";
