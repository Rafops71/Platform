-- Revert of 122: the three old names come back (the same rows, by id) and the five added rows go.
-- Listings and saved searches are not touched: one made with a new name keeps that name as plain text.

begin;

do $unsplit$
declare
  r record;
begin
  delete from public.commodities where name in ('Antimony — Concentrate', 'Silver — Doré', 'Iron Ore — Lump', 'Iron Ore — Pellets', 'Iron Ore — Concentrate');
  for r in select * from (values
      ('Antimony', 'Antimony — Ingots'),
      ('Silver', 'Silver — Bullion'),
      ('Iron Ore', 'Iron Ore — Fines')
    ) as v(c_old, c_first)
  loop
    if exists (select 1 from public.commodities where name = r.c_old) then
      delete from public.commodities where name = r.c_first;
    else
      update public.commodities set name = r.c_old where name = r.c_first;
    end if;
  end loop;
end
$unsplit$;

commit;
