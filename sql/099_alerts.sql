-- 099: alerts. A member hears only about what they asked for (owner's decisions, 26 Dec 2026; docs/AGREED-2026-12-26-alerts.md).
-- applied-probe: select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'saved_searches' and column_name = 'stop_token') and exists (select 1 from public.email_templates where template_key = 'alert_match')
--
-- WHAT CHANGES
--   1. The email about EVERY new listing no longer goes to members, only to the Operator (trg_queue_listing_emails, sql/008).
--   2. A saved search is now an alert: it may name a quality, says whether it also emails (email, on for every new alert, off for a search saved before this), and carries a
--      token for the "Stop emails for this alert" link. set_alert_email() flips the switch of the member's own alert, and nothing else in it.
--   3. A new listing matches an alert only when it is EXACTLY what the alert names (commodity and quality: same text, any case).
--      sql/081 also matched a commodity that merely contained the word.
--   4. A match writes one notice under the bell, as before, and one email for that listing when a matching alert has its email on. The
--      email names only the listing's reference. A failure of the notice or the email never stops the listing.
--   5. stop_alert_emails(token): the one thing the link can do is switch that alert's email off. The notice under the bell stays.
-- NOT TOUCHED: listings, matches, the Operator's notices, existing notices and queued mail. No row is deleted.
-- Revert: sql/revert/099_alerts_revert.sql. Proof: sql/tests/72_alerts.sql.
begin;

alter table public.saved_searches add column if not exists quality text;
alter table public.saved_searches add column if not exists email boolean not null default false;   -- a search saved before this never asked for email
alter table public.saved_searches alter column email set default true;
alter table public.saved_searches add column if not exists stop_token uuid not null default gen_random_uuid();
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'saved_searches_quality_not_empty' and conrelid = 'public.saved_searches'::regclass) then
    alter table public.saved_searches add constraint saved_searches_quality_not_empty check (quality is null or btrim(quality) <> '');
  end if;
end $$;

create unique index if not exists idx_saved_searches_stop_token on public.saved_searches (stop_token);
create unique index if not exists idx_saved_searches_unique_v3
  on public.saved_searches (
    user_id, coalesce(commodity, ''), coalesce(listing_type, ''), coalesce(region, ''),
    coalesce(listing_status, ''), coalesce(incoterm, ''), coalesce(quality, '')
  );
drop index if exists public.idx_saved_searches_unique_v2;

-- The email may carry a formatted body next to the plain one.
alter table public.email_templates add column if not exists body_html text;
alter table public.email_outbox add column if not exists body_html text;

insert into public.email_templates (template_key, lang, subject, body_text, body_html) values
('alert_match', 'en',
 'New listing for your alert on MyPlatform',
 'A new listing matches one of your alerts: {{ref}}.' || E'\n' ||
 '' || E'\n' ||
 'Sign in to MyPlatform to see it and to reply.' || E'\n' ||
 '{{sign_in}}' || E'\n' ||
 '' || E'\n' ||
 'Stop emails for this alert: {{stop}}',
 '<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#14213d"><p>A new listing matches one of your alerts: <strong>{{ref}}</strong>.</p><p>Sign in to MyPlatform to see it and to reply.</p><p><a href="{{sign_in}}" style="display:inline-block;background:#1557c0;color:#ffffff;font-weight:bold;text-decoration:none;padding:12px 22px;border-radius:8px">Sign in</a></p><p style="font-size:13px"><a href="{{stop}}" style="color:#5a6b85">Stop emails for this alert</a></p></div>'),
('alert_match', 'es',
 'Nueva publicación para su alerta en MyPlatform',
 'Una nueva publicación coincide con una de sus alertas: {{ref}}.' || E'\n' ||
 '' || E'\n' ||
 'Inicie sesión en MyPlatform para verla y responder.' || E'\n' ||
 '{{sign_in}}' || E'\n' ||
 '' || E'\n' ||
 'Dejar de recibir correos de esta alerta: {{stop}}',
 '<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#14213d"><p>Una nueva publicación coincide con una de sus alertas: <strong>{{ref}}</strong>.</p><p>Inicie sesión en MyPlatform para verla y responder.</p><p><a href="{{sign_in}}" style="display:inline-block;background:#1557c0;color:#ffffff;font-weight:bold;text-decoration:none;padding:12px 22px;border-radius:8px">Iniciar sesión</a></p><p style="font-size:13px"><a href="{{stop}}" style="color:#5a6b85">Dejar de recibir correos de esta alerta</a></p></div>')
on conflict (template_key, lang) do update set subject = excluded.subject, body_text = excluded.body_text, body_html = excluded.body_html;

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
       and p.role = 'operator'          -- 099: members are mailed only for their own alerts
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

create or replace function public.trg_notify_saved_search_matches()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_region text := case when new.type = 'sell' then new.origin else new.destination end;
  v_qty    text := case when new.quantity is null then null else trim_scale(new.quantity)::text end;
  v_told   uuid[];
  rec      record;
begin
  -- The view's gate: closed and archived listings are never shown.
  if new.status in ('archived', 'closed') then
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
           replace(replace(replace(t.body_html, '{{ref}}', new.reference_number), '{{sign_in}}', c.site), '{{stop}}', c.site || '?stop-alert=' || rec.stop_token),
           new.id
      from public.email_templates t, (select 'https://app.myplatform.trade/index.html'::text as site) c
     where t.template_key = 'alert_match' and t.lang = rec.lang;
  end loop;
  exception when others then
    raise warning 'alert emails for listing % were not queued: %', new.reference_number, sqlerrm;
  end;

  return new;
end;
$$;
revoke execute on function public.trg_notify_saved_search_matches() from public, anon, authenticated;

-- One place that says whether a listing is what an alert asks for. Empty means "any"; a named thing must be exactly that thing.
create or replace function public.alert_matches(s public.saved_searches, l public.listings, p_region text)
returns boolean
language sql
immutable
set search_path to 'public'
as $$
  select (s.listing_type is null or s.listing_type = l.type)
     and (s.commodity is null or lower(btrim(s.commodity)) = lower(btrim(l.commodity)))
     and (s.quality is null or lower(btrim(s.quality)) = lower(btrim(coalesce(l.specification, ''))))
     and (s.region is null or lower(s.region) = lower(coalesce(p_region, '')))
     and (s.listing_status is null or s.listing_status = l.status)
     and (s.incoterm is null or s.incoterm = l.incoterm)
$$;
revoke execute on function public.alert_matches(public.saved_searches, public.listings, text) from public, anon, authenticated;

-- The member's own switch. A function, not an update grant, so that nothing else in an alert can be changed in place.
create or replace function public.set_alert_email(p_alert uuid, p_on boolean)
returns void
language sql
security definer
set search_path to 'public'
as $$
  update public.saved_searches set email = coalesce(p_on, false) where id = p_alert and user_id = public.current_profile_id();
$$;
revoke execute on function public.set_alert_email(uuid, boolean) from public, anon;
grant execute on function public.set_alert_email(uuid, boolean) to authenticated;

-- The link in the email. It answers the same for a token it knows and one it does not, so it cannot be used to find out anything.
create or replace function public.stop_alert_emails(p_token uuid)
returns void
language sql
security definer
set search_path to 'public'
as $$
  update public.saved_searches set email = false where stop_token = p_token;
$$;
revoke execute on function public.stop_alert_emails(uuid) from public;
grant execute on function public.stop_alert_emails(uuid) to anon, authenticated;

commit;
