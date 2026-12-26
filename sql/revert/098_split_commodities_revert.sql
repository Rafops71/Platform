-- Revert of 098: the four old names come back (the same rows, by id) and the four added rows go.
-- Listings and saved searches are not touched: one made with a new name keeps that name as plain text.

begin;

do $unsplit$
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
    delete from public.commodities where name = r.c_second;
    if exists (select 1 from public.commodities where name = r.c_old) then
      delete from public.commodities where name = r.c_first;
    else
      update public.commodities set name = r.c_old where name = r.c_first;
    end if;
  end loop;
end
$unsplit$;

commit;
