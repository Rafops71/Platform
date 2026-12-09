-- 63_member_mail_on_operator_message.sql
--
-- Proves sql/091 and its revert (owner, 8 Dec 2026, Block 4): a member is emailed only when the Operator replies or forwards to them.
--   * T1 a forward to an English member queues exactly one email, with exactly the owner's sentence;
--   * T2 a forward to a Spanish member queues one email in Spanish;
--   * T3 the email names no listing, counterparty, reference number or message text;
--   * T4 NO test email reaches a real address: a reserved-domain account and an e2e-prefix account are sent nothing;
--   * T5 a member's own message to the Operator queues nothing for that member, and a message that is not forwarded queues nothing;
--   * T6 the revert stops the mail; applying 091 again restores it.

\set QUIET on
\pset pager off

\echo
\echo '=========== MEMBER MAIL ON OPERATOR MESSAGE ==========='

select public.test_invite('mm-en@mmreal.net');
select public.test_invite('mm-es@mmreal.net');
select public.test_invite('mm-test@example.invalid');
select public.test_invite('jericho-e2e-mm@mmreal.net');
select public.test_invite('mm-op@example.invalid');
insert into auth.users (id, email, raw_user_meta_data) values
 ('c6c6c6c6-0062-0062-0062-000000000001'::uuid, 'mm-en@mmreal.net', jsonb_build_object('first_name','Eve','last_name','English','phone','+3200000620','country','Chile','language','en')),
 ('c6c6c6c6-0062-0062-0062-000000000002'::uuid, 'mm-es@mmreal.net', jsonb_build_object('first_name','Sol','last_name','Espanola','phone','+3200000621','country','Chile','language','es')),
 ('c6c6c6c6-0062-0062-0062-000000000003'::uuid, 'mm-test@example.invalid', jsonb_build_object('first_name','Tess','last_name','Testing','phone','+3200000622','country','Chile','language','en')),
 ('c6c6c6c6-0062-0062-0062-000000000004'::uuid, 'jericho-e2e-mm@mmreal.net', jsonb_build_object('first_name','Ed','last_name','Twoe','phone','+3200000623','country','Chile','language','en')),
 ('c6c6c6c6-0062-0062-0062-000000000005'::uuid, 'mm-op@example.invalid', jsonb_build_object('first_name','Olu','last_name','Operator','phone','+3200000624','country','Chile','language','en'));
update public.profiles set status = 'approved' where email in ('mm-en@mmreal.net','mm-es@mmreal.net','mm-test@example.invalid','jericho-e2e-mm@mmreal.net');
update public.profiles set role = 'operator', status = 'approved' where email = 'mm-op@example.invalid';
update public.profiles set language = 'es' where email = 'mm-es@mmreal.net';
select public.test_sign_approved();

\i sql/091_member_mail_on_operator_message.sql

-- The Operator's messages (a reply or a forward), each carrying text and a reference that must never reach the email.
insert into public.messages (sender_id, body, status)
select o.id, 'SECRET-BODY-62 ' || t.who, 'forwarded' from public.profiles o,
  (values ('en'),('es'),('test'),('e2e')) t(who) where o.email = 'mm-op@example.invalid';
-- A member's own message: never mails that member.
insert into public.messages (sender_id, body, status)
select id, 'SECRET-BODY-62 own', 'pending_review' from public.profiles where email = 'mm-en@mmreal.net';

insert into public.message_forward_log (message_id, operator_id, to_user_id)
select m.id, o.id, p.id from public.messages m
  join public.profiles o on o.email = 'mm-op@example.invalid'
  join public.profiles p on p.email = case substr(m.body, 16)
        when 'en' then 'mm-en@mmreal.net' when 'es' then 'mm-es@mmreal.net'
        when 'test' then 'mm-test@example.invalid' when 'e2e' then 'jericho-e2e-mm@mmreal.net' end
 where m.body like 'SECRET-BODY-62 %' and substr(m.body, 16) in ('en','es','test','e2e');

