-- 56_rls_initplan.sql
--
-- Proves sql/084 and its revert (6 Dec 2026): the 43 policies that called a lookup function bare now call it as (select ...), evaluated once per query, and
-- NOTHING ELSE about who may see or do what has changed. Four proofs:
--   * T1 no policy in public still has a bare call to is_operator(), current_profile_id(), is_approved_participant() or auth.uid() (and 43 policies are wrapped);
--   * T2 the revert puts back the old text of all 43, word for word (the old text is written out below, taken from the database before 084 existed), and
--     applying 084 again gives back exactly the wrapped text; the command, roles and permissive/restrictive of all 44 policies never change;
--   * T3 old and new answer the same: five people (the Operator, two approved members, a pending one, someone not signed in) each read every table,
--     try to update and delete every row of it, and try six inserts, all inside a rolled-back step; the answers under the new policies and under the old
--     ones are identical, line for line;
--   * T4 that comparison is not empty: the people really do get different answers from each other (otherwise "identical" would prove nothing).
--   * T5 re-running sql/rls_policies.sql (which writes the policies it defines) does not bring a bare call back: that file holds the wrapped text too.
-- Ends with 084 applied, as the rest of the suite expects.

\set QUIET on
\pset pager off

\echo
\echo '=========== POLICIES EVALUATE ONCE PER QUERY, AND ANSWER EXACTLY AS BEFORE ==========='

-- Apply 084 now so this test starts from the migrated state whatever ran before (084 only alters policies, so applying it twice is harmless).
\i sql/084_rls_initplan.sql

