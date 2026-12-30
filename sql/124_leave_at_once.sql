-- 124: a member closes their own account, at once (owner, 30 Dec 2026: "If someone wants to leave, they decide whether they want to leave or
-- not. It's not up to us to agree for them to leave."; docs/AGREED-2026-12-30-leave-at-once.md; Items 206 and 207).
-- applied-probe: select to_regprocedure('public.close_my_account(text)') is not null and to_regprocedure('public.request_account_closure(text)') is null
--
-- WHAT. close_my_account(reason) deletes the caller's own sign-in account, which takes the profile and the listings with it, as an Operator's
--       delete does. Nobody approves it. In the same transaction, so all of it happens or none of it:
--       * the closed file (sql/118) and the forwarded messages (sql/096) are kept, by the triggers that already do so;
--       * the closed file begins "Closed at the member's own request of ..." (sql/121), with their reason if they gave one;
--       * each Operator gets one e-mail, without the member's name.
--       It takes no account as an argument: there is no way to name somebody else.
-- GONE. The request that waited for the Operator (sql/121): its two functions and its e-mail. The table stays: close_my_account() writes the
--       date and the reason there for the closed file, and the row goes with the profile in the same transaction.
-- Safe to run twice. Revert: sql/revert/124_leave_at_once_revert.sql. Proof: sql/tests/96_leave_at_once.sql.
begin;

drop function if exists public.request_account_closure(text);
drop function if exists public.withdraw_account_closure();
delete from public.email_templates where template_key = 'operator_closure_request';

insert into public.email_templates (template_key, lang, subject, body_text) values
('operator_member_left', 'en',
 'A member has closed their account',
 'A member of MyPlatform has closed their account.' || E'\n\n' ||
 'Their closed file, with their listings and deal files, is in the Operator console under Deals. Commission obligations under section 8 of the Terms continue.')
on conflict do nothing;

create or replace function public.close_my_account(p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me   public.profiles%rowtype;
  v_text text := nullif(btrim(regexp_replace(coalesce(p_reason, ''), '[[:cntrl:]]+', ' ', 'g')), '');
begin
  select * into v_me from public.profiles where user_id = auth.uid() for update;
  if v_me.id is null or v_me.status <> 'approved' then
    raise exception 'Your account is not active on this platform.' using errcode = '42501';
  end if;
  if v_me.role <> 'participant' then
    raise exception 'Only a member can close their account here' using errcode = '42501';
  end if;
  if char_length(v_text) > 500 then
    raise exception 'The reason is too long (500 characters at most)' using errcode = '22023';
  end if;

  insert into public.account_closure_requests as q (profile_id, reason) values (v_me.id, v_text)
  on conflict (profile_id) do update set reason = excluded.reason, requested_at = now(), withdrawn_at = null;
  insert into public.closed_file_reasons as n (profile_id, reason) values (v_me.id, 'The member closed the account.')
  on conflict (profile_id) do update set reason = excluded.reason, noted_by = null, noted_at = now();

  if not public.is_test_address(v_me.email) then
    insert into public.email_outbox (to_email, subject, body_text)
      select o.email, t.subject, t.body_text
        from public.profiles o, public.render_email('operator_member_left', 'en', '{}'::jsonb) t
       where o.role = 'operator' and o.status = 'approved' and o.email is not null;
  end if;

  -- From here the system acts, not the member, exactly as when an Operator deletes somebody (delete-member runs as the service). Without this
  -- the delete stops on the activity log, whose lines no signed-in person may change (sql/093): the account link in them is emptied.
  -- For this transaction only; nothing above this line, where the caller is checked, runs without the member's own sign-in.
  perform set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '{}', true);
  delete from auth.users where id = v_me.user_id;
  if exists (select 1 from public.profiles where id = v_me.id) then
    raise exception 'The account could not be closed';      -- never "closed" on the screen while it is still there
  end if;
  perform public.log_activity(null, 'member_closed_account', jsonb_build_object('profile', v_me.id));
end;
$$;
revoke all on function public.close_my_account(text) from public, anon;
grant execute on function public.close_my_account(text) to authenticated;

commit;
