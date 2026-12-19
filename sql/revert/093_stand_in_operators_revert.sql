-- Revert of sql/093: the stand-in seats go away. The old profile-column trigger (sql/011) and the old purge (sql/053, with its activity-log step) come back.
-- Any Operator keeps role = 'operator' (every Operator is then equal, as before); only the seat names are lost.
-- Applied twice it changes nothing more.
begin;

-- A member on hold is put back as SUSPENDED (locked out, not deleted) before the 'removed' status goes away. The login ban, if any, must be lifted by hand.
do $unschedule$
begin
  if to_regprocedure('cron.unschedule(bigint)') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'purge-removed-members';
  end if;
end
$unschedule$;
alter table public.profiles disable trigger trg_protect_profile_columns;
update public.profiles set status = 'suspended' where status = 'removed';
alter table public.profiles enable trigger trg_protect_profile_columns;
alter policy listings_select on public.listings using (((user_id = (select public.current_profile_id())) OR (select public.is_operator())));
alter policy listings_update on public.listings using (((user_id = (select public.current_profile_id())) OR (select public.is_operator())));
alter policy listings_delete on public.listings using (((user_id = (select public.current_profile_id())) OR (select public.is_operator())));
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
              price_adjust_kind text, price_adjust numeric,
              documents text[])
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
      l.price_type, l.price_reference, l.price_direction, l.price_adjust_kind, l.price_adjust,
      -- 092: the names of the documents the seller ticked, for a Sell offer only (the same list, in the same order, as the new-listing
      -- e-mail, sql/008). A Buy request is never asked about documents and gets none. Names only, never a file.
      case when l.type = 'sell' then
        (select array_agg(dc.doc_type order by dc.doc_type) from public.document_checklist dc
          where dc.listing_id = l.id and dc.indicated = true)
      else null end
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
grant execute on function public.get_public_listings() to authenticated, service_role;
drop function if exists public.profile_on_hold_op(uuid);
drop function if exists public.profile_on_hold(uuid);
alter policy profiles_select on public.profiles using (((user_id = (select auth.uid())) OR (select public.is_operator())));
alter policy profiles_update on public.profiles using (((user_id = (select auth.uid())) OR (select public.is_operator())));
alter policy activity_log_select on public.activity_log using ((select public.is_operator()));
drop trigger if exists trg_seats_cap on public.profiles;
drop function if exists public.trg_operator_seats();
drop function if exists public.soft_remove_member(uuid);
drop function if exists public.restore_member(uuid);
drop function if exists public.purge_removed_members();
alter table public.profiles drop constraint if exists profiles_status_check;
alter table public.profiles add constraint profiles_status_check check (status in ('pending','approved','rejected','suspended'));
alter table public.profiles drop column if exists removed_at;
alter table public.profiles drop column if exists removed_by;
alter table public.profiles drop column if exists appointed_by;
alter table public.profiles drop column if exists removed_prev_status;

drop trigger if exists trg_activity_log_immutable on public.activity_log;
drop trigger if exists trg_protect_admin_profile on public.profiles;

create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Exempt only a direct database connection with NO end-user session.
  --
  -- The test is auth.uid() IS NULL, deliberately NOT a check on current_user:
  -- inside a SECURITY DEFINER function current_user is the function's OWNER
  -- (postgres), not the caller, so a role-name check here would exempt every
  -- caller — including a participant escalating their own role. Verified
  -- against a real Postgres: the role-name version let a participant become
  -- an operator; this version blocks it.
  --
  -- Why auth.uid() IS NULL is safe: every browser request carries a session,
  -- so auth.uid() is non-NULL for participants and operators alike. It is
  -- NULL only for the SQL Editor (which runs as postgres) and service_role
  -- jobs — both of which already have full database access. An unauthenticated
  -- (anon) request cannot reach this trigger at all: anon holds no UPDATE
  -- grant on profiles, and profiles_update requires user_id = auth.uid().
  if auth.uid() is null then
    new.updated_at := now();
    return new;
  end if;

  if not public.is_operator() then
    new.role := old.role;
    new.status := old.status;
    new.user_id := old.user_id;
    -- Email follows auth.users and nothing else. The GUC is set only inside
    -- sync_profile_email_from_auth(), for the duration of that one statement.
    if coalesce(current_setting('jericho.email_sync', true), '') <> 'on' then
      new.email := old.email;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.purge_orphaned_activity()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_activity integer;
  v_notifications integer;
  v_mail integer;
  v_total integer;
begin
  -- Operators only, and only Operators who are still active (sql/026).
  if not exists (select 1 from public.profiles p
                  where p.id = public.current_profile_id()
                    and p.role = 'operator'
                    and p.status = 'approved') then
    raise exception 'Operators only' using errcode = '42501';
  end if;

  -- 1. The audit trail. Unchanged from 021.
  delete from public.activity_log a
   where a.user_id is null
     and (
       (jsonb_exists(a.details, 'profile_id')
         and not exists (select 1 from public.profiles p
                          where p.id = (a.details->>'profile_id')::uuid))
       or
       (jsonb_exists(a.details, 'listing_id')
         and not exists (select 1 from public.listings l
                          where l.id = (a.details->>'listing_id')::uuid))
     );
  get diagnostics v_activity = row_count;

  -- 2. The Operator feed. Unchanged from 023.
  delete from public.notifications n
   where n.related_id is not null
     and not exists (select 1 from public.listings l where l.id = n.related_id)
     and not exists (select 1 from public.profiles p where p.id = n.related_id)
     and not exists (select 1 from public.messages m where m.id = n.related_id);
  get diagnostics v_notifications = row_count;

  -- 3. Mail that was never going to reach anybody. New in 027.
  delete from public.email_outbox e
   where e.sent_at is null
     and (e.to_email like 'myplatform-e2e-%'
       or e.to_email like 'jericho-e2e-%'
       or e.to_email like '%@example.invalid'
       or e.to_email like '%@example.com'
       or e.to_email like '%@example.org'
       or e.to_email like '%@example.net');
  get diagnostics v_mail = row_count;

  v_total := v_activity + v_notifications + v_mail;

  insert into public.activity_log (user_id, action, details)
    values (public.current_profile_id(), 'activity_log_purged',
            jsonb_build_object('rows_removed', v_total,
                               'activity_log', v_activity,
                               'notifications', v_notifications,
                               'test_mail', v_mail));

  return v_total;
end;
$$;

drop function if exists public.trg_activity_log_immutable();
drop function if exists public.trg_protect_admin_profile();
drop function if exists public.appoint_stand_in(uuid, text);
drop function if exists public.demote_stand_in(uuid);
drop function if exists public.authorize_member_delete(uuid);
drop function if exists public.authorize_recovery_link(text);
drop function if exists public.caller_operator_rank();

drop index if exists public.profiles_one_admin;
drop index if exists public.profiles_one_senior;
drop index if exists public.profiles_one_junior;
alter table public.profiles drop constraint if exists profiles_operator_tier_check;
alter table public.profiles drop column if exists operator_tier;

commit;
