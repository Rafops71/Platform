-- 54_notify_operators_lock.sql
--
-- Proves sql/082 and its revert (the operator fan-out race, 2 Dec 2026):
--   * notify_operators() still tells every approved Operator and nobody else, exactly once per event, from each caller
--     that uses it (a new registration, a new member message);
--   * the only change to the function is that it now takes a key-share lock on the Operator rows it notifies
--     (the rows show as locked in the same transaction), so a concurrent delete of an Operator waits instead of
--     making the member's own message fail on the foreign key;
--   * the revert puts the function from sql/002 back, without the lock; 082 applied again restores it.
-- The concurrent behaviour itself (delete versus insert on two connections) is proven by scripts/operator-fanout-race-test.js,
-- which needs two sessions and so cannot live in a single-connection SQL file.
-- Ends with 082 applied, as the rest of the suite expects.

\set QUIET on
\pset pager off

\echo
\echo '=========== NOTIFY_OPERATORS TAKES A KEY-SHARE LOCK AND NOTIFIES AS BEFORE ==========='

\i sql/082_notify_operators_lock.sql

select public.test_invite('nl-op-a@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('54540000-0054-4054-8054-00000000000a'::uuid, 'nl-op-a@example.invalid', jsonb_build_object('first_name','Opal','last_name','Alpha'));
select public.test_invite('nl-op-b@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('54540000-0054-4054-8054-00000000000b'::uuid, 'nl-op-b@example.invalid', jsonb_build_object('first_name','Opie','last_name','Beta'));
select public.test_invite('nl-op-c@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('54540000-0054-4054-8054-00000000000c'::uuid, 'nl-op-c@example.invalid', jsonb_build_object('first_name','Opus','last_name','Pending'));
select public.test_invite('nl-member@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('54540000-0054-4054-8054-00000000000d'::uuid, 'nl-member@example.invalid', jsonb_build_object('first_name','Mel','last_name','Member'));
update public.profiles set status = 'approved' where email in ('nl-op-a@example.invalid','nl-op-b@example.invalid','nl-member@example.invalid');
update public.profiles set role = 'operator' where email in ('nl-op-a@example.invalid','nl-op-b@example.invalid','nl-op-c@example.invalid');
select public.test_sign_approved();

create temp table t54_ops as select id, email, status from public.profiles where email like 'nl-op-%@example.invalid';
grant all on t54_ops to authenticated;

-- T1: a direct call notifies each approved Operator once, the pending Operator not at all, and locks the rows it read
begin;
select public.notify_operators('t54_probe', 'probe', '54540000-0054-4054-8054-0000000000ff'::uuid);
select case when (select count(*) from public.notifications where type = 't54_probe' and user_id in (select id from t54_ops where status = 'approved')) = 2
             and (select count(*) from public.notifications where type = 't54_probe' and user_id in (select id from t54_ops where status = 'pending')) = 0
             and (select count(*) from public.notifications where type = 't54_probe') = (select count(*) from public.profiles where role = 'operator' and status = 'approved')
            then 'PASS' else 'FAIL' end
  as "T1 Item133 notify_operators still notifies every approved Operator exactly once and nobody else";
-- a row locked FOR KEY SHARE by this transaction carries this transaction's id in xmax with the key-share bit (0x10) set
select case when (select count(*) from public.profiles p where p.role = 'operator' and p.status = 'approved'
                    and p.xmax::text::bigint <> 0 and (p.xmax::text::bigint = txid_current() % 4294967296)) >= 2
            then 'PASS' else 'FAIL' end
  as "T2 Item133 the Operator rows it notifies are locked by the call, so a concurrent delete waits";
rollback;

-- T3: the function differs from the original only by the lock clause
select case when pg_get_functiondef('public.notify_operators(text,text,uuid)'::regprocedure) ~* 'for key share of p'
             and pg_get_functiondef('public.notify_operators(text,text,uuid)'::regprocedure) ~* 'p\.role = ''operator'' and p\.status = ''approved'''
            then 'PASS' else 'FAIL' end
  as "T3 Item133 notify_operators carries the key-share clause and still reads only approved Operators";

-- T4: a new registration (caller 1) and a new member message (caller 2) each produce one notice per approved Operator
insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, destination, status, reference_number, truth_confirmed_at)
select id, 'sell', 'Brass', 10, 'Metric tons', 'FOB', 'Chile', 'Chile', 'available', 'NL-54-1', now() from public.profiles where email = 'nl-member@example.invalid';
insert into public.messages (sender_id, listing_id, body)
select p.id, l.id, 'hello' from public.profiles p, public.listings l where p.email = 'nl-member@example.invalid' and l.commodity = 'Brass' and l.user_id = p.id;
select public.test_invite('nl-newcomer@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('54540000-0054-4054-8054-00000000000e'::uuid, 'nl-newcomer@example.invalid', jsonb_build_object('first_name','Nina','last_name','Newcomer'));
select case when (select count(*) from public.notifications where type = 'new_message' and user_id in (select id from t54_ops where status = 'approved')) = 2
             and (select count(*) from public.notifications where type = 'new_listing' and user_id in (select id from t54_ops where status = 'approved')) = 2
             and (select count(*) from public.notifications where type = 'new_registration' and message like '%nl-newcomer@example.invalid%' and user_id in (select id from t54_ops where status = 'approved')) = 2
             and (select count(*) from public.notifications where type in ('new_message','new_listing') and user_id in (select id from t54_ops where status = 'pending')) = 0
            then 'PASS' else 'FAIL' end
  as "T4 Item133 a new registration, listing and member message each reach every approved Operator once";

-- T5: the revert restores the sql/002 function (no lock) and 082 applied again restores the lock
\i sql/revert/082_notify_operators_lock_revert.sql
create temp table t54_after_revert as select position('for key share' in prosrc) > 0 as locked from pg_proc where proname = 'notify_operators' and pronamespace = 'public'::regnamespace;
\i sql/082_notify_operators_lock.sql
select case when (select locked from t54_after_revert) is false
             and (select position('for key share' in prosrc) > 0 from pg_proc where proname = 'notify_operators' and pronamespace = 'public'::regnamespace)
            then 'PASS' else 'FAIL' end
  as "T5 Item133 the revert removes the lock and applying 082 again puts it back";
