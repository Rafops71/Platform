-- 57_remove_under_review.sql
--
-- Proves sql/085 and its revert (6 Dec 2026, docs/AGREED-2026-12-06-remove-under-review.md): the listing status "under_review" is gone from the database.
--   * T1 a listing can no longer be given the status under_review (the check refuses it), but still takes available, negotiation, closed and archived;
--   * T2 a saved search can no longer filter on under_review, but still takes the four others;
--   * T3 a member (a participant) cannot set a listing to negotiation or archived, and the refusal names the two statuses allowed; available and closed still work;
--   * T4 no function in public mentions under_review any more;
--   * T5 the revert lets under_review back in (listings and saved searches) and applying 085 again shuts it out, so the suite goes on with 085 applied.
-- Nothing is decided here that the owner has not: the four statuses are his (option A).

\set QUIET on
\pset pager off

\echo
\echo '=========== THE STATUS UNDER REVIEW IS GONE ==========='

select public.test_invite('ur-member@example.invalid');
insert into auth.users (id, email, raw_user_meta_data)
values ('c5c5c5c5-0057-0057-0057-000000000001'::uuid, 'ur-member@example.invalid',
  jsonb_build_object('first_name','Ursula','last_name','Review','phone','+3200000570',
                     'country','Chile','language','en'));
update public.profiles set status = 'approved' where email = 'ur-member@example.invalid';
select public.test_sign_approved();

insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, reference_number, poster_role, principal_kind, docs_seen, truth_confirmed_at)
select id, 'sell', 'Copper', 10, 'Metric tons', 'FOB', 'Chile', 'SELL-UR-1', 'principal', 'producer', 'held', now()
from public.profiles where email = 'ur-member@example.invalid';

-- Tests 52 and 53 replay migrations 079 and 081, which put the old trigger function back; start from the migrated state (085 only changes constraints and
-- three functions, so applying it twice is harmless).
\i sql/085_remove_under_review.sql

create temp table t57 (label text, msg text);
grant all on t57 to authenticated;

-- The participant guard is switched off for this step only, so that it is the CHECK that answers (not the guard).
alter table public.listings disable trigger user;
-- Each attempt records the refusal's code (or 'accepted').
do $$
declare s text;
begin
  begin update public.listings set status = 'under_review' where reference_number = 'SELL-UR-1'; insert into t57 values ('listing under_review', 'accepted');
  exception when others then insert into t57 values ('listing under_review', sqlstate); end;
  foreach s in array array['available','negotiation','closed','archived'] loop
    begin update public.listings set status = s where reference_number = 'SELL-UR-1'; insert into t57 values ('listing ' || s, 'accepted');
    exception when others then insert into t57 values ('listing ' || s, sqlstate); end;
  end loop;
  begin insert into public.saved_searches (user_id, listing_status) select id, 'under_review' from public.profiles where email = 'ur-member@example.invalid';
        insert into t57 values ('saved under_review', 'accepted');
  exception when others then insert into t57 values ('saved under_review', sqlstate); end;
  foreach s in array array['available','negotiation','closed','archived'] loop
    begin insert into public.saved_searches (user_id, listing_status) select id, s from public.profiles where email = 'ur-member@example.invalid';
          insert into t57 values ('saved ' || s, 'accepted');
    exception when others then insert into t57 values ('saved ' || s, sqlstate); end;
  end loop;
end $$;

select case when (select msg from t57 where label = 'listing under_review') = '23514' then 'PASS'
            else 'FAIL ' || coalesce((select msg from t57 where label = 'listing under_review'), 'none') end
  as "T1a a listing cannot be given the status under_review";
select case when (select count(*) from t57 where label in ('listing available','listing negotiation','listing closed','listing archived') and msg = 'accepted') = 4 then 'PASS'
            else 'FAIL ' || (select string_agg(label || '=' || msg, ', ') from t57 where label like 'listing %') end
  as "T1b available, negotiation, closed and archived are still accepted";
select case when (select msg from t57 where label = 'saved under_review') = '23514' then 'PASS'
            else 'FAIL ' || coalesce((select msg from t57 where label = 'saved under_review'), 'none') end
  as "T2a a saved search cannot filter on under_review";