-- The old text of the 43 policies (from pg_policies before 084), and the unchanged parts of all 44.
create temp table t56_old (tbl text, pol text, q text, c text);
insert into t56_old values
  ($t$activity_log$t$, $t$activity_log_select$t$, $t$is_operator()$t$, null),
  ($t$candidate_recommendations$t$, $t$candidate_recs_operator_select$t$, $t$is_operator()$t$, null),
  ($t$commodities$t$, $t$commodities_delete$t$, $t$is_operator()$t$, null),
  ($t$commodities$t$, $t$commodities_insert$t$, null, $t$is_operator()$t$),
  ($t$commodities$t$, $t$commodities_select$t$, $t$(auth.uid() IS NOT NULL)$t$, null),
  ($t$commodities$t$, $t$commodities_update$t$, $t$is_operator()$t$, null),
  ($t$deal_history$t$, $t$deal_history_select$t$, $t$is_operator()$t$, null),
  ($t$deals$t$, $t$deals_select$t$, $t$is_operator()$t$, null),
  ($t$deals$t$, $t$deals_update$t$, $t$is_operator()$t$, $t$is_operator()$t$),
  ($t$document_checklist$t$, $t$document_checklist_delete$t$, $t$(is_operator() OR (EXISTS ( SELECT 1
   FROM listings l
  WHERE ((l.id = document_checklist.listing_id) AND (l.user_id = current_profile_id())))))$t$, null),
  ($t$document_checklist$t$, $t$document_checklist_insert$t$, null, $t$(is_operator() OR (EXISTS ( SELECT 1
   FROM listings l
  WHERE ((l.id = document_checklist.listing_id) AND (l.user_id = current_profile_id())))))$t$),
  ($t$document_checklist$t$, $t$document_checklist_select$t$, $t$(is_operator() OR (EXISTS ( SELECT 1
   FROM listings l
  WHERE ((l.id = document_checklist.listing_id) AND (l.user_id = current_profile_id())))))$t$, null),
  ($t$document_checklist$t$, $t$document_checklist_update$t$, $t$(is_operator() OR (EXISTS ( SELECT 1
   FROM listings l
  WHERE ((l.id = document_checklist.listing_id) AND (l.user_id = current_profile_id())))))$t$, null),
  ($t$document_requests$t$, $t$document_requests_insert$t$, null, $t$(is_operator() AND (requester_id = current_profile_id()))$t$),
  ($t$document_requests$t$, $t$document_requests_select$t$, $t$((participant_id = current_profile_id()) OR is_operator())$t$, null),
  ($t$document_requests$t$, $t$document_requests_update$t$, $t$((participant_id = current_profile_id()) OR is_operator())$t$, null),
  ($t$invitations$t$, $t$invitations_delete$t$, $t$is_operator()$t$, null),
  ($t$invitations$t$, $t$invitations_insert$t$, null, $t$is_operator()$t$),
  ($t$invitations$t$, $t$invitations_select$t$, $t$is_operator()$t$, null),
  ($t$invitations$t$, $t$invitations_update$t$, $t$is_operator()$t$, null),
  ($t$listings$t$, $t$listings_delete$t$, $t$((user_id = current_profile_id()) OR is_operator())$t$, null),
  ($t$listings$t$, $t$listings_insert$t$, null, $t$((user_id = current_profile_id()) AND (is_approved_participant() OR is_operator()))$t$),
  ($t$listings$t$, $t$listings_select$t$, $t$((user_id = current_profile_id()) OR is_operator())$t$, null),
  ($t$listings$t$, $t$listings_update$t$, $t$((user_id = current_profile_id()) OR is_operator())$t$, null),
  ($t$matches$t$, $t$matches_select$t$, $t$is_operator()$t$, null),
  ($t$matches$t$, $t$matches_update$t$, $t$is_operator()$t$, null),
  ($t$message_forward_log$t$, $t$message_forward_log_insert$t$, null, $t$(is_operator() AND (operator_id = current_profile_id()))$t$),
  ($t$message_forward_log$t$, $t$message_forward_log_select$t$, $t$((to_user_id = current_profile_id()) OR is_operator())$t$, null),
  ($t$message_reads$t$, $t$message_reads_delete$t$, $t$(user_id = current_profile_id())$t$, null),
  ($t$message_reads$t$, $t$message_reads_insert$t$, null, $t$((user_id = current_profile_id()) AND (EXISTS ( SELECT 1
   FROM messages m
  WHERE (m.id = message_reads.message_id))))$t$),
  ($t$message_reads$t$, $t$message_reads_select$t$, $t$(user_id = current_profile_id())$t$, null),
  ($t$messages$t$, $t$messages_insert$t$, null, $t$((sender_id = current_profile_id()) AND (is_approved_participant() OR is_operator()))$t$),
  ($t$messages$t$, $t$messages_select$t$, $t$((sender_id = current_profile_id()) OR is_operator() OR (EXISTS ( SELECT 1
   FROM message_forward_log f
  WHERE ((f.message_id = messages.id) AND (f.to_user_id = current_profile_id())))))$t$, null),
  ($t$messages$t$, $t$messages_update$t$, $t$is_operator()$t$, null),
  ($t$notifications$t$, $t$notifications_insert$t$, null, $t$is_operator()$t$),
  ($t$notifications$t$, $t$notifications_select$t$, $t$((user_id = current_profile_id()) OR is_operator())$t$, null),
  ($t$notifications$t$, $t$notifications_update$t$, $t$((user_id = current_profile_id()) OR is_operator())$t$, null),
  ($t$profiles$t$, $t$profiles_select$t$, $t$((user_id = auth.uid()) OR is_operator())$t$, null),
  ($t$profiles$t$, $t$profiles_update$t$, $t$((user_id = auth.uid()) OR is_operator())$t$, null),
  ($t$saved_searches$t$, $t$saved_searches_delete$t$, $t$(user_id = current_profile_id())$t$, null),
  ($t$saved_searches$t$, $t$saved_searches_insert$t$, null, $t$(user_id = current_profile_id())$t$),
  ($t$saved_searches$t$, $t$saved_searches_select$t$, $t$(user_id = current_profile_id())$t$, null),
  ($t$terms_acceptances$t$, $t$terms_acceptances_select$t$, $t$((profile_id = current_profile_id()) OR is_operator())$t$, null);

