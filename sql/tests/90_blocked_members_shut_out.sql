-- 90_blocked_members_shut_out.sql
--
-- Proves sql/117 and its revert (owner, 30 Dec 2026: "Lock it at once"; docs/AGREED-2026-12-30-lock-open-page.md; Item 202).
-- A session here outlives the suspension, as an open window's does. CONTROL: under the revert the blocked member reads and deletes.

\set QUIET on
\pset pager off

\echo
\echo '=========== AN OPEN PAGE AFTER A SUSPENSION ==========='

create temp table act90 (k text, r text);
grant all on act90 to public;
create temp table who90 (n text primary key, uid uuid, pid uuid);
grant all on who90 to public;
insert into who90 (n, uid) values ('a', '90000000-0000-0000-0000-000000000001'), ('b', '90000000-0000-0000-0000-000000000002'),
  ('jun', '90000000-0000-0000-0000-000000000003'), ('sen', '90000000-0000-0000-0000-000000000004'), ('boss', '90000000-0000-0000-0000-000000000005');
select public.test_invite(n || '90@example.invalid') from who90;
insert into auth.users (id, email, raw_user_meta_data)
  select uid, n || '90@example.invalid', '{"first_name":"P","last_name":"Q","phone":"+32","country":"Chile","language":"en"}' from who90;
update who90 w set pid = p.id from public.profiles p where p.user_id = w.uid;
update public.profiles set status = 'approved' where id in (select pid from who90);
update public.profiles set operator_tier = null, role = 'participant', appointed_by = null where operator_tier is not null;
update public.profiles set role = 'operator', operator_tier = 'admin'  where id = (select pid from who90 where n = 'boss');
update public.profiles set role = 'operator', operator_tier = 'senior' where id = (select pid from who90 where n = 'sen');
update public.profiles set role = 'operator', operator_tier = 'junior', appointed_by = (select pid from who90 where n = 'sen') where id = (select pid from who90 where n = 'jun');
select public.test_sign_approved();

-- Runs one statement as one of them, through the same role and rules as the app; what it returned, or the refusal.
create function pg_temp.as90(p_who text, p_sql text) returns text language plpgsql as $$
declare v text; n int;
begin
  perform set_config('test.uid', (select uid::text from who90 where who90.n = p_who), true);
  execute 'set local role authenticated';
  begin
    if p_sql ~* '^\s*(select|with)' then execute p_sql into v;
    else execute p_sql; get diagnostics n = row_count; v := 'rows ' || n; end if;
  exception when others then v := sqlstate || ' ' || sqlerrm; end;
  execute 'reset role';
  perform set_config('test.uid', '', true);
  return v;
end $$;

-- One sell offer by a member; p_extra adds or replaces columns. Returns the id, or the refusal.
create function pg_temp.post90(p_who text, p_extra jsonb default '{}') returns text language plpgsql as $$
declare v jsonb := jsonb_build_object('user_id', (select pid from who90 where n = p_who), 'reference_number', 'x' || gen_random_uuid(), 'type', 'sell',
  'commodity', 'Iron Ore — Fines', 'specification', 'Grade A', 'quantity', 10, 'unit', 'Metric tons', 'incoterm', 'FOB', 'origin', 'Chile',
  'poster_role', 'principal', 'principal_kind', 'producer', 'docs_seen', 'held', 'truth_confirmed', true) || p_extra;
  cols text; vals text;
begin
  select string_agg(quote_ident(key), ','), string_agg(quote_nullable(value), ',') into cols, vals from jsonb_each_text(v);
  return pg_temp.as90(p_who, format('with i as (insert into public.listings (%s) values (%s) returning id) select id::text from i', cols, vals));
end $$;


