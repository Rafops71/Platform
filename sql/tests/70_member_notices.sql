-- 70_member_notices.sql
--
-- Proves sql/097_member_notices.sql (owner decisions, 19 Dec 2026; Item169 and Item170):
--   Item169 (restore):
--     * restoring a member who was approved before the hold writes exactly ONE e-mail ('member_restored'), in the member's language,
--       with Reply-To operator@myplatform.trade and no allow_to_held; the restore writes no registration_approved e-mail and no
--       registration_approved notification;
--     * restoring a member who was suspended before the hold writes NO e-mail;
--     * a senior and a plain member cannot restore (42501), and nothing is written.
--   Item170 (admin's delete notice):
--     * queue_admin_delete_notice() refuses a blank reason (22023), a senior (42501), the admin's own profile (42501) and a plain member (42501), and queues nothing;
--     * the admin's call queues exactly one e-mail with the cleaned reason, in English or Spanish, Reply-To operator@myplatform.trade;
--     * the queued row survives the deletion of the profile it was written for.
-- Accounts: g70-admin (admin), g70-s1 (senior, appointed by the admin), g70-en (English member put on hold and restored),
-- g70-es (Spanish member put on hold and restored), g70-p (a plain member: cannot restore), g70-sus (suspended member put on hold and restored),
-- g70-x (plain member the admin queues a notice for and then deletes).
-- The accounts are named g70- so they do not collide with tests 67 (g-), 68 (g68-) and 69 (g69-).
-- Every assertion compares snapshots taken at the right moment, as test 69 does.

\set QUIET on
\pset pager off

\echo
\echo '=========== MEMBER NOTICES: RESTORE E-MAIL, AND THE ADMIN''S DELETE NOTICE ==========='

-- the newest migration, put back over the older ones that tests 52 to 64 re-apply (as test 69 does)
\i sql/097_member_notices.sql

create temp table t70 (k text primary key, uid uuid, pid uuid);
create temp table snap70 (k text primary key, v text);
create function pg_temp.p70(p_k text) returns uuid language sql stable as $$ select pid from t70 where k = p_k $$;
create function pg_temp.as70(p_k text, p_stmt text) returns text
language plpgsql as $$
declare v_uid uuid;
begin
  if p_k is not null then
    select uid into v_uid from t70 where k = p_k;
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
create function pg_temp.q70(p_k text, p_expr text) returns text
language plpgsql as $$
declare v_uid uuid; v_out text;
begin
  select uid into v_uid from t70 where k = p_k;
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

select public.test_invite('g70-admin@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('70700000-0070-4070-8070-000000000001'::uuid, 'g70-admin@example.invalid', jsonb_build_object('first_name','Ada','last_name','Admin'));
select public.test_invite('g70-s1@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('70700000-0070-4070-8070-000000000002'::uuid, 'g70-s1@example.invalid', jsonb_build_object('first_name','Sam','last_name','One'));
select public.test_invite('g70-en@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('70700000-0070-4070-8070-000000000003'::uuid, 'g70-en@example.invalid', jsonb_build_object('first_name','Eve','last_name','English'));
select public.test_invite('g70-es@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('70700000-0070-4070-8070-000000000004'::uuid, 'g70-es@example.invalid', jsonb_build_object('first_name','Ana','last_name','Miembro'));
select public.test_invite('g70-p@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('70700000-0070-4070-8070-000000000005'::uuid, 'g70-p@example.invalid', jsonb_build_object('first_name','Pat','last_name','Plain'));
select public.test_invite('g70-sus@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('70700000-0070-4070-8070-000000000006'::uuid, 'g70-sus@example.invalid', jsonb_build_object('first_name','Sue','last_name','Suspended'));
select public.test_invite('g70-x@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('70700000-0070-4070-8070-000000000007'::uuid, 'g70-x@example.invalid', jsonb_build_object('first_name','Xi','last_name','Gone'));
update public.profiles set status = 'approved' where email like 'g70-%@example.invalid';
update public.profiles set status = 'suspended' where email = 'g70-sus@example.invalid';
update public.profiles set language = 'es' where email = 'g70-es@example.invalid';
insert into t70 select regexp_replace(split_part(email, '@', 1), '^g70-', ''), user_id, id from public.profiles where email like 'g70-%@example.invalid';
grant all on t70 to authenticated;
update public.profiles set role = 'operator', operator_tier = 'admin' where email = 'g70-admin@example.invalid';
select public.test_sign_approved();

-- seats: the admin appoints one senior (as test 69 does)
create temp table r70a as select pg_temp.as70('admin', format('select public.appoint_stand_in(%L, ''senior'')', pg_temp.p70('s1'))) as r;

-- ---------------------------------------------------------------- T4 setup: the English member goes on hold by the senior
create temp table hold70_en as select pg_temp.as70('s1', format('select public.soft_remove_member(%L, %L)', pg_temp.p70('en'), 'Account review')) as r;
insert into snap70 values ('hold_en_r', (select r from hold70_en));

-- ---------------------------------------------------------------- T4: a senior and a plain member cannot restore
insert into snap70 values ('t4_outbox_before', (select count(*)::text from public.email_outbox));
insert into snap70 values ('t4_notif_before', (select count(*)::text from public.notifications where user_id = pg_temp.p70('en')));
create temp table r70_t4 as select
  pg_temp.as70('s1', format('select public.restore_member(%L)', pg_temp.p70('en'))) as senior_r,
  pg_temp.as70('p',  format('select public.restore_member(%L)', pg_temp.p70('en'))) as plain_r;
insert into snap70 values ('t4_senior', (select senior_r from r70_t4));
insert into snap70 values ('t4_plain', (select plain_r from r70_t4));
insert into snap70 values ('t4_status', (select status from public.profiles where email = 'g70-en@example.invalid'));
insert into snap70 values ('t4_outbox_after', (select count(*)::text from public.email_outbox));
insert into snap70 values ('t4_notif_after', (select count(*)::text from public.notifications where user_id = pg_temp.p70('en')));

select case when (select v from snap70 where k = 'hold_en_r') = 'ok'
             and (select v from snap70 where k = 't4_senior') = '42501'
             and (select v from snap70 where k = 't4_plain') = '42501'
             and (select v from snap70 where k = 't4_status') = 'removed'
             and (select v from snap70 where k = 't4_outbox_after') = (select v from snap70 where k = 't4_outbox_before')
             and (select v from snap70 where k = 't4_notif_after') = (select v from snap70 where k = 't4_notif_before')
            then 'PASS' else 'FAIL' end
  as "T4 Item169 a senior and a plain member cannot restore a member (42501), the member stays on hold and nothing is written (prohibition)";

-- ---------------------------------------------------------------- T1: the English member, approved before the hold, is restored
insert into snap70 values ('t1_outbox_before', (select count(*)::text from public.email_outbox where to_email = 'g70-en@example.invalid'));
insert into snap70 values ('t1_notif_before', (select count(*)::text from public.notifications where user_id = pg_temp.p70('en') and type = 'registration_approved'));
create temp table r70_t1 as select pg_temp.as70('admin', format('select public.restore_member(%L)', pg_temp.p70('en'))) as r;
insert into snap70 values ('t1_restore_r', (select r from r70_t1));
insert into snap70 values ('t1_outbox_after', (select count(*)::text from public.email_outbox where to_email = 'g70-en@example.invalid'));
insert into snap70 values ('t1_notif_after', (select count(*)::text from public.notifications where user_id = pg_temp.p70('en') and type = 'registration_approved'));
insert into snap70 values ('t1_exact', (select count(*)::text from public.email_outbox
  where to_email = 'g70-en@example.invalid'
    and subject = 'Your MyPlatform account: access restored'
    and body_text = 'Good news: your MyPlatform account review is closed and your access is restored. You can log in again now.'
    and reply_to = 'operator@myplatform.trade'
    and allow_to_held = false));
insert into snap70 values ('t1_status', (select status from public.profiles where email = 'g70-en@example.invalid'));

select case when (select v from snap70 where k = 't1_restore_r') = 'ok'
             and (select v from snap70 where k = 't1_status') = 'approved'
             and (select v::int from snap70 where k = 't1_outbox_after') - (select v::int from snap70 where k = 't1_outbox_before') = 1
             and (select v from snap70 where k = 't1_exact') = '1'
             and (select v from snap70 where k = 't1_notif_after') = (select v from snap70 where k = 't1_notif_before')
            then 'PASS' else 'FAIL' end
  as "T1 Item169 restoring an English member approved before the hold writes exactly one e-mail (the English restore text, Reply-To operator@myplatform.trade), and no registration_approved e-mail or notification (prohibition)";

-- ---------------------------------------------------------------- T2: the Spanish member, approved before the hold, is restored
create temp table hold70_es as select pg_temp.as70('s1', format('select public.soft_remove_member(%L, %L)', pg_temp.p70('es'), 'Account review')) as r;
insert into snap70 values ('t2_hold_r', (select r from hold70_es));
insert into snap70 values ('t2_outbox_before', (select count(*)::text from public.email_outbox where to_email = 'g70-es@example.invalid'));
insert into snap70 values ('t2_notif_before', (select count(*)::text from public.notifications where user_id = pg_temp.p70('es') and type = 'registration_approved'));
create temp table r70_t2 as select pg_temp.as70('admin', format('select public.restore_member(%L)', pg_temp.p70('es'))) as r;
insert into snap70 values ('t2_restore_r', (select r from r70_t2));
insert into snap70 values ('t2_outbox_after', (select count(*)::text from public.email_outbox where to_email = 'g70-es@example.invalid'));
insert into snap70 values ('t2_notif_after', (select count(*)::text from public.notifications where user_id = pg_temp.p70('es') and type = 'registration_approved'));
insert into snap70 values ('t2_exact', (select count(*)::text from public.email_outbox
  where to_email = 'g70-es@example.invalid'
    and subject = 'Su cuenta de MyPlatform: acceso restablecido'
    and body_text = 'Buenas noticias: la revisión de su cuenta de MyPlatform ha concluido y su acceso ha sido restablecido. Ya puede iniciar sesión de nuevo.'
    and reply_to = 'operator@myplatform.trade'
    and allow_to_held = false));
insert into snap70 values ('t2_status', (select status from public.profiles where email = 'g70-es@example.invalid'));

select case when (select v from snap70 where k = 't2_hold_r') = 'ok'
             and (select v from snap70 where k = 't2_restore_r') = 'ok'
             and (select v from snap70 where k = 't2_status') = 'approved'
             and (select v::int from snap70 where k = 't2_outbox_after') - (select v::int from snap70 where k = 't2_outbox_before') = 1
             and (select v from snap70 where k = 't2_exact') = '1'
             and (select v from snap70 where k = 't2_notif_after') = (select v from snap70 where k = 't2_notif_before')
            then 'PASS' else 'FAIL' end
  as "T2 Item169 restoring a Spanish member writes exactly one e-mail in Spanish (the Spanish restore text, Reply-To operator@myplatform.trade), and no registration_approved e-mail or notification (prohibition)";

-- ---------------------------------------------------------------- T3: the suspended member is restored and gets no e-mail
create temp table hold70_sus as select pg_temp.as70('s1', format('select public.soft_remove_member(%L, %L)', pg_temp.p70('sus'), 'Account review')) as r;
insert into snap70 values ('t3_hold_r', (select r from hold70_sus));
insert into snap70 values ('t3_outbox_before', (select count(*)::text from public.email_outbox where to_email = 'g70-sus@example.invalid'));
create temp table r70_t3 as select pg_temp.as70('admin', format('select public.restore_member(%L)', pg_temp.p70('sus'))) as r;
insert into snap70 values ('t3_restore_r', (select r from r70_t3));
insert into snap70 values ('t3_outbox_after', (select count(*)::text from public.email_outbox where to_email = 'g70-sus@example.invalid'));
insert into snap70 values ('t3_status', (select status from public.profiles where email = 'g70-sus@example.invalid'));

select case when (select v from snap70 where k = 't3_hold_r') = 'ok'
             and (select v from snap70 where k = 't3_restore_r') = 'ok'
             and (select v from snap70 where k = 't3_status') = 'suspended'
             and (select v from snap70 where k = 't3_outbox_after') = (select v from snap70 where k = 't3_outbox_before')
            then 'PASS' else 'FAIL' end
  as "T3 Item169 restoring a member who was suspended before the hold writes no e-mail and returns them to suspended (prohibition)";

-- ---------------------------------------------------------------- T5: the admin's delete notice is refused for everyone else, and blank
insert into snap70 values ('t5_outbox_before', (select count(*)::text from public.email_outbox));
insert into snap70 values ('t5_blank', pg_temp.q70('admin', format('public.queue_admin_delete_notice(%L, %L)', pg_temp.p70('x'), '')));
insert into snap70 values ('t5_senior', pg_temp.q70('s1', format('public.queue_admin_delete_notice(%L, %L)', pg_temp.p70('x'), 'Spam')));
insert into snap70 values ('t5_self', pg_temp.q70('admin', format('public.queue_admin_delete_notice(%L, %L)', pg_temp.p70('admin'), 'Spam')));
insert into snap70 values ('t5_plain', pg_temp.q70('p', format('public.queue_admin_delete_notice(%L, %L)', pg_temp.p70('x'), 'Spam')));
insert into snap70 values ('t5_outbox_after', (select count(*)::text from public.email_outbox));

select case when (select v from snap70 where k = 't5_blank') = 'ERR 22023'
             and (select v from snap70 where k = 't5_senior') = 'ERR 42501'
             and (select v from snap70 where k = 't5_self') = 'ERR 42501'
             and (select v from snap70 where k = 't5_plain') = 'ERR 42501'
             and (select v from snap70 where k = 't5_outbox_after') = (select v from snap70 where k = 't5_outbox_before')
            then 'PASS' else 'FAIL' end
  as "T5 Item170 the admin's delete notice: a blank reason is refused (22023), a senior, the admin's own profile and a plain member are refused (42501), and nothing is queued (prohibition)";

-- ---------------------------------------------------------------- T6: the admin queues one notice, cleaned, English and Spanish
insert into snap70 values ('t6_x_profile_before_queue', (select count(*)::text from public.profiles where id = pg_temp.p70('x')));
insert into snap70 values ('t6_x_outbox_before', (select count(*)::text from public.email_outbox where to_email = 'g70-x@example.invalid'));
insert into snap70 values ('t6_x_id', pg_temp.q70('admin', format('public.queue_admin_delete_notice(%L, %L)', pg_temp.p70('x'), 'Spam <b>x</b> {{a}}')));
insert into snap70 values ('t6_x_outbox_after', (select count(*)::text from public.email_outbox where to_email = 'g70-x@example.invalid'));
insert into snap70 values ('t6_x_exact', (select count(*)::text from public.email_outbox
  where id::text = (select v from snap70 where k = 't6_x_id')
    and to_email = 'g70-x@example.invalid'
    and subject = 'Your MyPlatform account: access ended'
    and body_text = 'Your access to MyPlatform has ended because: Spam <b>x</b> a. Your account has been removed.'
    and reply_to = 'operator@myplatform.trade'
    and allow_to_held = false));

insert into snap70 values ('t6_es_outbox_before', (select count(*)::text from public.email_outbox where to_email = 'g70-es@example.invalid'));
insert into snap70 values ('t6_es_id', pg_temp.q70('admin', format('public.queue_admin_delete_notice(%L, %L)', pg_temp.p70('es'), 'Spam <b>x</b> {{a}}')));
insert into snap70 values ('t6_es_outbox_after', (select count(*)::text from public.email_outbox where to_email = 'g70-es@example.invalid'));
insert into snap70 values ('t6_es_exact', (select count(*)::text from public.email_outbox
  where id::text = (select v from snap70 where k = 't6_es_id')
    and to_email = 'g70-es@example.invalid'
    and subject = 'Su cuenta de MyPlatform: acceso finalizado'
    and body_text = 'Su acceso a MyPlatform ha finalizado porque: Spam <b>x</b> a. Su cuenta ha sido eliminada.'
    and reply_to = 'operator@myplatform.trade'
    and allow_to_held = false));

select case when (select v from snap70 where k = 't6_x_profile_before_queue') = '1'
             and (select v from snap70 where k = 't6_x_id') ~ '^[0-9a-f-]{36}$'
             and (select v::int from snap70 where k = 't6_x_outbox_after') - (select v::int from snap70 where k = 't6_x_outbox_before') = 1
             and (select v from snap70 where k = 't6_x_exact') = '1'
            then 'PASS' else 'FAIL' end
  as "T6 Item170 the admin's delete notice with reason 'Spam <b>x</b> {{a}}' queues exactly one English e-mail to the member, the reason cleaned to 'Spam <b>x</b> a', Reply-To operator@myplatform.trade, no allow_to_held (prohibition)";

select case when (select v from snap70 where k = 't6_es_id') ~ '^[0-9a-f-]{36}$'
             and (select v::int from snap70 where k = 't6_es_outbox_after') - (select v::int from snap70 where k = 't6_es_outbox_before') = 1
             and (select v from snap70 where k = 't6_es_exact') = '1'
            then 'PASS' else 'FAIL' end
  as "T6b Item170 the admin's delete notice to a Spanish member is queued once, in Spanish, with the cleaned reason (prohibition)";

-- ---------------------------------------------------------------- T7: the queued row survives the deletion of the profile
insert into snap70 values ('t7_profile_before', (select count(*)::text from public.profiles where id = pg_temp.p70('x')));
insert into snap70 values ('t7_row_before', (select count(*)::text from public.email_outbox where id::text = (select v from snap70 where k = 't6_x_id')));
-- as the database owner, the way test 13 deletes a profile (no end-user session, so the profile guard is exempt)
delete from public.profiles where id = pg_temp.p70('x');
insert into snap70 values ('t7_profile_after', (select count(*)::text from public.profiles where id = pg_temp.p70('x')));
insert into snap70 values ('t7_row_after', (select count(*)::text from public.email_outbox
  where id::text = (select v from snap70 where k = 't6_x_id')
    and to_email = 'g70-x@example.invalid'
    and body_text = 'Your access to MyPlatform has ended because: Spam <b>x</b> a. Your account has been removed.'));

select case when (select v from snap70 where k = 't7_profile_before') = '1'
             and (select v from snap70 where k = 't7_row_before') = '1'
             and (select v from snap70 where k = 't7_profile_after') = '0'
             and (select v from snap70 where k = 't7_row_after') = '1'
            then 'PASS' else 'FAIL' end
  as "T7 Item170 the notice is queued while the profile exists and still exists after the profile is deleted (no foreign key to the profile; prohibition)";

\echo 'done'
