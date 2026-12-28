-- 109: the Operator is told when a listing WAITS, not after they have approved it (owner's yes, 28 Dec 2026;
-- docs/AGREED-2026-12-28-listing-waiting.md, Item 189).
-- applied-probe: select exists (select 1 from pg_trigger where tgname = 'trg_queue_listing_waiting_email')
--
-- WHY. sql/090 made every member's listing wait to be checked, and moved the Operator's "new listing" e-mail along with it: it went out
-- once the listing was released, so by the Operator's own approval. Nothing said that a listing was waiting.
--   1 e-mail   one to each Operator when a listing, or a changed text of a published one, starts to wait. A text changed again while it
--              already waits sends no second one. The e-mail names the reference and the commodity, never the member.
--   2 release  the e-mail at release is gone. A listing published without waiting (an Operator's own) still sends the old one.
--   3 the list a waiting listing is on "Listings to check" at once. It was left out for five minutes, to give the AI time to answer.
-- Safe to run twice. Revert: sql/revert/109_listing_waiting_revert.sql. Proof: sql/tests/82_listing_waiting.sql.
begin;

insert into public.email_templates (template_key, lang, subject, body_text) values
  ('listing_waiting', 'en', '{{what}} is waiting for your approval: {{ref}}, {{commodity}}',
   E'{{what}} is waiting for your approval: {{ref}}, {{commodity}}.\n\nSign in to the Operator console and open All Listings. It is at the top, under "Listings to check".')
on conflict (template_key, lang) do nothing;

create or replace function public.trg_queue_listing_waiting_email()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into public.email_outbox (to_email, subject, body_text, related_listing_id)
  select au.email, r.subject, r.body_text, l.id
    from public.listings l
    cross join lateral public.render_email('listing_waiting', 'en', jsonb_build_object(
      'what', case when new.kind = 'edit' then 'A changed text' else 'A listing' end,
      'ref', l.reference_number, 'commodity', l.commodity)) r
    join public.profiles p on p.role = 'operator' and p.status = 'approved' and p.id <> l.user_id
    join auth.users au on au.id = p.user_id and au.email is not null
   where l.id = new.listing_id;
  return new;
end;
$function$;
revoke all on function public.trg_queue_listing_waiting_email() from public, anon, authenticated;

drop trigger if exists trg_queue_listing_waiting_email on public.listing_checks;
create trigger trg_queue_listing_waiting_email after insert on public.listing_checks
  for each row when (new.decided_at is null) execute function public.trg_queue_listing_waiting_email();
drop trigger if exists trg_queue_listing_waiting_email_again on public.listing_checks;
create trigger trg_queue_listing_waiting_email_again after update of decided_at on public.listing_checks
  for each row when (old.decided_at is not null and new.decided_at is null) execute function public.trg_queue_listing_waiting_email();

drop trigger if exists trg_queue_listing_emails_release on public.listings;

create or replace function public.operator_listings_to_check()
 RETURNS TABLE(listing_id uuid, reference_number text, kind text, commodity text, specification text, price_conditions text, notes text, verdict text, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_operator() then
    raise exception 'Operators only' using errcode = '42501';
  end if;
  return query
    select c.listing_id, l.reference_number, c.kind, l.commodity,
           case when c.kind = 'edit' then c.pending_specification else l.specification end,
           case when c.kind = 'edit' then c.pending_price_conditions else l.price_conditions end,
           case when c.kind = 'edit' then c.pending_notes else l.notes end,
           c.verdict, c.created_at
      from public.listing_checks c
      join public.listings l on l.id = c.listing_id
     where c.decided_at is null
       and (not public.profile_on_hold(l.user_id) or public.caller_operator_rank() = 3)
     order by c.created_at;
end;
$function$;

commit;
notify pgrst, 'reload schema';
