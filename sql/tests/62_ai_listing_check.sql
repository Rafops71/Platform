-- 62_ai_listing_check.sql
--
-- Proves sql/090 and its revert (owner, 8 Dec 2026, docs/AGREED-2026-12-08-ai-listing-check.md): a member's new listing is held until the check clears it.
--   * T1  a member's new listing is held, shown to nobody else, and sets off no Operator notice and no e-mail to other members;
--   * T2  the owner still reads their own held listing; get_listing_texts() gives it to the owner and to nobody else;
--   * T3  "clear" publishes it: visible to others, and the notice and e-mail now fire exactly once;
--   * T4  a member's edit of the text of a published listing leaves the OLD text visible to everyone; the pending text is read by nobody; other fields change at once;
--   * T5  "clear" on the edit shows the new text; "contact" on an edit keeps the old text and tells the member only "refused";
--   * T6  "contact" on a new listing keeps it held forever, sets off nothing, and the member's list says only 'refused';
--   * T7  no answer from the AI (fail closed) keeps it held and unlisted; it is in the Operator queue at once, as a "doubtful" one is (sql/109);
--   * T8  the Operator queue and decision are Operator-only; Approve publishes, Refuse keeps it held and refused;
--   * T9  the release and record functions cannot be called by a member or a visitor;
--   * T10 an Operator's own listing is not held;
--   * T11 the revert publishes everything as before; applying 090 again holds again.

\set QUIET on
\pset pager off

\echo
\echo '=========== AI LISTING CHECK ==========='

select public.test_invite('ai-poster@example.invalid');
select public.test_invite('ai-reader@example.invalid');
select public.test_invite('ai-op@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
 ('c6c6c6c6-0061-0061-0061-000000000001'::uuid, 'ai-poster@example.invalid', jsonb_build_object('first_name','Pia','last_name','Poster','phone','+3200000610','country','Chile','language','en')),
 ('c6c6c6c6-0061-0061-0061-000000000002'::uuid, 'ai-reader@example.invalid', jsonb_build_object('first_name','Rob','last_name','Reader','phone','+3200000611','country','Chile','language','en')),
 ('c6c6c6c6-0061-0061-0061-000000000003'::uuid, 'ai-op@example.invalid',     jsonb_build_object('first_name','Olu','last_name','Operator','phone','+3200000612','country','Chile','language','en'));
update public.profiles set status = 'approved' where email in ('ai-poster@example.invalid','ai-reader@example.invalid');
update public.profiles set role = 'operator', status = 'approved' where email = 'ai-op@example.invalid';
select public.test_sign_approved();
insert into public.saved_searches (user_id, listing_type) select id, 'sell' from public.profiles where email = 'ai-reader@example.invalid';   -- sql/099: a member is mailed only for an alert of their own

\i sql/090_ai_listing_check.sql
\i sql/109_listing_waiting.sql

create temp table t61 (name text, n int, txt text);
grant all on t61 to authenticated, anon;
create temp table ids61 (ref text, id uuid);
grant all on ids61 to authenticated, anon;

-- The poster posts three listings as themselves.
set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000001';
insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, origin, reference_number, poster_role, principal_kind, docs_seen, docs_showable, truth_confirmed, specification, notes)
select p.id, 'sell', 'Copper', 10, 'Metric tons', 'FOB', 'Chile', r.ref, 'principal', 'producer', 'held', 'on_request', true, 'Cathode grade A', 'first notes'
  from public.profiles p, (values ('SELL-AI-1'),('SELL-AI-2'),('SELL-AI-3'),('SELL-AI-4')) r(ref)
 where p.email = 'ai-poster@example.invalid';
insert into ids61 select reference_number, id from public.listings where reference_number like 'SELL-AI-%';
insert into t61 select 'p_own_visible', count(*), null from public.listings where reference_number like 'SELL-AI-%';
insert into t61 select 'p_texts', count(*), null from public.get_listing_texts((select id from ids61 where ref = 'SELL-AI-1'));
reset role; reset test.uid;

