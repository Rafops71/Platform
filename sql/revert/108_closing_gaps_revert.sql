-- Revert of sql/108: every function and policy as it was before (sql/096, 093, 090, 099, 106, 014, 094), and the two foreign keys delete again.
-- operator_id and created_by stay nullable: rows whose Operator is gone may already exist.
begin;
drop index if exists public.profiles_email_lower_key;
drop trigger if exists trg_fix_message_facts on public.messages;
drop function if exists public.trg_message_facts();
create or replace function public.protect_profile_columns()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_actor  integer;
  v_target integer;
begin
  -- A direct database connection with NO end-user session is exempt (see sql/011 for why this is auth.uid() and not current_user).
  if auth.uid() is null then
    new.updated_at := now();
    return new;
  end if;

  -- The stand-in functions below set this for the one statement they run, after checking who is asking (same pattern as jericho.email_sync).
  -- A signed-in caller has no SQL surface to set it: only RPCs to functions that exist.
  if coalesce(current_setting('myplatform.stand_in_change', true), '') = 'on' then
    new.updated_at := now();
    return new;
  end if;

  -- The reason for a hold is written only by soft_remove_member() and cleared only by restore_member(), by nobody's direct UPDATE.
  if new.removed_reason is distinct from old.removed_reason then
    raise exception 'The reason for a hold is set only through the delete and restore functions' using errcode = '42501';
  end if;

  v_actor := public.caller_operator_rank();

  -- 'removed' is entered and left only through soft_remove_member() / restore_member(), by nobody's direct UPDATE.
  if (new.status = 'removed') is distinct from (old.status = 'removed') then
    if v_actor = 0 then
      new.status := old.status;
    else
      raise exception 'A member is removed or restored only through the delete and restore functions' using errcode = '42501';
    end if;
  end if;

  if v_actor = 0 then
    new.role := old.role;
    new.status := old.status;
    new.user_id := old.user_id;
    new.operator_tier := old.operator_tier;
    if coalesce(current_setting('jericho.email_sync', true), '') <> 'on' then
      new.email := old.email;
    end if;
    new.updated_at := now();
    return new;
  end if;

  -- An Operator, whatever the seat.
  if new.role is distinct from old.role or new.operator_tier is distinct from old.operator_tier then
    raise exception 'Operator seats change only through appoint_stand_in() and demote_stand_in()' using errcode = '42501';
  end if;

  if old.user_id is distinct from auth.uid() then
    v_target := case when old.role = 'operator'
                     then (case old.operator_tier when 'admin' then 3 when 'senior' then 2 else 1 end)
                     else 0 end;
    if v_target >= v_actor then
      raise exception 'You cannot change an account of your own rank or above' using errcode = '42501';
    end if;
    -- a senior changes only the junior they appointed; any other Operator seat is the admin's
    if v_target = 1 and v_actor = 2 and old.appointed_by is distinct from public.current_profile_id() then
      raise exception 'You can only act on the junior stand-in you appointed' using errcode = '42501';
    end if;
  elsif new.status is distinct from old.status then
    raise exception 'An Operator cannot change their own status' using errcode = '42501';
  end if;

  new.updated_at := now();
  return new;
end;
$function$;

create or replace function public.authorize_recovery_link(p_email text)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_actor  integer := public.caller_operator_rank();
  v_t      public.profiles%rowtype;
  v_trank  integer;
begin
  if v_actor < 1 then
    raise exception 'Operators only' using errcode = '42501';
  end if;
  select * into v_t from public.profiles where lower(email) = lower(trim(p_email));
  if not found or (v_t.status = 'removed' and v_actor < 3) then
    return null;   -- a member on hold does not exist for anyone but the admin
  end if;
  v_trank := case when v_t.role <> 'operator' then 0
                  else (case v_t.operator_tier when 'admin' then 3 when 'senior' then 2 else 1 end) end;
  if v_trank = 3 or (v_trank > 0 and v_trank >= v_actor)
     or (v_trank = 1 and v_actor = 2 and v_t.appointed_by is distinct from public.current_profile_id()) then
    raise exception 'You cannot make a recovery link for that account' using errcode = '42501';
  end if;
  return v_t.id;
end;
$function$;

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
  if v_listing.id is null then
    return;
  end if;

  for v_other in
    select * from public.listings
    where id <> v_listing.id
      and type <> v_listing.type
      and lower(commodity) = lower(v_listing.commodity)
      and status not in ('archived','closed')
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
    from public.profiles p where p.role = 'operator' and p.status = 'approved';
  end loop;
end;
$function$;

