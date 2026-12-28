-- 78_listing_grade.sql
--
-- Proves sql/105 and its revert (owner's yes, 28 Dec 2026; Item182): the database itself refuses a member's listing without a grade.

\set QUIET on
\pset pager off

create temp table act (r text);

\echo
\echo '=========== NO LISTING WITHOUT A GRADE, WHICHEVER WAY IT COMES IN ==========='

select public.test_invite('t78-m@example.invalid');
insert into auth.users (id, email, raw_user_meta_data)
values ('78780000-0078-4078-8078-000000000001', 't78-m@example.invalid',
        jsonb_build_object('first_name', 'Mia', 'last_name', 'Seventyeight', 'phone', '+3200007801', 'country', 'Chile', 'language', 'en'));
update public.profiles set status = 'approved' where email = 't78-m@example.invalid';
select public.test_sign_approved();

create function pg_temp.m(q text) returns text language plpgsql as $$
begin
  perform set_config('test.uid', '78780000-0078-4078-8078-000000000001', true);
  set local role authenticated;
  execute q;
  reset role; perform set_config('test.uid', '', true);
  return 'ok';
exception when others then return sqlstate || ' ' || sqlerrm;
end $$;
create function pg_temp.post(p_ref text, p_commodity text, p_grade text) returns text language sql as $$
  select pg_temp.m(format($q$insert into public.listings (user_id, type, commodity, incoterm, destination, reference_number, specification, poster_role, truth_confirmed)
    values (public.current_profile_id(), 'buy', %L, 'CIF', 'Belgium', %L, %L, 'principal', true)$q$, p_commodity, p_ref, p_grade))
$$;

-- CONTROL
\i sql/revert/105_listing_grade_revert.sql
select case when pg_temp.post('T78-0', 'Iron Ore', null) = 'ok' then 'PASS' else 'FAIL ' || pg_temp.post('T78-0b', 'Iron Ore', null) end
  as "T1 CONTROL before 105 a member posts without a grade by skipping the form, so T2 proves the change";
\i sql/105_listing_grade.sql
\i sql/105_listing_grade.sql

select case when pg_temp.post('T78-1', 'Iron Ore', null) = '22023 Please fill in the Specification / Grade.'
             and pg_temp.post('T78-1', 'Iron Ore', '') like '22023 Please fill%'
             and pg_temp.post('T78-1', 'Gold — Doré', E' \t\n ') like '22023 Please fill%' then 'PASS' else 'FAIL' end
  as "T2 Item182 no grade, an empty one, or only spaces: refused";
select case when pg_temp.post('T78-A7', 'Aluminum Ingots — A7', null) = 'ok' and pg_temp.post('T78-A8', 'Aluminum Ingots — A8', null) = 'ok' then 'PASS' else 'FAIL' end
  as "T3 Item182 Aluminum A7 and A8 need none: the name says it";
select case when pg_temp.post('T78-2', 'Iron Ore', '50% to 62%') = 'ok' then 'PASS' else 'FAIL' end
  as "T4 Item182 a buyer's range counts as a grade";
select case when pg_temp.m($q$update public.listings set specification = ' ' where reference_number = 'T78-2'$q$) like '22023 Please fill%'
             and pg_temp.m($q$update public.listings set commodity = 'Iron Ore', truth_confirmed = true where reference_number = 'T78-A7'$q$) like '22023 Please fill%' then 'PASS' else 'FAIL' end
  as "T5 Item182 a change cannot take the grade out, nor move an A7 listing to a commodity that needs one";
delete from act; insert into act select pg_temp.m($q$update public.listings set status = 'closed' where reference_number = 'T78-0'$q$);
select case when (select r from act) = 'ok'
             and (select status from public.listings where reference_number = 'T78-0') = 'closed' then 'PASS' else 'FAIL' end
  as "T6 Item182 an older listing without a grade can still change its status";
delete from act; insert into act select pg_temp.m($q$delete from public.listings where reference_number = 'T78-0'$q$);
select case when (select r from act) = 'ok' and not exists (select 1 from public.listings where reference_number = 'T78-0') then 'PASS' else 'FAIL' end
  as "T7 Item182 and can be removed";

\i sql/revert/105_listing_grade_revert.sql
select case when to_regprocedure('public.enforce_listing_grade()') is null then 'PASS' else 'FAIL' end as "T8 the revert takes it away";
\i sql/105_listing_grade.sql
delete from auth.users where email = 't78-m@example.invalid';
drop table act;
