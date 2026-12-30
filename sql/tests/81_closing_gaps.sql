-- 81_closing_gaps.sql
--
-- Proves sql/108 and its revert (owner's yes, 28 Dec 2026; docs/AGREED-2026-12-28-closing-gaps.md; Items 183 to 188). Each group has a CONTROL:
-- the same attempt under the revert goes through, so the refusal after it means something.

\set QUIET on
\pset pager off

\echo
\echo '=========== CLOSING THE GAPS ==========='

create temp table act81 (k text, r text);
grant all on act81 to public;
create temp table who81 (n text primary key, uid uuid, pid uuid);
grant all on who81 to public;
insert into who81 (n, uid) values
  ('a', '81000000-0000-0000-0000-000000000001'), ('b', '81000000-0000-0000-0000-000000000002'),
  ('jun', '81000000-0000-0000-0000-000000000003'), ('sen', '81000000-0000-0000-0000-000000000004'),
  ('boss', '81000000-0000-0000-0000-000000000005'), ('c', '81000000-0000-0000-0000-000000000006'),
  ('d', '81000000-0000-0000-0000-000000000007');
select public.test_invite(n || '81@example.invalid') from who81;
insert into auth.users (id, email, raw_user_meta_data)
  select uid, n || '81@example.invalid', '{"first_name":"P","last_name":"Q","phone":"+32","country":"Chile","language":"en"}' from who81;
update who81 w set pid = p.id from public.profiles p where p.user_id = w.uid;
update public.profiles set status = 'approved' where id in (select pid from who81);
-- the seats: whoever held one steps aside for this file (nothing after it needs them)
update public.profiles set operator_tier = null, role = 'participant', appointed_by = null where operator_tier is not null;
update public.profiles set role = 'operator', operator_tier = 'admin'  where id = (select pid from who81 where n = 'boss');
update public.profiles set role = 'operator', operator_tier = 'senior' where id = (select pid from who81 where n = 'sen');
update public.profiles set role = 'operator', operator_tier = 'junior', appointed_by = (select pid from who81 where n = 'sen') where id = (select pid from who81 where n = 'jun');
select public.test_sign_approved();

-- Runs one statement as one of them, through the same role and rules as the app; what it returned, or the refusal.
create function pg_temp.as81(p_who text, p_sql text) returns text language plpgsql as $$
declare v text; n int;
begin
  perform set_config('test.uid', (select uid::text from who81 where who81.n = p_who), true);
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
create function pg_temp.post81(p_who text, p_extra jsonb default '{}') returns text language plpgsql as $$
declare v jsonb := jsonb_build_object('user_id', (select pid from who81 where n = p_who), 'reference_number', 'x' || gen_random_uuid(), 'type', 'sell',
  'commodity', 'Iron Ore — Fines', 'specification', 'Grade A', 'quantity', 10, 'unit', 'Metric tons', 'incoterm', 'FOB', 'origin', 'Chile',
  'poster_role', 'principal', 'principal_kind', 'producer', 'docs_seen', 'held', 'truth_confirmed', true) || p_extra;
  cols text; vals text;
begin
  select string_agg(quote_ident(key), ','), string_agg(quote_nullable(value), ',') into cols, vals from jsonb_each_text(v);
  return pg_temp.as81(p_who, format('with i as (insert into public.listings (%s) values (%s) returning id) select id::text from i', cols, vals));
end $$;
-- "with ... insert" returns the id through the CTE; the same as the app's insert().select('id').
create function pg_temp.seen81(p_id text) returns boolean language plpgsql as $$
begin return pg_temp.as81('b', format('select count(*)::text from public.get_public_listings() where id = %L', p_id)) = '1'; end $$;
create function pg_temp.edit81(p_id text, p_set text) returns text language plpgsql as $$
begin return pg_temp.as81('a', format('update public.listings set %s, truth_confirmed = true where id = %L', p_set, p_id)); end $$;
create function pg_temp.hash81(p_id text) returns text language sql as $$ select text_hash from public.listing_check_texts(p_id::uuid) $$;

-- ------------------------------------------------------------------ CONTROLS, under the revert
\i sql/revert/108_closing_gaps_revert.sql
insert into act81 select 'c_post', pg_temp.post81('a');
insert into act81 select 'c_held', pg_temp.as81('a', format('update public.listings set held = false where id = %L', (select r from act81 where k = 'c_post')));
select case when pg_temp.seen81((select r from act81 where k = 'c_post')) then 'PASS' else 'FAIL' end
  as "T1 CONTROL before 108 the waiting mark could be written by its owner";
insert into act81 select 'c_origin', pg_temp.post81('a', '{"origin":"write to me@evil.example"}');
insert into act81 select 'c_mail', pg_temp.as81('jun', format('update public.profiles set email = %L where id = %L', 'zz81@example.invalid', (select pid from who81 where n = 'a')));
insert into act81 select 'c_msg', pg_temp.as81('a', format($q$insert into public.messages (sender_id, body, status, created_at) values (%L, 'c', 'ignored', '2020-01-01')$q$, (select pid from who81 where n = 'a')));
select case when (select r from act81 where k = 'c_origin') ~ '^[0-9a-f-]{36}$'
             and (select r from act81 where k = 'c_mail') = 'rows 1'
             and exists (select 1 from public.profiles where email = 'zz81@example.invalid')
             and exists (select 1 from public.messages where sender_id = (select pid from who81 where n = 'a') and status = 'ignored' and created_at < '2021-01-01')
            then 'PASS' else 'FAIL ' || (select string_agg(k || '=' || r, '; ') from act81) end
  as "T2 CONTROL before 108 the other attempts went through too";
update public.profiles set email = 'a81@example.invalid' where id = (select pid from who81 where n = 'a');
delete from public.listings where user_id = (select pid from who81 where n = 'a');
delete from public.messages where sender_id = (select pid from who81 where n = 'a');
delete from act81;

\i sql/108_closing_gaps.sql
\i sql/108_closing_gaps.sql

-- ------------------------------------------------------------------ 1 accounts (Item183)
insert into act81 select 'jun', pg_temp.as81('jun', format('update public.profiles set email = %L, user_id = gen_random_uuid() where id = %L', 'boss81@example.invalid', (select pid from who81 where n = 'a')));
insert into act81 select 'boss', pg_temp.as81('boss', format('update public.profiles set email = %L where id = %L', 'new81@example.invalid', (select pid from who81 where n = 'a')));
select case when (select (email, user_id) = ('a81@example.invalid', (select uid from who81 where n = 'a')) from public.profiles where id = (select pid from who81 where n = 'a'))
            then 'PASS' else 'FAIL ' || (select string_agg(r, '; ') from act81) end
  as "T3 Item183 no Operator changes the e-mail address or the sign-in account of a member";
do $$ begin
  update public.profiles set email = 'BOSS81@example.invalid' where id = (select pid from who81 where n = 'a');
  insert into act81 values ('dup', 'accepted');
exception when unique_violation then insert into act81 values ('dup', 'refused'); end $$;
select case when (select r from act81 where k = 'dup') = 'refused' then 'PASS' else 'FAIL' end
  as "T4 Item183 one address belongs to one profile, capital letters or not";
-- even if a profile showed the wrong address, the link is judged by the account that signs in with it
update public.profiles set email = 'other81@example.invalid' where id = (select pid from who81 where n = 'boss');
update public.profiles set email = 'boss81@example.invalid' where id = (select pid from who81 where n = 'a');
select case when pg_temp.as81('jun', $q$select public.authorize_recovery_link('boss81@example.invalid')::text$q$) like '42501%'
             and pg_temp.as81('jun', $q$select public.authorize_recovery_link('A81@example.invalid')::text$q$) = (select pid::text from who81 where n = 'a')
            then 'PASS' else 'FAIL' end
  as "T5 Item183 a recovery link is judged by the account that signs in with the address";
update public.profiles set email = 'a81@example.invalid' where id = (select pid from who81 where n = 'a');
update public.profiles set email = 'boss81@example.invalid' where id = (select pid from who81 where n = 'boss');
update auth.users set email = 'a81b@example.invalid' where id = (select uid from who81 where n = 'a');
select case when (select email from public.profiles where id = (select pid from who81 where n = 'a')) = 'a81b@example.invalid' then 'PASS' else 'FAIL' end
  as "T6 Item183 a member's own confirmed change of address still reaches the profile";
insert into act81 select 'x', pg_temp.as81('a', format($q$update public.profiles set removed_at = 'infinity', removed_prev_status = 'approved', removed_by = id, appointed_by = id, city = 'Lima' where id = %L$q$, (select pid from who81 where n = 'a')));
insert into act81 select 'x', pg_temp.as81('jun', format('update public.profiles set appointed_by = null where id = %L', (select pid from who81 where n = 'jun')));
select case when (select removed_at is null and removed_prev_status is null and removed_by is null and appointed_by is null and city = 'Lima' from public.profiles where id = (select pid from who81 where n = 'a'))
             and (select appointed_by = (select pid from who81 where n = 'sen') from public.profiles where id = (select pid from who81 where n = 'jun'))
            then 'PASS' else 'FAIL' end
  as "T7 Item183 nobody writes the hold or the appointment on their own profile, and the rest of the profile still saves";

-- ------------------------------------------------------------------ 2 the waiting mark, the reference, the dates (Item184)
delete from act81;
insert into act81 select 'p1', pg_temp.post81('a', '{"reference_number":"<b>x</b>","created_at":"2020-01-01","held":"false","status":"negotiation"}');
insert into act81 select 'u1', pg_temp.as81('a', format($q$update public.listings set held = false, held_since = null, created_at = '2020-01-01' where id = %L$q$, (select r from act81 where k = 'p1')));
select case when (select held and held_since is not null and created_at > now() - interval '1 minute' and status = 'available' from public.listings where id::text = (select r from act81 where k = 'p1'))
             and not pg_temp.seen81((select r from act81 where k = 'p1')) then 'PASS' else 'FAIL ' || (select string_agg(r, '; ') from act81) end
  as "T8 Item184 a member cannot take the waiting mark off, on the way in or later, nor choose the date";
select case when (select reference_number ~ '^SELL-[0-9]{2}-[0-9]{3,}$' from public.listings where id::text = (select r from act81 where k = 'p1')) then 'PASS' else 'FAIL' end
  as "T9 Item184 a made-up reference is replaced by the platform's own";
update public.reference_counters set last_value = last_value + 5000;   -- past every readable name the suites before made up
insert into act81 select 'ref', pg_temp.as81('a', $q$select public.next_reference('sell')$q$);
insert into act81 select 'p2', pg_temp.post81('a', jsonb_build_object('reference_number', (select r from act81 where k = 'ref')));
insert into act81 select 'p3', pg_temp.post81('a', jsonb_build_object('reference_number', (select r from act81 where k = 'ref')));
insert into act81 select 'p4', pg_temp.post81('a', '{"reference_number":"SELL-26-999999999"}');
select case when (select reference_number from public.listings where id::text = (select r from act81 where k = 'p2')) = (select r from act81 where k = 'ref')
             and (select reference_number from public.listings where id::text = (select r from act81 where k = 'p3')) <> (select r from act81 where k = 'ref')
             and (select reference_number from public.listings where id::text = (select r from act81 where k = 'p4')) <> 'SELL-26-999999999'
            then 'PASS' else 'FAIL ' || (select string_agg(k || '=' || r, '; ') from act81) end
  as "T10 Item184 the reference the app was just given is kept; one already used, or never given out, is not";
insert into act81 select 'flood', pg_temp.post81('d', '{"created_at":"2020-01-01"}') from generate_series(1, 22);
select case when (select count(*) from act81 where k = 'flood' and r like '53400%') = 2
             and (select count(*) from public.listings where user_id = (select pid from who81 where n = 'd')) = 20 then 'PASS' else 'FAIL' end
  as "T11 Item46 Item184 an old date on a listing does not get round the hourly limit";
delete from public.listings where user_id = (select pid from who81 where n = 'd');
insert into act81 select 'mflood', pg_temp.as81('d', format($q$insert into public.messages (sender_id, body, status, created_at) values (%L, 'm', 'ignored', '2020-01-01')$q$, (select pid from who81 where n = 'd'))) from generate_series(1, 32);
select case when (select count(*) from act81 where k = 'mflood' and r like '53400%') = 2
             and (select bool_and(status = 'pending_review' and created_at > now() - interval '1 minute') from public.messages where sender_id = (select pid from who81 where n = 'd'))
            then 'PASS' else 'FAIL' end
  as "T12 Item184 every message starts in the Operator's queue, dated by the server, whatever was sent";

-- ------------------------------------------------------------------ 3 the check (Item185, Item186)
delete from act81; delete from public.listings where user_id = (select pid from who81 where n = 'a');
insert into act81 select 'l', pg_temp.post81('a', '{"specification":"clean text"}');
insert into act81 select 'h1', pg_temp.hash81((select r from act81 where k = 'l'));
insert into act81 select 'e', pg_temp.edit81((select r from act81 where k = 'l'), $q$specification = 'other text'$q$);
insert into act81 select 'late', public.listing_check_record((select r from act81 where k = 'l')::uuid, 'clear', (select r from act81 where k = 'h1'));
select case when (select r from act81 where k = 'late') = 'held' and not pg_temp.seen81((select r from act81 where k = 'l')) then 'PASS' else 'FAIL' end
  as "T13 Item185 an answer about the text before does not publish the text now";
insert into act81 select 'now', public.listing_check_record((select r from act81 where k = 'l')::uuid, 'clear', pg_temp.hash81((select r from act81 where k = 'l')));
select case when (select r from act81 where k = 'now') = 'published' and pg_temp.seen81((select r from act81 where k = 'l')) then 'PASS' else 'FAIL' end
  as "T14 Item185 an answer about exactly this text does";
-- the same for the Operator's own decision, on an edit
insert into act81 select 'e2', pg_temp.edit81((select r from act81 where k = 'l'), $q$notes = 'first'$q$);
update public.listing_checks set verdict = 'doubtful' where listing_id::text = (select r from act81 where k = 'l');
insert into act81 select 'oh', pg_temp.as81('jun', format('select text_hash from public.operator_checks_waiting() where listing_id = %L', (select r from act81 where k = 'l')));
insert into act81 select 'e3', pg_temp.edit81((select r from act81 where k = 'l'), $q$notes = 'second'$q$);
insert into act81 select 'od', pg_temp.as81('jun', format('select public.operator_decide_listing_check(%L, true, %L)::text', (select r from act81 where k = 'l'), (select r from act81 where k = 'oh')));
select case when (select r from act81 where k = 'od') like '22023 This text has changed%'
             and (select notes is null from public.listings where id::text = (select r from act81 where k = 'l')) then 'PASS' else 'FAIL ' || (select string_agg(k || '=' || r, '; ') from act81) end
  as "T15 Item185 an Operator's approval counts only for the text on the screen";
insert into act81 select 'od2', pg_temp.as81('jun', format('select public.operator_decide_listing_check(%L, true, %L)::text', (select r from act81 where k = 'l'), pg_temp.hash81((select r from act81 where k = 'l'))));
select case when (select notes = 'second' from public.listings where id::text = (select r from act81 where k = 'l')) then 'PASS' else 'FAIL' end
  as "T16 Item185 and does for that text";
select case when pg_temp.as81('a', 'select count(*)::text from public.operator_checks_waiting()') like '42501%'
             and pg_temp.as81('a', format('select public.operator_decide_listing_check(%L, true, %L)::text', (select r from act81 where k = 'l'), 'x')) like '42501%'
            then 'PASS' else 'FAIL' end
  as "T17 Item185 a member can neither read that list nor decide";

select case when count(*) = 0 then 'PASS' else 'FAIL ' || string_agg(f, ', ') end
  as "T18 Item186 a phone number, e-mail or web address is refused in every text field of a listing"
  from (values ('commodity'), ('unit'), ('origin'), ('destination'), ('price_unit'), ('price_reference'), ('specification'), ('price_conditions'), ('notes')) x(f)
 where pg_temp.post81('c', jsonb_build_object(f, 'see www.evil.example')) not like 'CD001%';
insert into act81 select 'plain', pg_temp.post81('c');
insert into act81 select 'o', pg_temp.post81('c', '{"commodity":"Tungsten, ask for Bob","origin":"Lima, near the port","price_type":"reference","price_reference":"Bob index","price_direction":"premium","price_adjust_kind":"percent","price_adjust":"1"}');
select case when (select texts from public.listing_check_texts((select r from act81 where k = 'o')::uuid)) = array['Grade A', 'Tungsten, ask for Bob', 'Lima, near the port', 'Bob index']
             and (select texts from public.listing_check_texts((select r from act81 where k = 'plain')::uuid)) = array['Grade A'] then 'PASS' else 'FAIL ' || (select r from act81 where k = 'o') end
  as "T19 Item186 a word that is not on the platform's lists goes to the check, and one that is does not";
insert into act81 select 'e4', pg_temp.edit81((select r from act81 where k = 'l'), $q$origin = 'Peru', quantity = 11$q$);
select case when pg_temp.seen81((select r from act81 where k = 'l')) and (select origin = 'Peru' from public.listings where id::text = (select r from act81 where k = 'l')) then 'PASS' else 'FAIL' end
  as "T20 Item186 a live listing moved to another country on the list stays live";
insert into act81 select 'e5', pg_temp.edit81((select r from act81 where k = 'l'), $q$commodity = 'Ask for Bob'$q$);
select case when not pg_temp.seen81((select r from act81 where k = 'l')) and (select 'Ask for Bob' = any(texts) from public.listing_check_texts((select r from act81 where k = 'l')::uuid)) then 'PASS' else 'FAIL' end
  as "T21 Item186 a word of the member's own on a live listing takes it back to waiting until it is read";
insert into act81 select 'ref5', public.listing_check_record((select r from act81 where k = 'l')::uuid, 'contact', pg_temp.hash81((select r from act81 where k = 'l')));
insert into act81 select 'e6', pg_temp.edit81((select r from act81 where k = 'l'), $q$commodity = 'Iron Ore — Fines'$q$);
select case when (select r from act81 where k = 'ref5') = 'refused' and (select decided_at is null from public.listing_checks where listing_id::text = (select r from act81 where k = 'l')) then 'PASS' else 'FAIL' end
  as "T22 Item186 a refused listing that is corrected is read again";

-- ------------------------------------------------------------------ 5 holds (Item187)
delete from act81;
insert into public.notifications (user_id, type, message) select pid, 'saved_search_match', 't81' from who81 where n = 'c';
insert into public.messages (id, sender_id, body, status) select '81000000-0000-0000-0000-0000000000a1', pid, 'from c', 'forwarded' from who81 where n = 'c';
insert into public.message_forward_log (message_id, operator_id, to_user_id, translation, translation_lang) select '81000000-0000-0000-0000-0000000000a1', (select pid from who81 where n = 'boss'), (select pid from who81 where n = 'b'), 'traducido', 'es';
insert into public.listings (user_id, reference_number, type, commodity, incoterm, quantity) select pid, 'BUY-81-MATCH', 'buy', 'Match81', 'FOB', 1 from who81 where n = 'b';
insert into public.listings (user_id, reference_number, type, commodity, incoterm, quantity) select pid, 'SELL-81-MATCH', 'sell', 'Match81', 'FOB', 1 from who81 where n = 'c';
create function pg_temp.trace81(p_who text) returns text language sql as $$
  select pg_temp.as81(p_who, format($q$select concat_ws(',',
     (select count(*) from public.notifications where user_id = %1$L and message = 't81'),
     (select count(*) from public.message_forward_log where message_id = '81000000-0000-0000-0000-0000000000a1'),
     (select count(*) from public.terms_acceptances where profile_id = %1$L),
     (select count(*) from public.matches m where %2$L in (m.listing_a_id, m.listing_b_id)),
     (select count(*) from public.activity_log where user_id = %1$L and action <> 'x') > 0,
     (select count(*) from public.activity_log where action = 'user_status_changed' and 'removed' in (details->>'from', details->>'to') and details->>'profile_id' = %1$L))$q$,
     (select pid from who81 where n = 'c'), (select id from public.listings where reference_number = 'SELL-81-MATCH'))) $$;
insert into public.activity_log (user_id, action) select pid, 'listing_renewed' from who81 where n = 'c';
select case when pg_temp.trace81('jun') = '1,1,1,1,t,0' then 'PASS' else 'FAIL ' || pg_temp.trace81('jun') end
  as "T23 CONTROL before the hold a stand-in sees the member's rows";
insert into act81 select 'hold', coalesce(pg_temp.as81('sen', format($q$select public.soft_remove_member(%L, 'Reason eighty-one.')::text$q$, (select pid from who81 where n = 'c'))), 'ok');
select case when pg_temp.trace81('jun') = '0,0,0,0,f,0' and pg_temp.trace81('sen') = '0,0,0,0,f,0' and pg_temp.trace81('boss') = '1,1,1,1,t,1' then 'PASS'
            else 'FAIL ' || concat_ws(' / ', (select r from act81 where k = 'hold'), pg_temp.trace81('jun'), pg_temp.trace81('sen'), pg_temp.trace81('boss')) end
  as "T24 Item166 Item187 during the hold no stand-in sees any of them, and the admin sees all";
select case when pg_temp.as81('b', $q$select count(*)::text from public.message_forward_log where message_id = '81000000-0000-0000-0000-0000000000a1'$q$) = '0'
             and pg_temp.as81('b', $q$select status || ':' || coalesce(detail, 'no text') from public.my_activity_export() where category = 'message_received'$q$) = 'unavailable:no text'
            then 'PASS' else 'FAIL' end
  as "T25 Item167 Item187 a member reads neither the text nor its translation while the sender is on hold";
insert into public.listings (user_id, reference_number, type, commodity, incoterm, quantity) select pid, 'BUY-81-MATCH2', 'buy', 'Match81', 'FOB', 1 from who81 where n = 'a';
select case when not exists (select 1 from public.matches m join public.listings l on l.id in (m.listing_a_id, m.listing_b_id) where l.reference_number = 'BUY-81-MATCH2') then 'PASS' else 'FAIL' end
  as "T26 Item187 no match is made with the listing of a member on hold";
insert into act81 select 'back', pg_temp.as81('boss', format('select public.restore_member(%L)::text', (select pid from who81 where n = 'c')));
select case when pg_temp.trace81('jun') = '1,1,1,1,t,0' and pg_temp.as81('b', $q$select status || ':' || detail from public.my_activity_export() where category = 'message_received'$q$) = 'forwarded:from c' then 'PASS'
            else 'FAIL ' || pg_temp.trace81('jun') end
  as "T27 Item187 after the restore everything is back, and still no word of the hold for a stand-in";
insert into public.messages (sender_id, body, status) select pid, 's-' || s, s from who81, unnest(array['pending_review', 'on_hold', 'ignored', 'denied', 'replied', 'forwarded']) s where n = 'b';
select case when pg_temp.as81('b', $q$select string_agg(detail || '=' || status, ',' order by detail) from public.my_activity_export() where category = 'message_sent'$q$)
                 = 's-forwarded=sent,s-ignored=sent,s-on_hold=sent,s-pending_review=sent,s-replied=replied' then 'PASS' else 'FAIL' end
  as "T28 Item138 a member's activity list says no more about a sent message than the Mailbox";

-- ------------------------------------------------------------------ 6 deletions (Item188)
insert into public.message_forward_log (message_id, operator_id, to_user_id) select '81000000-0000-0000-0000-0000000000a1', (select pid from who81 where n = 'jun'), (select pid from who81 where n = 'd');
insert into public.invitations (token, email, created_by, expires_at) select 'tok81', 'inv81@example.invalid', pid, now() + interval '7 days' from who81 where n = 'jun';
delete from auth.users where id = (select uid from who81 where n = 'jun');
select case when not exists (select 1 from public.profiles where id = (select pid from who81 where n = 'jun'))
             and (select operator_id is null from public.message_forward_log where to_user_id = (select pid from who81 where n = 'd'))
             and pg_temp.as81('d', $q$select body from public.messages where id = '81000000-0000-0000-0000-0000000000a1'$q$) = 'from c'
             and (select created_by is null from public.invitations where token = 'tok81') then 'PASS' else 'FAIL' end
  as "T29 Item188 deleting an Operator's account leaves what they forwarded in the member's Mailbox, and the invitations they sent";
delete from auth.users where id = (select uid from who81 where n = 'sen');
select case when not exists (select 1 from public.profiles where id = (select pid from who81 where n = 'sen')) then 'PASS' else 'FAIL' end
  as "T30 Item188 and a senior who appointed or deleted others can be deleted";

-- the revert and the way forward again, over all these rows
\i sql/revert/108_closing_gaps_revert.sql
select case when to_regprocedure('public.listing_check_texts(uuid)') is null and to_regclass('public.profiles_email_lower_key') is null then 'PASS' else 'FAIL' end
  as "T31 the revert runs over real rows";
\i sql/108_closing_gaps.sql
\i sql/114_suspended_listings_hidden.sql
select case when to_regprocedure('public.listing_check_texts(uuid)') is not null then 'PASS' else 'FAIL' end
  as "T32 and 108 goes on again";
