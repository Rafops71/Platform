-- 111: the 30-day reminder asks only about a listing that nobody has confirmed for 30 days (owner's yes, 28 Dec 2026; Item 194).
-- applied-probe: select position('updated_at < now()' in pg_get_functiondef('public.send_listing_reminders()'::regprocedure)) > 0
--
-- WHY. The reminder counted from the day a listing was posted, so a listing renewed yesterday was asked about too. Writing the date of the
-- reminder also counted as a change of the listing, which took away the "still available?" question the reminder had just announced.
-- WHAT
--   1. send_listing_reminders(): the same rule as the question in My Listings (isStaleListing in js/utils.js): Available, and not confirmed or
--      changed for 30 days; at most one reminder in 30 days. A listing in Negotiation cannot be renewed (Item 132), so it is not asked about.
--   2. protect_listing_columns(): writing only the date of a reminder, by this job or by the Operator's Remind button, leaves updated_at alone.
-- No data is changed. Safe to run twice. Revert: sql/revert/111_honest_reminders_revert.sql. Proof: sql/tests/84_honest_reminders.sql.
begin;

CREATE OR REPLACE FUNCTION public.protect_listing_columns()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_operator() then
    new.user_id := old.user_id;
    new.reference_number := old.reference_number;
    if new.status is distinct from old.status
       and new.status not in ('available','closed') then
      raise exception 'Participants may only set status to available or closed';
    end if;
  end if;
  -- 111: a reminder is not a sign of life from the owner. An update that writes only its date leaves the date of the last confirmation alone.
  if new.last_reminder_at is distinct from old.last_reminder_at
     and to_jsonb(new) - 'last_reminder_at' - 'updated_at' = to_jsonb(old) - 'last_reminder_at' - 'updated_at' then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.send_listing_reminders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_count integer := 0;
  v_listing record;
begin
  for v_listing in
    select * from public.listings
    where status = 'available'
      and updated_at < now() - interval '30 days'
      and (last_reminder_at is null or last_reminder_at < now() - interval '30 days')
  loop
    insert into public.notifications (user_id, type, message, related_id)
      values (v_listing.user_id, 'listing_reminder',
              'Your listing ' || v_listing.reference_number || ' is over 30 days old — please confirm it is still valid or remove it.',
              v_listing.id);
    update public.listings set last_reminder_at = now() where id = v_listing.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

commit;
