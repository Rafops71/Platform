-- Reverts sql/110: the functions of sql/090 and sql/108 again. An edit that is waiting keeps its three texts and goes on waiting; the other
-- fields and the document ticks held with it are dropped with the two columns.
begin;
drop trigger if exists trg_cancel_listing_edit on public.listings;
drop function if exists public.cancel_listing_edit();
drop trigger if exists trg_hold_document_ticks on public.document_checklist;
drop function if exists public.divert_document_ticks();
drop function if exists public.my_pending_edit(uuid);
drop function if exists public.operator_checks_waiting();

create or replace function public.divert_listing_edit()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_text  boolean;
  v_other boolean;
begin
  if auth.uid() is null or public.is_operator() then
    return new;
  end if;
  -- 108: the "waiting" mark and the dates are never the member's to change.
  new.id := old.id;
  new.created_at := old.created_at;
  new.last_reminder_at := old.last_reminder_at;
  new.held := old.held;
  new.held_since := old.held_since;

  v_text := (new.specification, new.price_conditions, new.notes)
            is distinct from (old.specification, old.price_conditions, old.notes);
  v_other := (new.commodity, new.unit, new.origin, new.destination, new.price_unit, new.price_reference)
             is distinct from (old.commodity, old.unit, old.origin, old.destination, old.price_unit, old.price_reference);
  if not v_text and not v_other then
    return new;
  end if;

  if old.held then
    -- not published yet: the new text replaces the held text, and the check runs again
    update public.listing_checks set verdict = null, decided_at = null, created_at = now() where listing_id = old.id;
    return new;
  end if;

  -- 108: a published listing gets a word that is not on the platform's lists in one of the other fields: the whole listing waits again,
  -- as a new one does, until it has been read.
  if exists (select 1 from (values
       (new.commodity is distinct from old.commodity,             'commodity',       new.commodity),
       (new.unit is distinct from old.unit,                       'unit',            new.unit),
       (new.origin is distinct from old.origin,                   'place',           new.origin),
       (new.destination is distinct from old.destination,         'place',           new.destination),
       (new.price_unit is distinct from old.price_unit,           'unit',            new.price_unit),
       (new.price_reference is distinct from old.price_reference, 'price_reference', new.price_reference)) f(changed, field, v)
      where f.changed and not public.listing_value_known(f.field, f.v)) then
    insert into public.listing_checks (listing_id, kind) values (old.id, 'new')
      on conflict (listing_id) do update set kind = 'new', verdict = null, decided_at = null, created_at = now(),
        pending_specification = null, pending_price_conditions = null, pending_notes = null;
    new.held := true;
    new.held_since := now();
    return new;
  end if;
  if not v_text then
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

create or replace function public.listing_check_texts(p_listing_id uuid)
returns table (owner_user_id uuid, kind text, texts text[], text_hash text)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select p.user_id, c.kind, x.texts, encode(sha256(convert_to(to_jsonb(x.texts)::text, 'UTF8')), 'hex')
    from public.listing_checks c
    join public.listings l on l.id = c.listing_id
    join public.profiles p on p.id = l.user_id
    cross join lateral (
      select array_remove(case when c.kind = 'edit'
                               then array[c.pending_specification, c.pending_price_conditions, c.pending_notes]
                               else array[l.specification, l.price_conditions, l.notes] end, null)
             || public.listing_other_texts(l) as texts) x
   where c.listing_id = p_listing_id and c.decided_at is null;
$function$;

create or replace function public.operator_checks_waiting()
returns table (listing_id uuid, reference_number text, kind text, commodity text, specification text, price_conditions text, notes text,
               other_text text, verdict text, created_at timestamptz, text_hash text)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  return query
    select c.listing_id, c.reference_number, c.kind, c.commodity, c.specification, c.price_conditions, c.notes,
           array_to_string(public.listing_other_texts(l), ' · '), c.verdict, c.created_at, t.text_hash
      from public.operator_listings_to_check() c          -- refuses anyone who is not an Operator, and hides a member on hold
      join public.listings l on l.id = c.listing_id
      cross join lateral public.listing_check_texts(c.listing_id) t
     order by c.created_at;
end;
$function$;
revoke execute on function public.operator_checks_waiting() from public, anon;
grant execute on function public.operator_checks_waiting() to authenticated;

drop function if exists public.listing_edit_waits(public.listings, public.listings);
drop function if exists public.listing_offer(public.listings);
alter table public.listing_checks drop column if exists pending_offer;
alter table public.listing_checks drop column if exists pending_documents;
commit;
notify pgrst, 'reload schema';
