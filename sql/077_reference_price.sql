-- 077: reference prices and four precious metals (owner, 30 Nov 2026; docs/AGREED-2026-11-30-listing-documents-lines.md,
-- items 9, 11 and 13).
-- applied-probe: select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'listings' and column_name = 'price_adjust') and exists (select 1 from public.commodities where name = 'Palladium')
--
-- WHAT CHANGES (all additive; nothing is deleted or rewritten)
--   1. listings gains five columns. price_type ('fixed' or 'reference', default 'fixed': every existing listing is fixed and
--      reads exactly as before). For a reference price: price_reference (the drop-down's English label, or the words the
--      member wrote under "Other (write it)"), price_direction ('premium' or 'discount'), price_adjust_kind ('amount' or
--      'percent') and price_adjust (the number). An amount uses the listing's existing currency and price_unit columns.
--      listings_price_shape makes the table refuse a half-filled or mixed price: a fixed price carries none of the five,
--      a reference price carries all of them, no price_conditions text, and (for an amount) a currency and a unit.
--   2. enforce_listing_statements(): body as sql/075, with the five new columns added to the list of fields whose change
--      asks the poster to confirm the offer again (changing the price is changing the offer).
--   3. get_public_listings() (Browse): the same rows and gates as sql/076 (closed listings still excluded), plus the five
--      columns.
--   4. commodities: Gold, Silver, Platinum, Palladium (already present names are left alone).
-- Revert: sql/revert/077_reference_price_revert.sql (puts back the 075 trigger function and the 076 feed; the columns, the
-- constraint, any stored reference prices and the four commodities are KEPT, so nothing is lost).
-- Proof: sql/tests/48_reference_price.sql.

begin;

alter table public.listings add column if not exists price_type text not null default 'fixed';
alter table public.listings add column if not exists price_reference text;
alter table public.listings add column if not exists price_direction text;
alter table public.listings add column if not exists price_adjust_kind text;
alter table public.listings add column if not exists price_adjust numeric;

alter table public.listings drop constraint if exists listings_price_shape;
alter table public.listings add constraint listings_price_shape check (
  (price_type = 'fixed'
     and price_reference is null and price_direction is null and price_adjust_kind is null and price_adjust is null)
  or
  (price_type = 'reference'
     and price_reference is not null and length(btrim(price_reference)) between 1 and 60
     and price_direction is not null and price_direction in ('premium', 'discount')
     and price_adjust_kind is not null and price_adjust_kind in ('amount', 'percent')
     and price_adjust is not null and price_adjust >= 0
     and price_conditions is null
     and ((price_adjust_kind = 'amount' and currency is not null and price_unit is not null)
       or (price_adjust_kind = 'percent' and currency is null and price_unit is null)))
);

create or replace function public.enforce_listing_statements()
returns trigger
language plpgsql
-- DEFINER because it reads auth.uid(), and a member's own role has no access
-- to the auth schema. It decides nothing from current_user.
security definer
set search_path to 'public'
as $function$
declare
  v_changed boolean;
  v_allowed text[];
