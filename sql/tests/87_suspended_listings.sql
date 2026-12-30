-- 87_suspended_listings.sql
--
-- Proves sql/114 and its revert (owner, 29 Dec 2026: "A, hide the listings"; docs/AGREED-2026-12-29-suspended-listings.md; Item 197).
-- CONTROL: under the revert the suspended member's listing is on the board and sets off the alert, so its absence afterwards means something.

\set QUIET on
\pset pager off

\echo
\echo '=========== LISTINGS OF A SUSPENDED MEMBER ==========='

create temp table act87 (k text, r text);
grant all on act87 to public;
create temp table who87 (n text primary key, uid uuid, pid uuid);
grant all on who87 to public;
insert into who87 (n, uid) values ('a', '87000000-0000-0000-0000-000000000001'), ('b', '87000000-0000-0000-0000-000000000002'),
  ('jun', '87000000-0000-0000-0000-000000000003'), ('sen', '87000000-0000-0000-0000-000000000004'), ('boss', '87000000-0000-0000-0000-000000000005');
select public.test_invite(n || '87@example.invalid') from who87;
insert into auth.users (id, email, raw_user_meta_data)
  select uid, n || '87@example.invalid', '{"first_name":"P","last_name":"Q","phone":"+32","country":"Chile","language":"en"}' from who87;
update who87 w set pid = p.id from public.profiles p where p.user_id = w.uid;
update public.profiles set status = 'approved' where id in (select pid from who87);
update public.profiles set operator_tier = null, role = 'participant', appointed_by = null where operator_tier is not null;
update public.profiles set role = 'operator', operator_tier = 'admin'  where id = (select pid from who87 where n = 'boss');
update public.profiles set role = 'operator', operator_tier = 'senior' where id = (select pid from who87 where n = 'sen');
update public.profiles set role = 'operator', operator_tier = 'junior', appointed_by = (select pid from who87 where n = 'sen') where id = (select pid from who87 where n = 'jun');
select public.test_sign_approved();

-- Runs one statement as one of them, through the same role and rules as the app; what it returned, or the refusal.
create function pg_temp.as87(p_who text, p_sql text) returns text language plpgsql as $$
declare v text; n int;
begin
  perform set_config('test.uid', (select uid::text from who87 where who87.n = p_who), true);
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
create function pg_temp.post87(p_who text, p_extra jsonb default '{}') returns text language plpgsql as $$
declare v jsonb := jsonb_build_object('user_id', (select pid from who87 where n = p_who), 'reference_number', 'x' || gen_random_uuid(), 'type', 'sell',
  'commodity', 'Iron Ore — Fines', 'specification', 'Grade A', 'quantity', 10, 'unit', 'Metric tons', 'incoterm', 'FOB', 'origin', 'Chile',
  'poster_role', 'principal', 'principal_kind', 'producer', 'docs_seen', 'held', 'truth_confirmed', true) || p_extra;
  cols text; vals text;
begin
  select string_agg(quote_ident(key), ','), string_agg(quote_nullable(value), ',') into cols, vals from jsonb_each_text(v);
  return pg_temp.as87(p_who, format('with i as (insert into public.listings (%s) values (%s) returning id) select id::text from i', cols, vals));
end $$;

-- Who sees the listing: on the board and by its number, for the other member, the junior and the admin. And how many alerts the member got.
create function pg_temp.sees87(p_key text) returns text language sql as $$
  select string_agg(pg_temp.as87(w, format('select count(*)::text from public.get_public_listings() where id = %L', a.r))
                 || pg_temp.as87(w, format('select count(*)::text from public.get_listing_texts(%L)', a.r)), ' ' order by o)
    from (select r from act87 where k = p_key) a, (values ('b', 1), ('jun', 2), ('boss', 3)) v(w, o) $$;
create function pg_temp.told87(p_key text) returns text language sql as $$
  select (select count(*) from public.notifications where type = 'saved_search_match' and user_id = (select pid from who87 where n = 'b') and related_id = (select r::uuid from act87 where k = p_key))::text $$;
create function pg_temp.set87(p_status text) returns text language sql as $$
  select pg_temp.as87('jun', format('update public.profiles set status = %L where id = %L', p_status, (select pid from who87 where n = 'a'))) $$;

select pg_temp.as87('b', format('insert into public.saved_searches (user_id, commodity) values (%L, ''Iron Ore — Fines'')', (select pid from who87 where n = 'b')));
insert into act87 select 'l', pg_temp.post87('a');
insert into act87 select 'h1', pg_temp.post87('a');
insert into act87 select 'h2', pg_temp.post87('a');
update public.listings set held = false where id = (select r::uuid from act87 where k = 'l');
update public.listings set held = true where id in (select r::uuid from act87 where k in ('h1', 'h2'));
delete from public.notifications where related_id in (select r::uuid from act87 where k in ('h1', 'h2'));
insert into act87 select 'row', to_jsonb(l)::text from public.listings l where id = (select r::uuid from act87 where k = 'l');
select case when pg_temp.sees87('l') = '11 11 11' then 'PASS' else 'FAIL ' || pg_temp.sees87('l') end as "T1 CONTROL: everybody sees the listing of an approved member";

\i sql/revert/114_suspended_listings_hidden_revert.sql
insert into act87 select 'suspend', pg_temp.set87('suspended');
update public.listings set held = false where id = (select r::uuid from act87 where k = 'h1');
select case when (select r from act87 where k = 'suspend') = 'rows 1' and pg_temp.sees87('l') = '11 11 11' and pg_temp.told87('h1') = '1' then 'PASS'
            else 'FAIL ' || pg_temp.sees87('l') || ' told ' || pg_temp.told87('h1') end
  as "T2 CONTROL: under the revert the listing of a suspended member is on the board and sets off an alert";
\i sql/114_suspended_listings_hidden.sql
\i sql/114_suspended_listings_hidden.sql

select case when pg_temp.sees87('l') = '00 11 11' then 'PASS' else 'FAIL ' || pg_temp.sees87('l') end
  as "T3 Item197 the listing of a suspended member is out of sight of another member, and every Operator still sees it";
update public.listings set held = false where id = (select r::uuid from act87 where k = 'h2');
select case when pg_temp.told87('h2') = '0' then 'PASS' else 'FAIL ' || pg_temp.told87('h2') end
  as "T4 Item197 a listing let through while its member is suspended sets off no alert";
insert into act87 select 'back', pg_temp.set87('approved');
select case when (select r from act87 where k = 'back') = 'rows 1' and pg_temp.sees87('l') = '11 11 11'
             and (select r from act87 where k = 'row')::jsonb = (select to_jsonb(l) from public.listings l where id = (select r::uuid from act87 where k = 'l'))
            then 'PASS' else 'FAIL ' || pg_temp.sees87('l') end as "T5 Item197 after reinstating the listing is back for everybody, unchanged";
update public.profiles set status = 'removed' where id = (select pid from who87 where n = 'a');
select case when pg_temp.sees87('l') = '00 00 11' then 'PASS' else 'FAIL ' || pg_temp.sees87('l') end as "T6 the listing of a removed member stays with the admin alone";
update public.profiles set status = 'approved' where id = (select pid from who87 where n = 'a');
select case when pg_temp.as87('b', format('select public.profile_out_of_sight(%L)::text', (select pid from who87 where n = 'a'))) like '42501%' then 'PASS' else 'FAIL' end
  as "T7 a member cannot ask whether another is suspended";
