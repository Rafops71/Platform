-- 69_held_notice.sql
--
-- Proves sql/096_held_notice.sql (owner, 19 Dec 2026; docs/AGREED-2026-12-19-stand-in-operators.md), Item168:
--   * a senior's delete needs a reason: blank or missing (22023) and over 500 characters (22023) are refused, and nothing changes;
--   * the reason is cleaned and kept with the hold (profiles.removed_reason), where the admin can read it and a plain member cannot;
--   * the held member gets exactly one e-mail with that reason: English, or Spanish for a member who chose Spanish; Reply-To is the
--     owner's platform address; it is the one row that trg_no_mail_to_held lets through;
--   * every other e-mail to a held member is still dropped;
--   * restore clears the reason and writes no second notice;
--   * the admin's own delete is still refused by soft_remove_member (42501), and the admin's rule still says hard = true.
-- Accounts: g69-admin (admin), g69-s1 (senior, appointed by the admin), g69-m (English member put on hold), g69-es (Spanish member put on hold),
-- g69-r (a plain member: cannot read the reason), g69-x (a plain member the admin tries to delete).
-- The accounts are named g69- so they do not collide with tests 67 (g-) and 68 (g68-).
-- Every assertion compares snapshots taken at the right moment (before the hold, on hold, after the restore), as tests 67 and 68 do.

\set QUIET on
\pset pager off

\echo
\echo '=========== HELD NOTICE: A SENIOR'S DELETE GIVES A REASON, AND THE MEMBER GETS ONE NOTICE ==========='

-- the newest migration, put back over the older ones that tests 52 to 64 re-apply (as tests 67 and 68 do)
\i sql/096_held_notice.sql

create temp table t69 (k text primary key, uid uuid, pid uuid);
create temp table snap69 (k text primary key, v text);
create function pg_temp.p69(p_k text) returns uuid language sql stable as $$ select pid from t69 where k = p_k $$;
create function pg_temp.as69(p_k text, p_stmt text) returns text
language plpgsql as $$
declare v_uid uuid;
begin
  if p_k is not null then
    select uid into v_uid from t69 where k = p_k;
    perform set_config('test.uid', v_uid::text, true);
    set local role authenticated;
  end if;
  execute p_stmt;
  reset role;
  perform set_config('test.uid', '', true);
  return 'ok';
exception when others then
  return sqlstate;
end $$;
create function pg_temp.q69(p_k text, p_expr text) returns text
language plpgsql as $$
declare v_uid uuid; v_out text;
begin
  select uid into v_uid from t69 where k = p_k;
  perform set_config('test.uid', v_uid::text, true);
  set local role authenticated;
  execute 'select (' || p_expr || ')::text' into v_out;
  reset role;
  perform set_config('test.uid', '', true);
  return coalesce(v_out, 'null');
exception when others then
  return 'ERR ' || sqlstate;
end $$;

-- a clean slate: no seats at all (a direct connection, as the SQL editor would)
update public.profiles set operator_tier = null where operator_tier is not null;