begin
  -- Not a member: an Operator, or the server itself. See the header.
  if auth.uid() is null or public.is_operator() then
    if tg_op = 'UPDATE' then
      new.truth_confirmed_at := old.truth_confirmed_at;
      new.readiness := old.readiness;
    end if;
    new.truth_confirmed := false;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    v_changed := (new.type, new.commodity, new.quantity, new.unit, new.specification,
                  new.incoterm, new.origin, new.destination, new.price_conditions,
                  new.price_unit, new.currency, new.notes,
                  new.poster_role, new.principal_kind, new.has_mandate, new.mandate_date, new.broker_via,
                  new.docs_seen, new.docs_showable, new.readiness,
                  new.price_type, new.price_reference, new.price_direction, new.price_adjust_kind, new.price_adjust)
       is distinct from
                 (old.type, old.commodity, old.quantity, old.unit, old.specification,
                  old.incoterm, old.origin, old.destination, old.price_conditions,
                  old.price_unit, old.currency, old.notes,
                  old.poster_role, old.principal_kind, old.has_mandate, old.mandate_date, old.broker_via,
                  old.docs_seen, old.docs_showable, old.readiness,
                  old.price_type, old.price_reference, old.price_direction, old.price_adjust_kind, old.price_adjust);
    if not v_changed then
      -- Added by 064: "Yes, still available" (renew_listing) re-confirms the poster's statements.
      -- renew_listing names this listing in a flag that lasts only for its own transaction; a
      -- browser cannot set it. Only a listing that already has a date is re-dated: a listing from
      -- before sql/033 has no statements, and renewing it never claims any.
      if old.truth_confirmed_at is not null
         and current_setting('myplatform.reconfirm_listing', true) = old.id::text then
        new.truth_confirmed_at := now();
      else
        new.truth_confirmed_at := old.truth_confirmed_at;
      end if;
      new.truth_confirmed := false;
      return new;
    end if;
  end if;

  -- The two-degrees rule comes first: it is the one a poster most needs to
  -- read in full, and the only refusal written in the owner's own words.
  if new.poster_role = 'broker'
     and new.broker_via is distinct from 'principal'
     and new.broker_via is distinct from 'mandate_holder'
     and new.broker_via is distinct from 'one_broker' then
    raise exception 'MyPlatform accepts offers no more than two steps from the principal. Please post only offers within that distance.'
      using errcode = '22023';
  end if;

  if new.poster_role is null then
    raise exception 'Please say what your role is in this offer.' using errcode = '22023';
  end if;

  if new.poster_role = 'mandated' then
    if new.has_mandate is distinct from true then
      raise exception 'Without a signed mandate you act as a broker. Please choose Broker as your role.'
        using errcode = '22023';
    end if;
    if new.mandate_date is null or new.mandate_date > current_date then
      raise exception 'Please give the date your mandate was signed.' using errcode = '22023';
    end if;
    new.broker_via := null;
  elsif new.poster_role = 'broker' then
    new.has_mandate := null;
    new.mandate_date := null;
  else
    new.has_mandate := null;
    new.mandate_date := null;
    new.broker_via := null;
  end if;

  -- Producer or Trader: asked of a principal on a Sell offer, and only there.
  if new.poster_role = 'principal' and new.type = 'sell' then
    if new.principal_kind is null then
      raise exception 'Please say whether you are a producer or a trader.' using errcode = '22023';
    end if;
  else
    new.principal_kind := null;
  end if;

  -- Readiness ticks (066). Optional; seen by the Operator only. Kept only from a Principal, and
  -- only the ticks that belong to the offer type and, on a Sell offer, to Producer or Trader.
  -- Anything else is dropped, so a changed role leaves no stale tick behind. An empty set is NULL.
  if new.poster_role = 'principal' then
    if new.type = 'buy' then
      v_allowed := array['buy_ready'];
    elsif new.principal_kind = 'producer' then
      v_allowed := array['own_available','own_scheduled'];
    else
      v_allowed := array['ex_stock','back_to_back'];
    end if;
    new.readiness := (select array_agg(distinct x order by x)
                        from unnest(new.readiness) as x where x = any(v_allowed));
  else
    new.readiness := null;
  end if;

  -- Documents (owner's decisions F2 and F3, 2026-11-15): only a Sell offer is asked
  -- whether the poster has seen documents; a Buy request is asked nothing about
  -- documents; "can documents be shown" is no longer asked of anyone. Nothing is
  -- cleared here: an answer already stored on an older listing stays as it is.
  if new.type = 'sell' and new.docs_seen is null then
    raise exception 'Please answer the question about documents.' using errcode = '22023';
  end if;
  -- Added by 075: the answer must be one of the answers of the question this role was asked. A principal is asked
  -- whether it HOLDS the supporting documentation (held / not_held); a broker or a mandated intermediary is asked
  -- whether it has SIGHTED it (yes / source_says / no). The same existing sentence is used: no new wording.
  if new.type = 'sell' and (
       (new.poster_role = 'principal' and new.docs_seen not in ('held', 'not_held'))
    or (new.poster_role in ('broker', 'mandated') and new.docs_seen not in ('yes', 'source_says', 'no'))) then
    raise exception 'Please answer the question about documents.' using errcode = '22023';
  end if;

  if new.truth_confirmed is distinct from true then
    raise exception 'Please confirm that this offer is true before publishing it.' using errcode = '22023';
  end if;

  -- The server's clock, never the browser's.
  new.truth_confirmed_at := now();
  new.truth_confirmed := false;
  return new;
end;
$function$;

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

insert into public.commodities (name) values ('Gold'), ('Silver'), ('Platinum'), ('Palladium')
  on conflict (name) do nothing;

commit;
