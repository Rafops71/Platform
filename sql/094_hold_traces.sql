-- 094: a member on hold leaves no trace for anyone but the admin (owner, 19 Dec 2026, answer A; docs/AGREED-2026-12-19-stand-in-operators.md).
-- applied-probe: select exists (select 1 from pg_proc where proname = 'profile_on_hold_stand_in')
--
--   * profile_on_hold_op() now answers only the admin; the listing policies use profile_on_hold_stand_in(), which answers only a stand-in.
--   * member_scorecard, operator_listings_to_check, operator_decide_listing_check, operator_list_candidate_recommendations,
--     operator_invite_from_recommendation and messages_select skip a held member for every stand-in. Counts-only functions are unchanged.
--   * no e-mail row and no notification is ever stored for a member on hold, whoever asks, the admin included (a trigger on each table).

create or replace function public.profile_on_hold_stand_in(p_profile uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select (select public.caller_operator_rank()) in (1, 2) and public.profile_on_hold(p_profile);
$$;
revoke execute on function public.profile_on_hold_stand_in(uuid) from public, anon;
grant  execute on function public.profile_on_hold_stand_in(uuid) to authenticated, service_role;

create or replace function public.profile_on_hold_op(p_profile uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.caller_operator_rank() = 3 and public.profile_on_hold(p_profile);
$$;
revoke execute on function public.profile_on_hold_op(uuid) from public, anon;
grant  execute on function public.profile_on_hold_op(uuid) to authenticated, service_role;

alter policy listings_select on public.listings
  using ((user_id = (select current_profile_id()))
         or ((select is_operator()) and not (select public.profile_on_hold_stand_in(user_id))));
alter policy listings_update on public.listings
  using ((user_id = (select current_profile_id()))
         or ((select is_operator()) and not (select public.profile_on_hold_stand_in(user_id))));
alter policy listings_delete on public.listings
  using ((user_id = (select current_profile_id()))
         or ((select is_operator()) and not (select public.profile_on_hold_stand_in(user_id))));

-- ---------------------------------------------------------------- (1) member_scorecard
create or replace function public.member_scorecard(p_profile_id uuid default null)
returns table (
  profile_id        uuid,
  deals_as_poster   bigint,
  deals_as_other    bigint,
  introduced        bigint,
  closed_done       bigint,
  fell_through      bigint,
  docs_matched      bigint,
  docs_not_matched  bigint,
  docs_never_arrived bigint,
  docs_faulty       bigint,
  docs_false        bigint,
  offer_real        bigint,
  offer_did_not_happen bigint,
  offer_not_genuine bigint,
  last_activity     timestamptz
)
language plpgsql
stable security definer
set search_path to 'public'
as $function$
begin
  if not public.is_operator() then
    raise exception 'Operators only.' using errcode = '42501';
  end if;

  return query
    with sides as (
      select d.*, d.owner_id as member, 'poster'::text as side from public.deals d where d.owner_id is not null
      union all
      select d.*, d.counterparty_id, 'other' from public.deals d where d.counterparty_id is not null
    )
    select s.member,
           count(*) filter (where s.side = 'poster'),
           count(*) filter (where s.side = 'other'),
           count(*) filter (where s.introduced_at is not null),
           count(*) filter (where s.deal_result = 'closed'),
           count(*) filter (where s.deal_result = 'fell_through'),
           count(*) filter (where s.docs_match = 'matched'),
           count(*) filter (where s.docs_match = 'not_matched'),
           count(*) filter (where s.docs_match = 'never_arrived'),
           count(*) filter (where s.docs_genuine = 'faulty'),
           count(*) filter (where s.docs_genuine = 'false'),
           count(*) filter (where s.offer_real = 'real'),
           count(*) filter (where s.offer_real = 'did_not_happen'),
           count(*) filter (where s.offer_real = 'not_genuine'),
           max(s.updated_at)
      from sides s
     where (p_profile_id is null or s.member = p_profile_id)
       and (not public.profile_on_hold(s.member) or public.caller_operator_rank() = 3)
     group by s.member;
end;
$function$;

revoke execute on function public.member_scorecard(uuid) from public, anon;
grant  execute on function public.member_scorecard(uuid) to authenticated;

-- ------------------------------------------------- (2) operator_listings_to_check
create or replace function public.operator_listings_to_check()
returns table (listing_id uuid, reference_number text, kind text, commodity text, specification text,
               price_conditions text, notes text, verdict text, created_at timestamp with time zone)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if not public.is_operator() then
    raise exception 'Operators only' using errcode = '42501';
  end if;
  return query
    select c.listing_id, l.reference_number, c.kind, l.commodity,
           case when c.kind = 'edit' then c.pending_specification else l.specification end,
           case when c.kind = 'edit' then c.pending_price_conditions else l.price_conditions end,
           case when c.kind = 'edit' then c.pending_notes else l.notes end,
           c.verdict, c.created_at
      from public.listing_checks c
      join public.listings l on l.id = c.listing_id
     where c.decided_at is null
       and (c.verdict = 'doubtful' or c.created_at < now() - interval '5 minutes')
       and (not public.profile_on_hold(l.user_id) or public.caller_operator_rank() = 3)
     order by c.created_at;
end;
$function$;
revoke all on function public.operator_listings_to_check() from public, anon;
grant execute on function public.operator_listings_to_check() to authenticated;

-- ------------------------------------------------- (7) operator_decide_listing_check
create or replace function public.operator_decide_listing_check(p_listing_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not public.is_operator() then
    raise exception 'Operators only' using errcode = '42501';
  end if;
  if public.caller_operator_rank() <> 3 and exists (
       select 1 from public.listings l
        where l.id = p_listing_id
          and public.profile_on_hold(l.user_id)) then
    raise exception 'No such listing' using errcode = '42501';
  end if;
  if p_approve then
    perform public.release_listing_check(p_listing_id);
  else
    perform public.refuse_listing_check(p_listing_id);
  end if;
end;
$function$;
revoke all on function public.operator_decide_listing_check(uuid, boolean) from public, anon;
grant execute on function public.operator_decide_listing_check(uuid, boolean) to authenticated;

-- ------------------------------------------- (3) operator_list_candidate_recommendations
create or replace function public.operator_list_candidate_recommendations()
returns table (
  id                uuid,
  referrer_name     text,
  candidate_name    text,
  candidate_company text,
  candidate_email   text,
  commodities       text,
  created_at        timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.profiles p
                  where p.id = public.current_profile_id()
                    and p.role = 'operator' and p.status = 'approved') then
    raise exception 'Operators only' using errcode = '42501';
  end if;

  return query
    select r.id,
           (p.first_name || ' ' || p.last_name)::text,
           r.candidate_name, r.candidate_company, r.candidate_email,
           r.commodities, r.created_at
      from public.candidate_recommendations r
      join public.profiles p on p.id = r.referrer_id
     where r.status = 'open'
       and (not public.profile_on_hold(r.referrer_id) or public.caller_operator_rank() = 3)
     order by r.created_at desc;
end;
$$;

-- ------------------------------------------- (4) operator_invite_from_recommendation
-- A recommendation from a member on hold does not exist for anyone but the admin: no email goes out with that name.
create or replace function public.operator_invite_from_recommendation(
  p_id           uuid,
  p_token        text,
  p_link         text,
  p_lang         text default 'en',
  p_privacy_link text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me        uuid;
  v_rec       public.candidate_recommendations%rowtype;
  v_referrer  text;
  v_lang      text;
  v_inv       uuid;
  v_subject   text;
  v_body      text;
begin
  if not exists (select 1 from public.profiles p
                  where p.id = public.current_profile_id()
                    and p.role = 'operator' and p.status = 'approved') then
    raise exception 'Operators only' using errcode = '42501';
  end if;
  if p_token is null or length(p_token) < 32 then
    raise exception 'An invitation token is required';
  end if;
  if p_link is null or position(p_token in p_link) = 0 then
    raise exception 'The invitation link must contain its token';
  end if;
  if p_privacy_link is null or length(btrim(p_privacy_link)) = 0 then
    raise exception 'A link to the Privacy Notice is required';
  end if;

  select p.id into v_me from public.profiles p where p.user_id = auth.uid();
  v_lang := public.norm_lang(p_lang);

  select * into v_rec
    from public.candidate_recommendations r
   where r.id = p_id
   for update;

  if not found or v_rec.status <> 'open'
     or (public.profile_on_hold(v_rec.referrer_id) and public.caller_operator_rank() <> 3) then
    raise exception 'No open candidate recommendation has that id';
  end if;

  insert into public.invitations (token, email, language, created_by)
  values (p_token, v_rec.candidate_email, v_lang, v_me)
  returning id into v_inv;

  update public.candidate_recommendations
     set status = 'invited', invitation_id = v_inv,
         decided_at = now(), decided_by = v_me
   where id = p_id;

  select (p.first_name || ' ' || p.last_name) into v_referrer
    from public.profiles p where p.id = v_rec.referrer_id;

  select r.subject, r.body_text into v_subject, v_body
    from public.render_email('invitation_recommended', v_lang,
           jsonb_build_object('link', p_link,
                              'referrer_name', v_referrer,
                              'candidate_name', v_rec.candidate_name,
                              'privacy_link', p_privacy_link)) r;

  insert into public.email_outbox (to_email, subject, body_text)
  values (v_rec.candidate_email, v_subject, v_body);
end;
$$;

-- ------------------------------------------- (6) messages_select: stand-in helper
-- New helper. Needed because profile_on_hold_op now answers only the admin, and profile_on_hold is service_role only. True only for ranks 1 and 2 (stand-ins), and only
-- when the message's sender, its listing's owner, or a forward recipient is on hold.
create or replace function public.message_on_hold_for_stand_in(p_message uuid)
returns boolean
language sql
stable security definer
set search_path = public
as $$
  select (select public.caller_operator_rank()) in (1, 2)
     and exists (
       select 1
         from public.messages m
        where m.id = p_message
          and (
               public.profile_on_hold(m.sender_id)
            or exists (select 1 from public.listings l
                        where l.id = m.listing_id
                          and public.profile_on_hold(l.user_id))
            or exists (select 1 from public.message_forward_log f
                        where f.message_id = m.id
                          and public.profile_on_hold(f.to_user_id))
          )
     );
$$;
revoke execute on function public.message_on_hold_for_stand_in(uuid) from public, anon;
grant  execute on function public.message_on_hold_for_stand_in(uuid) to authenticated, service_role;

-- ------------------------------------------- (6) messages_select policy
-- from sql/088_member_mailbox_neutral.sql:31 latest def (create policy; sql/084_rls_initplan.sql:114 altered it earlier)
alter policy messages_select on public.messages
  using (
    not (select public.message_on_hold_for_stand_in(public.messages.id))
    and (
      (select public.is_operator())
      or exists (
        select 1 from public.message_forward_log f
        where f.message_id = public.messages.id
          and f.to_user_id = (select public.current_profile_id())
      )
    )
  );

-- ----------------------------------------- nothing is sent to a member on hold
create or replace function public.trg_no_mail_to_held()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.profiles p where p.status = 'removed' and lower(p.email) = lower(new.to_email)) then
    return null;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_no_mail_to_held on public.email_outbox;
create trigger trg_no_mail_to_held before insert on public.email_outbox
  for each row execute function public.trg_no_mail_to_held();

create or replace function public.trg_no_notice_to_held()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.profiles p where p.status = 'removed' and p.id = new.user_id) then
    return null;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_no_notice_to_held on public.notifications;
create trigger trg_no_notice_to_held before insert on public.notifications
  for each row execute function public.trg_no_notice_to_held();
revoke execute on function public.trg_no_mail_to_held()   from public, anon, authenticated;
revoke execute on function public.trg_no_notice_to_held() from public, anon, authenticated;
