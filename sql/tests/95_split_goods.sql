-- 95_split_goods.sql
--
-- Proves sql/122 and its revert (owner's decision, 30 Dec 2026; docs/AGREED-2026-12-30-split-goods.md): three commodities that held
-- several products each become eight.
--   * the three old names are off the list, the eight new ones are on it once each, and the three renamed rows keep their id;
--   * every other commodity row, every listing, saved search, match and notification is exactly as it was;
--   * a listing that already carried an old name keeps it: nobody can know which grade it meant;
--   * an offer of one grade is never matched with a request for the other, and still is with a request for its own;
--   * a second run changes nothing, and the revert gives today's list back, row for row.
-- The files are run themselves (\i). The file ends with 122 applied and its fixtures removed.

\set QUIET on
\pset pager off

\echo
\echo '=========== SILVER, ANTIMONY AND IRON ORE SPLIT ==========='

create temp table t95_new(name text);
insert into t95_new values ('Antimony — Ingots'), ('Antimony — Concentrate'), ('Silver — Bullion'), ('Silver — Doré'), ('Iron Ore — Fines'), ('Iron Ore — Lump'), ('Iron Ore — Pellets'), ('Iron Ore — Concentrate');
create temp table t95_old(name text);
insert into t95_old values ('Antimony'), ('Silver'), ('Iron Ore');

\i sql/revert/122_split_goods_revert.sql

select case when (select count(*) from public.commodities where name in (select name from t95_old)) = 3
             and not exists (select 1 from public.commodities where name in (select name from t95_new))
            then 'PASS' else 'FAIL' end
  as "T1 Item208 the revert gives the three old names back and takes the eight new ones off";

-- Fixtures under the OLD list: a listing and a saved search that carry an old name, and one of another commodity.
select public.test_invite('split95a@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
('95950001-0001-0001-0001-000000000001'::uuid, 'split95a@example.invalid',
 jsonb_build_object('first_name','Sela','last_name','One','phone','+3200009501','country','Chile','language','en'));
select public.test_invite('split95b@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
('95950002-0002-0002-0002-000000000002'::uuid, 'split95b@example.invalid',
 jsonb_build_object('first_name','Bram','last_name','Two','phone','+3200009502','country','Chile','language','en'));
update public.profiles set status = 'approved' where email in ('split95a@example.invalid', 'split95b@example.invalid');
insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number)
select id, 'sell', c, 100, 'Kilograms', 'FOB', 'Peru', 'available', r
  from public.profiles, (values ('Silver', 'SELL-SP-OLD'), ('Zinc Ingots', 'SELL-SP-ZINC')) v(c, r) where email = 'split95a@example.invalid';
insert into public.saved_searches (user_id, commodity, listing_type) select id, 'Silver', 'sell' from public.profiles where email = 'split95b@example.invalid';

create temp table t95_list as select * from public.commodities;
create temp table t95_all as
  select 'l' k, id::text, md5(l::text) h from public.listings l union all select 's', id::text, md5(s::text) from public.saved_searches s
  union all select 'm', id::text, md5(m::text) from public.matches m union all select 'n', id::text, md5(n::text) from public.notifications n
  union all select 'p', id::text, md5(p::text) from public.profiles p union all select 'a', id::text, md5(a::text) from public.activity_log a
  union all select 'e', id::text, md5(e::text) from public.email_outbox e;

\i sql/122_split_goods.sql

select case when (select count(*) from public.commodities c join t95_new using (name)) = 8
             and not exists (select 1 from public.commodities where name in (select name from t95_old))
             and (select count(*) from public.commodities) = (select count(*) + 5 from t95_list)
            then 'PASS' else 'FAIL' end
  as "T2 Item208 after the split the eight new names are on the list once each and the three old ones are off it";

select case when (select count(*) from t95_list o join public.commodities c on c.id = o.id
                   where (o.name, c.name) in (('Antimony', 'Antimony — Ingots'), ('Silver', 'Silver — Bullion'), ('Iron Ore', 'Iron Ore — Fines'))
                     and c.sort_order is not distinct from o.sort_order) = 3
             and not exists (select 1 from t95_list o where o.name not in (select name from t95_old)
                              and not exists (select 1 from public.commodities c where c.id = o.id and c::text = o::text))
            then 'PASS' else 'FAIL' end
  as "T3 Item208 the renamed rows keep their id, and every other commodity row is exactly as it was";

select case when not exists (
              (select k, id, h from t95_all except select * from (
                select 'l' k, id::text, md5(l::text) from public.listings l union all select 's', id::text, md5(s::text) from public.saved_searches s
                union all select 'm', id::text, md5(m::text) from public.matches m union all select 'n', id::text, md5(n::text) from public.notifications n
                union all select 'p', id::text, md5(p::text) from public.profiles p union all select 'a', id::text, md5(a::text) from public.activity_log a
                union all select 'e', id::text, md5(e::text) from public.email_outbox e) x))
             and (select count(*) from t95_all) = (select count(*) from public.listings) + (select count(*) from public.saved_searches)
               + (select count(*) from public.matches) + (select count(*) from public.notifications) + (select count(*) from public.profiles)
               + (select count(*) from public.activity_log) + (select count(*) from public.email_outbox)
             and (select commodity from public.listings where reference_number = 'SELL-SP-OLD') = 'Silver'
            then 'PASS' else 'FAIL' end
  as "T4 Item208 no listing, saved search, match, notification, member, log line or email is changed, added or removed by the split";

-- One grade against the other: all eight offered, all eight requested.
insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number)
select p.id, 'sell', n.name, 100, 'Metric tons', 'FOB', 'Peru', 'available', 'SELL-SP-' || row_number() over (order by n.name)
  from public.profiles p, t95_new n where p.email = 'split95a@example.invalid';
insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, destination, status, reference_number)
select p.id, 'buy', n.name, 100, 'Metric tons', 'FOB', 'Peru', 'available', 'BUY-SP-' || row_number() over (order by n.name)
  from public.profiles p, t95_new n where p.email = 'split95b@example.invalid';
