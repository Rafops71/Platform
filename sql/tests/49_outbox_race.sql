-- 49_outbox_race.sql
--
-- The race behind mailbox-flow's "6. teardown removes every test account and all its data" (CI run 46400360530, attempt 2,
-- 30 Nov 2026), shown in the database, step by step, with the order cleanup() in tests/e2e/helpers/fixtures.js works in:
--   1. cleanup() deletes the email_outbox rows addressed to its accounts;
--   2. ... other deletes ...;
--   3. cleanup() deletes the accounts (auth users, and the profiles with them).
-- Another worker's spec that POSTS A LISTING between 1 and 3 makes trg_queue_listing_emails() (sql/008) queue one outbox row
-- for EVERY approved profile, the account being cleaned up included, linked to THE OTHER WORKER'S listing. Nothing of this
-- worker removes it. The fix is a second delete of the rows addressed to those accounts after step 3, because after step 3
-- nothing can be queued for them any more.
--   T1 a listing posted after step 1 queues a row for the account that is still there
--   T2 that row survives the deletion of the account (no foreign key ties it to the account)
--   T3 deleting by address after the account is gone removes it, and only rows addressed to that account
--   T4 once the account is gone, a new listing queues nothing for it
-- No migration: this proves what the database does; the ordering fix is in fixtures.js and is exercised by
-- tests/e2e/outbox-race.spec.js.

\set QUIET on
\pset pager off

\echo
\echo '=========== THE OUTBOX RACE IN CLEANUP ==========='

select public.test_invite('or-op@example.invalid');
select public.test_invite('or-poster@example.invalid');
select public.test_invite('or-other@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
 ('49494949-0049-0049-0049-000000000001'::uuid, 'or-op@example.invalid',
  jsonb_build_object('first_name','Opal','last_name','Racer','phone','+3200004901','country','Chile','language','en')),
 ('49494949-0049-0049-0049-000000000002'::uuid, 'or-poster@example.invalid',
  jsonb_build_object('first_name','Pia','last_name','Poster','phone','+3200004902','country','Chile','language','en')),
 ('49494949-0049-0049-0049-000000000003'::uuid, 'or-other@example.invalid',
  jsonb_build_object('first_name','Otto','last_name','Other','phone','+3200004903','country','Chile','language','en'));
update public.profiles set role = 'operator', status = 'approved' where email = 'or-op@example.invalid';
update public.profiles set status = 'approved' where email in ('or-poster@example.invalid', 'or-other@example.invalid');
select public.test_sign_approved();
insert into public.saved_searches (user_id, listing_type) select id, 'sell' from public.profiles where email = 'or-other@example.invalid';   -- sql/099: a member is mailed only for an alert of their own

-- Step 1 of cleanup(): the outbox rows addressed to the accounts being cleaned up (here: or-op) are deleted.
delete from public.email_outbox where to_email = 'or-op@example.invalid';

-- The other worker's spec posts a listing now.
insert into public.listings (user_id, type, commodity, incoterm, origin, reference_number)
select id, 'sell', 'Race Copper', 'FOB', 'Chile', 'SELL-OR-1' from public.profiles where email = 'or-poster@example.invalid';

select case when (select count(*) from public.email_outbox o
                   where o.to_email = 'or-op@example.invalid'
                     and o.related_listing_id = (select id from public.listings where reference_number = 'SELL-OR-1')) = 1
            then 'PASS' else 'FAIL' end
  as "T1 a listing posted after the outbox delete queues a row for the account that is still there";

-- Step 3 of cleanup(): the account is deleted (what it leaves behind is removed first, as cleanup() does).
delete from public.notifications where user_id = (select id from public.profiles where email = 'or-op@example.invalid')
   or related_id = (select id from public.profiles where email = 'or-op@example.invalid');
delete from public.activity_log where details->>'email' = 'or-op@example.invalid'
   or user_id = (select id from public.profiles where email = 'or-op@example.invalid');
delete from public.invitations where email = 'or-op@example.invalid';
delete from auth.users where email = 'or-op@example.invalid';

select case when not exists (select 1 from public.profiles where email = 'or-op@example.invalid')
             and (select count(*) from public.email_outbox where to_email = 'or-op@example.invalid') = 1
            then 'PASS' else 'FAIL' end
  as "T2 the row survives the deletion of the account it is addressed to (this is what test 6 then sees)";

-- The fix: the same delete again, after the accounts are gone.
delete from public.email_outbox where to_email = any(array['or-op@example.invalid']) or to_email like any(array['or-op@%']);

select case when (select count(*) from public.email_outbox where to_email = 'or-op@example.invalid') = 0
             and (select count(*) from public.email_outbox where to_email = 'or-other@example.invalid'
                    and related_listing_id = (select id from public.listings where reference_number = 'SELL-OR-1')) = 1
            then 'PASS' else 'FAIL' end
  as "T3 deleting by address after the account is gone removes its rows and no one else's";

insert into public.listings (user_id, type, commodity, incoterm, origin, reference_number)
select id, 'sell', 'Race Copper Two', 'FOB', 'Chile', 'SELL-OR-2' from public.profiles where email = 'or-poster@example.invalid';

select case when (select count(*) from public.email_outbox where to_email = 'or-op@example.invalid') = 0
             and (select count(*) from public.email_outbox where to_email = 'or-other@example.invalid'
                    and related_listing_id = (select id from public.listings where reference_number = 'SELL-OR-2')) = 1
            then 'PASS' else 'FAIL' end
  as "T4 once the account is gone, a new listing queues nothing for it (the window closes at the account delete)";