create or replace function public.my_activity_export()
 RETURNS TABLE(occurred_at timestamp with time zone, category text, reference text, detail text, status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with me as (select public.current_profile_id() as id)

  select l.created_at, 'listing', l.reference_number,
         l.commodity || ' (' || l.type || ')', l.status
    from public.listings l, me
   where l.user_id = me.id

  union all

  select m.created_at, 'message_sent',
         coalesce(l.reference_number, ''), m.body, m.status
    from public.messages m
    left join public.listings l on l.id = m.listing_id, me
   where m.sender_id = me.id

  union all

  select m.created_at, 'message_received',
         coalesce(l.reference_number, ''), m.body, m.status
    from public.message_forward_log f
    join public.messages m on m.id = f.message_id
    left join public.listings l on l.id = m.listing_id, me
   where f.to_user_id = me.id

  union all

  select r.requested_at, 'document_request',
         coalesce(l.reference_number, ''), r.doc_type, r.status
    from public.document_requests r
    left join public.listings l on l.id = r.listing_id, me
   where r.participant_id = me.id

  union all

  select r.responded_at, 'document_response',
         coalesce(l.reference_number, ''), r.doc_type, r.status
    from public.document_requests r
    left join public.listings l on l.id = r.listing_id, me
   where r.participant_id = me.id and r.responded_at is not null

  union all

  select a.created_at, 'listing_renewed',
         coalesce(l.reference_number, ''), l.commodity, l.status
    from public.activity_log a
    left join public.listings l on l.id = (a.details ->> 'listing_id')::uuid, me
   where a.user_id = me.id and a.action = 'listing_renewed'

  union all

  select a.created_at, 'profile_change', '',
         case
           when a.action = 'profile_updated'
             then 'Fields changed: ' || coalesce(
                    (select string_agg(value, ', ' order by value)
                       from jsonb_array_elements_text(a.details -> 'fields') as t(value)),
                    'unknown')
           when a.action = 'email_changed'
             then 'Email changed from ' || coalesce(a.details ->> 'from', '?') ||
                  ' to ' || coalesce(a.details ->> 'to', '?')
           when a.action = 'password_changed' then 'Password changed'
           else a.action
         end,
         a.action
    from public.activity_log a, me
   where a.user_id = me.id
     and a.action in ('profile_updated', 'email_changed', 'password_changed')

  order by 1 desc;
$function$;

create or replace function public.keep_forwarded_messages()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into public.kept_messages (forward_id, message_id, sender_id, sender_name, sender_company, receiver_id, receiver_name,
                                    receiver_company, listing_ref, commodity, subject, body, translation, translation_lang,
                                    written_at, forwarded_at)
  select f.id, m.id, s.id, concat_ws(' ', s.first_name, s.last_name), s.company, r.id, concat_ws(' ', r.first_name, r.last_name),
         r.company, l.reference_number, l.commodity, m.subject, m.body, f.translation, f.translation_lang, m.created_at, f.sent_at
    from public.message_forward_log f
    join public.messages m on m.id = f.message_id
    join public.profiles s on s.id = m.sender_id
    join public.profiles r on r.id = f.to_user_id
    left join public.listings l on l.id = m.listing_id
   where m.sender_id = old.id or f.to_user_id = old.id or f.operator_id = old.id
  on conflict (forward_id) do nothing;
  return old;
end;
$function$;

create or replace function public.trg_notify_saved_search_matches()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_region text := case when new.type = 'sell' then new.origin else new.destination end;
  v_qty    text := case when new.quantity is null then null else trim_scale(new.quantity)::text end;
  v_told   uuid[];
  rec      record;
begin
  -- The view's gate: closed and archived listings are never shown.
  if new.status in ('archived', 'closed') then
    return new;
  end if;

  -- A failure here must never stop a member from publishing: the notice is lost, the listing is not.
  begin
  with told as (
  insert into public.notifications (user_id, type, message, related_id, payload)
  select distinct on (p.id)
         p.id,
         'saved_search_match',
         'New listing matches your alert "' ||
           coalesce(nullif(concat_ws(' · ',
             s.commodity, s.quality,
             case s.listing_type when 'sell' then 'Sell Offer' when 'buy' then 'Buy Request' end,
             s.region, s.incoterm), ''), 'Every listing') || '"' || E'\n' ||
           concat_ws(' · ', new.reference_number, new.commodity,
                     concat_ws(' ', v_qty, new.unit), new.incoterm),
         new.id,
         jsonb_build_object(
           'search', jsonb_build_object('commodity', s.commodity, 'listing_type', s.listing_type,
                                        'region', s.region, 'listing_status', s.listing_status,
                                        'incoterm', s.incoterm, 'quality', s.quality),
           'listing', jsonb_build_object('reference_number', new.reference_number, 'commodity', new.commodity,
                                         'quantity', new.quantity, 'unit', new.unit, 'incoterm', new.incoterm))
    from public.saved_searches s
    join public.profiles p on p.id = s.user_id
   where p.status = 'approved'
     and p.role = 'participant'
     and p.id <> new.user_id
     and (not exists (select 1 from public.terms_versions)
          or exists (select 1 from public.terms_acceptances a
                      where a.profile_id = p.id and a.signed_name is not null))
     and public.alert_matches(s, new, v_region)
   order by p.id, s.created_at, s.id
  on conflict do nothing
  returning user_id)
  select coalesce(array_agg(user_id), '{}') into v_told from told;
  exception when others then
    raise warning 'saved-search match notices for listing % were not written: %', new.reference_number, sqlerrm;
    return new;
  end;

  -- One email for this listing to each member just told, when one of the alerts it matches has its email on. The oldest such alert
  -- is the one the "Stop emails" link switches off. Its own block: a mail that cannot be written leaves the notice in place.
  begin
  for rec in
    select distinct on (p.id) au.email, public.norm_lang(p.language) as lang, s.stop_token
      from public.saved_searches s
      join public.profiles p on p.id = s.user_id
      join auth.users au on au.id = p.user_id
     where p.id = any(v_told) and s.email and au.email is not null
       and public.alert_matches(s, new, v_region)
     order by p.id, s.created_at, s.id
  loop
    insert into public.email_outbox (to_email, subject, body_text, body_html, related_listing_id)
    select rec.email, t.subject,
           replace(replace(replace(t.body_text, '{{ref}}', new.reference_number), '{{sign_in}}', c.site), '{{stop}}', c.site || '?stop-alert=' || rec.stop_token),
           replace(replace(replace(t.body_html, '{{ref}}', new.reference_number), '{{sign_in}}', c.site), '{{stop}}', c.site || '?stop-alert=' || rec.stop_token),
           new.id
      from public.email_templates t, (select 'https://app.myplatform.trade/index.html'::text as site) c
     where t.template_key = 'alert_match' and t.lang = rec.lang;
  end loop;
  exception when others then
    raise warning 'alert emails for listing % were not queued: %', new.reference_number, sqlerrm;
  end;

  return new;
end;
$function$;

create or replace function public.hold_new_listing()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is not null and not public.is_operator() then
    new.held := true;
    new.held_since := now();
  end if;
  return new;
end;
$function$;

create or replace function public.divert_listing_edit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

create or replace function public.block_listing_contacts()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'INSERT'
     or new.specification is distinct from old.specification
     or new.price_conditions is distinct from old.price_conditions
     or new.notes is distinct from old.notes then
    if (tg_op = 'INSERT' or new.specification is distinct from old.specification) and public.text_has_contact_details(new.specification)
       or (tg_op = 'INSERT' or new.price_conditions is distinct from old.price_conditions) and public.text_has_contact_details(new.price_conditions)
       or (tg_op = 'INSERT' or new.notes is distinct from old.notes) and public.text_has_contact_details(new.notes) then
      raise exception 'Contact details are not allowed. The Operator connects you.' using errcode = 'CD001';
    end if;
  end if;
  return new;
end;
$function$;

drop function if exists public.operator_decide_listing_check(uuid, boolean, text);
drop function if exists public.operator_checks_waiting();
drop function if exists public.listing_check_record(uuid, text, text);
drop function if exists public.listing_check_texts(uuid);
drop function if exists public.listing_other_texts(public.listings);
drop function if exists public.listing_value_known(text, text);
drop function if exists public.issued_reference(text, text);

alter policy activity_log_select on public.activity_log
  using ((select is_operator()) and (action <> 'member_restored' or (select caller_operator_rank()) = 3));
alter policy candidate_recs_operator_select on public.candidate_recommendations using ((select is_operator()));
alter policy document_requests_select on public.document_requests
  using (participant_id = (select current_profile_id()) or (select is_operator()));
alter policy matches_select on public.matches using ((select is_operator()));
alter policy message_forward_log_select on public.message_forward_log
  using (to_user_id = (select current_profile_id()) or (select is_operator()));
alter policy notifications_select on public.notifications
  using (user_id = (select current_profile_id()) or (select is_operator()));
alter policy terms_acceptances_select on public.terms_acceptances
  using (profile_id = (select current_profile_id()) or (select is_operator()));

alter table public.message_forward_log drop constraint if exists message_forward_log_operator_id_fkey;
alter table public.message_forward_log add constraint message_forward_log_operator_id_fkey
  foreign key (operator_id) references public.profiles(id) on delete cascade;
alter table public.invitations drop constraint if exists invitations_created_by_fkey;
alter table public.invitations add constraint invitations_created_by_fkey
  foreign key (created_by) references public.profiles(id) on delete cascade;
commit;
notify pgrst, 'reload schema';