set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000002';
insert into t61 select 'r_browse_1', count(*), null from public.get_public_listings() where reference_number like 'SELL-AI-%';
insert into t61 select 'r_texts_1', count(*), null from public.get_listing_texts((select id from ids61 where ref = 'SELL-AI-1')) ;
reset role; reset test.uid;
-- (the reader cannot select the row itself either; the id above was read as the superuser)

select case when (select count(*) from public.listings where reference_number like 'SELL-AI-%' and held and held_since is not null) = 4
              and (select count(*) from public.listing_checks c join public.listings l on l.id = c.listing_id where l.reference_number like 'SELL-AI-%' and c.kind = 'new' and c.verdict is null) = 4
              and (select n from t61 where name = 'r_browse_1') = 0 and (select n from t61 where name = 'r_texts_1') = 0 then 'PASS'
            else 'FAIL' end
  as "T1a a member's new listing is held, with a check opened, and another member sees nothing of it in Browse or in its texts";
select case when not exists (select 1 from public.notifications n join public.listings l on l.id = n.related_id where l.reference_number like 'SELL-AI-%')
              and not exists (select 1 from public.email_outbox o join public.listings l on l.id = o.related_listing_id where l.reference_number like 'SELL-AI-%'
                                and o.subject not like 'A listing is waiting for your approval%') then 'PASS'
            else 'FAIL' end
  as "T1b a held listing sets off no notice and no e-mail but the one that tells the Operator it waits (sql/109)";
select case when (select n from t61 where name = 'p_own_visible') = 4 and (select n from t61 where name = 'p_texts') = 1 then 'PASS'
            else 'FAIL ' || (select string_agg(name || '=' || n, ',') from t61 where name like 'p_%') end
  as "T2 the owner still reads their own held listings, and their texts";

-- T3: release listing 1.
insert into t61 select 't3_state', 0, public.listing_check_record((select id from public.listings where reference_number = 'SELL-AI-1'), 'clear');
set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000002';
insert into t61 select 'r_browse_after', count(*), null from public.get_public_listings() where reference_number = 'SELL-AI-1';
insert into t61 select 'r_texts_after', count(*), null from public.get_listing_texts((select id from ids61 where ref = 'SELL-AI-1'));
reset role; reset test.uid;
select case when (select txt from t61 where name = 't3_state') = 'published'
              and (select n from t61 where name = 'r_browse_after') = 1 and (select n from t61 where name = 'r_texts_after') = 1
              and (select count(*) from public.listings where reference_number = 'SELL-AI-1' and not held) = 1 then 'PASS' else 'FAIL ' || (select txt from t61 where name = 't3_state') || ' browse=' || (select n from t61 where name = 'r_browse_after') || ' texts=' || (select n from t61 where name = 'r_texts_after') end
  as "T3a 'clear' publishes the listing: others now see it in Browse and read its texts";
select case when (select count(*) from public.notifications n join public.listings l on l.id = n.related_id where l.reference_number = 'SELL-AI-1' and n.type = 'new_listing') >= 1
              and (select count(*) from public.email_outbox o join public.listings l on l.id = o.related_listing_id
                    where l.reference_number = 'SELL-AI-1' and o.to_email = 'ai-reader@example.invalid') = 1
              and not exists (select 1 from public.notifications n join public.listings l on l.id = n.related_id
                               where l.reference_number in ('SELL-AI-2','SELL-AI-3','SELL-AI-4')) then 'PASS' else 'FAIL' end
  as "T3b the Operator notice and the e-mail fire when it is released (once for the reader), and not for the listings still held";
select case when (select count(*) from public.notifications n join public.listings l on l.id = n.related_id where l.reference_number = 'SELL-AI-1' and n.type = 'new_listing')
                = (select count(*) from public.profiles where role = 'operator' and status = 'approved') then 'PASS' else 'FAIL' end
  as "T3c the Operator notice is written exactly once per Operator";

