-- 104: no introduction without a signed commission agreement on record (owner's yes, 28 Dec 2026; docs/AGREED-2026-12-28-stress-fixes.md,
-- fix 2).
-- applied-probe: select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'deals' and column_name = 'commission_signed_on')
--
-- WHY. A deal file could go straight to "Introduced", and nothing asked whether the commission agreement had been signed. The Terms
-- (section 8) and the Help page say introductions are made only after it.
-- WHAT. One new date on the deal file, and guard_deal_update() (body as sql/035) refuses "introduced", and the result "closed" (deal
-- done), without it. A deal that falls through still closes without a date. The date is kept in deal_history like every other answer.
-- Safe to run twice. Revert: sql/revert/104_commission_signed_revert.sql. Proof: sql/tests/77_commission_signed.sql.
begin;

alter table public.deals add column if not exists commission_signed_on date;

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

  -- Added by 104: no introduction, and no deal done, without the date the commission agreement was signed. A file that already stood
  -- there without a date (from before 104) is left alone.
  if new.commission_signed_on is null
     and (new.stage = 'introduced' or new.deal_result = 'closed')
     and (old.commission_signed_on is not null
          or not (old.introduced_at is not null or coalesce(old.deal_result, '') = 'closed')) then
    raise exception 'Enter the date the commission agreement was signed before recording the introduction.' using errcode = '22023';
  end if;
  -- One day of room: just after midnight in Brussels the server is still on yesterday's date.
  if new.commission_signed_on is distinct from old.commission_signed_on and new.commission_signed_on > current_date + 1 then
    raise exception 'The date the commission agreement was signed cannot be in the future.' using errcode = '22023';
  end if;

  foreach f in array array['stage','docs_match','docs_genuine','offer_real','deal_result','note','commission_signed_on',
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
