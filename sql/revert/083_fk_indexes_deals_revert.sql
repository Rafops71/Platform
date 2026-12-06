-- Revert of sql/083: drops the seven foreign-key indexes it added. They hold no data of their own, so nothing is lost; the lookups a delete does
-- go back to scanning the child tables. Safe to run twice.
begin;

drop index if exists public.idx_deals_listing;
drop index if exists public.idx_deals_owner;
drop index if exists public.idx_deals_counterparty;
drop index if exists public.idx_messages_in_reply_to;
drop index if exists public.idx_deal_history_changed_by;
drop index if exists public.idx_candidate_recommendations_referrer;
drop index if exists public.idx_terms_change_emails_profile;

commit;