create temp table t56_shape as
  select tablename, policyname, cmd, roles::text as roles, permissive from pg_policies where schemaname = 'public';
create temp table t56_new_text as
  select tablename as tbl, policyname as pol, qual as q, with_check as c from pg_policies where schemaname = 'public';

-- T1
create temp table t56_bare as
  select tablename, policyname,
         regexp_replace(coalesce(qual,'') || ' ## ' || coalesce(with_check,''),
                        '\( SELECT (?:public\.|auth\.)?(is_operator|current_profile_id|is_approved_participant|uid)\(\) AS \1\)', '', 'g') as rest
    from pg_policies where schemaname = 'public';
select case when (select count(*) from t56_bare where rest ~ '(is_operator|current_profile_id|is_approved_participant|uid)\(\)') = 0
             and (select count(*) from pg_policies where schemaname = 'public'
                   and (coalesce(qual,'') || coalesce(with_check,'')) ~ '\( SELECT (public\.|auth\.)?(is_operator|current_profile_id|is_approved_participant|uid)\(\) AS') = 43
            then 'PASS' else 'FAIL' end
  as "T1 no policy still calls is_operator, current_profile_id, is_approved_participant or auth.uid bare; 43 are wrapped";

-- the people and their data
select public.test_invite('p56op@example.invalid');
select public.test_invite('p56a@example.invalid');
select public.test_invite('p56b@example.invalid');
select public.test_invite('p56pend@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
 ('56560000-0056-4056-8056-0000000000a1'::uuid, 'p56op@example.invalid',  '{"first_name":"Opa","last_name":"Op","country":"BE","phone":"+32"}'),
 ('56560000-0056-4056-8056-0000000000a2'::uuid, 'p56a@example.invalid',   '{"first_name":"Ann","last_name":"A","country":"ZA","phone":"+27"}'),
 ('56560000-0056-4056-8056-0000000000a3'::uuid, 'p56b@example.invalid',   '{"first_name":"Ben","last_name":"B","country":"CN","phone":"+86"}'),
 ('56560000-0056-4056-8056-0000000000a4'::uuid, 'p56pend@example.invalid','{"first_name":"Pen","last_name":"P","country":"XX","phone":"+0"}');
update public.profiles set role = 'operator', status = 'approved' where email = 'p56op@example.invalid';
update public.profiles set status = 'approved' where email in ('p56a@example.invalid', 'p56b@example.invalid');
select public.test_sign_approved();
insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number)
select id, 'sell', 'Brass', 10, 'Metric tons', 'FOB', 'Chile', 'available', 'P56-' || left(email, 4) from public.profiles where email in ('p56a@example.invalid', 'p56b@example.invalid');
insert into public.saved_searches (user_id, commodity) select id, 'Brass' from public.profiles where email in ('p56a@example.invalid', 'p56b@example.invalid');
insert into public.notifications (user_id, type, message) select id, 'note', 'p56' from public.profiles where email in ('p56a@example.invalid', 'p56b@example.invalid');
insert into public.messages (sender_id, body) select id, 'p56 hello' from public.profiles where email in ('p56a@example.invalid', 'p56b@example.invalid');

-- What each person gets, written as text. Everything runs as that person (role + signed-in id) and the writes are rolled back.
create function pg_temp.t56_snapshot() returns text language plpgsql as $f$
declare
  persona record; tbl text; firstcol text; sig text; n int; lines text[] := '{}'; stmt text; ins record;
