-- 76_kept_messages.sql
--
-- Proves sql/103 and its revert (owner's yes, 28 Dec 2026; Item180): when a member is deleted, the messages that were forwarded to or from
-- them are kept, with names, companies, dates and listing; a message that was never forwarded goes; only the admin seat reads the copies and
-- nobody changes them; and if the copy cannot be made, the member is not deleted.
-- Accounts: t76-op (the Operator), t76-sell (posts the listing), t76-buy (writes, is deleted), t76-third (never forwarded anything).

\set QUIET on
\pset pager off

create temp table act (r text);

\echo
\echo '=========== THE FORWARDED MESSAGES OF A DELETED MEMBER ARE KEPT ==========='

\i sql/103_kept_messages.sql

select public.test_invite('t76-' || k || '@example.invalid') from unnest(array['op','sell','buy','third']) k;
insert into auth.users (id, email, raw_user_meta_data)
select ('76760000-0076-4076-8076-00000000000' || n)::uuid, 't76-' || k || '@example.invalid',
       jsonb_build_object('first_name', initcap(k), 'last_name', 'Seventysix', 'company', 'Firm ' || k, 'phone', '+32000076' || n, 'country', 'Chile', 'language', 'en')
  from (values (1,'op'),(2,'sell'),(3,'buy'),(4,'third')) v(n,k);
update public.profiles set status = 'approved' where email like 't76-%';
update public.profiles set role = 'operator' where email = 't76-op@example.invalid';
update public.profiles set company = 'Firm ' || split_part(split_part(email, '-', 2), '@', 1) where email like 't76-%';

-- The admin seat may be held by another test's account: this test needs its own, and puts the other one back at the end.
create temp table t76_admin as select id from public.profiles where operator_tier = 'admin';
create function pg_temp.p(k text) returns uuid language sql stable as $$ select id from public.profiles where email = 't76-' || k || '@example.invalid' $$;
update public.profiles set operator_tier = null where operator_tier = 'admin';

insert into public.listings (user_id, type, commodity, incoterm, origin, reference_number)
values (pg_temp.p('sell'), 'sell', 'Zinc Ingots', 'FOB', 'Chile', 'SELL-T76');
create temp table t76_l as select id from public.listings where reference_number = 'SELL-T76';

insert into public.messages (sender_id, listing_id, subject, body) values
 (pg_temp.p('buy'),  (select id from t76_l), 'Price?', 't76 forwarded from the buyer'),
 (pg_temp.p('sell'), (select id from t76_l), null,     't76 forwarded to the buyer'),
 (pg_temp.p('op'),   (select id from t76_l), null,     't76 the Operator introduces them'),
 (pg_temp.p('buy'),  (select id from t76_l), null,     't76 never forwarded');
insert into public.message_forward_log (message_id, operator_id, to_user_id, translation, translation_lang)
select id, pg_temp.p('op'), pg_temp.p(case when body like '%from the buyer' then 'sell' else 'buy' end),
       case when body like '%to the buyer' then 'traducido' end, case when body like '%to the buyer' then 'es' end
  from public.messages where body like 't76 %' and body not like '%never%';


create function pg_temp.kept(k text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('test.uid', (select user_id::text from public.profiles where id = pg_temp.p(k)), true);
  set local role authenticated;
  select count(*)::text into v from public.kept_messages where listing_ref = 'SELL-T76';
  reset role; perform set_config('test.uid', '', true);
  return v;
exception when others then return sqlstate;
end $$;
create function pg_temp.try(k text, q text) returns text language plpgsql as $$
begin
  if k is not null then
    perform set_config('test.uid', (select user_id::text from public.profiles where id = pg_temp.p(k)), true);
    set local role authenticated;
  end if;
  execute q;
  reset role; perform set_config('test.uid', '', true);
  return 'ok';
exception when others then return sqlstate;
end $$;
grant execute on all functions in schema pg_temp to public;

-- If the copy cannot be made, the member stays.
alter table public.kept_messages add constraint t76_refuse check (listing_ref is distinct from 'SELL-T76') not valid;
delete from act; insert into act select pg_temp.try(null, $q$delete from auth.users where email = 't76-buy@example.invalid'$q$);
select case when (select r from act) = '23514'
             and exists (select 1 from public.profiles where email = 't76-buy@example.invalid')
             and (select count(*) from public.messages where body like 't76 %') = 4 then 'PASS' else 'FAIL' end
  as "T1 Item180 when the copy fails the delete stops, and the member and every message are still there";
alter table public.kept_messages drop constraint t76_refuse;

delete from auth.users where email = 't76-buy@example.invalid';

select case when not exists (select 1 from public.profiles where email = 't76-buy@example.invalid')
             and (select count(*) from public.kept_messages where listing_ref = 'SELL-T76') = 3
             and exists (select 1 from public.kept_messages where body = 't76 forwarded from the buyer' and subject = 'Price?' and commodity = 'Zinc Ingots'
                          and sender_name = 'Buy Seventysix' and sender_company = 'Firm buy' and receiver_name = 'Sell Seventysix' and receiver_company = 'Firm sell'
                          and written_at is not null and forwarded_at is not null)
             and exists (select 1 from public.kept_messages where body = 't76 forwarded to the buyer' and sender_name = 'Sell Seventysix'
                          and receiver_name = 'Buy Seventysix' and translation = 'traducido' and translation_lang = 'es')
             and exists (select 1 from public.kept_messages where body = 't76 the Operator introduces them' and receiver_company = 'Firm buy')
            then 'PASS' else 'FAIL got ' || (select count(*) from public.kept_messages where listing_ref = 'SELL-T76') end
  as "T2 Item180 the member is gone; what was forwarded to and from them is kept, with names, companies, dates and listing";

select case when not exists (select 1 from public.kept_messages where body like '%never forwarded%')
             and not exists (select 1 from public.messages where body like '%t76 never forwarded%') then 'PASS' else 'FAIL' end
  as "T3 Item180 a message that was never forwarded goes with the member, and is not kept";

select case when pg_temp.kept('op') = '0' and pg_temp.kept('sell') = '0' and pg_temp.kept('third') = '0' then 'PASS'
            else 'FAIL ' || pg_temp.kept('op') || pg_temp.kept('sell') || pg_temp.kept('third') end
  as "T4 Item180 no member reads a copy, not even the other side, and no Operator without the admin seat";

update public.profiles set operator_tier = 'admin' where id = pg_temp.p('op');
select case when pg_temp.kept('op') = '3' then 'PASS' else 'FAIL got ' || pg_temp.kept('op') end
  as "T5 Item180 the admin seat reads them";

select case when pg_temp.try('op', 'delete from public.kept_messages') = '42501'
             and pg_temp.try('op', $q$update public.kept_messages set body = 'changed'$q$) = '42501'
             and pg_temp.try('op', 'insert into public.kept_messages select * from public.kept_messages') = '42501'
             and pg_temp.try('sell', 'delete from public.kept_messages') = '42501'
             and pg_temp.try('op', 'select public.keep_forwarded_messages()') = '42501'
            then 'PASS' else 'FAIL' end
  as "T6 Item180 nobody adds, changes or removes a copy through the platform, the admin seat included";

-- The other side is deleted later: the copies already made stay, once each.
delete from auth.users where email = 't76-sell@example.invalid';
select case when (select count(*) from public.kept_messages where listing_ref = 'SELL-T76') = 3 then 'PASS' else 'FAIL' end
  as "T7 Item180 the copies outlive the other side as well";

-- A member who never wrote or received anything is deleted as before.
delete from act; insert into act select pg_temp.try(null, $q$delete from auth.users where email = 't76-third@example.invalid'$q$);
select case when (select r from act) = 'ok' and not exists (select 1 from public.profiles where email = 't76-third@example.invalid')
             and (select count(*) from public.kept_messages where listing_ref = 'SELL-T76') = 3 then 'PASS' else 'FAIL' end
  as "T8 a member with nothing forwarded is deleted as before and leaves nothing";

-- The revert keeps evidence that exists, and drops an empty table.
\i sql/revert/103_kept_messages_revert.sql
select case when to_regclass('public.kept_messages') is not null and (select count(*) from public.kept_messages where listing_ref = 'SELL-T76') = 3
             and to_regprocedure('public.keep_forwarded_messages()') is null then 'PASS' else 'FAIL' end
  as "T9 the revert stops the copying and does not destroy copies that exist";
create temp table t76_rest as select * from public.kept_messages where listing_ref is distinct from 'SELL-T76';
delete from public.kept_messages;
\i sql/revert/103_kept_messages_revert.sql
select case when to_regclass('public.kept_messages') is null then 'PASS' else 'FAIL' end
  as "T10 with no copies the revert leaves nothing behind";
\i sql/103_kept_messages.sql
\i sql/103_kept_messages.sql
insert into public.kept_messages select * from t76_rest;
select case when to_regprocedure('public.keep_forwarded_messages()') is not null
             and has_table_privilege('authenticated', 'public.kept_messages', 'select')
             and not has_table_privilege('anon', 'public.kept_messages', 'select') then 'PASS' else 'FAIL' end
  as "T11 applied twice, in place";

update public.profiles set operator_tier = null where id = pg_temp.p('op');
delete from auth.users where email = 't76-op@example.invalid';
update public.profiles set operator_tier = 'admin' where id in (select id from t76_admin);
delete from public.deals where listing_ref = 'SELL-T76';
drop table act;
