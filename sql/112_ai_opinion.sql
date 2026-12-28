-- 112: the AI reads a waiting listing and gives an opinion; the Operator decides (owner, 28 Dec 2026: "Prepare the AI"; Item 195;
-- docs/AGREED-2026-12-28-ai-opinion.md). Stage 1: the AI can publish nothing and refuse nothing.
-- applied-probe: select to_regprocedure('public.listing_opinion_record(uuid,text,text)') is not null
--
-- WHAT
--   1. listing_checks: the opinion (clear, contact, doubtful), the fingerprint of the text it is about, and how often that text was sent.
--   2. listing_opinion_take(): hands the waiting text to the check-listing function, once: not when that text has an opinion, not after three
--      failed tries, and only while the AI's own share of the day's free units lasts. translate_daily_budget gets a column for that share.
--   3. listing_opinion_record(): writes the opinion, if the text is still that text. It never touches the listing nor the decision.
--   4. The Operator's list carries the opinion; ai_opinion_results counts what the AI said beside what the Operator decided.
-- Until the check-listing function is deployed nothing calls 2 and 3 and nobody sees a difference.
-- No data is deleted. Safe to run twice. Revert: sql/revert/112_ai_opinion_revert.sql. Proof: sql/tests/85_ai_opinion.sql.
begin;

alter table public.listing_checks add column if not exists ai_opinion text check (ai_opinion in ('clear', 'contact', 'doubtful'));
alter table public.listing_checks add column if not exists ai_text_hash text;
alter table public.listing_checks add column if not exists ai_tries integer not null default 0;
alter table public.translate_daily_budget add column if not exists check_units numeric not null default 0 check (check_units >= 0);

create table if not exists public.ai_opinion_results (
  id bigint generated always as identity primary key,
  opinion text not null check (opinion in ('clear', 'contact', 'doubtful')),
  approved boolean not null,
  decided_at timestamptz not null default now()
);
alter table public.ai_opinion_results enable row level security;
revoke all on public.ai_opinion_results from public, anon, authenticated;

create or replace function public.listing_opinion_take(p_listing_id uuid, p_user_id uuid, p_cap numeric)
returns table (texts text[], text_hash text)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v       record;
  v_units numeric;
  v_day   date := (now() at time zone 'utc')::date;
begin
  -- the listing first, as an edit and a decision do
  perform 1 from public.listings where id = p_listing_id for update;
  select t.texts, t.text_hash, c.ai_opinion, c.ai_text_hash, c.ai_tries into v
    from public.listing_check_texts(p_listing_id) t join public.listing_checks c on c.listing_id = p_listing_id
   where t.owner_user_id = p_user_id;
  if not found then return; end if;
  if v.ai_text_hash = v.text_hash and (v.ai_opinion is not null or v.ai_tries >= 3) then return; end if;
  -- Units, estimated high: 2.5 characters a token, at most 2,000 characters a field, 350 tokens of instructions, 40 tokens of answer; 9,091 units
  -- a million tokens in and 27,273 out (Cloudflare's pricing page, 28 Dec 2026).
  select (coalesce(sum(least(length(x), 2000)), 0) / 2.5 + 350) * 0.009091 + 40 * 0.027273 into v_units from unnest(v.texts) x;
  insert into public.translate_daily_budget (day) values (v_day) on conflict (day) do nothing;
  update public.translate_daily_budget set check_units = check_units + v_units where day = v_day and check_units + v_units <= p_cap;
  if not found then return; end if;
  update public.listing_checks c
     set ai_tries = case when c.ai_text_hash = v.text_hash then c.ai_tries + 1 else 1 end, ai_opinion = null, ai_text_hash = v.text_hash
   where c.listing_id = p_listing_id;
  return query select v.texts::text[], v.text_hash::text;
end;
$function$;
revoke all on function public.listing_opinion_take(uuid, uuid, numeric) from public, anon, authenticated;
grant execute on function public.listing_opinion_take(uuid, uuid, numeric) to service_role;

create or replace function public.listing_opinion_record(p_listing_id uuid, p_opinion text, p_text_hash text)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if p_opinion is null or p_opinion not in ('clear', 'contact', 'doubtful') then raise exception 'invalid opinion' using errcode = '22023'; end if;
  perform 1 from public.listings where id = p_listing_id for update;
  update public.listing_checks c set ai_opinion = p_opinion
   where c.listing_id = p_listing_id and c.decided_at is null and c.ai_text_hash = p_text_hash
     and exists (select 1 from public.listing_check_texts(p_listing_id) t where t.text_hash = p_text_hash);
  return found;
end;
$function$;
revoke all on function public.listing_opinion_record(uuid, text, text) from public, anon, authenticated;
grant execute on function public.listing_opinion_record(uuid, text, text) to service_role;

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
  -- 112: what the AI had said about exactly this text beside what the Operator decided, for judging the AI later. No listing, no member, no text.
  insert into public.ai_opinion_results (opinion, approved)
    select c.ai_opinion, p_approve from public.listing_checks c
     where c.listing_id = p_listing_id and c.decided_at is null and c.ai_opinion is not null and c.ai_text_hash = p_text_hash;
  perform public.operator_decide_listing_check(p_listing_id, p_approve);
end;
$function$;

drop function if exists public.operator_checks_waiting();
create function public.operator_checks_waiting()
returns table (listing_id uuid, reference_number text, kind text, commodity text, specification text, price_conditions text, notes text,
               other_text text, verdict text, created_at timestamptz, text_hash text, live_offer jsonb, new_offer jsonb, live_documents jsonb, new_documents jsonb, ai_opinion text)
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
           (select jsonb_object_agg(d.doc_type, d.indicated) from public.document_checklist d where d.listing_id = l.id), k.pending_documents,
           case when k.ai_text_hash = t.text_hash then k.ai_opinion end
      from public.operator_listings_to_check() c          -- refuses anyone who is not an Operator, and hides a member on hold
      join public.listings l on l.id = c.listing_id
      join public.listing_checks k on k.listing_id = c.listing_id
      cross join lateral public.listing_check_texts(c.listing_id) t
     order by c.created_at;
end;
$function$;
revoke execute on function public.operator_checks_waiting() from public, anon;
grant execute on function public.operator_checks_waiting() to authenticated;

commit;
notify pgrst, 'reload schema';