begin
  for persona in
    select * from (values
      ('operator', 'authenticated', '56560000-0056-4056-8056-0000000000a1'),
      ('memberA',  'authenticated', '56560000-0056-4056-8056-0000000000a2'),
      ('memberB',  'authenticated', '56560000-0056-4056-8056-0000000000a3'),
      ('pending',  'authenticated', '56560000-0056-4056-8056-0000000000a4'),
      ('nobody',   'anon',          '')
    ) as v(name, rolename, uid) order by name
  loop
    for tbl in select distinct tablename from pg_policies where schemaname = 'public' order by 1 loop
      select column_name into firstcol from information_schema.columns where table_schema = 'public' and table_name = tbl order by ordinal_position limit 1;
      perform set_config('test.uid', persona.uid, true);
      execute format('set local role %I', persona.rolename);
      -- read
      begin
        execute format('select count(*) || '' '' || coalesce(md5(string_agg(t::text, ''|'' order by t::text)), '''') from public.%I t', tbl) into sig;
      exception when others then sig := 'ERR ' || sqlstate; end;
      lines := lines || (persona.name || ' read ' || tbl || ' ' || sig);
      -- update every row to itself, then delete every row; each rolled back
      foreach stmt in array array[format('update public.%I set %I = %I', tbl, firstcol, firstcol), format('delete from public.%I', tbl)] loop
        begin
          execute stmt; get diagnostics n = row_count;
          raise exception using errcode = 'T5601', message = 'ok ' || n;
        exception
          when sqlstate 'T5601' then sig := sqlerrm;
          when others then sig := 'ERR ' || sqlstate || ' ' || left(sqlerrm, 50);
        end;
        lines := lines || (persona.name || ' ' || split_part(stmt, ' ', 1) || ' ' || tbl || ' ' || sig);
      end loop;
      reset role;
    end loop;
    -- six inserts
    for ins in select * from (values
      ('notifications',  format('insert into public.notifications (user_id, type, message) select id, ''x'', ''x'' from public.profiles where email = ''p56a@example.invalid''')),
      ('invitations',    'insert into public.invitations (email) values (''p56inv@example.invalid'')'),
      ('commodities',    'insert into public.commodities (name) values (''P56 stuff'')'),
      ('saved_searches', format('insert into public.saved_searches (user_id, commodity) select id, ''Zinc'' from public.profiles where user_id = %L::uuid', coalesce(nullif(persona.uid, ''), '00000000-0000-0000-0000-000000000000'))),
      ('listings',       format('insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, status, reference_number) select id, ''sell'', ''Brass'', 1, ''Metric tons'', ''FOB'', ''Chile'', ''available'', ''P56-INS'' from public.profiles where user_id = %L::uuid', coalesce(nullif(persona.uid, ''), '00000000-0000-0000-0000-000000000000'))),
      ('messages',       format('insert into public.messages (sender_id, body) select id, ''p56 ins'' from public.profiles where user_id = %L::uuid', coalesce(nullif(persona.uid, ''), '00000000-0000-0000-0000-000000000000')))
    ) as v(tname, istmt) loop
      perform set_config('test.uid', persona.uid, true);
      execute format('set local role %I', persona.rolename);
      begin
        execute ins.istmt; get diagnostics n = row_count;
        raise exception using errcode = 'T5601', message = 'ok ' || n;
      exception
        when sqlstate 'T5601' then sig := sqlerrm;
        when others then sig := 'ERR ' || sqlstate || ' ' || left(sqlerrm, 50);
      end;
      reset role;
      lines := lines || (persona.name || ' insert ' || ins.tname || ' ' || sig);
    end loop;
  end loop;
  perform set_config('test.uid', '', true);
  return array_to_string(lines, E'\n');
end $f$;

create temp table t56_snap (label text primary key, body text);
insert into t56_snap values ('new', pg_temp.t56_snapshot());

-- the revert
\i sql/revert/084_rls_initplan_revert.sql
insert into t56_snap values ('old', pg_temp.t56_snapshot());

