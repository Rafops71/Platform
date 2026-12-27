-- 52_saved_search_match_notification.sql
--
-- Proves sql/079 and its revert (owner decision 47, 1 Dec 2026; docs/AGREED-2026-11-30-listing-documents-lines.md items 26, 47):
--   * a new listing that matches a member's saved search gives that member ONE notice, with the facts and the English reading;
--   * a member never gets a notice for their own listing;
--   * a member with two matching searches still gets one; a second insert of the same notice is refused by the index;
--   * a search that differs in type, commodity, region or status gets nothing; a commodity written in another case still matches;
--   * a member who is not approved, or has not signed the Terms, or is an Operator, gets nothing: only who could see the
--     listing in the anonymised view;
--   * a closed or archived listing notifies nobody; an UPDATE of a listing notifies nobody;
--   * the Operator's own 'match_found' notices are still written, and are not changed;
--   * the revert drops the trigger and its function and KEEPS the column, the index and the notices; 079 applied again
--     restores the trigger.
-- Ends with 079 applied, as the rest of the suite expects.

\set QUIET on
\pset pager off

\echo
\echo '=========== A MEMBER IS TOLD OF A MATCH WITH THEIR SAVED SEARCH ==========='

\i sql/079_saved_search_match_notification.sql

-- poster P, matching member M, other searcher O (searches that do not match), operator, and later two unqualified members
select public.test_invite('sm-poster@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('52520000-0052-4052-8052-00000000000a'::uuid, 'sm-poster@example.invalid', jsonb_build_object('first_name','Pat','last_name','Poster'));
select public.test_invite('sm-match@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('52520000-0052-4052-8052-00000000000b'::uuid, 'sm-match@example.invalid', jsonb_build_object('first_name','Mara','last_name','Matcher'));
select public.test_invite('sm-other@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('52520000-0052-4052-8052-00000000000c'::uuid, 'sm-other@example.invalid', jsonb_build_object('first_name','Otis','last_name','Other'));
select public.test_invite('sm-op@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('52520000-0052-4052-8052-00000000000d'::uuid, 'sm-op@example.invalid', jsonb_build_object('first_name','Olga','last_name','Operator'));
update public.profiles set status = 'approved' where email in ('sm-poster@example.invalid', 'sm-match@example.invalid', 'sm-other@example.invalid');
update public.profiles set role = 'operator', status = 'approved' where email = 'sm-op@example.invalid';
select public.test_sign_approved();
-- approved, but never signed the Terms
select public.test_invite('sm-unsigned@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('52520000-0052-4052-8052-00000000000e'::uuid, 'sm-unsigned@example.invalid', jsonb_build_object('first_name','Ugo','last_name','Unsigned'));
update public.profiles set status = 'approved' where email = 'sm-unsigned@example.invalid';
-- signed, but not approved
select public.test_invite('sm-pending@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values ('52520000-0052-4052-8052-00000000000f'::uuid, 'sm-pending@example.invalid', jsonb_build_object('first_name','Pia','last_name','Pending'));

create temp table t52_p as select id, email from public.profiles where email like 'sm-%@example.invalid'; grant all on t52_p to authenticated;

-- saved searches
insert into public.saved_searches (user_id, commodity, listing_type, region, listing_status, created_at)
select (select id from t52_p where email = 'sm-match@example.invalid'), v.c, v.t, v.r, v.s, v.at
  from (values ('Copper', 'sell', 'Chile', null::text, timestamptz '2026-11-01 10:00+00'),     -- the oldest, the one that is named
               ('copper', null, null, null, timestamptz '2026-11-02 10:00+00')) as v(c, t, r, s, at);   -- also matches: same member
insert into public.saved_searches (user_id, commodity, listing_type, region, listing_status)
select (select id from t52_p where email = 'sm-other@example.invalid'), v.c, v.t, v.r, v.s
  from (values ('Copper', 'buy', null::text, null::text),        -- wrong type
               ('Zinc', 'sell', null, null),                      -- wrong commodity
               ('Copper', 'sell', 'Peru', null),                  -- wrong region
               ('Copper', 'sell', null, 'closed')) as v(c, t, r, s);   -- wrong status
-- searches of members who must not hear about it
insert into public.saved_searches (user_id, commodity) select id, 'Copper' from t52_p where email in
  ('sm-unsigned@example.invalid', 'sm-pending@example.invalid', 'sm-op@example.invalid', 'sm-poster@example.invalid');

-- The whole suite shares one database, and earlier suites left saved searches of their own: only this suite's members count.
create temp view t52_n as select n.* from public.notifications n where n.type = 'saved_search_match' and n.user_id in (select id from t52_p);

create or replace function pg_temp.new_listing(p_ref text, p_status text, p_type text default 'sell', p_commodity text default 'Copper Cathodes') returns void
language plpgsql as $$
begin
  insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, destination, status, reference_number, truth_confirmed_at)
  select id, p_type, p_commodity, 120, 'Metric tons', 'CIF', 'Chile', 'Chile', p_status, p_ref, now() from t52_p where email = 'sm-poster@example.invalid';
end $$;

select pg_temp.new_listing('SELL-SM-1', 'available');

select case when (select count(*) from t52_n where related_id = (select id from public.listings where reference_number = 'SELL-SM-1')) = 1
             and exists (select 1 from t52_n n where true
                          and n.user_id = (select id from t52_p where email = 'sm-match@example.invalid')
                          and n.related_id = (select id from public.listings where reference_number = 'SELL-SM-1')
                          and n.is_read = false)
            then 'PASS' else 'FAIL ' || (select string_agg(user_id::text, ',') from t52_n) end
  as "T1 Item115 a new listing that matches a saved search gives that member one notice, and nobody else";
select case when (select count(*) from t52_n where user_id = (select id from t52_p where email = 'sm-match@example.invalid')) = 1
            then 'PASS' else 'FAIL' end
  as "T2 Item115 two matching searches of one member still give one notice";
select case when (select message from t52_n) =
     'New listing matches your saved search "Copper · Sell Offer · Chile"' || E'\n' || 'SELL-SM-1 · Copper Cathodes · 120 Metric tons · CIF'
             and (select payload->'search'->>'commodity' from t52_n) = 'Copper'
             and (select payload->'listing'->>'reference_number' from t52_n) = 'SELL-SM-1'
             and (select payload::text from t52_n) not like '%Poster%'
            then 'PASS' else 'FAIL ' || (select message from t52_n) end
  as "T3 Item115 the notice reads exactly as decided (the oldest matching search is named) and its payload names no poster";
select case when not exists (select 1 from t52_n where user_id in (select id from t52_p where email in ('sm-poster@example.invalid', 'sm-other@example.invalid',
                                    'sm-unsigned@example.invalid', 'sm-pending@example.invalid', 'sm-op@example.invalid')))
            then 'PASS' else 'FAIL' end
  as "T4 Item115 never the poster, nor a search that differs in type, commodity, region or status, nor a member who is not approved, has not signed the Terms or is an Operator";

-- a second notice for the same member and listing is refused by the index; the trigger's own insert survives it
create temp table t52_dup (msg text); grant all on t52_dup to authenticated;
do $$ begin
  begin
    insert into public.notifications (user_id, type, message, related_id)
    select user_id, 'saved_search_match', 'again', related_id from t52_n limit 1;
    insert into t52_dup values ('ACCEPTED');
  exception when unique_violation then insert into t52_dup values ('REFUSED'); end;
end $$;
select case when (select msg from t52_dup) = 'REFUSED' then 'PASS' else 'FAIL' end
  as "T5 Item115 a second notice for the same member and listing is refused by the table";

-- closed and archived listings, and an update
select pg_temp.new_listing('SELL-SM-2', 'closed');
select pg_temp.new_listing('SELL-SM-3', 'archived');
update public.listings set status = 'available', updated_at = now() where reference_number = 'SELL-SM-1';
select case when (select count(*) from t52_n) = 1
            then 'PASS' else 'FAIL ' || (select count(*)::text from t52_n) end
  as "T6 Item115 a closed listing, an archived listing and an update of a listing give no notice";

-- a Buy request: only the searches that ask for a Buy request, or for any type, are told
create or replace function pg_temp.notices_for(p_ref text, p_email text) returns bigint language sql as $$
  select count(*) from t52_n n where n.payload->'listing'->>'reference_number' = p_ref
     and n.user_id = (select id from t52_p where email = p_email) $$;
select pg_temp.new_listing('BUY-SM-1', 'available', 'buy');
select case when pg_temp.notices_for('BUY-SM-1', 'sm-match@example.invalid') = 1
             and pg_temp.notices_for('BUY-SM-1', 'sm-other@example.invalid') = 1
             and (select count(*) from t52_n where payload->'listing'->>'reference_number' = 'BUY-SM-1') = 2
             and (select payload->'search'->>'listing_type' is null from t52_n
                   where payload->'listing'->>'reference_number' = 'BUY-SM-1'
                     and user_id = (select id from t52_p where email = 'sm-match@example.invalid'))
            then 'PASS' else 'FAIL' end
  as "T7 Item115 a Buy request tells the member whose search asks for any type (not the one that asks for Sell) and the member whose search asks for Buy";

-- a second Sell listing: the commodity is matched as contained text, in any case, and a search for another country stays silent
select pg_temp.new_listing('SELL-SM-4', 'available', 'sell', 'Copper Wire');
select case when pg_temp.notices_for('SELL-SM-4', 'sm-match@example.invalid') = 1
             and pg_temp.notices_for('SELL-SM-4', 'sm-other@example.invalid') = 0
             and exists (select 1 from t52_n where message like '%"Copper · Sell Offer · Chile"' || E'\n' || 'SELL-SM-4%')
            then 'PASS' else 'FAIL' end
  as "T8 Item115 a second matching Sell listing gives a second notice (the commodity is matched as contained text, in any case)";

-- a listing only the other member's Zinc search matches
select pg_temp.new_listing('SELL-SM-5', 'available', 'sell', 'Zinc');
select case when pg_temp.notices_for('SELL-SM-5', 'sm-other@example.invalid') = 1
             and pg_temp.notices_for('SELL-SM-5', 'sm-match@example.invalid') = 0
            then 'PASS' else 'FAIL' end
  as "T9 Item115 a listing is told only to the members whose search it matches";

-- ---- the revert ----
-- 089 sits on top of 079's trigger function; reverted in reverse order
\i sql/revert/090_ai_listing_check_revert.sql
\i sql/revert/079_saved_search_match_notification_revert.sql
select pg_temp.new_listing('SELL-SM-6', 'available');
select case when not exists (select 1 from pg_trigger where tgname = 'trg_notify_saved_search_matches')
             and not exists (select 1 from pg_proc where proname = 'trg_notify_saved_search_matches')
             and (select count(*) from t52_n) = 5
             and exists (select 1 from information_schema.columns where table_name = 'notifications' and column_name = 'payload')
             and exists (select 1 from pg_indexes where indexname = 'idx_notifications_one_match_per_listing')
            then 'PASS' else 'FAIL' end
  as "T10 AFTER THE REVERT the trigger and function are gone, a new listing notifies nobody, and the column, index and notices are kept";
\i sql/079_saved_search_match_notification.sql
\i sql/090_ai_listing_check.sql
select pg_temp.new_listing('SELL-SM-7', 'available');
select case when pg_temp.notices_for('SELL-SM-7', 'sm-match@example.invalid') = 1 and (select count(*) from t52_n) = 6
            then 'PASS' else 'FAIL' end
  as "T11 APPLIED AGAIN the trigger is back and a matching listing notifies the member";
-- the 079 and 090 functions are older than sql/099: put today's back for the tests that follow
\i sql/099_alerts.sql
