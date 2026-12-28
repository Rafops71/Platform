-- 110: an edit of a published listing waits as a whole (owner's choice, 28 Dec 2026; docs/AGREED-2026-12-28-whole-edit-waits.md, Item 190).
-- applied-probe: select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'listing_checks' and column_name = 'pending_offer')
--
-- WHY. Only the three free texts waited for approval; the rest of the same edit went live at once. A price edited from 9500 USD to 8700 EUR
-- showed "9500 EUR" until it was approved, and a change from a fixed to a reference price was refused by listings_price_shape.
-- WHAT
--   1. An edit with something to be read (a text, or a word that is not on the platform's lists) is kept whole in listing_checks: every field
--      of the offer, the date of its confirmation and the document ticks. The published offer stays as it was until the decision. An edit with nothing to
--      read (a quantity, a country on the list) goes live at once, as before. Closing and renewing are not edits of the offer.
--      A word of the member's own used to take the published listing off Browse until it was read (sql/108); now that edit waits too.
--   2. Saving the published offer again takes a waiting edit back.
--   3. my_pending_edit(): the member's own waiting edit, so that the form opens with it and not with the published offer.
--   4. The Operator's list carries the whole offer, published and waiting, and the fingerprint covers all of it.
-- No member's data is deleted. Safe to run twice. Revert: sql/revert/110_whole_edit_waits_revert.sql. Proof: sql/tests/83_whole_edit_waits.sql.
begin;

alter table public.listing_checks add column if not exists pending_offer jsonb;
alter table public.listing_checks add column if not exists pending_documents jsonb;

-- The fields that make up the offer, with their values.
create or replace function public.listing_offer(l public.listings)
returns jsonb
language sql
stable
set search_path to 'public'
as $function$
  select jsonb_object_agg(key, value) from jsonb_each(to_jsonb(l))
   where key = any (array['type', 'commodity', 'quantity', 'unit', 'specification', 'incoterm', 'origin', 'destination', 'price_conditions',
     'price_unit', 'currency', 'notes', 'poster_role', 'principal_kind', 'has_mandate', 'mandate_date', 'broker_via', 'docs_seen',
     'docs_showable', 'readiness', 'price_type', 'price_reference', 'price_direction', 'price_adjust_kind', 'price_adjust', 'truth_confirmed_at']);
$function$;
revoke all on function public.listing_offer(public.listings) from public, anon, authenticated;

-- Does this edit of a published listing hold something to be read?
create or replace function public.listing_edit_waits(o public.listings, n public.listings)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select (n.specification, n.price_conditions, n.notes) is distinct from (o.specification, o.price_conditions, o.notes)
      or (n.commodity is distinct from o.commodity and not public.listing_value_known('commodity', n.commodity))
      or (n.unit is distinct from o.unit and not public.listing_value_known('unit', n.unit))
      or (n.origin is distinct from o.origin and not public.listing_value_known('place', n.origin))
      or (n.destination is distinct from o.destination and not public.listing_value_known('place', n.destination))
      or (n.price_unit is distinct from o.price_unit and not public.listing_value_known('unit', n.price_unit))
      or (n.price_reference is distinct from o.price_reference and not public.listing_value_known('price_reference', n.price_reference));
$function$;
revoke all on function public.listing_edit_waits(public.listings, public.listings) from public, anon, authenticated;

create or replace function public.divert_listing_edit()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_old     jsonb;
  v_new     jsonb;
  v_changed jsonb;
begin
  if auth.uid() is null or public.is_operator() then
    -- The approval itself (release_listing_check): the two answers that enforce_listing_statements() keeps from everyone but the member
    -- are the member's own, given with the edit.
    if current_setting('myplatform.release_listing', true) = old.id::text then
      select (jsonb_populate_record(new, c.pending_offer)).readiness, (jsonb_populate_record(new, c.pending_offer)).truth_confirmed_at
        into new.readiness, new.truth_confirmed_at
        from public.listing_checks c where c.listing_id = old.id and c.pending_offer is not null;
    end if;
    return new;
  end if;
  -- 108: the "waiting" mark and the dates are never the member's to change.
  new.id := old.id;
  new.created_at := old.created_at;
  new.last_reminder_at := old.last_reminder_at;
  new.held := old.held;
  new.held_since := old.held_since;

  if old.held then
    -- not published yet: a new text or word replaces the held one, and the check runs again
    if (new.specification, new.price_conditions, new.notes, new.commodity, new.unit, new.origin, new.destination, new.price_unit, new.price_reference)
       is distinct from
       (old.specification, old.price_conditions, old.notes, old.commodity, old.unit, old.origin, old.destination, old.price_unit, old.price_reference) then
      update public.listing_checks set verdict = null, decided_at = null, created_at = now() where listing_id = old.id;
    end if;
    return new;
  end if;

  v_old := public.listing_offer(old);
  v_new := public.listing_offer(new);
  if not public.listing_edit_waits(old, new) then
    -- live at once; an edit that is waiting takes the same change along, so that its approval does not undo it
    select jsonb_object_agg(key, value) into v_changed from jsonb_each(v_new) where value is distinct from v_old -> key;
    if v_changed is not null then
      update public.listing_checks set pending_offer = pending_offer || v_changed
       where listing_id = old.id and kind = 'edit' and decided_at is null and pending_offer is not null;
    end if;
    return new;
  end if;

  insert into public.listing_checks (listing_id, kind, pending_specification, pending_price_conditions, pending_notes, pending_offer)
    values (old.id, 'edit', new.specification, new.price_conditions, new.notes, v_new)
    on conflict (listing_id) do update
      set kind = 'edit', pending_specification = excluded.pending_specification,
          pending_price_conditions = excluded.pending_price_conditions, pending_notes = excluded.pending_notes,
          pending_offer = excluded.pending_offer, verdict = null, decided_at = null, created_at = now();
  -- the published row does not change, so its own log line is not written: this is it
  insert into public.activity_log (user_id, action, details)
    values (public.current_profile_id(), 'listing_edited', jsonb_build_object('listing_id', old.id, 'reference_number', old.reference_number));
  return jsonb_populate_record(new, v_old);
end;
$function$;
revoke all on function public.divert_listing_edit() from public, anon, authenticated;

-- The form saved with nothing left to read: the edit that was waiting is taken back. The form always sends the specification; closing and
-- renewing never do. The name puts it before trg_hold_listing_edit.
create or replace function public.cancel_listing_edit()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is not null and not public.is_operator() and not old.held and not public.listing_edit_waits(old, new) then
    delete from public.listing_checks where listing_id = old.id and kind = 'edit' and decided_at is null;
  end if;
  return new;
end;
$function$;
revoke all on function public.cancel_listing_edit() from public, anon, authenticated;
drop trigger if exists trg_cancel_listing_edit on public.listings;
create trigger trg_cancel_listing_edit
  before update of specification on public.listings
  for each row execute function public.cancel_listing_edit();

-- The document ticks are saved right after the listing, in their own table: they wait with the edit they belong to.
create or replace function public.divert_document_ticks()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_listing uuid := case when tg_op = 'UPDATE' then old.listing_id else new.listing_id end;
  v_doc     text := case when tg_op = 'UPDATE' then old.doc_type else new.doc_type end;
begin
  if auth.uid() is null or public.is_operator() then return new; end if;
  update public.listing_checks c
     set pending_documents = coalesce(c.pending_documents, '{}') || jsonb_build_object(v_doc, new.indicated)
    from public.listings l
   where c.listing_id = v_listing and l.id = c.listing_id and l.user_id = public.current_profile_id()
     and c.kind = 'edit' and c.decided_at is null and c.pending_offer is not null;
  if not found then return new; end if;   -- nothing waits, or not theirs: the table's own rules decide
  if tg_op = 'UPDATE' then
    return old;
  end if;
  if exists (select 1 from public.document_checklist d where d.listing_id = v_listing and d.doc_type = v_doc) then
    return null;
  end if;
  new.indicated := false;   -- the row itself, unticked, so that the table's own list of documents is applied
  return new;
end;
$function$;
revoke all on function public.divert_document_ticks() from public, anon, authenticated;
drop trigger if exists trg_hold_document_ticks on public.document_checklist;
create trigger trg_hold_document_ticks
  before insert or update on public.document_checklist
  for each row execute function public.divert_document_ticks();

-- ------------------------------------------------------------------ the decision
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
  elsif c.pending_offer is null then   -- an edit from before sql/110
    update public.listings
       set specification = c.pending_specification, price_conditions = c.pending_price_conditions, notes = c.pending_notes
     where id = p_listing_id;
  else
    perform set_config('myplatform.release_listing', p_listing_id::text, true);
    update public.listings l
       set (type, commodity, quantity, unit, specification, incoterm, origin, destination, price_conditions, price_unit, currency, notes,
            poster_role, principal_kind, has_mandate, mandate_date, broker_via, docs_seen, docs_showable, readiness,
            price_type, price_reference, price_direction, price_adjust_kind, price_adjust, truth_confirmed_at)
         = (select p.type, p.commodity, p.quantity, p.unit, p.specification, p.incoterm, p.origin, p.destination, p.price_conditions, p.price_unit,
                   p.currency, p.notes, p.poster_role, p.principal_kind, p.has_mandate, p.mandate_date, p.broker_via, p.docs_seen,
                   p.docs_showable, p.readiness, p.price_type, p.price_reference, p.price_direction, p.price_adjust_kind, p.price_adjust,
                   p.truth_confirmed_at
              from jsonb_populate_record(l, c.pending_offer) p)
     where l.id = p_listing_id;
    perform set_config('myplatform.release_listing', '', true);
    insert into public.document_checklist (listing_id, doc_type, indicated)
      select p_listing_id, key, value::boolean from jsonb_each_text(coalesce(c.pending_documents, '{}'))
      on conflict (listing_id, doc_type) do update set indicated = excluded.indicated;
  end if;
  update public.listing_checks
     set verdict = 'clear', decided_at = now(), pending_specification = null, pending_price_conditions = null, pending_notes = null,
         pending_offer = null, pending_documents = null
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
     set verdict = 'contact', decided_at = now(), pending_specification = null, pending_price_conditions = null, pending_notes = null,
         pending_offer = null, pending_documents = null
   where listing_id = p_listing_id and decided_at is null;
$function$;
revoke all on function public.refuse_listing_check(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------ reading it
create or replace function public.listing_check_texts(p_listing_id uuid)
returns table (owner_user_id uuid, kind text, texts text[], text_hash text)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select p.user_id, c.kind, x.texts,
         encode(sha256(convert_to(jsonb_build_array(to_jsonb(x.texts), c.pending_offer, c.pending_documents)::text, 'UTF8')), 'hex')
    from public.listing_checks c
    join public.listings l on l.id = c.listing_id
    join public.profiles p on p.id = l.user_id
    cross join lateral (
      select array_remove(case when c.kind = 'edit'
                               then array[c.pending_specification, c.pending_price_conditions, c.pending_notes]
                               else array[l.specification, l.price_conditions, l.notes] end, null)
             || public.listing_other_texts(jsonb_populate_record(l, coalesce(c.pending_offer, '{}'))) as texts) x
   where c.listing_id = p_listing_id and c.decided_at is null;
$function$;
revoke execute on function public.listing_check_texts(uuid) from public, anon, authenticated;
grant execute on function public.listing_check_texts(uuid) to service_role;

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

-- The member's own waiting edit: {"offer": {...}, "documents": {...}}, or null when none waits.
create or replace function public.my_pending_edit(p_listing_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  select jsonb_build_object('offer', c.pending_offer, 'documents', coalesce(c.pending_documents, '{}'))
    from public.listing_checks c
    join public.listings l on l.id = c.listing_id
   where c.listing_id = p_listing_id and l.user_id = public.current_profile_id()
     and c.kind = 'edit' and c.decided_at is null and c.pending_offer is not null;
$function$;
revoke all on function public.my_pending_edit(uuid) from public, anon;
grant execute on function public.my_pending_edit(uuid) to authenticated;

commit;
notify pgrst, 'reload schema';
