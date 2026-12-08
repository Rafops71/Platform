-- 087: "My enquiries" (owner, 8 Dec 2026, Block 3: docs/AGREED-2026-12-08-my-enquiries.md).
-- applied-probe: select exists (select 1 from pg_proc where proname = 'my_enquiries' and pronamespace = 'public'::regnamespace)
--
-- WHAT IT ADDS (nothing is changed or removed):
--   my_enquiries(): one row per listing the calling member pressed Contact on (they sent a message about it): the listing's id, reference
--   number and commodity, the date of the latest message, and state, which is ONLY 'replied' (the Operator replied to one of those messages)
--   or 'sent' (every other case: pending_review, forwarded, ignored, denied, on_hold). It never returns a message, a counterparty, a
--   refusal or any Operator decision. It reads on the member's behalf (security definer) but only rows whose sender is the caller.
-- Revert: sql/revert/087_my_enquiries_revert.sql. Proof: sql/tests/59_my_enquiries.sql.
begin;

create or replace function public.my_enquiries()
returns table (listing_id uuid, reference_number text, commodity text, last_at timestamptz, state text)
language sql
stable
security definer
set search_path to 'public'
as $$
  select l.id, l.reference_number, l.commodity, max(m.created_at),
         case when bool_or(m.status = 'replied') then 'replied' else 'sent' end
    from public.messages m
    join public.listings l on l.id = m.listing_id
   where m.sender_id = public.current_profile_id()
   group by l.id, l.reference_number, l.commodity
   order by max(m.created_at) desc;
$$;

revoke all on function public.my_enquiries() from public, anon;
grant execute on function public.my_enquiries() to authenticated, service_role;

commit;
