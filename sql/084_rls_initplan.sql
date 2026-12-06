-- 084: row-level-security policies evaluate their lookups once per query, not once per row (staging speed; owner chose option A, BATCH GO).
-- applied-probe: select exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'listings' and policyname = 'listings_select' and qual ilike '%select current_profile_id()%')
--
-- THE PROBLEM
--   Every policy below calls a small lookup function (public.is_operator(), public.current_profile_id(), public.is_approved_participant(), auth.uid())
--   written bare. PostgreSQL then runs the call again for EACH ROW it tests. Written as (select public.is_operator()) it is evaluated ONCE per
--   statement and reused (the "initplan" form Supabase's own advisor recommends). Same answer, far fewer calls on a big table.
--
-- WHAT CHANGES (no data is read, written or deleted; no table, function, grant or role list is touched)
--   alter policy ... using / with check, on 43 policies in 20 tables. Each expression is the old one with every bare call wrapped in (select ...),
--   and nothing else: no condition added, removed or reordered. Who may see or do what is unchanged.
--   The three public functions are stable and read only the signed-in person's own profile row, so once-per-query gives the same answer as once-per-row.
--
-- REVERT: sql/revert/084_rls_initplan_revert.sql restores the old expressions word for word. Proven by sql/tests/56_rls_initplan.sql.
begin;

alter policy activity_log_select on public.activity_log
  using ((select public.is_operator()));

alter policy candidate_recs_operator_select on public.candidate_recommendations
  using ((select public.is_operator()));

alter policy commodities_delete on public.commodities
  using ((select public.is_operator()));

alter policy commodities_insert on public.commodities
  with check ((select public.is_operator()));

alter policy commodities_select on public.commodities
  using (((select auth.uid()) IS NOT NULL));

alter policy commodities_update on public.commodities
  using ((select public.is_operator()));

alter policy deal_history_select on public.deal_history
  using ((select public.is_operator()));

alter policy deals_select on public.deals
  using ((select public.is_operator()));

alter policy deals_update on public.deals
  using ((select public.is_operator()))
  with check ((select public.is_operator()));

alter policy document_checklist_delete on public.document_checklist
  using (((select public.is_operator()) OR (EXISTS ( SELECT 1 FROM public.listings l WHERE ((l.id = document_checklist.listing_id) AND (l.user_id = (select public.current_profile_id())))))));

alter policy document_checklist_insert on public.document_checklist
  with check (((select public.is_operator()) OR (EXISTS ( SELECT 1 FROM public.listings l WHERE ((l.id = document_checklist.listing_id) AND (l.user_id = (select public.current_profile_id())))))));

alter policy document_checklist_select on public.document_checklist
  using (((select public.is_operator()) OR (EXISTS ( SELECT 1 FROM public.listings l WHERE ((l.id = document_checklist.listing_id) AND (l.user_id = (select public.current_profile_id())))))));

alter policy document_checklist_update on public.document_checklist
  using (((select public.is_operator()) OR (EXISTS ( SELECT 1 FROM public.listings l WHERE ((l.id = document_checklist.listing_id) AND (l.user_id = (select public.current_profile_id())))))));

alter policy document_requests_insert on public.document_requests
  with check (((select public.is_operator()) AND (requester_id = (select public.current_profile_id()))));

alter policy document_requests_select on public.document_requests
  using (((participant_id = (select public.current_profile_id())) OR (select public.is_operator())));

alter policy document_requests_update on public.document_requests
  using (((participant_id = (select public.current_profile_id())) OR (select public.is_operator())));

alter policy invitations_delete on public.invitations
  using ((select public.is_operator()));

alter policy invitations_insert on public.invitations
  with check ((select public.is_operator()));

alter policy invitations_select on public.invitations
  using ((select public.is_operator()));

alter policy invitations_update on public.invitations
  using ((select public.is_operator()));

alter policy listings_delete on public.listings
  using (((user_id = (select public.current_profile_id())) OR (select public.is_operator())));

alter policy listings_insert on public.listings
  with check (((user_id = (select public.current_profile_id())) AND ((select public.is_approved_participant()) OR (select public.is_operator()))));

alter policy listings_select on public.listings
  using (((user_id = (select public.current_profile_id())) OR (select public.is_operator())));

alter policy listings_update on public.listings
  using (((user_id = (select public.current_profile_id())) OR (select public.is_operator())));

alter policy matches_select on public.matches
  using ((select public.is_operator()));

alter policy matches_update on public.matches
  using ((select public.is_operator()));

alter policy message_forward_log_insert on public.message_forward_log
  with check (((select public.is_operator()) AND (operator_id = (select public.current_profile_id()))));

alter policy message_forward_log_select on public.message_forward_log
  using (((to_user_id = (select public.current_profile_id())) OR (select public.is_operator())));

alter policy message_reads_delete on public.message_reads
  using ((user_id = (select public.current_profile_id())));

alter policy message_reads_insert on public.message_reads
  with check (((user_id = (select public.current_profile_id())) AND (EXISTS ( SELECT 1 FROM public.messages m WHERE (m.id = message_reads.message_id)))));

alter policy message_reads_select on public.message_reads
  using ((user_id = (select public.current_profile_id())));

alter policy messages_insert on public.messages
  with check (((sender_id = (select public.current_profile_id())) AND ((select public.is_approved_participant()) OR (select public.is_operator()))));

alter policy messages_select on public.messages
  using (((sender_id = (select public.current_profile_id())) OR (select public.is_operator()) OR (EXISTS ( SELECT 1 FROM public.message_forward_log f WHERE ((f.message_id = messages.id) AND (f.to_user_id = (select public.current_profile_id())))))));

alter policy messages_update on public.messages
  using ((select public.is_operator()));

alter policy notifications_insert on public.notifications
  with check ((select public.is_operator()));

alter policy notifications_select on public.notifications
  using (((user_id = (select public.current_profile_id())) OR (select public.is_operator())));

alter policy notifications_update on public.notifications
  using (((user_id = (select public.current_profile_id())) OR (select public.is_operator())));

alter policy profiles_select on public.profiles
  using (((user_id = (select auth.uid())) OR (select public.is_operator())));

alter policy profiles_update on public.profiles
  using (((user_id = (select auth.uid())) OR (select public.is_operator())));

alter policy saved_searches_delete on public.saved_searches
  using ((user_id = (select public.current_profile_id())));

alter policy saved_searches_insert on public.saved_searches
  with check ((user_id = (select public.current_profile_id())));

alter policy saved_searches_select on public.saved_searches
  using ((user_id = (select public.current_profile_id())));

alter policy terms_acceptances_select on public.terms_acceptances
  using (((profile_id = (select public.current_profile_id())) OR (select public.is_operator())));

commit;
