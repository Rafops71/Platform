-- Reverts sql/112: the Operator's list and decision as sql/110 and sql/108 left them; the opinions and their count go.
begin;
create or replace function public.operator_decide_listing_check(p_listing_id uuid, p_approve boolean, p_text_hash text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not public.is_operator() then
    raise exception 'Operators only' using errcode = '42501';
  end if;
  perform 1 from public.listings where id = p_listing_id for update;
  if not exists (select 1 from public.listing_check_texts(p_listing_id) t where t.text_hash = p_text_hash) then
    raise exception 'This text has changed since the list was opened. Please open the list again.' using errcode = '22023';
  end if;
  perform public.operator_decide_listing_check(p_listing_id, p_approve);
end;
$function$;

drop function if exists public.operator_checks_waiting();
create function public.operator_checks_waiting()
returns table (listing_id uuid, reference_number text, kind text, commodity text, specification text, price_conditions text, notes text,
               other_text text, verdict text, created_at timestamptz, text_hash text, live_offer jsonb, new_offer jsonb, live_documents jsonb, new_documents jsonb)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  return query
    select c.listing_id, c.reference_number, c.kind, c.commodity, c.specification, c.price_conditions, c.notes,
           array_to_string(public.listing_other_texts(jsonb_populate_record(l, coalesce(k.pending_offer, '{}'))), ' · '), c.verdict, c.created_at, t.text_hash,
           public.listing_offer(l), coalesce(k.pending_offer, public.listing_offer(l)),
           (select jsonb_object_agg(d.doc_type, d.indicated) from public.document_checklist d where d.listing_id = l.id), k.pending_documents
      from public.operator_listings_to_check() c          -- refuses anyone who is not an Operator, and hides a member on hold
      join public.listings l on l.id = c.listing_id
      join public.listing_checks k on k.listing_id = c.listing_id
      cross join lateral public.listing_check_texts(c.listing_id) t
     order by c.created_at;
end;
$function$;
revoke execute on function public.operator_checks_waiting() from public, anon;
grant execute on function public.operator_checks_waiting() to authenticated;

drop function if exists public.listing_opinion_take(uuid, uuid, numeric);
drop function if exists public.listing_opinion_record(uuid, text, text);
drop table if exists public.ai_opinion_results;
alter table public.translate_daily_budget drop column if exists check_units;
alter table public.listing_checks drop column if exists ai_opinion;
alter table public.listing_checks drop column if exists ai_text_hash;
alter table public.listing_checks drop column if exists ai_tries;
commit;
notify pgrst, 'reload schema';
