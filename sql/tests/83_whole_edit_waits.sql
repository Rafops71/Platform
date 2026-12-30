-- 83_whole_edit_waits.sql
--
-- Proves sql/110 and its revert (owner's choice, 28 Dec 2026; docs/AGREED-2026-12-28-whole-edit-waits.md; Item 190).

\set QUIET on
\pset pager off

\echo
\echo '=========== THE WHOLE EDIT WAITS ==========='

create temp table act83 (k text, r text);
grant all on act83 to public;
create temp table who83 (n text primary key, uid uuid, pid uuid);
grant all on who83 to public;
insert into who83 (n, uid) values ('a', '83000000-0000-0000-0000-000000000001'), ('b', '83000000-0000-0000-0000-000000000002'), ('op', '83000000-0000-0000-0000-000000000003');
select public.test_invite(n || '83@example.invalid') from who83;
insert into auth.users (id, email, raw_user_meta_data)
  select uid, n || '83@example.invalid', '{"first_name":"P","last_name":"Q","phone":"+32","country":"Chile","language":"en"}' from who83;
update who83 w set pid = p.id from public.profiles p where p.user_id = w.uid;
update public.profiles set status = 'approved' where id in (select pid from who83);
update public.profiles set operator_tier = null, role = 'participant', appointed_by = null where operator_tier is not null;
update public.profiles set role = 'operator', operator_tier = 'admin' where id = (select pid from who83 where n = 'op');
select public.test_sign_approved();

create function pg_temp.as83(p_who text, p_sql text) returns text language plpgsql as $$
declare v text; n int;
begin
  perform set_config('test.uid', (select uid::text from who83 where who83.n = p_who), true);
  execute 'set local role authenticated';
  begin
    if p_sql ~* '^\s*(select|with)' then execute p_sql into v;
    else execute p_sql; get diagnostics n = row_count; v := 'rows ' || n; end if;
  exception when others then v := sqlstate || ' ' || sqlerrm; end;
  execute 'reset role';
  perform set_config('test.uid', '', true);
  return v;
end $$;
-- A published offer: 9500 USD per metric ton, 100 of them, one document ticked.
create function pg_temp.live83() returns uuid language plpgsql as $$
declare v uuid;
begin
  v := pg_temp.as83('a', format($q$with i as (insert into public.listings (user_id, reference_number, type, commodity, specification, quantity, unit, incoterm, origin,
      price_conditions, currency, price_unit, poster_role, principal_kind, docs_seen, readiness, truth_confirmed)
    values (%L, 'x', 'sell', 'Iron Ore — Fines', 'Grade A', 100, 'Metric tons', 'FOB', 'Chile', '9500', 'USD', 'Metric tons', 'principal', 'producer', 'held', '{own_available}', true)
    returning id) select id::text from i$q$, (select pid from who83 where n = 'a')))::uuid;
  perform pg_temp.as83('a', format($q$insert into public.document_checklist (listing_id, doc_type, indicated) values (%1$L, 'Photos', true), (%1$L, 'Videos', false)$q$, v));
  perform public.listing_check_record(v, 'clear');
  return v;
end $$;
-- What the form does: every field, then the ticks.
create function pg_temp.save83(p_id uuid, p_set text, p_photos boolean default true, p_videos boolean default false) returns text language plpgsql as $$
declare v text;
begin
  v := pg_temp.as83('a', format('update public.listings set %s, truth_confirmed = true where id = %L', p_set, p_id));
  if v <> 'rows 1' then return v; end if;
  return v || ' ' || pg_temp.as83('a', format($q$insert into public.document_checklist (listing_id, doc_type, indicated) values (%1$L, 'Photos', %2$L), (%1$L, 'Videos', %3$L)
    on conflict (listing_id, doc_type) do update set indicated = excluded.indicated$q$, p_id, p_photos, p_videos));
end $$;
-- What another member reads in Browse, with the ticks.
create function pg_temp.shown83(p_id uuid) returns text language sql as $$
  select pg_temp.as83('b', format($q$select concat_ws(' ', price_type, price_conditions, currency, price_unit, price_reference, price_adjust, quantity, commodity, specification)
                                       from public.get_public_listings() where id = %L$q$, p_id))
      || ' ' || (select string_agg(doc_type, '+' order by doc_type) from public.document_checklist where listing_id = p_id and indicated) $$;
create function pg_temp.decide83(p_id uuid, p_yes boolean) returns text language sql as $$
  select pg_temp.as83('op', format('select public.operator_decide_listing_check(%L, %L, %L)::text', p_id, p_yes,
         pg_temp.as83('op', format('select text_hash from public.operator_checks_waiting() where listing_id = %L', p_id)))) $$;
create function pg_temp.edit83() returns text language sql as $$ select 'specification = ''Grade A'', price_conditions = ''8700'', currency = ''EUR'', quantity = 50, readiness = ''{own_scheduled}''' $$;
create function pg_temp.id83() returns uuid language sql as $$ select r::uuid from act83 where k = 'l' $$;

-- CONTROL, under the revert: the mix-up.
\i sql/revert/110_whole_edit_waits_revert.sql
insert into act83 select 'c', pg_temp.live83();
select pg_temp.save83((select r from act83 where k = 'c')::uuid, pg_temp.edit83());
select case when pg_temp.shown83((select r from act83 where k = 'c')::uuid) like 'fixed 9500 EUR Metric tons 50 %' then 'PASS' else 'FAIL ' || pg_temp.shown83((select r from act83 where k = 'c')::uuid) end
  as "T1 CONTROL before 110 the old amount was shown with the new currency";
select case when pg_temp.as83('a', format($q$update public.listings set price_type = 'reference', price_conditions = null, price_reference = 'LME', price_direction = 'discount',
         price_adjust_kind = 'percent', price_adjust = 8, currency = null, price_unit = null, truth_confirmed = true where id = %L$q$, (select r from act83 where k = 'c'))) like '23514%'
            then 'PASS' else 'FAIL' end
  as "T2 CONTROL before 110 a fixed price could not become a reference price";
-- that edit, begun before 110, is approved after it
\i sql/110_whole_edit_waits.sql
\i sql/110_whole_edit_waits.sql
insert into act83 select 'cd', coalesce(pg_temp.decide83((select r from act83 where k = 'c')::uuid, true), 'null');
select case when pg_temp.shown83((select r from act83 where k = 'c')::uuid) like 'fixed 8700 EUR%' then 'PASS' else 'FAIL ' || pg_temp.shown83((select r from act83 where k = 'c')::uuid) end
  as "T3 an edit that was already waiting is still approved";

delete from act83;
insert into act83 select 'l', pg_temp.live83();
insert into act83 select 'when', truth_confirmed_at::text from public.listings where id = pg_temp.id83();
insert into act83 select 'save', pg_temp.save83(pg_temp.id83(), pg_temp.edit83(), false, true);
select case when pg_temp.shown83(pg_temp.id83()) = 'fixed 9500 USD Metric tons 100 Iron Ore — Fines Grade A Photos' and (select truth_confirmed_at = (select r::timestamptz from act83 where k = 'when') and readiness = '{own_available}' and not held from public.listings where id = pg_temp.id83())
            then 'PASS' else 'FAIL ' || (select string_agg(r, '; ') from act83) || pg_temp.shown83(pg_temp.id83()) end
  as "T4 Item190 while the edit waits everybody sees the whole old offer: price, currency, quantity, documents and date";
select case when pg_temp.as83('a', format($q$select concat_ws(' ', e->'offer'->>'price_conditions', e->'offer'->>'currency', e->'offer'->>'quantity', e->'documents'->>'Photos', e->'documents'->>'Videos')
                                               from public.my_pending_edit(%L) e$q$, pg_temp.id83())) = '8700 EUR 50 false true'
             and pg_temp.as83('b', format('select public.my_pending_edit(%L)::text', pg_temp.id83())) is null
             and pg_temp.as83('op', format('select public.my_pending_edit(%L)::text', pg_temp.id83())) is null then 'PASS' else 'FAIL' end
  as "T5 Item190 the member reads their own waiting edit, and nobody else does through that door";
select case when pg_temp.as83('op', format($q$select concat_ws(' ', live_offer->>'price_conditions', live_offer->>'currency', new_offer->>'price_conditions', new_offer->>'currency', live_documents->>'Photos', new_documents->>'Photos')
                                               from public.operator_checks_waiting() where listing_id = %L$q$, pg_temp.id83())) = '9500 USD 8700 EUR true false' then 'PASS' else 'FAIL' end
  as "T6 Item190 the Operator reads the whole offer, published and waiting";
select case when (select count(*) from public.activity_log where user_id = (select pid from who83 where n = 'a') and action = 'listing_edited' and details->>'listing_id' = pg_temp.id83()::text) = 1 then 'PASS' else 'FAIL' end
  as "T7 the member's edit is in the activity log once";
insert into act83 select 'yes', coalesce(pg_temp.decide83(pg_temp.id83(), true), 'null');
select case when pg_temp.shown83(pg_temp.id83()) = 'fixed 8700 EUR Metric tons 50 Iron Ore — Fines Grade A Videos'
             and (select truth_confirmed_at > (select r::timestamptz from act83 where k = 'when') and readiness = '{own_scheduled}' from public.listings where id = pg_temp.id83())
             and (select pending_offer is null and pending_documents is null and verdict = 'clear' from public.listing_checks where listing_id = pg_temp.id83()) then 'PASS'
            else 'FAIL ' || (select r from act83 where k = 'yes') || pg_temp.shown83(pg_temp.id83()) end
  as "T8 Item190 the approval shows the whole new offer at once";

-- a refusal
insert into act83 select 'r1', pg_temp.save83(pg_temp.id83(), $q$specification = 'Grade B', quantity = 7, currency = 'GBP'$q$, true, true);
insert into act83 select 'r2', coalesce(pg_temp.decide83(pg_temp.id83(), false), 'null');
select case when pg_temp.shown83(pg_temp.id83()) = 'fixed 8700 EUR Metric tons 50 Iron Ore — Fines Grade A Videos' and pg_temp.as83('a', format('select state from public.my_listing_checks() where listing_id = %L', pg_temp.id83())) = 'refused'
             and pg_temp.as83('a', format('select public.my_pending_edit(%L)::text', pg_temp.id83())) is null then 'PASS' else 'FAIL ' || pg_temp.shown83(pg_temp.id83()) end
  as "T9 Item190 a refused edit leaves the whole old offer";

-- fixed to reference
insert into act83 select 'ref', pg_temp.save83(pg_temp.id83(), $q$specification = 'Grade A', price_type = 'reference', price_conditions = null, price_reference = 'LME', price_direction = 'discount',
         price_adjust_kind = 'percent', price_adjust = 8, currency = null, price_unit = null$q$);
select case when (select r from act83 where k = 'ref') = 'rows 1 rows 0' and pg_temp.shown83(pg_temp.id83()) like 'fixed 8700 EUR%' then 'PASS' else 'FAIL ' || (select r from act83 where k = 'ref') end
  as "T10 Item190 a fixed price can become a reference price, and waits";
insert into act83 select 'refd', coalesce(pg_temp.decide83(pg_temp.id83(), true), 'null');
select case when pg_temp.shown83(pg_temp.id83()) = 'reference LME 8 50 Iron Ore — Fines Grade A Photos' then 'PASS' else 'FAIL ' || pg_temp.shown83(pg_temp.id83()) end
  as "T11 Item190 and is shown as one after the approval";

-- an edit with nothing to read
insert into act83 select 'q', pg_temp.save83(pg_temp.id83(), $q$specification = 'Grade A', quantity = 60$q$, true, true);
select case when pg_temp.shown83(pg_temp.id83()) = 'reference LME 8 60 Iron Ore — Fines Grade A Photos+Videos' and not exists (select 1 from public.listing_checks where listing_id = pg_temp.id83() and decided_at is null) then 'PASS'
            else 'FAIL ' || pg_temp.shown83(pg_temp.id83()) end
  as "T12 Item190 a change of the quantity or the documents alone is live at once";

-- taking a waiting edit back
insert into act83 select 'u1', pg_temp.save83(pg_temp.id83(), $q$specification = 'Grade C', quantity = 1$q$, false, false);
insert into act83 select 'u2', pg_temp.save83(pg_temp.id83(), $q$specification = 'Grade A', quantity = 60$q$, true, true);
select case when not exists (select 1 from public.listing_checks where listing_id = pg_temp.id83()) and pg_temp.shown83(pg_temp.id83()) = 'reference LME 8 60 Iron Ore — Fines Grade A Photos+Videos' then 'PASS' else 'FAIL' end
  as "T13 Item190 saving the old offer again takes the waiting edit back";

-- closing, renewing and a word of the member's own
insert into act83 select 'w1', pg_temp.save83(pg_temp.id83(), $q$specification = 'Grade A', commodity = 'Ask for Bob', quantity = 5$q$, true, true);
select case when pg_temp.shown83(pg_temp.id83()) = 'reference LME 8 60 Iron Ore — Fines Grade A Photos+Videos' and (select 'Ask for Bob' = any(texts) from public.listing_check_texts(pg_temp.id83())) then 'PASS' else 'FAIL ' || coalesce(pg_temp.shown83(pg_temp.id83()), 'hidden') end
  as "T14 Item186 Item190 a word of the member's own waits to be read, and the old offer stays on show";
insert into act83 select 'n1', pg_temp.as83('a', format('select public.renew_listing(%L)::text', pg_temp.id83()));
insert into act83 select 'n2', pg_temp.as83('a', format($q$update public.listings set status = 'closed' where id = %L$q$, pg_temp.id83()));
select case when (select status = 'closed' from public.listings where id = pg_temp.id83()) and (select decided_at is null and pending_offer->>'commodity' = 'Ask for Bob' from public.listing_checks where listing_id = pg_temp.id83())
            then 'PASS' else 'FAIL ' || (select string_agg(k || '=' || r, '; ') from act83 where k like 'n%') end
  as "T15 Item190 a listing is renewed and closed at once, and the edit goes on waiting";
insert into act83 select 'm', pg_temp.as83('a', format('update public.listings set quantity = 61, truth_confirmed = true where id = %L', pg_temp.id83()));
select case when (select quantity = 61 from public.listings where id = pg_temp.id83()) and (select pending_offer->>'quantity' = '61' from public.listing_checks where listing_id = pg_temp.id83()) then 'PASS' else 'FAIL' end
  as "T16 a change that goes live beside a waiting edit is not undone by its approval";

-- the doors
insert into act83 select 'h', pg_temp.as83('op', format('select text_hash from public.operator_checks_waiting() where listing_id = %L', pg_temp.id83()));
insert into act83 select 'm2', pg_temp.as83('a', format('update public.listings set quantity = 62, truth_confirmed = true where id = %L', pg_temp.id83()));
select case when pg_temp.as83('op', format('select public.operator_decide_listing_check(%L, true, %L)::text', pg_temp.id83(), (select r from act83 where k = 'h'))) like '22023 This text has changed%' then 'PASS' else 'FAIL' end
  as "T17 Item185 Item190 an approval counts only for the whole offer that was on the screen";
insert into act83 select 'x1', pg_temp.as83('b', format($q$insert into public.document_checklist (listing_id, doc_type, indicated) values (%L, 'Photos', false) on conflict (listing_id, doc_type) do update set indicated = false$q$, pg_temp.id83()));
insert into act83 select 'x2', pg_temp.as83('a', format($q$insert into public.document_checklist (listing_id, doc_type, indicated) values (%L, 'Made up', true)$q$, pg_temp.id83()));
select case when (select r from act83 where k = 'x1') like '42501%' and (select r from act83 where k = 'x2') like '23514%'
             and (select pending_documents = '{"Photos": true, "Videos": true}' from public.listing_checks where listing_id = pg_temp.id83()) then 'PASS'
            else 'FAIL ' || (select string_agg(k || '=' || r, '; ') from act83 where k like 'x%') end
  as "T18 nobody else writes a tick into a waiting edit, and no document that is not on the list gets in";
select case when pg_temp.as83('a', $q$select count(*)::text from public.listing_checks$q$) like '42501%'
             and pg_temp.as83('a', format('select public.release_listing_check(%L)::text', pg_temp.id83())) like '42501%'
             and pg_temp.as83('a', format($q$with f as (select set_config('myplatform.release_listing', %1$L, true)) select count(*)::text from f$q$, pg_temp.id83())) = '1'
             and pg_temp.as83('a', format($q$update public.listings set specification = 'Sneaked in', truth_confirmed = true where id = %L$q$, pg_temp.id83())) = 'rows 1'
             and (select specification = 'Grade A' from public.listings where id = pg_temp.id83()) then 'PASS' else 'FAIL' end
  as "T19 a member can neither read the table nor release, whatever mark they set";

-- the revert with an edit waiting, and the way forward again
\i sql/revert/110_whole_edit_waits_revert.sql
select case when to_regprocedure('public.my_pending_edit(uuid)') is null and (select pending_specification = 'Sneaked in' and decided_at is null from public.listing_checks where listing_id = pg_temp.id83())
             and pg_temp.as83('op', 'select count(*)::text from public.operator_checks_waiting()') ~ '^[0-9]+$' then 'PASS' else 'FAIL' end
  as "T20 the revert runs with an edit waiting, whose text goes on waiting";
\i sql/110_whole_edit_waits.sql
select case when to_regprocedure('public.my_pending_edit(uuid)') is not null then 'PASS' else 'FAIL' end
  as "T21 and 110 goes on again";
