-- 51_previous_login.sql
--
-- Proves sql/079 and its revert (owner, 1 Dec 2026; docs/AGREED-2026-11-30-listing-documents-lines.md items 43, 45):
--   * the function returns the sign-in BEFORE the newest one (the newest is the sign-in in progress);
--   * a member with one recorded sign-in, or none, gets NULL;
--   * it answers for the caller only: another member's sign-ins never come back;
--   * anon cannot call it;
--   * the revert drops it; applying 079 again restores it.
-- Ends with 079 applied, as the rest of the suite expects.

\set QUIET on
\pset pager off

\echo
\echo '=========== PREVIOUS SIGN-IN ==========='

\i sql/079_previous_login.sql

select public.test_invite('pl-a@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
 ('51510000-0051-4051-8051-00000000000a'::uuid, 'pl-a@example.invalid', jsonb_build_object('first_name','Pia','last_name','Ahead'));
select public.test_invite('pl-b@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
 ('51510000-0051-4051-8051-00000000000b'::uuid, 'pl-b@example.invalid', jsonb_build_object('first_name','Pol','last_name','Behind'));
select public.test_invite('pl-c@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
 ('51510000-0051-4051-8051-00000000000c'::uuid, 'pl-c@example.invalid', jsonb_build_object('first_name','Pip','last_name','Never'));
update public.profiles set status = 'approved' where email in ('pl-a@example.invalid', 'pl-b@example.invalid', 'pl-c@example.invalid');

-- A: three sign-ins and a non-login row that must not count; B: one sign-in; C: none
insert into public.activity_log (user_id, action, created_at)
select p.id, v.action, v.at
  from public.profiles p,
       (values ('login', timestamptz '2026-11-01 10:00+00'), ('login', timestamptz '2026-11-02 11:00+00'),
               ('login', timestamptz '2026-11-03 12:00+00'), ('match_new', timestamptz '2026-11-04 09:00+00')) as v(action, at)
 where p.email = 'pl-a@example.invalid';
insert into public.activity_log (user_id, action, created_at)
select p.id, 'login', timestamptz '2026-11-10 08:00+00' from public.profiles p where p.email = 'pl-b@example.invalid';

create temp table t51 (label text, val timestamptz); grant all on t51 to authenticated;
set role authenticated; set "test.uid" = '51510000-0051-4051-8051-00000000000a';
insert into t51 values ('a', public.my_previous_login());
reset role; reset "test.uid";
set role authenticated; set "test.uid" = '51510000-0051-4051-8051-00000000000b';
insert into t51 values ('b', public.my_previous_login());
reset role; reset "test.uid";
set role authenticated; set "test.uid" = '51510000-0051-4051-8051-00000000000c';
insert into t51 values ('c', public.my_previous_login());
reset role; reset "test.uid";

select case when (select val from t51 where label = 'a') = timestamptz '2026-11-02 11:00+00'
            then 'PASS' else 'FAIL ' || coalesce((select val::text from t51 where label = 'a'), 'null') end
  as "T1 Item114 with three recorded sign-ins the function returns the second newest (a non-login row is ignored)";
select case when (select val from t51 where label = 'b') is null and (select val from t51 where label = 'c') is null
            then 'PASS' else 'FAIL' end
  as "T2 Item114 a member with one sign-in, or none, gets NULL, and never another member's time";

create temp table t51_anon (msg text); grant all on t51_anon to anon;
set role anon;
do $$ begin
  begin perform public.my_previous_login(); insert into t51_anon values ('ACCEPTED');
  exception when insufficient_privilege then insert into t51_anon values ('REFUSED'); end;
end $$;
reset role;
select case when (select msg from t51_anon) = 'REFUSED' then 'PASS' else 'FAIL' end
  as "T3 Item114 anon cannot call the function";

\i sql/revert/079_previous_login_revert.sql
select case when not exists (select 1 from pg_proc where proname = 'my_previous_login') then 'PASS' else 'FAIL' end
  as "T4 AFTER THE REVERT the function is gone";
\i sql/079_previous_login.sql
select case when exists (select 1 from pg_proc where proname = 'my_previous_login') then 'PASS' else 'FAIL' end
  as "T5 APPLIED AGAIN the function is back";
