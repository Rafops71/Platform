-- Revert of sql/084: puts back the bare function calls in the 43 policies, exactly as they were before 084. Only the wrapping differs between the two,
-- so nothing is lost; the lookups simply run once per row again. Safe to run twice.
begin;

alter policy activity_log_select on public.activity_log
  using (public.is_operator());

alter policy candidate_recs_operator_select on public.candidate_recommendations
  using (public.is_operator());

alter policy commodities_delete on public.commodities
  using (public.is_operator());

alter policy commodities_insert on public.commodities
  with check (public.is_operator());

alter policy commodities_select on public.commodities
  using ((auth.uid() IS NOT NULL));

alter policy commodities_update on public.commodities
  using (public.is_operator());

alter policy deal_history_select on public.deal_history
  using (public.is_operator());

alter policy deals_select on public.deals
  using (public.is_operator());

alter policy deals_update on public.deals
  using (public.is_operator())
  with check (public.is_operator());

alter policy document_checklist_delete on public.document_checklist
  using ((public.is_operator() OR (EXISTS ( SELECT 1 FROM public.listings l WHERE ((l.id = document_checklist.listing_id) AND (l.user_id = public.current_profile_id()))))));

alter policy document_checklist_insert on public.document_checklist
  with check ((public.is_operator() OR (EXISTS ( SELECT 1 FROM public.listings l WHERE ((l.id = document_checklist.listing_id) AND (l.user_id = public.current_profile_id()))))));

alter policy document_checklist_select on public.document_checklist
  using ((public.is_operator() OR (EXISTS ( SELECT 1 FROM public.listings l WHERE ((l.id = document_checklist.listing_id) AND (l.user_id = public.current_profile_id()))))));

alter policy document_checklist_update on public.document_checklist
  using ((public.is_operator() OR (EXISTS ( SELECT 1 FROM public.listings l WHERE ((l.id = document_checklist.listing_id) AND (l.user_id = public.current_profile_id()))))));

alter policy document_requests_insert on public.document_requests
  with check ((public.is_operator() AND (requester_id = public.current_profile_id())));

alter policy document_requests_select on public.document_requests
  using (((participant_id = public.current_profile_id()) OR public.is_operator()));

alter policy document_requests_update on public.document_requests
  using (((participant_id = public.current_profile_id()) OR public.is_operator()));

alter policy invitations_delete on public.invitations
  using (public.is_operator());

alter policy invitations_insert on public.invitations
  with check (public.is_operator());

alter policy invitations_select on public.invitations
  using (public.is_operator());

alter policy invitations_update on public.invitations
  using (public.is_operator());

alter policy listings_delete on public.listings
  using (((user_id = public.current_profile_id()) OR public.is_operator()));

alter policy listings_insert on public.listings
  with check (((user_id = public.current_profile_id()) AND (public.is_approved_participant() OR public.is_operator())));

alter policy listings_select on public.listings
  using (((user_id = public.current_profile_id()) OR public.is_operator()));

alter policy listings_update on public.listings
  using (((user_id = public.current_profile_id()) OR public.is_operator()));

alter policy matches_select on public.matches
  using (public.is_operator());

alter policy matches_update on public.matches
  using (public.is_operator());

alter policy message_forward_log_insert on public.message_forward_log
  with check ((public.is_operator() AND (operator_id = public.current_profile_id())));

alter policy message_forward_log_select on public.message_forward_log
  using (((to_user_id = public.current_profile_id()) OR public.is_operator()));

alter policy message_reads_delete on public.message_reads
  using ((user_id = public.current_profile_id()));

alter policy message_reads_insert on public.message_reads
  with check (((user_id = public.current_profile_id()) AND (EXISTS ( SELECT 1 FROM public.messages m WHERE (m.id = message_reads.message_id)))));

alter policy message_reads_select on public.message_reads
  using ((user_id = public.current_profile_id()));

alter policy messages_insert on public.messages
  with check (((sender_id = public.current_profile_id()) AND (public.is_approved_participant() OR public.is_operator())));

alter policy messages_select on public.messages
  using (((sender_id = public.current_profile_id()) OR public.is_operator() OR (EXISTS ( SELECT 1 FROM public.message_forward_log f WHERE ((f.message_id = messages.id) AND (f.to_user_id = public.current_profile_id()))))));

alter policy messages_update on public.messages
  using (public.is_operator());

alter policy notifications_insert on public.notifications
  with check (public.is_operator());

alter policy notifications_select on public.notifications
  using (((user_id = public.current_profile_id()) OR public.is_operator()));

alter policy notifications_update on public.notifications
  using (((user_id = public.current_profile_id()) OR public.is_operator()));

alter policy profiles_select on public.profiles
  using (((user_id = auth.uid()) OR public.is_operator()));

alter policy profiles_update on public.profiles
  using (((user_id = auth.uid()) OR public.is_operator()));

alter policy saved_searches_delete on public.saved_searches
  using ((user_id = public.current_profile_id()));

alter policy saved_searches_insert on public.saved_searches
  with check ((user_id = public.current_profile_id()));

alter policy saved_searches_select on public.saved_searches
  using ((user_id = public.current_profile_id()));

alter policy terms_acceptances_select on public.terms_acceptances
  using (((profile_id = public.current_profile_id()) OR public.is_operator()));

commit;
