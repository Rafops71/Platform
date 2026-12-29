-- 116: ignoring a member's message leaves a reason in the Operator-only log (docs/AGREED-2026-12-29-terms-operator-role.md; Item 201).
-- applied-probe: select position('message_ignored' in pg_get_functiondef('public.record_activity(text,jsonb)'::regprocedure)) > 0
--
-- WHY. Section 7 of the Terms names the only reasons for which a message may be withheld. "Ignore" withheld one and kept no reason.
-- WHAT. record_activity() accepts one more action name for an approved Operator, 'message_ignored'. The rest of the function is the body of
-- sql/068, which live holds (read back 29 Dec 2026). No table, no row and no member's right changes.
-- Safe to run twice. Revert: sql/revert/116_ignore_reason_revert.sql. Proof: sql/tests/89_ignore_reason.sql.
begin;

create or replace function public.record_activity(
  p_action  text,
  p_details jsonb default null
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_profile uuid;
  v_role    text;
  v_status  text;
begin
  -- Status is NOT required here, deliberately (see sql/030).
  select p.id, p.role, p.status into v_profile, v_role, v_status
    from public.profiles p
   where p.user_id = auth.uid();

  if v_profile is null then
    raise exception 'Your account is not active on this platform.'
      using errcode = '42501';
  end if;

  if not (
       p_action = 'login'
    or (v_role = 'operator' and v_status = 'approved' and p_action in (
          'invitation_created', 'invitation_updated',
          'invitation_resent',  'invitation_deleted',
          'commodity_added',    'commodity_removed',
          'match_new',          'match_reviewed', 'match_dismissed',
          'message_forward_edited',
          'message_rewrite_requested',
          'message_reconcile_requested',
          'message_ignored'))
  ) then
    raise exception 'That is not an action this platform records.'
      using errcode = '22023';
  end if;

  insert into public.activity_log (user_id, action, details)
    values (v_profile, p_action, p_details);
end;
$function$;

commit;