-- What the open page of member a can still do. Every try is undone, so one state can be asked about many times.
create function pg_temp.try90(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  begin
    v := pg_temp.as90('a', p_sql);
    raise exception 'undo' using errcode = 'P0099';
  exception when sqlstate 'P0099' then null; end;
  return v;
end $$;
create function pg_temp.can90() returns text language sql as $$
  select string_agg(split_part(pg_temp.try90(q), ' ', case when pg_temp.try90(q) like 'rows %' then 2 else 1 end), ' ' order by o) from (values
    (1, 'select count(*)::text from public.listings'),
    (2, 'select count(*)::text from public.messages'),
    (3, 'select count(*)::text from public.notifications where message = ''note90'''),
    (4, 'select count(*)::text from public.saved_searches'),
    (5, 'select count(*)::text from public.my_sent_messages()'),
    (6, 'select count(*)::text from public.terms_acceptances'),
    (7, 'delete from public.listings'),
    (8, 'update public.listings set status = ''closed'''),
    (9, 'delete from public.saved_searches'),
    (10, 'update public.profiles set company = ''Changed'''),
    (11, 'select count(*)::text from public.profiles')) v(o, q) $$;
create function pg_temp.pid90(p text) returns uuid language sql as $$ select pid from who90 where n = p $$;

insert into act90 select 'l', pg_temp.post90('a');
update public.listings set held = false where id = (select r::uuid from act90 where k = 'l');
insert into public.saved_searches (user_id, commodity) values (pg_temp.pid90('a'), 'Iron Ore — Fines');
insert into public.notifications (user_id, type, message) values (pg_temp.pid90('a'), 'saved_search_match', 'note90');
insert into act90 select 'm1', pg_temp.as90('a', format('insert into public.messages (sender_id, listing_id, body) values (%L, %L, ''sent90'')', pg_temp.pid90('a'), r)) from act90 where k = 'l';
insert into act90 select 'm2', pg_temp.as90('b', format('insert into public.messages (sender_id, listing_id, body) values (%L, %L, ''got90'')', pg_temp.pid90('b'), r)) from act90 where k = 'l';
insert into public.message_forward_log (message_id, operator_id, to_user_id)
  select id, pg_temp.pid90('boss'), pg_temp.pid90('a') from public.messages where body = 'got90';
insert into act90 select 'before', to_jsonb(p)::text from public.profiles p where id = pg_temp.pid90('a');

select case when pg_temp.can90() = '1 1 1 1 1 1 1 1 1 1 1' then 'PASS' else 'FAIL ' || pg_temp.can90() end as "T1 CONTROL: an approved member reads and changes what is their own";

\i sql/revert/117_blocked_members_shut_out_revert.sql
update public.profiles set status = 'suspended' where id = pg_temp.pid90('a');
select case when pg_temp.can90() = '1 1 1 1 1 1 1 1 1 1 1' then 'PASS' else 'FAIL ' || pg_temp.can90() end
  as "T2 CONTROL: under the revert a suspended member with a page open still reads, changes and deletes";
\i sql/117_blocked_members_shut_out.sql
\i sql/117_blocked_members_shut_out.sql

select case when pg_temp.can90() = '0 0 0 0 0 0 0 0 0 0 1' then 'PASS' else 'FAIL ' || pg_temp.can90() end
  as "T3 Item202 suspended: the open page reads nothing, changes nothing and deletes nothing; only why is still readable";
update public.profiles set status = 'removed' where id = pg_temp.pid90('a');
select case when pg_temp.can90() = '0 0 0 0 0 0 0 0 0 0 1' then 'PASS' else 'FAIL ' || pg_temp.can90() end as "T4 Item202 on hold: the same";
update public.profiles set status = 'approved' where id = pg_temp.pid90('a');
select case when pg_temp.can90() = '1 1 1 1 1 1 1 1 1 1 1' and (select r::jsonb - 'updated_at' from act90 where k = 'before')
                 = (select to_jsonb(p) - 'updated_at' from public.profiles p where id = pg_temp.pid90('a')) then 'PASS' else 'FAIL ' || pg_temp.can90() end
  as "T5 Item202 reinstated: everything is theirs again, unchanged";

update public.profiles set status = 'pending' where id = pg_temp.pid90('b');
select case when pg_temp.as90('b', 'select public.current_profile_id()::text') = pg_temp.pid90('b')::text
             and pg_temp.as90('b', 'update public.profiles set company = ''Later''') = 'rows 1' then 'PASS' else 'FAIL' end as "T6 an applicant still waiting is as before";

-- A suspended stand-in is no Operator any more, and not a member either; the admin goes on working.
update public.profiles set status = 'suspended' where id = pg_temp.pid90('sen');
select case when pg_temp.as90('sen', 'select count(*)::text from public.listings') = '0' and pg_temp.as90('sen', 'update public.profiles set company = ''X''') = 'rows 0'
             and pg_temp.as90('boss', format('update public.profiles set status = ''approved'' where id = %L', pg_temp.pid90('sen'))) = 'rows 1'
             and pg_temp.as90('boss', 'select (count(*) > 0)::text from public.listings') = 'true'
            then 'PASS' else 'FAIL' end as "T7 a suspended stand-in is shut out too, and the admin can reinstate them";
