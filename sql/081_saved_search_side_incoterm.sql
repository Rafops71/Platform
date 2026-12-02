-- 081: a saved search keeps the side (Sell offer / Buy request) and the incoterm it was saved with (owner decisions 50-52, 2 Dec 2026).
-- applied-probe: select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'saved_searches' and column_name = 'incoterm')
--
-- WHAT CHANGES (additive for members: every saved search that exists keeps meaning exactly what it meant)
--   1. saved_searches.incoterm (text, null = any incoterm, same list as listings.incoterm). Every existing row gets null.
--      The side needs no column: saved_searches.listing_type has existed since 012 (null = both sides); the page only starts writing it.
--   2. The "same search saved twice" index also covers the incoterm. Without that, two searches that differ only by incoterm would be
--      refused as duplicates. The new index is wider than the old one, so every row that satisfied the old one satisfies it; the old
--      index is dropped after the new one exists. No row is changed or deleted.
--   3. trg_notify_saved_search_matches() (079) also requires the incoterm to match when the search has one, and carries the incoterm in
--      the notice's payload.search and in the English reading. A search without an incoterm notifies exactly as before.
begin;

alter table public.saved_searches add column if not exists incoterm text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'saved_searches_incoterm_known' and conrelid = 'public.saved_searches'::regclass) then
    alter table public.saved_searches add constraint saved_searches_incoterm_known
      check (incoterm is null or incoterm in ('EXW','FCA','FAS','FOB','CFR','CIF','CPT','CIP','DAP','DPU','DDP'));
  end if;
end $$;

create unique index if not exists idx_saved_searches_unique_v2
  on public.saved_searches (
    user_id,
    coalesce(commodity, ''),
    coalesce(listing_type, ''),
    coalesce(region, ''),
    coalesce(listing_status, ''),
    coalesce(incoterm, '')
  );
drop index if exists public.idx_saved_searches_unique;

create or replace function public.trg_notify_saved_search_matches()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_region text := case when new.type = 'sell' then new.origin else new.destination end;
  v_qty    text := case when new.quantity is null then null else trim_scale(new.quantity)::text end;
begin
  -- The view's gate: closed and archived listings are never shown.
  if new.status in ('archived', 'closed') then
    return new;
  end if;

  -- A failure here must never stop a member from publishing: the notice is lost, the listing is not.
  begin
  insert into public.notifications (user_id, type, message, related_id, payload)
  select distinct on (p.id)
         p.id,
         'saved_search_match',
         'New listing matches your saved search "' ||
           coalesce(nullif(concat_ws(' · ',
             s.commodity,
             case s.listing_type when 'sell' then 'Sell Offer' when 'buy' then 'Buy Request' end,
             s.region, s.incoterm,
             case s.listing_status when 'available' then 'Available' when 'under_review' then 'Under Review'
                                   when 'negotiation' then 'Negotiation' when 'closed' then 'Closed'
                                   when 'archived' then 'Archived' end), ''), 'Every listing') || '"' || E'\n' ||
           concat_ws(' · ', new.reference_number, new.commodity,
                     concat_ws(' ', v_qty, new.unit), new.incoterm),
         new.id,
         jsonb_build_object(
           'search', jsonb_build_object('commodity', s.commodity, 'listing_type', s.listing_type,
                                        'region', s.region, 'listing_status', s.listing_status,
                                        'incoterm', s.incoterm),
           'listing', jsonb_build_object('reference_number', new.reference_number, 'commodity', new.commodity,
                                         'quantity', new.quantity, 'unit', new.unit, 'incoterm', new.incoterm))
    from public.saved_searches s
    join public.profiles p on p.id = s.user_id
   where p.status = 'approved'
     and p.role = 'participant'
     and p.id <> new.user_id
     and (not exists (select 1 from public.terms_versions)
          or exists (select 1 from public.terms_acceptances a
                      where a.profile_id = p.id and a.signed_name is not null))
     and (s.listing_type is null or s.listing_type = new.type)
     and (s.commodity is null or position(lower(s.commodity) in lower(new.commodity)) > 0)
     and (s.region is null or lower(s.region) = lower(coalesce(v_region, '')))
     and (s.listing_status is null or s.listing_status = new.status)
     and (s.incoterm is null or s.incoterm = new.incoterm)
   order by p.id, s.created_at, s.id
  on conflict do nothing;
  exception when others then
    raise warning 'saved-search match notices for listing % were not written: %', new.reference_number, sqlerrm;
  end;

  return new;
end;
$$;

revoke execute on function public.trg_notify_saved_search_matches() from public, anon, authenticated;

commit;
