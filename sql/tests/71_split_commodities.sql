-- 71_split_commodities.sql
--
-- Proves sql/098 and its revert (owner's decision, 26 Dec 2026; docs/AGREED-2026-12-26-split-commodities.md): four commodities that held two
-- products each become eight.
--   * the four old names are off the list, the eight new ones are on it once each, and the four renamed rows keep their id;
--   * every other commodity row, every listing, saved search, match and notification is exactly as it was;
--   * a listing that already carried an old name keeps it: nobody can know which grade it meant;
--   * an offer of one grade is never matched with a request for the other, and still is with a request for its own;
--   * a second run changes nothing, and the revert gives today's list back, row for row.
-- The files are run themselves (\i). The file ends with 098 applied and its fixtures removed.

\set QUIET on
\pset pager off

\echo
\echo '=========== FOUR COMMODITIES SPLIT IN TWO ==========='

create temp table t71_new(name text);
insert into t71_new values ('Aluminum Ingots — A7'), ('Aluminum Ingots — A8'), ('Gold — Bullion'), ('Gold — Doré'),
  ('Petroleum Coke — Fuel Grade'), ('Petroleum Coke — Calcined'), ('Ferrochrome — High Carbon'), ('Ferrochrome — Low Carbon');
create temp table t71_old(name text);
insert into t71_old values ('Aluminum Ingots — A7/A8'), ('Gold'), ('Petroleum Coke'), ('Ferrochrome');

\i sql/revert/098_split_commodities_revert.sql

select case when (select count(*) from public.commodities where name in (select name from t71_old)) = 4
             and not exists (select 1 from public.commodities where name in (select name from t71_new))
            then 'PASS' else 'FAIL' end
  as "T1 Item172 the revert gives the four old names back and takes the eight new ones off";

-- Fixtures under the OLD list: a listing and a saved search that carry an old name, and one of another commodity.
select public.test_invite('split-a@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
('71710001-0001-0001-0001-000000000001'::uuid, 'split-a@example.invalid',
 jsonb_build_object('first_name','Sela','last_name','One','phone','+3200007101','country','Chile','language','en'));
select public.test_invite('split-b@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
('71710002-0002-0002-0002-000000000002'::uuid, 'split-b@example.invalid',
 jsonb_build_object('first_name','Bram','last_name','Two','phone','+3200007102','country','Chile','language','en'));
update public.profiles set status = 'approved' where email in ('split-a@example.invalid', 'split-b@example.invalid');
insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number)
select id, 'sell', c, 100, 'Kilograms', 'FOB', 'Peru', 'available', r
  from public.profiles, (values ('Gold', 'SELL-SP-OLD'), ('Iron Ore', 'SELL-SP-IRON')) v(c, r) where email = 'split-a@example.invalid';
insert into public.saved_searches (user_id, commodity, listing_type) select id, 'Gold', 'sell' from public.profiles where email = 'split-b@example.invalid';

create temp table t71_list as select * from public.commodities;
create temp table t71_all as
  select 'l' k, id::text, md5(l::text) h from public.listings l union all select 's', id::text, md5(s::text) from public.saved_searches s
  union all select 'm', id::text, md5(m::text) from public.matches m union all select 'n', id::text, md5(n::text) from public.notifications n
  union all select 'p', id::text, md5(p::text) from public.profiles p union all select 'a', id::text, md5(a::text) from public.activity_log a
  union all select 'e', id::text, md5(e::text) from public.email_outbox e;

\i sql/098_split_commodities.sql

select case when (select count(*) from public.commodities c join t71_new using (name)) = 8
             and not exists (select 1 from public.commodities where name in (select name from t71_old))
             and (select count(*) from public.commodities) = (select count(*) + 4 from t71_list)
            then 'PASS' else 'FAIL' end
  as "T2 Item172 after the split the eight new names are on the list once each and the four old ones are off it";

select case when (select count(*) from t71_list o join public.commodities c on c.id = o.id
                   where (o.name, c.name) in (('Aluminum Ingots — A7/A8', 'Aluminum Ingots — A7'), ('Gold', 'Gold — Bullion'),
                         ('Petroleum Coke', 'Petroleum Coke — Fuel Grade'), ('Ferrochrome', 'Ferrochrome — High Carbon'))
                     and c.sort_order is not distinct from o.sort_order) = 4
             and not exists (select 1 from t71_list o where o.name not in (select name from t71_old)
                              and not exists (select 1 from public.commodities c where c.id = o.id and c::text = o::text))
            then 'PASS' else 'FAIL' end
  as "T3 Item172 the renamed rows keep their id, and every other commodity row is exactly as it was";

select case when not exists (
              (select k, id, h from t71_all except select * from (
                select 'l' k, id::text, md5(l::text) from public.listings l union all select 's', id::text, md5(s::text) from public.saved_searches s
                union all select 'm', id::text, md5(m::text) from public.matches m union all select 'n', id::text, md5(n::text) from public.notifications n
                union all select 'p', id::text, md5(p::text) from public.profiles p union all select 'a', id::text, md5(a::text) from public.activity_log a
                union all select 'e', id::text, md5(e::text) from public.email_outbox e) x))
             and (select count(*) from t71_all) = (select count(*) from public.listings) + (select count(*) from public.saved_searches)
               + (select count(*) from public.matches) + (select count(*) from public.notifications) + (select count(*) from public.profiles)
               + (select count(*) from public.activity_log) + (select count(*) from public.email_outbox)
             and (select commodity from public.listings where reference_number = 'SELL-SP-OLD') = 'Gold'
            then 'PASS' else 'FAIL' end
  as "T4 Item172 no listing, saved search, match, notification, member, log line or email is changed, added or removed by the split";

-- One grade against the other: A7 offered, A8 and A7 requested; and the same for the other three pairs.
insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number)
select p.id, 'sell', n.name, 100, 'Metric tons', 'FOB', 'Peru', 'available', 'SELL-SP-' || row_number() over (order by n.name)
  from public.profiles p, t71_new n where p.email = 'split-a@example.invalid';
insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, destination, status, reference_number)
select p.id, 'buy', n.name, 100, 'Metric tons', 'FOB', 'Peru', 'available', 'BUY-SP-' || row_number() over (order by n.name)
  from public.profiles p, t71_new n where p.email = 'split-b@example.invalid';
