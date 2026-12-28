-- Revert of sql/104: the deal file no longer asks for the date. guard_deal_update() goes back to sql/035. The column and the dates in it
-- stay: they are records, and nothing reads them any more.
begin;
create or replace function public.guard_deal_update()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_by uuid := public.current_profile_id();
  f text;
  o text; n text;
begin
  -- Who, which listing and when it opened are facts, not answers.
  -- The one change allowed to them is to NULL: that is the foreign key
  -- blanking a deleted member or listing, and refusing it made deleting a
  -- member silently keep their link (found by sql/tests/21 T11).
  new.id := old.id; new.listing_ref := old.listing_ref; new.opened_at := old.opened_at;
  if new.listing_id is not null then new.listing_id := old.listing_id; end if;
  if new.owner_id is not null then new.owner_id := old.owner_id; end if;
  if new.counterparty_id is not null then new.counterparty_id := old.counterparty_id; end if;

  -- Each stage's date is the server's clock, stamped once, the first time
  -- that stage is reached. A date sent by a browser is ignored. Reaching
  -- "introduced" without passing "agreed" stamps both.
  new.agreed_at := old.agreed_at; new.introduced_at := old.introduced_at; new.closed_at := old.closed_at;
  -- Closing straight from negotiating (it fell through) stamps neither.
  if new.stage in ('agreed','introduced') and new.agreed_at is null then new.agreed_at := now(); end if;
  if new.stage = 'introduced' and new.introduced_at is null then new.introduced_at := now(); end if;
  if new.stage = 'closed' and new.closed_at is null then new.closed_at := now(); end if;
  new.updated_at := now();

  foreach f in array array['stage','docs_match','docs_genuine','offer_real','deal_result','note',
                           'listing_id','owner_id','counterparty_id'] loop
    execute format('select ($1).%I::text, ($2).%I::text', f, f) into o, n using old, new;
    if o is distinct from n then
      insert into public.deal_history (deal_id, field, old_value, new_value, changed_by)
      values (old.id, f, o, n, v_by);
    end if;
  end loop;
  return new;
end;
$function$;

commit;
