-- 77_commission_signed.sql
--
-- Proves sql/104 and its revert (owner's yes, 28 Dec 2026; Item181): a deal file cannot be marked introduced, or done, without the date the
-- commission agreement was signed. A deal that falls through closes without one, and a file from before stays as it is.

\set QUIET on
\pset pager off

create temp table act (r text);

\echo
\echo '=========== NO INTRODUCTION WITHOUT A SIGNED COMMISSION AGREEMENT ==========='

create function pg_temp.d(p_ref text, p_set text) returns text language plpgsql as $$
begin
  execute format('update public.deals set %s where listing_ref = %L', p_set, p_ref);
  return 'ok';
exception when others then return sqlstate || ' ' || sqlerrm;
end $$;

-- CONTROL: without 104 the introduction goes through and nobody asks.
\i sql/revert/104_commission_signed_revert.sql
insert into public.deals (listing_ref) values ('T77-OLD'), ('T77-NEW'), ('T77-LOST'), ('T77-DONE');
select case when pg_temp.d('T77-OLD', $q$stage = 'introduced'$q$) = 'ok' then 'PASS' else 'FAIL' end
  as "T1 CONTROL before 104 a deal is marked introduced without any date, so T2 proves the change";
\i sql/104_commission_signed.sql
\i sql/104_commission_signed.sql

delete from act; insert into act select pg_temp.d('T77-NEW', $q$stage = 'introduced'$q$);
select case when (select r from act) = '22023 Enter the date the commission agreement was signed before recording the introduction.'
             and (select stage = 'negotiating' and introduced_at is null and agreed_at is null from public.deals where listing_ref = 'T77-NEW')
             and not exists (select 1 from public.deal_history h join public.deals d on d.id = h.deal_id where d.listing_ref = 'T77-NEW')
            then 'PASS' else 'FAIL' end
  as "T2 Item181 a deal is not marked introduced without the date, and nothing of the attempt is recorded";
select case when pg_temp.d('T77-DONE', $q$stage = 'closed', deal_result = 'closed'$q$) like '22023 Enter the date%' then 'PASS' else 'FAIL' end
  as "T3 Item181 nor closed as done";
select case when pg_temp.d('T77-LOST', $q$stage = 'agreed'$q$) = 'ok' and pg_temp.d('T77-LOST', $q$stage = 'closed', deal_result = 'fell_through'$q$) = 'ok' then 'PASS' else 'FAIL' end
  as "T4 Item181 a deal that falls through is agreed and closed without a date";
select case when pg_temp.d('T77-NEW', $q$stage = 'introduced', commission_signed_on = current_date + 2$q$) = '22023 The date the commission agreement was signed cannot be in the future.' then 'PASS' else 'FAIL' end
  as "T5 Item181 a date in the future is refused";
delete from act; insert into act select pg_temp.d('T77-NEW', $q$stage = 'introduced', commission_signed_on = current_date - 3$q$);
select case when (select r from act) = 'ok'
             and (select introduced_at is not null and commission_signed_on = current_date - 3 from public.deals where listing_ref = 'T77-NEW')
             and exists (select 1 from public.deal_history h join public.deals d on d.id = h.deal_id
                          where d.listing_ref = 'T77-NEW' and h.field = 'commission_signed_on' and h.new_value = (current_date - 3)::text) then 'PASS' else 'FAIL' end
  as "T6 Item181 with the date the introduction is recorded, and the date is in the file's history";
select case when pg_temp.d('T77-NEW', 'commission_signed_on = null') like '22023 Enter the date%' then 'PASS' else 'FAIL' end
  as "T7 Item181 the date cannot be taken out again once the deal is introduced";
select case when pg_temp.d('T77-OLD', $q$note = 'still open'$q$) = 'ok' and pg_temp.d('T77-OLD', $q$stage = 'closed', deal_result = 'closed'$q$) = 'ok' then 'PASS' else 'FAIL' end
  as "T8 Item181 a deal introduced before this rule can still be worked on and closed";

\i sql/revert/104_commission_signed_revert.sql
select case when (select commission_signed_on from public.deals where listing_ref = 'T77-NEW') = current_date - 3 then 'PASS' else 'FAIL' end
  as "T9 the revert keeps the dates that were recorded";
\i sql/104_commission_signed.sql
select case when pg_temp.d('T77-LOST', $q$stage = 'introduced'$q$) like '22023 Enter the date%' then 'PASS' else 'FAIL' end
  as "T10 applied again, the rule is back";

delete from public.deal_history where deal_id in (select id from public.deals where listing_ref like 'T77-%');
delete from public.deals where listing_ref like 'T77-%';
drop table act;
