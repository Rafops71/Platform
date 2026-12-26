-- 098: four commodities that held two products each become eight (owner's decision, 26 Dec 2026; docs/AGREED-2026-12-26-split-commodities.md).
-- applied-probe: select (select count(*) from public.commodities where name in ('Aluminum Ingots — A7', 'Aluminum Ingots — A8', 'Gold — Bullion', 'Gold — Doré', 'Petroleum Coke — Fuel Grade', 'Petroleum Coke — Calcined', 'Ferrochrome — High Carbon', 'Ferrochrome — Low Carbon')) = 8
--
--   Aluminum Ingots — A7/A8  ->  Aluminum Ingots — A7           + Aluminum Ingots — A8
--   Gold                     ->  Gold — Bullion                 + Gold — Doré
--   Petroleum Coke           ->  Petroleum Coke — Fuel Grade    + Petroleum Coke — Calcined
--   Ferrochrome              ->  Ferrochrome — High Carbon      + Ferrochrome — Low Carbon
--
-- WHAT IT CHANGES, nothing else: rows of public.commodities. The old row is renamed to the first new name (same id, same sort order) and
-- the second name is added with the same sort order (the pages sort by name).
-- LISTINGS AND SAVED SEARCHES ARE NOT TOUCHED. They store the commodity by name, and nobody can know which of the two products an old
-- "Gold" meant, so nothing is guessed: such a listing keeps the name its member chose. On the live database, read before this was
-- written: 0 listings and 0 saved searches carried any of the four old names.
-- IDEMPOTENT: a second run finds nothing to do. If a new name is already there, it is left as it is.
-- Revert: sql/revert/098_split_commodities_revert.sql. Proof: sql/tests/71_split_commodities.sql.

begin;

do $split$
declare
  r record;
begin
  for r in select * from (values
      ('Aluminum Ingots — A7/A8', 'Aluminum Ingots — A7',        'Aluminum Ingots — A8'),
      ('Gold',                    'Gold — Bullion',              'Gold — Doré'),
      ('Petroleum Coke',          'Petroleum Coke — Fuel Grade', 'Petroleum Coke — Calcined'),
      ('Ferrochrome',             'Ferrochrome — High Carbon',   'Ferrochrome — Low Carbon')
    ) as v(c_old, c_first, c_second)
  loop
    if exists (select 1 from public.commodities where name = r.c_first) then
      -- Both there (an older file put the old name back): the old row has nothing left to carry.
      delete from public.commodities where name = r.c_old;
    else
      update public.commodities set name = r.c_first where name = r.c_old;
    end if;
    insert into public.commodities (name, sort_order)
      select r.c_second, c.sort_order from public.commodities c where c.name = r.c_first
      on conflict (name) do nothing;
  end loop;
end
$split$;

commit;
