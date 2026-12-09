-- 090: the AI listing check (owner, 8 Dec 2026, docs/AGREED-2026-12-08-ai-listing-check.md).
-- applied-probe: select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'listings' and column_name = 'held')
--
-- WHAT CHANGES
--   1. listings.held (boolean, default false): a member's NEW listing is stored held and is shown to nobody but its owner (and the Operator
--      console) until the check clears it. get_public_listings() and get_listing_texts() leave a held listing out for everyone else.
--   2. The three things a new listing sets off (the Operator notice, the members' e-mails, the saved-search notices) fire when the listing is
--      RELEASED, not when it is stored; the match engine skips a held listing.
--   3. listing_checks: one row per listing under check. For an EDIT of a published listing the changed text is kept here (pending_*), the old
--      approved text stays in listings and stays visible, and the pending text is shown to nobody until it passes. No member or visitor can
--      read or write this table; only the functions below can.
--   4. Functions: listing_check_input / listing_check_record (the check-listing edge function, service role only), my_listing_checks
--      (a member's own listings under check or refused; no reason is ever given), operator_listings_to_check / operator_decide_listing_check
--      (Operator only).
--   Fail closed: a check with no verdict (AI down, rate-limited, invalid answer) leaves the listing held. It shows in the Operator queue
--   after five minutes, so nothing stays held unseen.
--   Only a signed-in member's own insert/edit (auth.uid() set, not an Operator) is held or diverted. The Operator, seeds and the service role (no auth.uid()) are not.
--
-- NO DATA IS DELETED. Every existing listing has held = false. Idempotent. Revert: sql/revert/090_ai_listing_check_revert.sql.
begin;

alter table public.listings add column if not exists held boolean not null default false;
alter table public.listings add column if not exists held_since timestamp with time zone;

create table if not exists public.listing_checks (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  kind text not null check (kind in ('new', 'edit')),
  pending_specification text,
  pending_price_conditions text,
  pending_notes text,
  verdict text check (verdict in ('clear', 'contact', 'doubtful')),
  created_at timestamp with time zone not null default now(),
  decided_at timestamp with time zone
);
alter table public.listing_checks enable row level security;
revoke all on table public.listing_checks from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- A member's new listing starts held.
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.hold_new_listing()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is not null and not public.is_operator() then
    new.held := true;
    new.held_since := now();
  end if;
  return new;
end;
$function$;
revoke all on function public.hold_new_listing() from public, anon, authenticated;

drop trigger if exists trg_hold_new_listing on public.listings;
create trigger trg_hold_new_listing
  before insert on public.listings
  for each row execute function public.hold_new_listing();

create or replace function public.open_listing_check()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.held then
    insert into public.listing_checks (listing_id, kind) values (new.id, 'new')
      on conflict (listing_id) do update set kind = 'new', verdict = null, decided_at = null, created_at = now(),
        pending_specification = null, pending_price_conditions = null, pending_notes = null;
  end if;
  return new;
end;
$function$;
revoke all on function public.open_listing_check() from public, anon, authenticated;

drop trigger if exists trg_open_listing_check on public.listings;
create trigger trg_open_listing_check
  after insert on public.listings
  for each row execute function public.open_listing_check();

-- ---------------------------------------------------------------------------------------------------------------
-- (The trigger is named so that it runs AFTER enforce_listing_statements: the member's tick and its time are stamped first, then the text is set aside.)
-- A member's edit of the free text: a published listing keeps its old approved text; the new text waits in listing_checks.
-- A still-held listing keeps being held; its check starts again.
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.divert_listing_edit()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is null or public.is_operator() then
    return new;
  end if;
  if new.specification is not distinct from old.specification
     and new.price_conditions is not distinct from old.price_conditions
     and new.notes is not distinct from old.notes then
    return new;
  end if;

  if old.held then
    -- not published yet: the new text replaces the held text, and the check runs again
    update public.listing_checks set verdict = null, decided_at = null, created_at = now() where listing_id = old.id;
    return new;
  end if;

  insert into public.listing_checks (listing_id, kind, pending_specification, pending_price_conditions, pending_notes)
    values (old.id, 'edit', new.specification, new.price_conditions, new.notes)
    on conflict (listing_id) do update
      set kind = 'edit', pending_specification = excluded.pending_specification,
          pending_price_conditions = excluded.pending_price_conditions, pending_notes = excluded.pending_notes,
          verdict = null, decided_at = null, created_at = now();
  new.specification := old.specification;
  new.price_conditions := old.price_conditions;
  new.notes := old.notes;
  return new;
end;
$function$;
revoke all on function public.divert_listing_edit() from public, anon, authenticated;

drop trigger if exists trg_hold_listing_edit on public.listings;
create trigger trg_hold_listing_edit
  before update on public.listings
  for each row execute function public.divert_listing_edit();

-- ---------------------------------------------------------------------------------------------------------------
-- What a new listing sets off waits for the release.
-- ---------------------------------------------------------------------------------------------------------------
drop trigger if exists trg_notify_new_listing on public.listings;
create trigger trg_notify_new_listing
  after insert on public.listings
  for each row when (not new.held) execute function public.trg_notify_new_listing();
drop trigger if exists trg_notify_new_listing_release on public.listings;
create trigger trg_notify_new_listing_release
  after update of held on public.listings
  for each row when (old.held and not new.held) execute function public.trg_notify_new_listing();

drop trigger if exists trg_queue_listing_emails on public.listings;
create trigger trg_queue_listing_emails
  after insert on public.listings
  for each row when (not new.held) execute function public.trg_queue_listing_emails();
drop trigger if exists trg_queue_listing_emails_release on public.listings;
create trigger trg_queue_listing_emails_release
  after update of held on public.listings
  for each row when (old.held and not new.held) execute function public.trg_queue_listing_emails();

drop trigger if exists trg_notify_saved_search_matches on public.listings;
create trigger trg_notify_saved_search_matches
  after insert on public.listings
  for each row when (not new.held) execute function public.trg_notify_saved_search_matches();
drop trigger if exists trg_notify_saved_search_matches_release on public.listings;
create trigger trg_notify_saved_search_matches_release
  after update of held on public.listings
  for each row when (old.held and not new.held) execute function public.trg_notify_saved_search_matches();

create or replace function public.trg_generate_matches()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.held then
    return new;
  end if;
  perform public.generate_matches_for_listing(new.id);
  return new;
end;
$function$;

drop trigger if exists on_listing_matchable on public.listings;
create trigger on_listing_matchable
  after insert or update of status, quantity, commodity, incoterm, origin, destination, held on public.listings
  for each row execute function public.trg_generate_matches();

-- ---------------------------------------------------------------------------------------------------------------
-- The readers a member can use: a held listing is left out.
-- ---------------------------------------------------------------------------------------------------------------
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
    where l.status not in ('archived', 'closed')
      and not l.held;   -- 090: a listing the AI check has not cleared is not shown to anyone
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
            or (l.status <> 'archived' and not l.held));   -- 090: others never read a held listing
end;
$function$;

revoke execute on function public.get_public_listings() from public, anon;
grant  execute on function public.get_public_listings() to authenticated, service_role;
revoke execute on function public.get_listing_texts(uuid) from public, anon;
grant  execute on function public.get_listing_texts(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Release and refuse (internal), and the functions the edge function and the Operator use.
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.release_listing_check(p_listing_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  c public.listing_checks%rowtype;
begin
  select * into c from public.listing_checks where listing_id = p_listing_id and decided_at is null for update;
  if not found then return; end if;
  if c.kind = 'new' then
    update public.listings set held = false, held_since = null where id = p_listing_id;
  else
    update public.listings
       set specification = c.pending_specification, price_conditions = c.pending_price_conditions, notes = c.pending_notes
     where id = p_listing_id;
  end if;
  update public.listing_checks
     set verdict = 'clear', decided_at = now(),
         pending_specification = null, pending_price_conditions = null, pending_notes = null
   where listing_id = p_listing_id;
end;
$function$;
revoke all on function public.release_listing_check(uuid) from public, anon, authenticated;

create or replace function public.refuse_listing_check(p_listing_id uuid)
returns void
language sql
security definer
set search_path to 'public'
as $function$
  update public.listing_checks
     set verdict = 'contact', decided_at = now(),
         pending_specification = null, pending_price_conditions = null, pending_notes = null
   where listing_id = p_listing_id and decided_at is null;
$function$;
revoke all on function public.refuse_listing_check(uuid) from public, anon, authenticated;

-- The edge function (service role) reads the text to be judged.
create or replace function public.listing_check_input(p_listing_id uuid)
returns table (owner_user_id uuid, kind text, specification text, price_conditions text, notes text)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select p.user_id, c.kind,
         case when c.kind = 'edit' then c.pending_specification else l.specification end,
         case when c.kind = 'edit' then c.pending_price_conditions else l.price_conditions end,
         case when c.kind = 'edit' then c.pending_notes else l.notes end
    from public.listing_checks c
    join public.listings l on l.id = c.listing_id
    join public.profiles p on p.id = l.user_id
   where c.listing_id = p_listing_id and c.decided_at is null;
$function$;
revoke all on function public.listing_check_input(uuid) from public, anon, authenticated;
grant execute on function public.listing_check_input(uuid) to service_role;

-- The edge function (service role) records the AI's answer: clear releases, contact refuses, doubtful waits for the Operator.
create or replace function public.listing_check_record(p_listing_id uuid, p_verdict text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if p_verdict = 'clear' then
    perform public.release_listing_check(p_listing_id);
  elsif p_verdict = 'contact' then
    perform public.refuse_listing_check(p_listing_id);
  elsif p_verdict = 'doubtful' then
    update public.listing_checks set verdict = 'doubtful' where listing_id = p_listing_id and decided_at is null;
  else
    raise exception 'invalid verdict';
  end if;
  return (select case when decided_at is null then 'held' when verdict = 'clear' then 'published' else 'refused' end
            from public.listing_checks where listing_id = p_listing_id);
end;
$function$;
revoke all on function public.listing_check_record(uuid, text) from public, anon, authenticated;
grant execute on function public.listing_check_record(uuid, text) to service_role;

-- A member's own listings under check, or refused. 'checking' or 'refused'; never a reason.
create or replace function public.my_listing_checks()
returns table (listing_id uuid, state text)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select c.listing_id, case when c.decided_at is null then 'checking' else 'refused' end
    from public.listing_checks c
    join public.listings l on l.id = c.listing_id
   where l.user_id = public.current_profile_id()
     and (c.decided_at is null or c.verdict = 'contact');
$function$;
revoke all on function public.my_listing_checks() from public, anon;
grant execute on function public.my_listing_checks() to authenticated;

-- The Operator's queue: the AI was in doubt, or gave no answer for five minutes.
create or replace function public.operator_listings_to_check()
returns table (listing_id uuid, reference_number text, kind text, commodity text, specification text,
               price_conditions text, notes text, verdict text, created_at timestamp with time zone)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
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
     order by c.created_at;
end;
$function$;
revoke all on function public.operator_listings_to_check() from public, anon;
grant execute on function public.operator_listings_to_check() to authenticated;

create or replace function public.operator_decide_listing_check(p_listing_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not public.is_operator() then
    raise exception 'Operators only' using errcode = '42501';
  end if;
  if p_approve then
    perform public.release_listing_check(p_listing_id);
  else
    perform public.refuse_listing_check(p_listing_id);
  end if;
end;
$function$;
revoke all on function public.operator_decide_listing_check(uuid, boolean) from public, anon;
grant execute on function public.operator_decide_listing_check(uuid, boolean) to authenticated;

commit;