select case when (select count(*) from t57 where label in ('saved available','saved negotiation','saved closed','saved archived') and msg = 'accepted') = 4 then 'PASS'
            else 'FAIL ' || (select string_agg(label || '=' || msg, ', ') from t57 where label like 'saved %') end
  as "T2b the four other statuses are still accepted in a saved search";
alter table public.listings enable trigger user;
delete from public.saved_searches where user_id = (select id from public.profiles where email = 'ur-member@example.invalid');

-- T3: the member's own change of status.
update public.listings set status = 'available' where reference_number = 'SELL-UR-1';
set role authenticated; set test.uid='c5c5c5c5-0057-0057-0057-000000000001';
do $$
declare s text;
begin
  foreach s in array array['negotiation','archived','available','closed'] loop
    begin update public.listings set status = s where reference_number = 'SELL-UR-1'; insert into t57 values ('member ' || s, 'accepted');
    exception when others then insert into t57 values ('member ' || s, sqlerrm); end;
  end loop;
end $$;
reset role; reset test.uid;

select case when (select msg from t57 where label = 'member negotiation') = 'Participants may only set status to available or closed'
             and (select msg from t57 where label = 'member archived') = 'Participants may only set status to available or closed' then 'PASS'
            else 'FAIL ' || (select string_agg(label || '=' || msg, ' | ') from t57 where label like 'member %') end
  as "T3a a member cannot set negotiation or archived, and the refusal names the two allowed";
select case when (select msg from t57 where label = 'member available') = 'accepted' and (select msg from t57 where label = 'member closed') = 'accepted' then 'PASS'
            else 'FAIL ' || (select string_agg(label || '=' || msg, ' | ') from t57 where label like 'member %') end
  as "T3b a member can still set available and closed";

-- T4: no function in public mentions it any more.
select case when not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                             where n.nspname = 'public' and p.prokind = 'f' and (case when p.prokind = 'f' then pg_get_functiondef(p.oid) end) like '%under_review%') then 'PASS'
            else 'FAIL ' || (select string_agg(p.proname, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                             where n.nspname = 'public' and p.prokind = 'f' and (case when p.prokind = 'f' then pg_get_functiondef(p.oid) end) like '%under_review%') end
  as "T4 no function in public mentions under_review";

-- T5: the revert lets it back in, 085 again shuts it out.
\i sql/revert/085_remove_under_review_revert.sql
alter table public.listings disable trigger user;
update public.listings set status = 'under_review' where reference_number = 'SELL-UR-1';
insert into public.saved_searches (user_id, listing_status) select id, 'under_review' from public.profiles where email = 'ur-member@example.invalid';
alter table public.listings enable trigger user;
select case when (select status from public.listings where reference_number = 'SELL-UR-1') = 'under_review'
             and exists (select 1 from public.saved_searches where listing_status = 'under_review') then 'PASS'
            else 'FAIL' end
  as "T5a after the revert, under_review is accepted again (listings and saved searches)";
delete from public.saved_searches where user_id = (select id from public.profiles where email = 'ur-member@example.invalid');
alter table public.listings disable trigger user;
update public.listings set status = 'available' where reference_number = 'SELL-UR-1';
alter table public.listings enable trigger user;
\i sql/085_remove_under_review.sql
alter table public.listings disable trigger user;
do $$
begin
  begin update public.listings set status = 'under_review' where reference_number = 'SELL-UR-1'; insert into t57 values ('again listing', 'accepted');
  exception when others then insert into t57 values ('again listing', sqlstate); end;
  begin insert into public.saved_searches (user_id, listing_status) select id, 'under_review' from public.profiles where email = 'ur-member@example.invalid';
        insert into t57 values ('again saved', 'accepted');
  exception when others then insert into t57 values ('again saved', sqlstate); end;
end $$;
alter table public.listings enable trigger user;
select case when (select msg from t57 where label = 'again listing') = '23514' and (select msg from t57 where label = 'again saved') = '23514' then 'PASS'
            else 'FAIL ' || (select string_agg(label || '=' || msg, ' | ') from t57 where label like 'again %') end
  as "T5b applying 085 again shuts under_review out of both";
select case when not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                             where n.nspname = 'public' and p.prokind = 'f' and (case when p.prokind = 'f' then pg_get_functiondef(p.oid) end) like '%under_review%') then 'PASS' else 'FAIL' end
  as "T5c and the three functions are the new ones again";
\i sql/099_alerts.sql