select public.test_invite('g69-admin@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('69690000-0069-4069-8069-000000000001'::uuid, 'g69-admin@example.invalid', jsonb_build_object('first_name','Gil','last_name','Admin'));
select public.test_invite('g69-s1@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('69690000-0069-4069-8069-000000000002'::uuid, 'g69-s1@example.invalid', jsonb_build_object('first_name','Sam','last_name','One'));
select public.test_invite('g69-m@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('69690000-0069-4069-8069-000000000003'::uuid, 'g69-m@example.invalid', jsonb_build_object('first_name','Mo','last_name','Member'));
select public.test_invite('g69-es@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('69690000-0069-4069-8069-000000000004'::uuid, 'g69-es@example.invalid', jsonb_build_object('first_name','Ana','last_name','Miembro'));
select public.test_invite('g69-r@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('69690000-0069-4069-8069-000000000005'::uuid, 'g69-r@example.invalid', jsonb_build_object('first_name','Ro','last_name','Reader'));
select public.test_invite('g69-x@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('69690000-0069-4069-8069-000000000006'::uuid, 'g69-x@example.invalid', jsonb_build_object('first_name','Xi','last_name','Plain'));
update public.profiles set status = 'approved' where email like 'g69-%@example.invalid';
update public.profiles set language = 'es' where email = 'g69-es@example.invalid';
insert into t69 select regexp_replace(split_part(email, '@', 1), '^g69-', ''), user_id, id from public.profiles where email like 'g69-%@example.invalid';
grant all on t69 to authenticated;
update public.profiles set role = 'operator', operator_tier = 'admin' where email = 'g69-admin@example.invalid';
select public.test_sign_approved();

-- seats: the admin appoints one senior (as test 68)
create temp table r69a as select pg_temp.as69('admin', format('select public.appoint_stand_in(%L, ''senior'')', pg_temp.p69('s1'))) as r;

-- ---------------------------------------------------------------- baseline: before any hold attempt
insert into snap69 values ('mail_base_m', (select count(*)::text from public.email_outbox where to_email = 'g69-m@example.invalid'));
insert into snap69 values ('notice_base_m', (select count(*)::text from public.email_outbox where to_email = 'g69-m@example.invalid' and allow_to_held));

-- ---------------------------------------------------------------- T1: a blank reason is refused
create temp table r69_t1 as select
  pg_temp.as69('s1', format('select public.soft_remove_member(%L, %L)', pg_temp.p69('m'), '')) as empty_r,
  pg_temp.as69('s1', format('select public.soft_remove_member(%L, %L)', pg_temp.p69('m'), E' \t  ')) as blank_r;
insert into snap69 values ('t1_empty', (select empty_r from r69_t1));
insert into snap69 values ('t1_blank', (select blank_r from r69_t1));
insert into snap69 values ('t1_status', (select status from public.profiles where email = 'g69-m@example.invalid'));
insert into snap69 values ('t1_mail', (select count(*)::text from public.email_outbox where to_email = 'g69-m@example.invalid'));

select case when (select v from snap69 where k = 't1_empty') = '22023'
             and (select v from snap69 where k = 't1_blank') = '22023'
             and (select v from snap69 where k = 't1_status') = 'approved'
             and (select v from snap69 where k = 't1_mail') = (select v from snap69 where k = 'mail_base_m')
            then 'PASS' else 'FAIL' end
  as "T1 Item168 a senior's delete with an empty or blank reason is refused (22023), the member stays approved and no e-mail is written (prohibition)";

-- ---------------------------------------------------------------- T2: a reason over 500 characters is refused
create temp table r69_t2 as select
  pg_temp.as69('s1', format('select public.soft_remove_member(%L, %L)', pg_temp.p69('m'), repeat('a', 501))) as long_r;
insert into snap69 values ('t2_long', (select long_r from r69_t2));
insert into snap69 values ('t2_status', (select status from public.profiles where email = 'g69-m@example.invalid'));
insert into snap69 values ('t2_mail', (select count(*)::text from public.email_outbox where to_email = 'g69-m@example.invalid'));

select case when (select v from snap69 where k = 't2_long') = '22023'
             and (select v from snap69 where k = 't2_status') = 'approved'
             and (select v from snap69 where k = 't2_mail') = (select v from snap69 where k = 'mail_base_m')
            then 'PASS' else 'FAIL' end
  as "T2 Item168 a reason over 500 characters is refused (22023), the member stays approved and no e-mail is written (prohibition)";

-- ---------------------------------------------------------------- T3: the hold, the cleaned reason, one notice
create temp table hold69 as select pg_temp.as69('s1', format('select public.soft_remove_member(%L, %L)', pg_temp.p69('m'), 'Spam <b>offer</b> {{first_name}}')) as r;
insert into snap69 values ('t3_hold_r', (select r from hold69));
insert into snap69 values ('t3_status', (select status from public.profiles where email = 'g69-m@example.invalid'));
insert into snap69 values ('t3_reason', (select coalesce(removed_reason, 'null') from public.profiles where email = 'g69-m@example.invalid'));
insert into snap69 values ('t3_notice_count', (select count(*)::text from public.email_outbox where to_email = 'g69-m@example.invalid' and allow_to_held));
insert into snap69 values ('t3_notice_reply', (select coalesce(reply_to, 'null') from public.email_outbox where to_email = 'g69-m@example.invalid' and allow_to_held));
insert into snap69 values ('t3_notice_subject', (select subject from public.email_outbox where to_email = 'g69-m@example.invalid' and allow_to_held));
insert into snap69 values ('t3_notice_body', (select body_text from public.email_outbox where to_email = 'g69-m@example.invalid' and allow_to_held));

select case when (select v from snap69 where k = 't3_hold_r') = 'ok'
             and (select v from snap69 where k = 't3_status') = 'removed'
             and (select v from snap69 where k = 't3_reason') = 'Spam <b>offer</b> first_name'
             and (select v from snap69 where k = 't3_notice_count') = '1'
             and (select v from snap69 where k = 't3_notice_reply') = 'operator@myplatform.trade'
            then 'PASS' else 'FAIL' end
  as "T3 Item168 with reason 'Spam <b>offer</b> {{first_name}}' the member goes on hold, the cleaned reason is kept (braces removed), and exactly one notice is queued with Reply-To operator@myplatform.trade (prohibition)";

select case when (select v from snap69 where k = 't3_notice_body') = 'Your MyPlatform account is under review because: Spam <b>offer</b> first_name. If you wish to contest this, reply to this email within 30 days.'
             and (select v from snap69 where k = 't3_notice_subject') = 'MyPlatform account notice'
            then 'PASS' else 'FAIL' end
  as "T3b Item168 the notice carries the English sentence with the reason, and the temporary subject (the owner chooses the subject)";

-- ---------------------------------------------------------------- T4: a Spanish-language member gets the Spanish notice
create temp table hold69_es as select pg_temp.as69('s1', format('select public.soft_remove_member(%L, %L)', pg_temp.p69('es'), 'Spam <b>offer</b> {{first_name}}')) as r;
insert into snap69 values ('t4_hold_r', (select r from hold69_es));
insert into snap69 values ('t4_notice_count', (select count(*)::text from public.email_outbox where to_email = 'g69-es@example.invalid' and allow_to_held));
insert into snap69 values ('t4_notice_body', (select body_text from public.email_outbox where to_email = 'g69-es@example.invalid' and allow_to_held));
insert into snap69 values ('t4_notice_subject', (select subject from public.email_outbox where to_email = 'g69-es@example.invalid' and allow_to_held));

select case when (select v from snap69 where k = 't4_hold_r') = 'ok'
             and (select v from snap69 where k = 't4_notice_count') = '1'
             and (select v from snap69 where k = 't4_notice_body') = 'Su cuenta de MyPlatform está en revisión porque: Spam <b>offer</b> first_name. Si desea impugnarlo, responda a este correo en un plazo de 30 días.'
             and (select v from snap69 where k = 't4_notice_subject') = 'Aviso sobre su cuenta de MyPlatform'
            then 'PASS' else 'FAIL' end
  as "T4 Item168 a member who chose Spanish (profiles.language = 'es') gets the Spanish notice with the reason, and no English one (prohibition)";

-- ---------------------------------------------------------------- T5: every other e-mail to the held member is still dropped
insert into public.email_outbox (to_email, subject, body_text) values ('g69-m@example.invalid', 'G69 plain probe', 'G69 plain probe');
insert into snap69 values ('t5_plain', (select count(*)::text from public.email_outbox where subject = 'G69 plain probe'));
insert into snap69 values ('t5_notice', (select count(*)::text from public.email_outbox where to_email = 'g69-m@example.invalid' and allow_to_held));

select case when (select v from snap69 where k = 't5_plain') = '0'
             and (select v from snap69 where k = 't5_notice') = '1'
            then 'PASS' else 'FAIL' end
  as "T5 Item168 a second e-mail to the held member is still dropped, and the one notice stays (prohibition)";

-- ---------------------------------------------------------------- T6: the admin reads the reason; no one else can
insert into snap69 values ('t6_admin', pg_temp.q69('admin', format('(select removed_reason from public.profiles where id = %L)', pg_temp.p69('m'))));
insert into snap69 values ('t6_plain', pg_temp.q69('r', format('(select count(*) from public.profiles where id = %L and removed_reason is not null)', pg_temp.p69('m'))));
insert into snap69 values ('t6_senior', pg_temp.q69('s1', format('(select count(*) from public.profiles where id = %L and removed_reason is not null)', pg_temp.p69('m'))));

select case when (select v from snap69 where k = 't6_admin') = 'Spam <b>offer</b> first_name'
             and (select v from snap69 where k = 't6_plain') = '0'
             and (select v from snap69 where k = 't6_senior') = '0'
            then 'PASS' else 'FAIL' end
  as "T6 Item168 the admin can read the reason; a plain member and a senior cannot read it through profiles (prohibition)";

-- ---------------------------------------------------------------- T7: the admin restores the member
insert into snap69 values ('t7_mail_before', (select count(*)::text from public.email_outbox where to_email = 'g69-m@example.invalid'));
insert into snap69 values ('t7_notice_before', (select count(*)::text from public.email_outbox where to_email = 'g69-m@example.invalid' and allow_to_held));
create temp table restore69 as select pg_temp.as69('admin', format('select public.restore_member(%L)', pg_temp.p69('m'))) as r;
insert into snap69 values ('t7_restore_r', (select r from restore69));
insert into snap69 values ('t7_reason_after', (select coalesce(removed_reason, 'null') from public.profiles where email = 'g69-m@example.invalid'));
insert into snap69 values ('t7_status_after', (select status from public.profiles where email = 'g69-m@example.invalid'));
insert into snap69 values ('t7_notice_after', (select count(*)::text from public.email_outbox where to_email = 'g69-m@example.invalid' and allow_to_held));

-- NOTE: restore also changes status removed -> approved, which sql/008 trg_email_profile_decision answers with the
-- registration_approved e-mail. That row is not counted here (it is not a notice); see the report.
select case when (select v from snap69 where k = 't7_restore_r') = 'ok'
             and (select v from snap69 where k = 't7_reason_after') = 'null'
             and (select v from snap69 where k = 't7_status_after') = 'approved'
             and (select v from snap69 where k = 't7_notice_after') = (select v from snap69 where k = 't7_notice_before')
            then 'PASS' else 'FAIL' end
  as "T7 Item168 after the admin restores the member the reason is cleared and no second notice is written (prohibition)";

-- ---------------------------------------------------------------- T8: the admin's own delete is not affected
insert into snap69 values ('t8_admin_delete', pg_temp.as69('admin', format('select public.soft_remove_member(%L, %L)', pg_temp.p69('x'), 'Admin reason')));
insert into snap69 values ('t8_hard', pg_temp.q69('admin', format('(public.authorize_member_delete(%L))->>''hard''', pg_temp.p69('x'))));
insert into snap69 values ('t8_status', (select status from public.profiles where email = 'g69-x@example.invalid'));

select case when (select v from snap69 where k = 't8_admin_delete') = '42501'
             and (select v from snap69 where k = 't8_hard') = 'true'
             and (select v from snap69 where k = 't8_status') = 'approved'
            then 'PASS' else 'FAIL' end
  as "T8 Item168 the admin's own delete is not a hold: soft_remove_member called by the admin is refused (42501) and the admin's rule still says hard = true (prohibition)";

\echo 'done'
