-- 85_ai_opinion.sql
--
-- Proves sql/112 and its revert (Item 195; docs/AGREED-2026-12-28-ai-opinion.md): the AI gives an opinion and decides nothing.

\set QUIET on
\pset pager off

\echo
\echo '=========== THE AI GIVES AN OPINION ==========='

create temp table act85 (k text, r text);
grant all on act85 to public;
create temp table who85 (n text primary key, uid uuid, pid uuid);
grant all on who85 to public;
insert into who85 (n, uid) values ('a', '85000000-0000-0000-0000-000000000001'), ('b', '85000000-0000-0000-0000-000000000002'), ('op', '85000000-0000-0000-0000-000000000003');
select public.test_invite(n || '85@example.invalid') from who85;
insert into auth.users (id, email, raw_user_meta_data)
  select uid, n || '85@example.invalid', '{"first_name":"P","last_name":"Q","phone":"+32","country":"Chile","language":"en"}' from who85;
update who85 w set pid = p.id from public.profiles p where p.user_id = w.uid;
update public.profiles set status = 'approved' where id in (select pid from who85);
update public.profiles set operator_tier = null, role = 'participant', appointed_by = null where operator_tier is not null;
update public.profiles set role = 'operator', operator_tier = 'admin' where id = (select pid from who85 where n = 'op');
select public.test_sign_approved();

create function pg_temp.as85(p_who text, p_sql text) returns text language plpgsql as $$
declare v text; n int;
begin
  perform set_config('test.uid', (select uid::text from who85 where who85.n = p_who), true);
  execute 'set local role authenticated';
  begin
    if p_sql ~* '^\s*(select|with)' then execute p_sql into v;
    else execute p_sql; get diagnostics n = row_count; v := 'rows ' || n; end if;
  exception when others then v := sqlstate || ' ' || sqlerrm; end;
  execute 'reset role';
  perform set_config('test.uid', '', true);
  return v;
end $$;
create function pg_temp.new85(p_spec text) returns uuid language sql as $$
  select pg_temp.as85('a', format($q$with i as (insert into public.listings (user_id, reference_number, type, commodity, specification, quantity, unit, incoterm, origin,
      price_conditions, currency, price_unit, poster_role, principal_kind, docs_seen, readiness, truth_confirmed)
    values (%L, 'x', 'sell', 'Iron Ore — Fines', %L, 100, 'Metric tons', 'FOB', 'Chile', '9500', 'USD', 'Metric tons', 'principal', 'producer', 'held', '{own_available}', true)
    returning id) select id::text from i$q$, (select pid from who85 where n = 'a'), p_spec))::uuid $$;
create function pg_temp.id85(p_k text) returns uuid language sql as $$ select r::uuid from act85 where k = p_k $$;
create function pg_temp.hash85(p_id uuid) returns text language sql as $$ select text_hash from public.listing_check_texts(p_id) $$;
create function pg_temp.take85(p_id uuid, p_who text default 'a', p_cap numeric default 1000000) returns bigint language sql volatile as $$
  select count(*) from public.listing_opinion_take(p_id, (select uid from who85 where n = p_who), p_cap) $$;
create function pg_temp.seen85(p_id uuid) returns text language sql as $$
  select pg_temp.as85('op', format('select coalesce(ai_opinion, ''none'') from public.operator_checks_waiting() where listing_id = %L', p_id)) $$;
create function pg_temp.state85(p_id uuid) returns text language sql as $$
  select concat_ws(' ', l.held, c.decided_at is null, (select count(*) from public.get_public_listings() g where g.id = p_id))
    from public.listings l join public.listing_checks c on c.listing_id = l.id where l.id = p_id $$;

\i sql/112_ai_opinion.sql
\i sql/112_ai_opinion.sql

insert into act85 select 'l', pg_temp.new85('Offer one, my own words');
insert into act85 select 'before', pg_temp.state85(pg_temp.id85('l'));
select case when (select r from act85 where k = 'before') = 't t 0' and pg_temp.seen85(pg_temp.id85('l')) = 'none' then 'PASS' else 'FAIL ' || pg_temp.state85(pg_temp.id85('l')) end
  as "T1 CONTROL a new listing waits, with no opinion";
select case when pg_temp.take85(pg_temp.id85('l'), 'b') = 0 and pg_temp.take85(pg_temp.id85('l'), 'a', 1) = 0 then 'PASS' else 'FAIL' end
  as "T2 the text is not handed out for somebody else, nor when the units of the day are spent";
select case when (select coalesce(sum(check_units), 0) from public.translate_daily_budget) = 0 then 'PASS' else 'FAIL' end
  as "T3 a refused request costs no units";
insert into act85 select 'take', pg_temp.take85(pg_temp.id85('l'));   -- its own statement: the count below must see its write
select case when (select r from act85 where k = 'take') = '1' and (select sum(check_units) from public.translate_daily_budget) between 4 and 10 then 'PASS'
            else 'FAIL ' || (select sum(check_units) from public.translate_daily_budget)::text end as "T4 the text is handed out and its units are counted";
