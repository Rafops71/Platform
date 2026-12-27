-- Revert of sql/099: every member is mailed about every new listing again, and a match goes back to the sql/085 rules (one notice, no
-- email, a commodity that contains the word matches). KEPT, because dropping them would lose what members chose: the columns quality,
-- email and stop_token, the body_html columns (queued mail may use one), and the wider index when two alerts differ by quality alone.
-- Safe to run twice.
begin;
drop function if exists public.stop_alert_emails(uuid);
drop function if exists public.set_alert_email(uuid, boolean);

create or replace function public.trg_queue_listing_emails()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_docs_en text;
  rec       record;
  v_lang    text;
  v_kind    text;
  v_docs    text;
  v_subject text;
  v_body    text;
begin
  -- Document type names are canonical English stored values (the
  -- document_checklist CHECK constraint is written against them), so they go
  -- out as they are; only the "none" fallback is translated.
  select string_agg(doc_type, ', ' order by doc_type)
    into v_docs_en
    from public.document_checklist
    where listing_id = new.id and indicated = true;

  for rec in
    select au.email, p.role, p.language
      from public.profiles p
      join auth.users au on au.id = p.user_id
     where p.status = 'approved'
       and p.id <> new.user_id
       and au.email is not null
  loop
    -- An operator's own language choice never affects operator mail.
    v_lang := case when rec.role = 'operator' then 'en'
                   else public.norm_lang(rec.language) end;

    v_kind := public.email_phrase(
                case when new.type = 'sell' then 'kind.sell' else 'kind.buy' end, v_lang);
    v_docs := coalesce(v_docs_en, public.email_phrase('docs.none', v_lang));

    select r.subject, r.body_text into v_subject, v_body
      from public.render_email('new_listing', v_lang, jsonb_build_object(
        'kind',      v_kind,
        'ref',       new.reference_number,
        'commodity', new.commodity,
        'quantity',  coalesce(new.quantity::text, public.email_phrase('value.none', v_lang)),
        'unit',      case when new.unit is null then ''
                          else public.email_phrase('unit.' || new.unit, v_lang) end,
        'spec',      coalesce(new.specification, public.email_phrase('value.none', v_lang)),
        'incoterm',  new.incoterm,
        'origin_line',
          case when new.type = 'sell'
            then public.email_phrase('label.origin', v_lang) || ': ' ||
                 coalesce(new.origin, public.email_phrase('value.none', v_lang))
            else public.email_phrase('label.destination', v_lang) || ': ' ||
                 coalesce(new.destination, public.email_phrase('value.none', v_lang))
          end,
        'price',
          coalesce(new.price_conditions, public.email_phrase('value.none', v_lang)) ||
          case when new.currency is not null then ' ' || new.currency else '' end,
        'notes',     coalesce(new.notes, public.email_phrase('value.none', v_lang)),
        'docs',      v_docs
      )) r;

    insert into public.email_outbox (to_email, subject, body_text, related_listing_id)
    values (rec.email, v_subject, v_body, new.id);
  end loop;

  return new;
end;
$$;
revoke execute on function public.trg_queue_listing_emails() from public, anon, authenticated;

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
revoke execute on function public.trg_notify_saved_search_matches() from public, anon, authenticated;
drop function if exists public.alert_matches(public.saved_searches, public.listings, text);
delete from public.email_templates where template_key = 'alert_match';

do $$ begin
  create unique index if not exists idx_saved_searches_unique_v2
    on public.saved_searches (user_id, coalesce(commodity, ''), coalesce(listing_type, ''), coalesce(region, ''), coalesce(listing_status, ''), coalesce(incoterm, ''));
  drop index if exists public.idx_saved_searches_unique_v3;
exception when unique_violation then
  raise notice 'alerts that differ only by quality exist: the narrower index was not rebuilt, the wider one stays';
end $$;
commit;