-- T4: an edit of the published listing.
set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000001';
update public.listings set notes = 'edited notes', specification = 'Cathode grade B', quantity = 20, truth_confirmed = true where reference_number = 'SELL-AI-1';
insert into t61 select 'p_after_edit', quantity::int, notes || '|' || specification from public.listings where reference_number = 'SELL-AI-1';
insert into t61 select 'p_texts_edit', 1, notes from public.get_listing_texts((select id from ids61 where ref = 'SELL-AI-1'));
reset role; reset test.uid;
set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000002';
insert into t61 select 'r_after_edit', quantity::int, notes || '|' || specification from public.get_public_listings() where reference_number = 'SELL-AI-1';
insert into t61 select 'r_texts_edit', 1, notes from public.get_listing_texts((select id from ids61 where ref = 'SELL-AI-1'));
insert into t61 select 'r_state', count(*), null from public.my_listing_checks();
reset role; reset test.uid;
select case when (select txt from t61 where name = 'r_after_edit') = 'first notes|Cathode grade A'
              and (select txt from t61 where name = 'r_texts_edit') = 'first notes'
              and (select txt from t61 where name = 'p_after_edit') = 'first notes|Cathode grade A'
              and (select n from t61 where name = 'r_after_edit') = 20 then 'PASS'
            else 'FAIL ' || (select string_agg(name || '=' || coalesce(txt, '') , ' ; ') from t61 where name like '%edit%') end
  as "T4a after an edit the OLD approved text stays visible to others and to the owner; a number field changed at once";
select case when (select count(*) from public.listing_checks c join public.listings l on l.id = c.listing_id
                   where l.reference_number = 'SELL-AI-1' and c.kind = 'edit' and c.pending_notes = 'edited notes' and c.decided_at is null) = 1
              and (select n from t61 where name = 'r_state') = 0 then 'PASS' else 'FAIL' end
  as "T4b the pending text is stored apart, and another member's list of checks shows nothing of it";
set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000001';
select case when (select state from public.my_listing_checks() where listing_id = (select id from public.listings where reference_number = 'SELL-AI-1')) = 'checking' then 'PASS' else 'FAIL' end
  as "T4c the owner's own list says the edit is 'checking'";
reset role; reset test.uid;

-- T5: clear the edit; then a second edit refused.
insert into t61 select 't5_state', 0, public.listing_check_record((select id from public.listings where reference_number = 'SELL-AI-1'), 'clear');
set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000002';
insert into t61 select 'r_cleared_edit', 1, notes || '|' || specification from public.get_public_listings() where reference_number = 'SELL-AI-1';
reset role; reset test.uid;
set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000001';
update public.listings set notes = 'edited again', truth_confirmed = true where reference_number = 'SELL-AI-1';
reset role; reset test.uid;
insert into t61 select 't5b_state', 0, public.listing_check_record((select id from public.listings where reference_number = 'SELL-AI-1'), 'contact');
set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000002';
insert into t61 select 'r_refused_edit', 1, notes from public.get_public_listings() where reference_number = 'SELL-AI-1';
reset role; reset test.uid;
set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000001';
insert into t61 select 'p_refused_state', 1, state from public.my_listing_checks() where listing_id = (select id from ids61 where ref = 'SELL-AI-1');
reset role; reset test.uid;
select case when (select txt from t61 where name = 'r_cleared_edit') = 'edited notes|Cathode grade B' and (select txt from t61 where name = 't5_state') = 'published' then 'PASS'
            else 'FAIL ' || coalesce((select txt from t61 where name = 'r_cleared_edit'), 'none') end
  as "T5a 'clear' on an edit shows the new text to others";
