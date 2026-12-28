-- Reverts sql/111: both functions as sql/085 left them.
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
  new.updated_at := now();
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
    where status in ('available','negotiation')
      and coalesce(last_reminder_at, created_at) < now() - interval '30 days'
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
