-- 083: indexes on seven foreign-key columns that had none (staging speed, found 6 Dec 2026 from pg_stat; owner chose option A, BATCH GO).
-- applied-probe: select (select count(*) from pg_indexes where schemaname = 'public' and indexname in ('idx_deals_listing','idx_deals_owner','idx_deals_counterparty','idx_messages_in_reply_to','idx_deal_history_changed_by','idx_candidate_recommendations_referrer','idx_terms_change_emails_profile')) = 7
--
-- THE PROBLEM
--   PostgreSQL indexes the parent of a foreign key, never the child (the same finding as sql/020). A DELETE of a listing or a profile has to
--   look for the rows that name it, and with no index on the naming column that is a scan of the whole child table, once per deleted row.
--   On staging, public.deals (about 2,500 rows) was scanned in full 341,000 times, about 1,860 rows each. Its three naming columns had no usable
--   index: sql/035's deals_one_per_pair is PARTIAL (only rows where listing_id and counterparty_id are both set) and starts with listing_id, so it
--   cannot answer "which deals name this listing", and owner_id and counterparty_id are in no index at all. The same is true of four smaller columns.
--
-- WHAT CHANGES (additive; no data is read, written or deleted, no policy or function is touched)
--   create index if not exists, on seven columns:
--     deals(listing_id)  deals(owner_id)  deals(counterparty_id)       -- sql/035; set null on delete of the listing or the profile
--     messages(in_reply_to)                                            -- no action; deleting a message looks for its replies
--     deal_history(changed_by)                                         -- sql/035; set null on delete of the profile
--     candidate_recommendations(referrer_id)                           -- cascade on delete of the profile
--     terms_change_emails(profile_id)                                  -- cascade on delete of the profile
--   Nothing about who can see or change what is different afterwards; only the lookups a delete does get an index. The cost is a little extra
--   work on each insert or update of these tables, and the space of seven small indexes. The activity_log and the policies are NOT touched (owner's
--   order). Revert: sql/revert/083_fk_indexes_deals_revert.sql drops the seven indexes (they hold no data of their own).
begin;

create index if not exists idx_deals_listing                        on public.deals (listing_id);
create index if not exists idx_deals_owner                          on public.deals (owner_id);
create index if not exists idx_deals_counterparty                   on public.deals (counterparty_id);
create index if not exists idx_messages_in_reply_to                 on public.messages (in_reply_to);
create index if not exists idx_deal_history_changed_by              on public.deal_history (changed_by);
create index if not exists idx_candidate_recommendations_referrer   on public.candidate_recommendations (referrer_id);
create index if not exists idx_terms_change_emails_profile          on public.terms_change_emails (profile_id);

commit;
