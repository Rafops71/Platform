# Agreed 7 Dec 2026: tapping a notification opens its listing

Source: the owner chose option A, relayed by the Overseer on 7 Dec 2026 (the Overseer's message, not the owner's own words; the
owner's exact words are not in this repository). Carried out by Builder 3 in js/app.js, one change for the real app and the demo.

1. **What a tap does.** A tap on a notice that is about a listing opens that listing, in the same window the Trade Board uses.
   An unread notice is marked read by the same tap, as before. A notice already read still opens its listing.
2. **Which notices.** `saved_search_match`, `listing_reminder` and `listing_status_changed` carry the listing's id in
   `related_id` (sql/002, 079, 081, 085). `registration_approved` carries the member's own profile id, which is not a listing, so
   it behaves as today.
3. **Nothing to open.** If the notice has no listing, or the listing is closed, archived or removed, today's behaviour stays:
   the notice is marked read, the member stays on the page, and no error is shown.
4. **Proof.** Checklist Item 134 (`tests/e2e/notification-opens-listing.spec.js`, needs the live database). The demo has a twin
   in `tests/demo/demo.spec.js` (`npm run test:demo`), run locally and shown to fail without the change.
5. **Not decided here.** The listing window offers "Contact" even on the member's own listing (reminder and status notices);
   that is how the Trade Board already shows a member's own listings, and is left as it is.
