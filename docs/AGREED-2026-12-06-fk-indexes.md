# AGREED 2026-12-06: indexes on seven foreign-key columns (staging speed; owner chose option A and wrote BATCH GO)

Carried out by Builder 3 on the Overseer's order. Serves the staging speed and the crowd-scan limit (docs/AGREED-2026-11-17-crowd-scan.md, docs/PLAN-staging-2026-11-17.md). A database change that only ADDS indexes.

1. **The finding (pg_stat on staging, 6 Dec).** `deals` (about 2,500 rows) was scanned in full 341,000 times, about 1,860 rows each. Its columns `listing_id`, `owner_id` and `counterparty_id` had no usable index (sql/035's `deals_one_per_pair` is partial). Every delete of a listing or a profile, and the test cleanup's own `delete from deals where listing_id = ...`, scanned the whole table. Four smaller columns had the same gap.
2. **The change (sql/083).** `create index if not exists` on `deals(listing_id)`, `deals(owner_id)`, `deals(counterparty_id)`, `messages(in_reply_to)`, `deal_history(changed_by)`, `candidate_recommendations(referrer_id)` and `terms_change_emails(profile_id)`.
3. **Not in it (the owner's order).** No `activity_log` indexes and no policy rewrite. `profiles` is not the problem: it holds about 5 rows, so a scan of it is the right plan.
4. **Revert.** `sql/revert/083_fk_indexes_deals_revert.sql` drops the seven indexes (they hold no data). Proven by `sql/tests/55_fk_indexes_deals.sql`, which also proves that deleting a listing still keeps its deal file with the listing unset.
5. **Not proven here:** that staging gets faster. The local suite proves the indexes exist, revert and change nothing a delete does; the speed is read from pg_stat after it is applied. The 255 ms listing insert was not measured and may not be on this path.