-- T2 (part 1): after the revert, the old text, word for word
select case when (select count(*) from t56_old o join pg_policies p on p.schemaname = 'public' and p.tablename = o.tbl and p.policyname = o.pol
                   and p.qual is not distinct from o.q and p.with_check is not distinct from o.c) = 43
             and (select count(*) from pg_policies where schemaname = 'public'
                   and (coalesce(qual,'') || coalesce(with_check,'')) ~ '\( SELECT (public\.|auth\.)?(is_operator|current_profile_id|is_approved_participant|uid)\(\) AS') = 0
             and (select count(*) from (select tablename, policyname, cmd, roles::text, permissive from pg_policies where schemaname = 'public'
                                         except select * from t56_shape) x) = 0
             and (select count(*) from pg_policies where schemaname = 'public') = 44
            then 'PASS' else 'FAIL' end
  as "T2a the revert restores the old text of all 43 policies word for word and changes nothing else about the 44";

-- apply 084 again
\i sql/084_rls_initplan.sql
select case when (select count(*) from t56_new_text n join pg_policies p on p.schemaname = 'public' and p.tablename = n.tbl and p.policyname = n.pol
                   and p.qual is not distinct from n.q and p.with_check is not distinct from n.c) = 44
             and (select count(*) from (select tablename, policyname, cmd, roles::text, permissive from pg_policies where schemaname = 'public'
                                         except select * from t56_shape) x) = 0
            then 'PASS' else 'FAIL' end
  as "T2b applying 084 again gives back exactly the wrapped text, and the command and roles of every policy are unchanged";

-- T3
select case when (select body from t56_snap where label = 'new') = (select body from t56_snap where label = 'old')
            then 'PASS' else 'FAIL' end
  as "T3 five people reading, updating, deleting and inserting everywhere get identical answers under the old and the new policies";

-- T4: the comparison has something to compare
select case when (select count(distinct split_part(l, ' ', 1) || split_part(l, ' ', 2) || split_part(l, ' ', 3) || regexp_replace(split_part(l, ' ', 4), '[0-9a-f]{32}', 'H'))
                    from unnest(string_to_array((select body from t56_snap where label = 'new'), E'\n')) l) > 100
             and exists (select 1 from unnest(string_to_array((select body from t56_snap where label = 'new'), E'\n')) l where l like 'operator update %ok %' and l not like '% ok 0')
             and exists (select 1 from unnest(string_to_array((select body from t56_snap where label = 'new'), E'\n')) l where l like 'memberA read listings %')
             and (select count(distinct l2) from (select regexp_replace(l, '^\w+ ', '') l2 from unnest(string_to_array((select body from t56_snap where label = 'new'), E'\n')) l where l like 'nobody %' or l like 'operator %') q) > 40
            then 'PASS' else 'FAIL' end
  as "T4 the comparison is not empty: the people get many different answers from each other, and the Operator really changes rows";

-- T5: re-running sql/rls_policies.sql cannot unwrap the policies (it holds the wrapped text itself)
\i sql/rls_policies.sql
create temp table t56_bare2 as
  select tablename, policyname,
         regexp_replace(coalesce(qual,'') || ' ## ' || coalesce(with_check,''),
                        '\( SELECT (?:public\.|auth\.)?(is_operator|current_profile_id|is_approved_participant|uid)\(\) AS \1\)', '', 'g') as rest
    from pg_policies where schemaname = 'public';
select case when (select count(*) from t56_bare2 where rest ~ '(is_operator|current_profile_id|is_approved_participant|uid)\(\)') = 0
             and (select count(*) from pg_policies where schemaname = 'public'
                   and (coalesce(qual,'') || coalesce(with_check,'')) ~ '\( SELECT (public\.|auth\.)?(is_operator|current_profile_id|is_approved_participant|uid)\(\) AS') = 43
            then 'PASS' else 'FAIL' end
  as "T5 re-running sql/rls_policies.sql leaves no bare call and the same 43 wrapped policies";
-- leave the suite as the rest of it expects: 084 applied
\i sql/084_rls_initplan.sql
