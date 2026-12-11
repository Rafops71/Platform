-- 092: Browse's window shows the names of the documents the seller ticked (owner, 30 Nov 2026 item 39; 11 Dec 2026, docs/AGREED-2026-12-11-documents-in-window.md).
-- applied-probe: select exists (select 1 from pg_proc where proname = 'get_public_listings' and prosrc like '%array_agg%')
--
-- A member cannot read another member's checklist rows (document_checklist_select: the owner or an Operator), so the NAMES come through the same
-- server feed that fills Browse, get_public_listings(), as one new last column, documents text[]: Sell offers only, null for a Buy request.
-- Same gates as before (approved, current Terms, a held listing is left out). Nothing is stored or changed; only the feed's shape.
-- Revert: sql/revert/092_documents_in_window_revert.sql (the 090 feed, 26 columns).
begin;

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
              price_adjust_kind text, price_adjust numeric,
              documents text[])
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
      l.price_type, l.price_reference, l.price_direction, l.price_adjust_kind, l.price_adjust,
      -- 092: the names of the documents the seller ticked, for a Sell offer only (the same list, in the same order, as the new-listing
      -- e-mail, sql/008). A Buy request is never asked about documents and gets none. Names only, never a file.
      case when l.type = 'sell' then
        (select array_agg(dc.doc_type order by dc.doc_type) from public.document_checklist dc
          where dc.listing_id = l.id and dc.indicated = true)
      else null end
    from public.listings l
    where l.status not in ('archived', 'closed')
      and not l.held;   -- 090: a listing the AI check has not cleared is not shown to anyone
end;
$function$;

revoke execute on function public.get_public_listings() from public, anon;
grant  execute on function public.get_public_listings() to authenticated, service_role;

commit;
