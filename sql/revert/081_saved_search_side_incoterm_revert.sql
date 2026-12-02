-- Revert of sql/081: puts the 079 notice function back (a saved search's incoterm is no longer looked at) and the narrower
-- "same search" index back. KEPT, because dropping them would lose what members saved: the saved_searches.incoterm column, its check and
-- the wider index. If two saved searches exist that differ only by incoterm, the narrower index cannot be rebuilt: the revert says
-- so in a notice and leaves the wider one in place (nothing is deleted to make room). Safe to run twice.
begin;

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
             s.region,
             case s.listing_status when 'available' then 'Available' when 'under_review' then 'Under Review'
                                   when 'negotiation' then 'Negotiation' when 'closed' then 'Closed'
                                   when 'archived' then 'Archived' end), ''), 'Every listing') || '"' || E'\n' ||
           concat_ws(' · ', new.reference_number, new.commodity,
                     concat_ws(' ', v_qty, new.unit), new.incoterm),
         new.id,
         jsonb_build_object(
           'search', jsonb_build_object('commodity', s.commodity, 'listing_type', s.listing_type,
                                        'region', s.region, 'listing_status', s.listing_status),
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
   order by p.id, s.created_at, s.id
  on conflict do nothing;
  exception when others then
    raise warning 'saved-search match notices for listing % were not written: %', new.reference_number, sqlerrm;
  end;

  return new;
end;
$$;

revoke execute on function public.trg_notify_saved_search_matches() from public, anon, authenticated;

do $$ begin
  create unique index if not exists idx_saved_searches_unique
    on public.saved_searches (user_id, coalesce(commodity, ''), coalesce(listing_type, ''), coalesce(region, ''), coalesce(listing_status, ''));
  drop index if exists public.idx_saved_searches_unique_v2;
exception when unique_violation then
  raise notice 'saved searches that differ only by incoterm exist: the narrower index was not rebuilt, the wider one stays';
end $$;

commit;