-- Other triggers send their own mail to these addresses (registration, approval). Only this feature's two sentences are counted.
create temp table t62 (name text, n int, txt text);
insert into t62 select 'en', count(*), min(body_text) from public.email_outbox where to_email = 'mm-en@mmreal.net' and (body_text like 'You have a new message on MyPlatform.%' or body_text like 'Tiene un mensaje nuevo en MyPlatform.%');
insert into t62 select 'es', count(*), min(body_text) from public.email_outbox where to_email = 'mm-es@mmreal.net' and (body_text like 'You have a new message on MyPlatform.%' or body_text like 'Tiene un mensaje nuevo en MyPlatform.%');
insert into t62 select 'test', count(*), null from public.email_outbox where to_email in ('mm-test@example.invalid', 'jericho-e2e-mm@mmreal.net') and (body_text like 'You have a new message on MyPlatform.%' or body_text like 'Tiene un mensaje nuevo en MyPlatform.%');
insert into t62 select 'leak', count(*), null from public.email_outbox where to_email in ('mm-en@mmreal.net', 'mm-es@mmreal.net')
   and (body_text ilike '%SECRET%' or subject ilike '%SECRET%' or body_text ilike '%SELL-%' or body_text ilike '%BUY-%');
insert into t62 select 'all', count(*), null from public.email_outbox where (to_email like '%mmreal.net' or to_email like 'mm-%@example.invalid') and (body_text like 'You have a new message on MyPlatform.%' or body_text like 'Tiene un mensaje nuevo en MyPlatform.%');

select case when (select n from t62 where name = 'en') = 1
             and (select txt from t62 where name = 'en') = 'You have a new message on MyPlatform. Sign in to read it.'
            then 'PASS' else 'FAIL' end
  as "T1 Item144 a forward to an English member queues one email with exactly the owner's sentence";
select case when (select n from t62 where name = 'es') = 1
             and (select txt from t62 where name = 'es') = 'Tiene un mensaje nuevo en MyPlatform. Inicie sesión para leerlo.'
            then 'PASS' else 'FAIL ' || coalesce((select txt from t62 where name = 'es'), 'null') end
  as "T2 Item144 a forward to a Spanish member queues one email in Spanish";
select case when (select n from t62 where name = 'leak') = 0 then 'PASS' else 'FAIL' end
  as "T3 Item143 the email names no message text, listing or reference";
select case when (select n from t62 where name = 'test') = 0 then 'PASS' else 'FAIL ' || (select n from t62 where name = 'test') end
  as "T4 Item143 no email goes to a test account (reserved domain or e2e prefix)";
select case when (select n from t62 where name = 'all') = 2 then 'PASS' else 'FAIL ' || (select n from t62 where name = 'all') end
  as "T5 Item143 only the two forwards to real addresses queued anything: a member's own message and an unforwarded one mail nobody";

\i sql/revert/091_member_mail_on_operator_message_revert.sql
insert into public.message_forward_log (message_id, operator_id, to_user_id)
select m.id, o.id, p.id from public.messages m, public.profiles o, public.profiles p
 where m.body = 'SECRET-BODY-62 en' and o.email = 'mm-op@example.invalid' and p.email = 'mm-en@mmreal.net';
insert into t62 select 'reverted', count(*), null from public.email_outbox where to_email = 'mm-en@mmreal.net' and (body_text like 'You have a new message on MyPlatform.%' or body_text like 'Tiene un mensaje nuevo en MyPlatform.%');
select case when (select n from t62 where name = 'reverted') = 1 and not exists (select 1 from pg_trigger where tgname = 'trg_mail_member_operator_message')
            then 'PASS' else 'FAIL' end
  as "T6a the revert stops the mail";
\i sql/091_member_mail_on_operator_message.sql
insert into public.message_forward_log (message_id, operator_id, to_user_id)
select m.id, o.id, p.id from public.messages m, public.profiles o, public.profiles p
 where m.body = 'SECRET-BODY-62 en' and o.email = 'mm-op@example.invalid' and p.email = 'mm-en@mmreal.net';
insert into t62 select 'again', count(*), null from public.email_outbox where to_email = 'mm-en@mmreal.net' and (body_text like 'You have a new message on MyPlatform.%' or body_text like 'Tiene un mensaje nuevo en MyPlatform.%');
select case when (select n from t62 where name = 'again') = 2 then 'PASS' else 'FAIL' end
  as "T6b applying 091 again restores the mail";
