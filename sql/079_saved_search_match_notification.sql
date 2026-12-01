-- 079: a member is notified when a new listing matches one of their saved searches (owner decision 47, 1 Dec 2026;
-- docs/AGREED-2026-11-30-listing-documents-lines.md items 26 and 47).
-- applied-probe: select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'notifications' and column_name = 'payload') and exists (select 1 from pg_proc where proname = 'trg_notify_saved_search_matches')
--
-- WHAT CHANGES (additive; nothing existing is changed, deleted or rewritten; the Operator's 'match_found' notices are untouched)
--   1. notifications.payload (jsonb, null for every existing row): the facts a match notice is drawn from - the saved search's
--      own criteria and the listing's reference number, commodity, quantity, unit and incoterm. Nothing in it is in any
--      language and nothing identifies the poster: the Notifications page composes the two lines in the reader's language
--      at render time, as a saved search's name already is (js/app.js searchLabel).
--   2. A unique index, one 'saved_search_match' notice per member per listing. The trigger inserts with ON CONFLICT DO NOTHING,
--      so a member who has two searches that match the same listing, or a trigger that fired twice, still gets one.
--   3. trg_notify_saved_search_matches(), AFTER INSERT on listings, for each row. Who is notified is exactly who could see the
--      listing in the anonymised view the saved-search counts read (get_public_listings, sql/077):
--        - the listing's status is not archived or closed (the view's own gate);
--        - the member is an approved participant (the view refuses everyone else; Operators have no saved searches to match);
--        - the member has signed the Terms (the view refuses a member who has not: has_accepted_current_terms, sql/057, written
--          here for a profile rather than for auth.uid());
--        - never the listing's own poster;
--        - the search matches the way the saved-search counts match it (js/app.js listingMatches): type equal, commodity
--          contained in the listing's commodity (case-insensitive), region equal (case-insensitive) to the listing's origin for a
--          Sell offer or destination for a Buy request, status equal.
--      Only a NEW listing notifies: an update never does, so an edit, a renewal or a status change cannot produce a second notice.
--      When one member has several matching searches, the oldest one (then the lowest id) is the one named.
--   The notice is written inside its own sub-transaction: if it fails for any reason a warning is logged and the member's listing
--   is still saved. The 'message' column (not null) carries the English reading of the two lines; the Notifications page draws from payload.
begin;

alter table public.notifications add column if not exists payload jsonb;

create unique index if not exists idx_notifications_one_match_per_listing
  on public.notifications (user_id, related_id)
  where type = 'saved_search_match';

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

drop trigger if exists trg_notify_saved_search_matches on public.listings;
create trigger trg_notify_saved_search_matches
  after insert on public.listings
  for each row execute function public.trg_notify_saved_search_matches();

-- A trigger body, reached only from the trigger: nobody is granted it (the same rule as every other trg_* function, sql/017).
revoke execute on function public.trg_notify_saved_search_matches() from public, anon, authenticated;

commit;