select case when count(*) = 8 and count(*) filter (where s.commodity = b.commodity) = 8 then 'PASS' else 'FAIL ' || count(*) end
  as "T5 Item208 each of the eight is matched only with a request for the same product: ingots never with concentrate, fines never with lump"
  from public.matches m join public.listings s on s.id in (m.listing_a_id, m.listing_b_id) and s.type = 'sell'
   join public.listings b on b.id in (m.listing_a_id, m.listing_b_id) and b.type = 'buy'
 where s.reference_number like 'SELL-SP-%' and b.reference_number like 'BUY-SP-%';

create temp table t95_after as select * from public.commodities;
\i sql/122_split_goods.sql
select case when not exists (select * from t95_after except select * from public.commodities)
             and (select count(*) from t95_after) = (select count(*) from public.commodities)
            then 'PASS' else 'FAIL' end
  as "T6 Item208 running the split a second time changes nothing";

\i sql/revert/122_split_goods_revert.sql
select case when not exists (select * from t95_list except select * from public.commodities)
             and (select count(*) from t95_list) = (select count(*) from public.commodities)
             and (select count(*) from public.listings where reference_number like '%-SP-%') = 18
            then 'PASS' else 'FAIL' end
  as "T7 Item208 the revert gives the earlier list back row for row and removes no listing";

\i sql/122_split_goods.sql
select case when (select count(*) from public.commodities c join t95_new using (name)) = 8 then 'PASS' else 'FAIL' end
  as "T8 the split applies again after its revert";

-- An older file that is run again puts "Silver" back (sql/077 does): the split takes it off without a second row.
insert into public.commodities (name) values ('Silver');
\i sql/122_split_goods.sql
select case when not exists (select 1 from public.commodities where name = 'Silver')
             and (select count(*) from public.commodities) = (select count(*) from t95_after)
            then 'PASS' else 'FAIL' end
  as "T9 an old name that comes back is taken off the list by running the split again";

delete from auth.users where email in ('split95a@example.invalid', 'split95b@example.invalid');
delete from public.profiles where email in ('split95a@example.invalid', 'split95b@example.invalid');
drop table t95_new, t95_old, t95_list, t95_all, t95_after;
