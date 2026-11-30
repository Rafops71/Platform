-- 076: the listing display and the document list (owner, 30 Nov 2026; docs/AGREED-2026-11-30-listing-documents-lines.md,
-- items 6 and 14).
-- applied-probe: select exists (select 1 from pg_constraint where conname = 'document_checklist_doc_type_check' and pg_get_constraintdef(oid) like '%Proof of Title%') and exists (select 1 from pg_proc where proname = 'get_public_listings' and prosrc like '%closed%')
--
-- WHAT CHANGES
--   1. document_checklist_doc_type_check is WIDENED, not replaced: it still accepts every name it accepted, and now also the
--      five names of the new "Documentation Available" list (item 14): 'Certificate of Analysis (COA) / Assay Report',
--      'Proof of Title / Ownership Documentation', 'Export / Import Permits or Licences, where applicable',
--      'Other Relevant Product / Material Documentation', 'Photographs', 'Written Mandate / Authorisation'.
--      (Six names: the merged first item, three new ones, and two renamed by capitalisation or wording.)
--      Rows saved under the old names are not touched, not mapped and not deleted (owner: no real member listing exists yet,
--      and no migration of old ticks is wanted).
--   2. get_public_listings() (Browse, and the counts of the saved searches) no longer returns CLOSED listings (item 6: closed
--      listings never appear in Browse; only the member who posted one sees it, in My listings, which does not use this
--      function). The record is kept: nothing is deleted or changed. Same columns, same gates as sql/064.
-- Revert: sql/revert/076_listing_display_revert.sql (puts back the 064 function; the widened check is KEPT, so a row saved
-- under a new name is never lost). Proof: sql/tests/47_listing_display.sql.

begin;

alter table public.document_checklist drop constraint if exists document_checklist_doc_type_check;
alter table public.document_checklist add constraint document_checklist_doc_type_check check (doc_type in (
  -- the list as saved before 30 Nov 2026 (kept: an older row stays valid)
  'Certificate of Analysis (COA)',
  'Assay Report',
  'Certificate of Origin',
  'Photos',
  'Videos',
  'Warehouse Receipt, where applicable',
  'Bill of Lading / Shipping Documentation, where applicable',
  'Packing List, where applicable',
  'Other relevant product/material documentation',
  'Company Registration / Corporate Documents',
  'KYC Documentation',
  'CIS (Customer Information Sheet)',
  'Other',
  -- the list of 30 Nov 2026
  'Certificate of Analysis (COA) / Assay Report',
  'Proof of Title / Ownership Documentation',
  'Export / Import Permits or Licences, where applicable',
  'Other Relevant Product / Material Documentation',
  'Photographs',
  'Written Mandate / Authorisation'
));

create or replace function public.get_public_listings()
returns table(id uuid, reference_number text, type text, commodity text,
              quantity numeric, unit text, incoterm text, region text,
              specification text, price_conditions text, price_unit text,
              currency text, notes text, status text, has_documents boolean,
              created_at timestamp with time zone,
              updated_at timestamp with time zone,
              poster_role text, docs_seen text, principal_kind text,
              truth_confirmed_at timestamp with time zone)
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
      l.truth_confirmed_at
    from public.listings l
    where l.status not in ('archived', 'closed');
end;
$function$;

revoke execute on function public.get_public_listings() from public, anon;
grant  execute on function public.get_public_listings() to authenticated, service_role;

commit;