select case when count(*) = 8 and count(*) filter (where s.commodity = b.commodity) = 8 then 'PASS' else 'FAIL ' || count(*) end
  as "T5 Item172 each of the eight is matched only with a request for the same product: A7 never with A8, bullion never with dore"
  from public.matches m join public.listings s on s.id in (m.listing_a_id, m.listing_b_id) and s.type = 'sell'
   join public.listings b on b.id in (m.listing_a_id, m.listing_b_id) and b.type = 'buy'
 where s.reference_number like 'SELL-SP-%' and b.reference_number like 'BUY-SP-%';

create temp table t71_after as select * from public.commodities;
\i sql/098_split_commodities.sql
select case when not exists (select * from t71_after except select * from public.commodities)
             and (select count(*) from t71_after) = (select count(*) from public.commodities)
            then 'PASS' else 'FAIL' end
  as "T6 Item172 running the split a second time changes nothing";

\i sql/revert/098_split_commodities_revert.sql
select case when not exists (select * from t71_list except select * from public.commodities)
             and (select count(*) from t71_list) = (select count(*) from public.commodities)
             and (select count(*) from public.listings where reference_number like '%-SP-%') = 18
            then 'PASS' else 'FAIL' end
  as "T7 Item172 the revert gives the earlier list back row for row and removes no listing";

\i sql/098_split_commodities.sql
select case when (select count(*) from public.commodities c join t71_new using (name)) = 8 then 'PASS' else 'FAIL' end
  as "T8 the split applies again after its revert";

-- An older file that is run again puts "Gold" back (sql/077 does): the split takes it off without a second row.
insert into public.commodities (name) values ('Gold');
\i sql/098_split_commodities.sql
select case when not exists (select 1 from public.commodities where name = 'Gold')
             and (select count(*) from public.commodities) = (select count(*) from t71_after)
            then 'PASS' else 'FAIL' end
  as "T9 an old name that comes back is taken off the list by running the split again";

delete from auth.users where email in ('split-a@example.invalid', 'split-b@example.invalid');
delete from public.profiles where email in ('split-a@example.invalid', 'split-b@example.invalid');
drop table t71_new, t71_old, t71_list, t71_all, t71_after;
