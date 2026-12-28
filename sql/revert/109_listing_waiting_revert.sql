-- Reverts sql/109: the Operator's e-mail goes back to the moment a listing is released, and the five-minute delay of the list returns.
begin;
drop trigger if exists trg_queue_listing_waiting_email on public.listing_checks;
drop trigger if exists trg_queue_listing_waiting_email_again on public.listing_checks;
drop function if exists public.trg_queue_listing_waiting_email();
delete from public.email_templates where template_key = 'listing_waiting';
drop trigger if exists trg_queue_listing_emails_release on public.listings;
create trigger trg_queue_listing_emails_release after update of held on public.listings
  for each row when (old.held and not new.held) execute function public.trg_queue_listing_emails();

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
       and (c.verdict = 'doubtful' or c.created_at < now() - interval '5 minutes')
       and (not public.profile_on_hold(l.user_id) or public.caller_operator_rank() = 3)
     order by c.created_at;
end;
$function$;

commit;
notify pgrst, 'reload schema';