do $$ declare w text; begin
  foreach w in array array['contact', 'doubtful', 'clear'] loop
    perform public.listing_opinion_record(pg_temp.id85('l'), w, pg_temp.hash85(pg_temp.id85('l')));
    insert into act85 values ('after ' || w, pg_temp.state85(pg_temp.id85('l')) || ' ' || pg_temp.seen85(pg_temp.id85('l')));
  end loop; end $$;
select case when (select string_agg(r, ',' order by k) from act85 where k like 'after %') = 't t 0 clear,t t 0 contact,t t 0 doubtful' then 'PASS'
            else 'FAIL ' || (select string_agg(r, ',' order by k) from act85 where k like 'after %') end
  as "T5 whatever the AI says the listing goes on waiting, unseen by others, and the Operator reads the opinion";
select case when pg_temp.take85(pg_temp.id85('l')) = 0 then 'PASS' else 'FAIL' end as "T6 a text that has an opinion is not read again";
select case when pg_temp.as85('a', 'select to_jsonb(c)::text from public.my_listing_checks() c limit 1') not like '%opinion%'
             and pg_temp.as85('a', 'select ai_opinion from public.listing_checks') like '42501%'
             and pg_temp.as85('a', 'select count(*)::text from public.operator_checks_waiting()') not in ('1', '2') then 'PASS' else 'FAIL' end
  as "T7 the owner of the listing is not told the opinion";
select case when pg_temp.as85('a', format('select public.listing_opinion_record(%L, ''clear'', ''x'')::text', pg_temp.id85('l'))) like '42501%'
             and pg_temp.as85('op', format('select count(*)::text from public.listing_opinion_take(%L, %L, 1)', pg_temp.id85('l'), (select uid from who85 where n = 'a'))) like '42501%'
             and not has_function_privilege('anon', 'public.listing_opinion_record(uuid,text,text)', 'execute')
             and not has_table_privilege('authenticated', 'public.ai_opinion_results', 'select') then 'PASS' else 'FAIL' end
  as "T8 nobody signed in can write an opinion, take a text or read the count";
insert into act85 select 'old', pg_temp.hash85(pg_temp.id85('l'));
select pg_temp.as85('a', format('update public.listings set specification = ''Offer one, other words'', truth_confirmed = true where id = %L', pg_temp.id85('l')));
select case when pg_temp.seen85(pg_temp.id85('l')) = 'none' and not public.listing_opinion_record(pg_temp.id85('l'), 'clear', (select r from act85 where k = 'old'))
             and pg_temp.seen85(pg_temp.id85('l')) = 'none' then 'PASS' else 'FAIL ' || pg_temp.seen85(pg_temp.id85('l')) end
  as "T9 when the text changes its old opinion is not shown, and one about the old text is not stored";
select case when pg_temp.take85(pg_temp.id85('l')) + pg_temp.take85(pg_temp.id85('l')) + pg_temp.take85(pg_temp.id85('l')) = 3 and pg_temp.take85(pg_temp.id85('l')) = 0 then 'PASS' else 'FAIL' end
  as "T10 a text that never gets an answer is tried three times and no more";
select public.listing_opinion_record(pg_temp.id85('l'), 'contact', pg_temp.hash85(pg_temp.id85('l')));
insert into act85 select 'decide', pg_temp.as85('op', format('select public.operator_decide_listing_check(%L, true, %L)::text', pg_temp.id85('l'), pg_temp.hash85(pg_temp.id85('l'))));
select case when pg_temp.state85(pg_temp.id85('l')) like 'f f %' and (select string_agg(opinion || ' ' || approved, ',') from public.ai_opinion_results) = 'contact true' then 'PASS'
            else 'FAIL ' || pg_temp.state85(pg_temp.id85('l')) || ' ' || (select r from act85 where k = 'decide') end
  as "T11 the Operator decides against the opinion, the listing goes live, and both are counted";
select case when pg_temp.take85(pg_temp.id85('l')) = 0 and not public.listing_opinion_record(pg_temp.id85('l'), 'contact', pg_temp.hash85(pg_temp.id85('l'))) then 'PASS' else 'FAIL' end
  as "T12 after the decision nothing is read or stored";

\i sql/revert/112_ai_opinion_revert.sql
insert into act85 select 'm', pg_temp.new85('Offer two, my own words');
insert into act85 select 'm list', pg_temp.as85('op', format('select count(*)::text from public.operator_checks_waiting() where listing_id = %L', pg_temp.id85('m')));
insert into act85 select 'm decide', pg_temp.as85('op', format('select public.operator_decide_listing_check(%L, true, %L)::text', pg_temp.id85('m'), pg_temp.hash85(pg_temp.id85('m'))));
select case when to_regclass('public.ai_opinion_results') is null and to_regprocedure('public.listing_opinion_take(uuid,uuid,numeric)') is null
             and (select r from act85 where k = 'm list') = '1' and pg_temp.state85(pg_temp.id85('m')) like 'f f %' then 'PASS'
            else concat_ws(' ', 'FAIL', (select r from act85 where k = 'm list'), (select r from act85 where k = 'm decide'), pg_temp.state85(pg_temp.id85('m'))) end
  as "T13 the revert takes it away and the Operator can still decide";
\i sql/112_ai_opinion.sql
\i sql/113_email_config_waits.sql