select case when (select txt from t61 where name = 'r_refused_edit') = 'edited notes' and (select txt from t61 where name = 't5b_state') = 'refused'
              and (select txt from t61 where name = 'p_refused_state') = 'refused'
              and (select count(*) from information_schema.columns where table_name = 'my_listing_checks') = 0 then 'PASS'
            else 'FAIL ' || coalesce((select txt from t61 where name = 'r_refused_edit'), 'none') end
  as "T5b a refused edit keeps the last approved text visible; the member's list says only 'refused', with no reason";

-- T6: listing 2 refused at once.
insert into t61 select 't6_state', 0, public.listing_check_record((select id from public.listings where reference_number = 'SELL-AI-2'), 'contact');
set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000002';
insert into t61 select 'r_l2', count(*), null from public.get_public_listings() where reference_number = 'SELL-AI-2';
reset role; reset test.uid;
select case when (select txt from t61 where name = 't6_state') = 'refused' and (select n from t61 where name = 'r_l2') = 0
              and (select held from public.listings where reference_number = 'SELL-AI-2')
              and not exists (select 1 from public.notifications n join public.listings l on l.id = n.related_id where l.reference_number = 'SELL-AI-2')
              and not exists (select 1 from public.email_outbox o join public.listings l on l.id = o.related_listing_id where l.reference_number = 'SELL-AI-2'
                                and o.subject not like 'A listing is waiting for your approval%') then 'PASS' else 'FAIL' end
  as "T6 a listing refused by the check stays held, is never shown, and sets off no notice or e-mail when it is refused";

-- T7: listing 3 gets no answer (AI down); listing 4 is doubtful.
insert into t61 select 't7_state', 0, public.listing_check_record((select id from public.listings where reference_number = 'SELL-AI-4'), 'doubtful');
select case when (select txt from t61 where name = 't7_state') = 'held' and (select held from public.listings where reference_number = 'SELL-AI-3') then 'PASS' else 'FAIL' end
  as "T7a with no verdict a listing stays held (fail closed); a doubtful one stays held too";
set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000003';
insert into t61 select 'op_q_now', count(*), string_agg(reference_number, ',' order by reference_number) from public.operator_listings_to_check();
reset role; reset test.uid;
update public.listing_checks set created_at = now() - interval '6 minutes' where listing_id = (select id from public.listings where reference_number = 'SELL-AI-3');
set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000003';
insert into t61 select 'op_q_later', count(*), string_agg(reference_number, ',' order by reference_number) from public.operator_listings_to_check();
reset role; reset test.uid;
select case when (select txt from t61 where name = 'op_q_now') = 'SELL-AI-3,SELL-AI-4' and (select txt from t61 where name = 'op_q_later') = 'SELL-AI-3,SELL-AI-4' then 'PASS'
            else 'FAIL ' || (select string_agg(name || '=' || coalesce(txt, ''), ' ; ') from t61 where name like 'op_q%') end
  as "T7b a doubtful listing and one with no answer are both in the Operator queue at once (sql/109)";

-- T8: Operator only; approve and refuse.
set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000002';
do $$ begin
  begin perform * from public.operator_listings_to_check(); insert into t61 values ('m_q', 0, 'allowed'); exception when others then insert into t61 values ('m_q', 0, sqlstate); end;
  begin perform public.operator_decide_listing_check((select listing_id from public.listing_checks limit 1), true); insert into t61 values ('m_d', 0, 'allowed'); exception when others then insert into t61 values ('m_d', 0, sqlstate); end;
end $$;
reset role; reset test.uid;
set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000003';
select public.operator_decide_listing_check((select id from public.listings where reference_number = 'SELL-AI-4'), true);
select public.operator_decide_listing_check((select id from public.listings where reference_number = 'SELL-AI-3'), false);
reset role; reset test.uid;
select case when (select txt from t61 where name = 'm_q') = '42501' and (select txt from t61 where name = 'm_d') = '42501' then 'PASS'
            else 'FAIL ' || (select string_agg(name || '=' || txt, ',') from t61 where name like 'm_%') end
  as "T8a a member cannot read the queue or decide a check";
