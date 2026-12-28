-- 108: closing the gaps the review of 28 Dec 2026 found (owner's yes, 28 Dec 2026; docs/AGREED-2026-12-28-closing-gaps.md).
-- applied-probe: select exists (select 1 from pg_proc where proname = 'listing_check_texts')
--
-- WHAT. Nothing a member does through the app changes. The database now decides by itself what it used to take from the caller:
--   1 accounts   the e-mail address, the sign-in account, the hold and the appointment of a profile are written by the system only; one
--                address belongs to one profile; a recovery link is allowed by the account that signs in with the address.
--   2 listings   the "waiting" mark, the reference and the dates of a listing are the server's.
--   3 the check  every text field is looked at, not three. A value picked from the platform's own lists needs no reading; anything else is
--                read by the AI like the free text. The AI's answer, and an Operator's, counts only for the exact text that was read.
--   4 messages   a new message always starts in the Operator's queue, dated by the server.
--   5 holds      a member on hold leaves no trace for a stand-in in seven more places; a member's own activity list says no more than
--                the Mailbox does.
--   6 deletions  deleting an Operator's account no longer deletes the forwards and invitations they made.
-- Safe to run twice. Revert: sql/revert/108_closing_gaps_revert.sql. Proof: sql/tests/81_closing_gaps.sql.
begin;

-- ------------------------------------------------------------------ 1 accounts
create unique index if not exists profiles_email_lower_key on public.profiles (lower(email));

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

  -- 108: these belong to the account itself, whoever is asking. The address follows the sign-in account (sql/011) and nothing else; the
  -- hold and the appointment are written only by the functions above. A reference to a profile that is gone may be blanked.
  new.id := old.id;
  new.user_id := old.user_id;
  new.created_at := old.created_at;
  if coalesce(current_setting('jericho.email_sync', true), '') <> 'on' then
    new.email := old.email;
  end if;
  new.removed_at := old.removed_at;
  new.removed_prev_status := old.removed_prev_status;
  if new.removed_by is not null or exists (select 1 from public.profiles x where x.id = old.removed_by) then
    new.removed_by := old.removed_by;
  end if;
  if new.appointed_by is not null or exists (select 1 from public.profiles x where x.id = old.appointed_by) then
    new.appointed_by := old.appointed_by;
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
    new.operator_tier := old.operator_tier;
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
  -- 108: the account is the one that SIGNS IN with this address, not whichever profile shows it.
  select p.* into v_t
    from public.profiles p join auth.users u on u.id = p.user_id
   where lower(u.email) = lower(trim(p_email));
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

-- ------------------------------------------------------------------ 2 and 3 listings and their check
-- Is this value one the platform itself offers? The lists are the ones in js/utils.js and app.html (npm run check:listing-values
-- fails if they part); commodities are the platform's own table. Capital letters do not matter. Nothing written is nothing to read.
create or replace function public.listing_value_known(p_field text, p_value text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select case
    when coalesce(btrim(p_value), '') = '' then true
    when p_field = 'commodity' then exists (select 1 from public.commodities c where lower(c.name) = lower(p_value))
    when p_field = 'unit' then lower(p_value) in (select lower(x) from unnest(array[
      'Barrels', 'Bushels', 'Cubic meters', 'Dry Metric Ton Units (DMTU)', 'Gallons', 'Grams', 'Kilograms', 'Liters',
      'Metric tons', 'Ounces', 'Pounds']) x)
    when p_field = 'price_reference' then lower(p_value) in (select lower(x) from unnest(array[
      'LME', 'LBMA (gold)', 'Brent', 'WTI', 'Shanghai exchange (SHFE)', 'Platts']) x)
    when p_field = 'place' then lower(p_value) in (select lower(x) from unnest(array[
      'Afghanistan', 'Åland Islands', 'Albania', 'Algeria', 'American Samoa', 'Andorra', 'Angola', 'Anguilla', 'Antarctica',
      'Antigua and Barbuda', 'Argentina', 'Armenia', 'Aruba', 'Australia', 'Austria', 'Azerbaijan', 'Bahamas', 'Bahrain',
      'Bangladesh', 'Barbados', 'Belarus', 'Belgium', 'Belize', 'Benin', 'Bermuda', 'Bhutan', 'Bolivia',
      'Bonaire, Sint Eustatius and Saba', 'Bosnia and Herzegovina', 'Botswana', 'Bouvet Island', 'Brazil',
      'British Indian Ocean Territory', 'Brunei', 'Bulgaria', 'Burkina Faso', 'Burundi', 'Cabo Verde', 'Cambodia',
      'Cameroon', 'Canada', 'Cayman Islands', 'Central African Republic', 'Chad', 'Chile', 'China', 'Christmas Island',
      'Cocos (Keeling) Islands', 'Colombia', 'Comoros', 'Congo (Democratic Republic of the)', 'Congo (Republic of the)',
      'Cook Islands', 'Costa Rica', 'Cote d''Ivoire', 'Croatia', 'Cuba', 'Curaçao', 'Cyprus', 'Czechia', 'Denmark',
      'Djibouti', 'Dominica', 'Dominican Republic', 'Ecuador', 'Egypt', 'El Salvador', 'Equatorial Guinea', 'Eritrea',
      'Estonia', 'Eswatini', 'Ethiopia', 'Falkland Islands (Malvinas)', 'Faroe Islands', 'Fiji', 'Finland', 'France',
      'French Guiana', 'French Polynesia', 'French Southern Territories', 'Gabon', 'Gambia', 'Georgia', 'Germany', 'Ghana',
      'Gibraltar', 'Greece', 'Greenland', 'Grenada', 'Guadeloupe', 'Guam', 'Guatemala', 'Guernsey', 'Guinea',
      'Guinea-Bissau', 'Guyana', 'Haiti', 'Heard Island and McDonald Islands', 'Honduras', 'Hong Kong', 'Hungary',
      'Iceland', 'India', 'Indonesia', 'Iran', 'Iraq', 'Ireland', 'Isle of Man', 'Israel', 'Italy', 'Jamaica', 'Japan',
      'Jersey', 'Jordan', 'Kazakhstan', 'Kenya', 'Kiribati', 'Kosovo', 'Kuwait', 'Kyrgyzstan', 'Laos', 'Latvia', 'Lebanon',
      'Lesotho', 'Liberia', 'Libya', 'Liechtenstein', 'Lithuania', 'Luxembourg', 'Macao', 'Madagascar', 'Malawi',
      'Malaysia', 'Maldives', 'Mali', 'Malta', 'Marshall Islands', 'Martinique', 'Mauritania', 'Mauritius', 'Mayotte',
      'Mexico', 'Micronesia', 'Moldova', 'Monaco', 'Mongolia', 'Montenegro', 'Montserrat', 'Morocco', 'Mozambique',
      'Myanmar', 'Namibia', 'Nauru', 'Nepal', 'Netherlands', 'New Caledonia', 'New Zealand', 'Nicaragua', 'Niger',
      'Nigeria', 'Niue', 'Norfolk Island', 'North Korea', 'North Macedonia', 'Northern Mariana Islands', 'Norway', 'Oman',
      'Pakistan', 'Palau', 'Palestine', 'Panama', 'Papua New Guinea', 'Paraguay', 'Peru', 'Philippines', 'Pitcairn',
      'Poland', 'Portugal', 'Puerto Rico', 'Qatar', 'Réunion', 'Romania', 'Russia', 'Rwanda', 'Saint Barthélemy',
      'Saint Helena, Ascension and Tristan da Cunha', 'Saint Kitts and Nevis', 'Saint Lucia', 'Saint Martin (French part)',
      'Saint Pierre and Miquelon', 'Saint Vincent and the Grenadines', 'Samoa', 'San Marino', 'Sao Tome and Principe',
      'Saudi Arabia', 'Senegal', 'Serbia', 'Seychelles', 'Sierra Leone', 'Singapore', 'Sint Maarten (Dutch part)',
      'Slovakia', 'Slovenia', 'Solomon Islands', 'Somalia', 'South Africa', 'South Georgia and the South Sandwich Islands',
      'South Korea', 'South Sudan', 'Spain', 'Sri Lanka', 'Sudan', 'Suriname', 'Svalbard and Jan Mayen', 'Sweden',
      'Switzerland', 'Syria', 'Taiwan', 'Tajikistan', 'Tanzania', 'Thailand', 'Timor-Leste', 'Togo', 'Tokelau', 'Tonga',
      'Trinidad and Tobago', 'Tunisia', 'Turkey', 'Turkmenistan', 'Turks and Caicos Islands', 'Tuvalu', 'Uganda', 'Ukraine',
      'United Arab Emirates', 'United Kingdom', 'United States', 'United States Minor Outlying Islands', 'Uruguay',
      'Uzbekistan', 'Vanuatu', 'Vatican City', 'Venezuela', 'Vietnam', 'Virgin Islands, British', 'Virgin Islands, U.S.',
      'Wallis and Futuna', 'Western Sahara', 'Yemen', 'Zambia', 'Zimbabwe']) x)
    else false
  end;
$function$;
revoke execute on function public.listing_value_known(text, text) from public, anon, authenticated;

-- The other text fields of a listing that hold something not on those lists, one line each.
create or replace function public.listing_other_texts(l public.listings)
returns text[]
language sql
stable
security definer
set search_path to 'public'
as $function$
  select array_remove(array[
    case when not public.listing_value_known('commodity', l.commodity) then l.commodity end,
    case when not public.listing_value_known('unit', l.unit) then l.unit end,
    case when not public.listing_value_known('place', l.origin) then l.origin end,
    case when not public.listing_value_known('place', l.destination) then l.destination end,
    case when not public.listing_value_known('unit', l.price_unit) then l.price_unit end,
    case when not public.listing_value_known('price_reference', l.price_reference) then l.price_reference end], null);
$function$;
revoke execute on function public.listing_other_texts(public.listings) from public, anon, authenticated;

-- What is waiting to be read for one listing, with a fingerprint of exactly that text.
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
revoke execute on function public.listing_check_texts(uuid) from public, anon, authenticated;
grant execute on function public.listing_check_texts(uuid) to service_role;

-- The verdict with the fingerprint of the text it is about. If the text is no longer that text, nothing is recorded and it still waits.
-- (The form without a fingerprint stays for the test suites and the function of before; only the server can call either.)
create or replace function public.listing_check_record(p_listing_id uuid, p_verdict text, p_text_hash text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  -- The listing first, as an edit does: an edit under way finishes before the text is compared, and a later one waits.
  perform 1 from public.listings where id = p_listing_id for update;
  if not exists (select 1 from public.listing_check_texts(p_listing_id) t where t.text_hash = p_text_hash) then
    return (select case when decided_at is null then 'held' when verdict = 'clear' then 'published' else 'refused' end
              from public.listing_checks where listing_id = p_listing_id);
  end if;
  return public.listing_check_record(p_listing_id, p_verdict);
end;
$function$;
revoke execute on function public.listing_check_record(uuid, text, text) from public, anon, authenticated;
grant execute on function public.listing_check_record(uuid, text, text) to service_role;

-- The Operator's list, with that fingerprint and the other text fields; and the Operator's decision, which carries it back.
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
  perform public.operator_decide_listing_check(p_listing_id, p_approve);
end;
$function$;
revoke execute on function public.operator_decide_listing_check(uuid, boolean, text) from public, anon;
grant execute on function public.operator_decide_listing_check(uuid, boolean, text) to authenticated;

-- The reference: the one next_reference() just gave out, or a new one. Never one the caller made up, and never one already used.
create or replace function public.issued_reference(p_type text, p_reference text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  m text[] := regexp_match(coalesce(p_reference, ''), '^((SELL|BUY)-[0-9]{2})-([0-9]{3,9})$');
begin
  if p_type not in ('sell', 'buy') then return p_reference; end if;   -- the table's own check refuses the row
  if m is not null and m[2] = upper(p_type)
     and exists (select 1 from public.reference_counters c where c.key = m[1] and c.last_value >= m[3]::int)
     and not exists (select 1 from public.listings l where l.reference_number = p_reference)
     and not exists (select 1 from public.deals d where d.listing_ref = p_reference)
     and not exists (select 1 from public.kept_messages k where k.listing_ref = p_reference) then
    return p_reference;
  end if;
  loop
    p_reference := public.next_reference(p_type);
    exit when not exists (select 1 from public.listings l where l.reference_number = p_reference);
  end loop;
  return p_reference;
end;
$function$;
revoke execute on function public.issued_reference(text, text) from public, anon, authenticated;

create or replace function public.hold_new_listing()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is null then return new; end if;
  -- 108: the server's clock and the server's reference, whoever is signed in.
  new.created_at := now();
  new.updated_at := now();
  new.last_reminder_at := null;
  new.reference_number := public.issued_reference(new.type, new.reference_number);
  if not public.is_operator() then
    new.held := true;
    new.held_since := now();
    if new.status is distinct from 'closed' then new.status := 'available'; end if;
  end if;
  return new;
end;
$function$;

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

-- The instant refusal of an e-mail address, a web address or a phone number: every text field, not three.
create or replace function public.block_listing_contacts()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_new text[] := array[new.specification, new.price_conditions, new.notes, new.commodity, new.unit, new.origin, new.destination,
                        new.price_unit, new.price_reference];
  v_old text[];
begin
  if tg_op = 'UPDATE' then
    v_old := array[old.specification, old.price_conditions, old.notes, old.commodity, old.unit, old.origin, old.destination,
                   old.price_unit, old.price_reference];
  end if;
  for i in 1 .. array_length(v_new, 1) loop
    if (tg_op = 'INSERT' or v_new[i] is distinct from v_old[i]) and public.text_has_contact_details(v_new[i]) then
      raise exception 'Contact details are not allowed. The Operator connects you.' using errcode = 'CD001';
    end if;
  end loop;
  return new;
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
           replace(replace(replace(t.body_html, '{{ref}}', replace(replace(replace(new.reference_number, '&', '&amp;'), '<', '&lt;'), '>', '&gt;')), '{{sign_in}}', c.site), '{{stop}}', c.site || '?stop-alert=' || rec.stop_token),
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

-- ------------------------------------------------------------------ 4 messages
create or replace function public.trg_message_facts()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is null then return new; end if;
  new.created_at := now();
  if not public.is_operator() then
    new.status := 'pending_review';
    new.reviewed_at := null;
  end if;
  return new;
end;
$function$;
drop trigger if exists trg_fix_message_facts on public.messages;
create trigger trg_fix_message_facts before insert on public.messages for each row execute function public.trg_message_facts();

-- ------------------------------------------------------------------ 5 holds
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

  -- 108: what a member may know of a message they sent, exactly as my_sent_messages() (Item 138): "sent" or "replied".
  select m.created_at, 'message_sent',
         coalesce(l.reference_number, ''), m.body, case when m.status = 'replied' then 'replied' else 'sent' end
    from public.messages m
    left join public.listings l on l.id = m.listing_id, me
   where m.sender_id = me.id and m.status <> 'denied'

  union all

  -- 108: a message whose sender is on hold keeps its line and loses its text, as in the Mailbox (Item 167).
  select m.created_at, 'message_received',
         coalesce(l.reference_number, ''),
         case when public.profile_on_hold(m.sender_id) then null else m.body end,
         case when public.profile_on_hold(m.sender_id) then 'unavailable' else 'forwarded' end
    from public.message_forward_log f
    join public.messages m on m.id = f.message_id
    left join public.listings l on l.id = m.listing_id, me
   where f.to_user_id = me.id and m.status <> 'denied'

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

alter policy activity_log_select on public.activity_log
  using ((select is_operator())
         and ((select caller_operator_rank()) = 3
              or (action <> 'member_restored'
                  and not (action = 'user_status_changed'
                           and coalesce('removed' in (details ->> 'from', details ->> 'to'), false))
                  and not (select profile_on_hold_stand_in(user_id)))));
alter policy candidate_recs_operator_select on public.candidate_recommendations
  using ((select is_operator()) and not (select profile_on_hold_stand_in(referrer_id)));
alter policy document_requests_select on public.document_requests
  using (participant_id = (select current_profile_id())
         or ((select is_operator()) and not (select profile_on_hold_stand_in(participant_id))));
alter policy matches_select on public.matches
  using ((select is_operator())
         and ((select caller_operator_rank()) = 3
              or (exists (select 1 from public.listings l where l.id = matches.listing_a_id)
                  and exists (select 1 from public.listings l where l.id = matches.listing_b_id))));
alter policy message_forward_log_select on public.message_forward_log
  using ((to_user_id = (select current_profile_id()) or (select is_operator()))
         and not (select message_hidden_from_caller(message_id)));
alter policy notifications_select on public.notifications
  using (user_id = (select current_profile_id())
         or ((select is_operator()) and not (select profile_on_hold_stand_in(user_id))));
alter policy terms_acceptances_select on public.terms_acceptances
  using (profile_id = (select current_profile_id())
         or ((select is_operator()) and not (select profile_on_hold_stand_in(profile_id))));

-- ------------------------------------------------------------------ 6 deletions
alter table public.message_forward_log alter column operator_id drop not null;
alter table public.message_forward_log drop constraint if exists message_forward_log_operator_id_fkey;
alter table public.message_forward_log add constraint message_forward_log_operator_id_fkey
  foreign key (operator_id) references public.profiles(id) on delete set null;
alter table public.invitations alter column created_by drop not null;
alter table public.invitations drop constraint if exists invitations_created_by_fkey;
alter table public.invitations add constraint invitations_created_by_fkey
  foreign key (created_by) references public.profiles(id) on delete set null;

-- The forwards an Operator made now stay where they are, so they need no kept copy.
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
   where m.sender_id = old.id or f.to_user_id = old.id
  on conflict (forward_id) do nothing;
  return old;
end;
$function$;

commit;
notify pgrst, 'reload schema';
