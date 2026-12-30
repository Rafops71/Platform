-- 123: a listing is not lost because an Operator account is removed at the moment it finds a match (Item 133).
-- applied-probe: select exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'generate_matches_for_listing' and p.prosrc ilike '%for key share of p%')
--
-- The same lock as sql/082, which explains it, on the one statement 082 did not reach: generate_matches_for_listing() writes its own notices to
-- the Operators. Seen on 30 Dec 2026 in a browser run: "notifications_user_id_fkey", and the listing was not saved.
-- One line is added to the function of sql/108 (marked 123). No data is changed. Revert: sql/revert/123_match_notice_lock_revert.sql.
-- Proof: scripts/sql-concurrency/fanout-lock.js, T5.
begin;

create or replace function public.generate_matches_for_listing(p_listing_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_listing public.listings%rowtype;
  v_other record;
  v_factors integer;
  v_score text;
begin
  select * into v_listing from public.listings where id = p_listing_id;
  -- 108: a listing not published yet, or a member on hold, makes no match and no notice.
  if v_listing.id is null or v_listing.held or public.profile_on_hold(v_listing.user_id) then
    return;
  end if;

  for v_other in
    select * from public.listings
    where id <> v_listing.id
      and type <> v_listing.type
      and lower(commodity) = lower(v_listing.commodity)
      and status not in ('archived','closed')
      and not held
      and not public.profile_on_hold(user_id)
  loop
    v_factors := 0;

    if v_listing.quantity is not null and v_other.quantity is not null
       and v_other.quantity between v_listing.quantity * 0.5 and v_listing.quantity * 2 then
      v_factors := v_factors + 1;
    end if;

    if v_listing.incoterm = v_other.incoterm then
      v_factors := v_factors + 1;
    end if;

    if coalesce(v_listing.origin, v_listing.destination) is not null
       and coalesce(v_other.origin, v_other.destination) is not null
       and lower(coalesce(v_other.origin, v_other.destination)) like
           '%' || lower(coalesce(v_listing.origin, v_listing.destination)) || '%'
    then
      v_factors := v_factors + 1;
    end if;

    v_score := case when v_factors >= 3 then 'high' when v_factors >= 1 then 'medium' else 'low' end;

    insert into public.matches (listing_a_id, listing_b_id, score, status)
      values (
        least(v_listing.id, v_other.id),
        greatest(v_listing.id, v_other.id),
        v_score, 'new'
      )
    on conflict (listing_a_id, listing_b_id) do update
      set score = excluded.score;

    -- Notify Operators only (Section 15: matches are Operator-visible only)
    insert into public.notifications (user_id, type, message, related_id)
    select p.id, 'match_found',
           'New ' || v_score || ' match for ' || v_listing.reference_number || ' / ' || v_other.reference_number,
           v_listing.id
    from public.profiles p where p.role = 'operator' and p.status = 'approved'
    for key share of p;   -- 123
  end loop;
end;
$function$;

commit;
