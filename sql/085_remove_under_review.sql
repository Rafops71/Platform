-- 085: the listing status "Under Review" is removed (owner, 6 Dec 2026: "It's actually redundant because I know you are in negotiations or it's open for negotiations", option A).
-- applied-probe: select not exists (select 1 from pg_constraint where conname = 'listings_status_check' and conrelid = 'public.listings'::regclass and pg_get_constraintdef(oid) like '%under_review%')
--
-- WHAT CHANGES
--   1. listings.status accepts available, negotiation, closed, archived (not under_review). Same for saved_searches.listing_status.
--   2. protect_listing_columns(): a participant may set only available or closed (it was available, under_review or closed).
--   3. send_listing_reminders(): the 30-day reminder covers available and negotiation (it covered under_review too).
--   4. trg_notify_saved_search_matches(): the English reading of a saved search no longer has an "Under Review" branch.
--   Everything else in the three functions is exactly as it was.
--
-- NO DATA IS CHANGED. The owner's live check on 6 Dec 2026 found 0 listings and 0 saved searches using under_review. If a row still uses it
-- when this runs, the step below stops with a message and nothing is changed (the whole file is one transaction): the rows are moved by a
-- person's decision, not by this file.
--
-- REVERT: sql/revert/085_remove_under_review_revert.sql puts the constraints and the three functions back. Proven by sql/tests/57_remove_under_review.sql.
begin;

do $$
declare n_l int; n_s int;
begin
  select count(*) into n_l from public.listings where status = 'under_review';
  select count(*) into n_s from public.saved_searches where listing_status = 'under_review';
  if n_l > 0 or n_s > 0 then
    raise exception '085 stopped: % listing(s) and % saved search(es) still use under_review. Move them first.', n_l, n_s;
  end if;
end $$;

alter table public.listings drop constraint if exists listings_status_check;
alter table public.listings add constraint listings_status_check
  check (status in ('available','negotiation','closed','archived'));

alter table public.saved_searches drop constraint if exists saved_searches_listing_status_check;
alter table public.saved_searches add constraint saved_searches_listing_status_check
  check (listing_status in ('available','negotiation','closed','archived'));

CREATE OR REPLACE FUNCTION public.protect_listing_columns()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_operator() then
    new.user_id := old.user_id;
    new.reference_number := old.reference_number;
    if new.status is distinct from old.status
       and new.status not in ('available','closed') then
      raise exception 'Participants may only set status to available or closed';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.send_listing_reminders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_count integer := 0;
  v_listing record;
begin
  for v_listing in
    select * from public.listings
    where status in ('available','negotiation')
      and coalesce(last_reminder_at, created_at) < now() - interval '30 days'
  loop
    insert into public.notifications (user_id, type, message, related_id)
      values (v_listing.user_id, 'listing_reminder',
              'Your listing ' || v_listing.reference_number || ' is over 30 days old — please confirm it is still valid or remove it.',
              v_listing.id);
    update public.listings set last_reminder_at = now() where id = v_listing.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

CREATE OR REPLACE FUNCTION public.trg_notify_saved_search_matches()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
             case s.listing_status when 'available' then 'Available'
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
$function$;

commit;