set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000002';
insert into t61 select 'r_after_op', count(*), string_agg(reference_number, ',' order by reference_number) from public.get_public_listings() where reference_number like 'SELL-AI-%';
reset role; reset test.uid;
select case when (select txt from t61 where name = 'r_after_op') = 'SELL-AI-1,SELL-AI-4'
              and (select held from public.listings where reference_number = 'SELL-AI-3')
              and (select verdict from public.listing_checks where listing_id = (select id from public.listings where reference_number = 'SELL-AI-3')) = 'contact' then 'PASS'
            else 'FAIL ' || coalesce((select txt from t61 where name = 'r_after_op'), '') end
  as "T8b the Operator's Approve publishes; Refuse keeps the listing held and refused";

-- T9: nobody but the service role may call the machine functions.
set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000001';
do $$ begin
  begin perform public.listing_check_record(gen_random_uuid(), 'clear'); insert into t61 values ('g_rec', 0, 'allowed'); exception when others then insert into t61 values ('g_rec', 0, sqlstate); end;
  begin perform * from public.listing_check_input(gen_random_uuid()); insert into t61 values ('g_in', 0, 'allowed'); exception when others then insert into t61 values ('g_in', 0, sqlstate); end;
  begin perform public.release_listing_check(gen_random_uuid()); insert into t61 values ('g_rel', 0, 'allowed'); exception when others then insert into t61 values ('g_rel', 0, sqlstate); end;
  begin perform count(*) from public.listing_checks; insert into t61 values ('g_tab', 0, 'allowed'); exception when others then insert into t61 values ('g_tab', 0, sqlstate); end;
end $$;
reset role; reset test.uid;
set role anon;
do $$ begin
  begin perform * from public.my_listing_checks(); insert into t61 values ('g_anon', 0, 'allowed'); exception when others then insert into t61 values ('g_anon', 0, sqlstate); end;
end $$;
reset role;
select case when (select count(*) from t61 where name like 'g_%' and txt = '42501') = 5 then 'PASS'
            else 'FAIL ' || (select string_agg(name || '=' || txt, ',') from t61 where name like 'g_%') end
  as "T9 a member or a visitor cannot call the record / input / release functions or read the checks table";

-- T10: an Operator's own listing is not held.
set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000003';
insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, specification, origin, reference_number, poster_role, principal_kind, docs_seen, docs_showable, truth_confirmed)
select id, 'sell', 'Copper', 5, 'Metric tons', 'FOB', 'as agreed', 'Chile', 'SELL-AI-OP', 'principal', 'producer', 'held', 'on_request', true from public.profiles where email = 'ai-op@example.invalid';
reset role; reset test.uid;
select case when (select not held from public.listings where reference_number = 'SELL-AI-OP') then 'PASS' else 'FAIL' end
  as "T10 an Operator's own listing is published at once";

-- T11: revert, then apply again.
\i sql/revert/090_ai_listing_check_revert.sql
select case when not exists (select 1 from information_schema.columns where table_name = 'listings' and column_name = 'held')
              and (select count(*) from public.listings where reference_number like 'SELL-AI-%') = 5 then 'PASS' else 'FAIL' end
  as "T11a the revert removes the check and deletes no listing";
\i sql/090_ai_listing_check.sql
set role authenticated; set test.uid = 'c6c6c6c6-0061-0061-0061-000000000001';
insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, specification, origin, reference_number, poster_role, principal_kind, docs_seen, docs_showable, truth_confirmed)
select id, 'sell', 'Copper', 5, 'Metric tons', 'FOB', 'as agreed', 'Chile', 'SELL-AI-AGAIN', 'principal', 'producer', 'held', 'on_request', true from public.profiles where email = 'ai-poster@example.invalid';
reset role; reset test.uid;
select case when (select held from public.listings where reference_number = 'SELL-AI-AGAIN') then 'PASS' else 'FAIL' end
  as "T11b applying 090 again holds a member's new listing again";
