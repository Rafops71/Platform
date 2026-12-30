-- 122: three commodities that held several products each become eight (owner's decision, 30 Dec 2026; docs/AGREED-2026-12-30-split-goods.md).
-- applied-probe: select (select count(*) from public.commodities where name in ('Antimony — Ingots', 'Antimony — Concentrate', 'Silver — Bullion', 'Silver — Doré', 'Iron Ore — Fines', 'Iron Ore — Lump', 'Iron Ore — Pellets', 'Iron Ore — Concentrate')) = 8 and not exists (select 1 from public.commodities where name in ('Antimony', 'Silver', 'Iron Ore'))
--
--   Antimony  ->  Antimony — Ingots  + Antimony — Concentrate
--   Silver    ->  Silver — Bullion   + Silver — Doré
--   Iron Ore  ->  Iron Ore — Fines   + Iron Ore — Lump + Iron Ore — Pellets + Iron Ore — Concentrate
--
-- The same way as sql/098: the old row takes the first new name (same id, same sort order), the others are added with the same sort order
-- (the pages sort by name). LISTINGS AND SAVED SEARCHES ARE NOT TOUCHED: they store the name, and nobody can know which product an old
-- "Silver" meant. On the live database, read before this was written: 0 listings and 0 saved searches carried any of the three.
-- IDEMPOTENT. Revert: sql/revert/122_split_goods_revert.sql. Proof: sql/tests/95_split_goods.sql.

begin;

do $split$
declare
  r record;
begin
  for r in select * from (values
      ('Antimony', 'Antimony — Ingots'),
      ('Silver', 'Silver — Bullion'),
      ('Iron Ore', 'Iron Ore — Fines')
    ) as v(c_old, c_first)
  loop
    if exists (select 1 from public.commodities where name = r.c_first) then
      -- Both there (an older file put the old name back): the old row has nothing left to carry.
      delete from public.commodities where name = r.c_old;
    else
      update public.commodities set name = r.c_first where name = r.c_old;
    end if;
  end loop;
  insert into public.commodities (name, sort_order)
    select v.c_new, c.sort_order from (values
      ('Antimony', 'Antimony — Ingots', 'Antimony — Concentrate'),
      ('Silver', 'Silver — Bullion', 'Silver — Doré'),
      ('Iron Ore', 'Iron Ore — Fines', 'Iron Ore — Lump'),
      ('Iron Ore', 'Iron Ore — Fines', 'Iron Ore — Pellets'),
      ('Iron Ore', 'Iron Ore — Fines', 'Iron Ore — Concentrate')
    ) as v(c_old, c_first, c_new) join public.commodities c on c.name = v.c_first
    on conflict (name) do nothing;
end
$split$;

commit;
