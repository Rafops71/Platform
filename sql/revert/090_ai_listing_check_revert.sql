-- Revert of sql/090: the AI listing check is taken out. Every listing becomes visible as it was before (a listing still held
-- becomes published WITHOUT the check; a pending edit is dropped, the old approved text stays). No listing is deleted.
begin;
drop trigger if exists trg_hold_new_listing on public.listings;
drop trigger if exists trg_open_listing_check on public.listings;
drop trigger if exists trg_hold_listing_edit on public.listings;
drop trigger if exists trg_notify_new_listing_release on public.listings;
drop trigger if exists trg_queue_listing_emails_release on public.listings;
drop trigger if exists trg_notify_saved_search_matches_release on public.listings;

drop trigger if exists trg_notify_new_listing on public.listings;
create trigger trg_notify_new_listing after insert on public.listings
  for each row execute function public.trg_notify_new_listing();
drop trigger if exists trg_queue_listing_emails on public.listings;
create trigger trg_queue_listing_emails after insert on public.listings
  for each row execute function public.trg_queue_listing_emails();
drop trigger if exists trg_notify_saved_search_matches on public.listings;
create trigger trg_notify_saved_search_matches after insert on public.listings
  for each row execute function public.trg_notify_saved_search_matches();

create or replace function public.trg_generate_matches()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  perform public.generate_matches_for_listing(new.id);
  return new;
end;
$$;
drop trigger if exists on_listing_matchable on public.listings;
create trigger on_listing_matchable
  after insert or update of status, quantity, commodity, incoterm, origin, destination on public.listings
  for each row execute function public.trg_generate_matches();

drop function if exists public.get_public_listings();
create or replace function public.get_public_listings()
returns table(id uuid, reference_number text, type text, commodity text,
              quantity numeric, unit text, incoterm text, region text,
              specification text, price_conditions text, price_unit text,
              currency text, notes text, status text, has_documents boolean,
              created_at timestamp with time zone,
              updated_at timestamp with time zone,
              poster_role text, docs_seen text, principal_kind text,
              truth_confirmed_at timestamp with time zone,
              price_type text, price_reference text, price_direction text,
              price_adjust_kind text, price_adjust numeric)
language plpgsql
stable security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is not null
     and not exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid() and p.status = 'approved'
  ) then
    raise exception 'Your account is not active on this platform.'
      using errcode = '42501';
  end if;

  if auth.uid() is not null
     and not public.is_operator()
     and not public.has_accepted_current_terms() then
    raise exception 'Please sign the updated Terms & Conditions before continuing.'
      using errcode = '42501';
  end if;

  return query
    select
      l.id, l.reference_number, l.type, l.commodity,
      l.quantity, l.unit, l.incoterm,
      case when l.type = 'sell' then l.origin else l.destination end as region,
      l.specification, l.price_conditions, l.price_unit,
      l.currency, l.notes,
      l.status,
      exists (
        select 1 from public.document_checklist dc
        where dc.listing_id = l.id and dc.indicated = true
      ) as has_documents,
      l.created_at, l.updated_at,
      l.poster_role, l.docs_seen, l.principal_kind,
      l.truth_confirmed_at,
      l.price_type, l.price_reference, l.price_direction, l.price_adjust_kind, l.price_adjust
    from public.listings l
    where l.status not in ('archived', 'closed');
end;
$function$;
revoke execute on function public.get_public_listings() from public, anon;
grant  execute on function public.get_public_listings() to authenticated, service_role;

create or replace function public.get_listing_texts(p_listing_id uuid)
returns table (specification text, price_conditions text, notes text)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is null
     or not exists (
       select 1 from public.profiles p
        where p.user_id = auth.uid() and p.status = 'approved'
     ) then
    raise exception 'Your account is not active on this platform.'
      using errcode = '42501';
  end if;

  if not public.is_operator() and not public.has_accepted_current_terms() then
    raise exception 'Please sign the updated Terms & Conditions before continuing.'
      using errcode = '42501';
  end if;

  return query
    select l.specification, l.price_conditions, l.notes
      from public.listings l
     where l.id = p_listing_id
       and (l.status <> 'archived' or l.user_id = public.current_profile_id());
end;
$function$;
revoke execute on function public.get_listing_texts(uuid) from public, anon;
grant  execute on function public.get_listing_texts(uuid) to authenticated;

drop function if exists public.operator_decide_listing_check(uuid, boolean);
drop function if exists public.operator_listings_to_check();
drop function if exists public.my_listing_checks();
drop function if exists public.listing_check_record(uuid, text);
drop function if exists public.listing_check_input(uuid);
drop function if exists public.refuse_listing_check(uuid);
drop function if exists public.release_listing_check(uuid);
drop function if exists public.divert_listing_edit();
drop function if exists public.open_listing_check();
drop function if exists public.hold_new_listing();
drop table if exists public.listing_checks;
alter table public.listings drop column if exists held_since;
alter table public.listings drop column if exists held;
commit;
