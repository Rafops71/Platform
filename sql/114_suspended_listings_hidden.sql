-- 114: the listings of a suspended member are out of sight (docs/AGREED-2026-12-29-suspended-listings.md; Item 197).
-- applied-probe: select to_regprocedure('public.profile_out_of_sight(uuid)') is not null
--
-- WHY. A suspended member could not get in, but their listings stayed on the Trade Board, where others went on asking about them.
-- WHAT. get_public_listings() and get_listing_texts() from sql/093 and the alert trigger from sql/108, with only that condition changed.
-- Nothing is written to the listings, so they are back the moment the member is reinstated. Every Operator goes on seeing them; the listings of
-- a REMOVED member stay with the admin alone, as before. No member's data is changed.
-- Safe to run twice. Revert: sql/revert/114_suspended_listings_hidden_revert.sql. Proof: sql/tests/87_suspended_listings.sql.
begin;

create or replace function public.profile_out_of_sight(p_profile uuid) returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles where id = p_profile and status in ('removed', 'suspended')); $$;
revoke all on function public.profile_out_of_sight(uuid) from public, anon, authenticated;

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
      and not l.held   -- 090: a listing the AI check has not cleared is not shown to anyone
      -- 093: a member on hold is not shown; only the admin still sees their listings (owner, 19 Dec 2026)
      -- 114: nor a suspended member's; every Operator still sees those
      and (not public.profile_out_of_sight(l.user_id) or public.caller_operator_rank() = 3
           or (public.is_operator() and not public.profile_on_hold(l.user_id)));
end;
$function$;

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
       and (l.user_id = public.current_profile_id()
            or (l.status <> 'archived' and not l.held))   -- 090: others never read a held listing
       -- 093: nor a listing of a member on hold, except the admin
       -- 114: nor of a suspended member, except the Operator
       and (not public.profile_out_of_sight(l.user_id) or public.caller_operator_rank() = 3
           or (public.is_operator() and not public.profile_on_hold(l.user_id)));
end;
$function$;

create or replace function public.trg_notify_saved_search_matches()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_region text := case when new.type = 'sell' then new.origin else new.destination end;
  v_qty    text := case when new.quantity is null then null else trim_scale(new.quantity)::text end;
  v_told   uuid[];
  rec      record;
begin
  -- The view's gate: closed and archived listings are never shown.
  -- 114: nor is the listing of a suspended member that an Operator lets through meanwhile.
  if new.status in ('archived', 'closed') or public.profile_out_of_sight(new.user_id) then
    return new;
  end if;

  -- A failure here must never stop a member from publishing: the notice is lost, the listing is not.
  begin
  with told as (
  insert into public.notifications (user_id, type, message, related_id, payload)
  select distinct on (p.id)
         p.id,
         'saved_search_match',
         'New listing matches your alert "' ||
           coalesce(nullif(concat_ws(' · ',
             s.commodity, s.quality,
             case s.listing_type when 'sell' then 'Sell Offer' when 'buy' then 'Buy Request' end,
             s.region, s.incoterm), ''), 'Every listing') || '"' || E'\n' ||
           concat_ws(' · ', new.reference_number, new.commodity,
                     concat_ws(' ', v_qty, new.unit), new.incoterm),
         new.id,
         jsonb_build_object(
           'search', jsonb_build_object('commodity', s.commodity, 'listing_type', s.listing_type,
                                        'region', s.region, 'listing_status', s.listing_status,
                                        'incoterm', s.incoterm, 'quality', s.quality),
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
     and public.alert_matches(s, new, v_region)
   order by p.id, s.created_at, s.id
  on conflict do nothing
  returning user_id)
  select coalesce(array_agg(user_id), '{}') into v_told from told;
  exception when others then
    raise warning 'saved-search match notices for listing % were not written: %', new.reference_number, sqlerrm;
    return new;
  end;

  -- One email for this listing to each member just told, when one of the alerts it matches has its email on. The oldest such alert
  -- is the one the "Stop emails" link switches off. Its own block: a mail that cannot be written leaves the notice in place.
  begin
  for rec in
    select distinct on (p.id) au.email, public.norm_lang(p.language) as lang, s.stop_token
      from public.saved_searches s
      join public.profiles p on p.id = s.user_id
      join auth.users au on au.id = p.user_id
     where p.id = any(v_told) and s.email and au.email is not null
       and public.alert_matches(s, new, v_region)
     order by p.id, s.created_at, s.id
  loop
    insert into public.email_outbox (to_email, subject, body_text, body_html, related_listing_id)
    select rec.email, t.subject,
           replace(replace(replace(t.body_text, '{{ref}}', new.reference_number), '{{sign_in}}', c.site), '{{stop}}', c.site || '?stop-alert=' || rec.stop_token),
           replace(replace(replace(t.body_html, '{{ref}}', replace(replace(replace(new.reference_number, '&', '&amp;'), '<', '&lt;'), '>', '&gt;')), '{{sign_in}}', c.site), '{{stop}}', c.site || '?stop-alert=' || rec.stop_token),
           new.id
      from public.email_templates t, (select 'https://app.myplatform.trade/index.html'::text as site) c
     where t.template_key = 'alert_match' and t.lang = rec.lang;
  end loop;
  exception when others then
    raise warning 'alert emails for listing % were not queued: %', new.reference_number, sqlerrm;
  end;

  return new;
end;
$function$;

commit;
