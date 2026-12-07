# Agreed 7 Dec 2026: no Contact button on a member's own listing

Source: the owner chose option A, relayed by the Overseer on 7 Dec 2026 (the Overseer's message, not the owner's own words; the
owner's exact words are not in this repository). Follows the Contact point left open in docs/AGREED-2026-12-07-notification-opens-listing.md item 5.

1. **What changes.** The Contact button is hidden on a listing the signed-in member posted, everywhere the listing window opens: the
   Trade Board, the window a notification opens, and the demo (one change in js/app.js, `openListingDetail`). Other members' listings
   keep the button, with the same words.
2. **How it is decided.** The button starts hidden and is shown once the member's own rows of `listings` have been asked for that
   listing's id (row-level security shows a member only their own rows). The only way in to the Contact form is that button.
   If the question cannot be answered, the button is shown, as before.
3. **Proof.** Checklist Item 135 (`tests/e2e/contact-hidden-on-own-listing.spec.js`, needs the live database); demo twin in
   `tests/demo/demo.spec.js`, shown to fail without the change. One older demo test now reads the button's wording from the button
   itself, because the button on other members' listings appears a moment after the window opens.
4. **Not changed.** The Mailbox reply button (a reply to a message about a listing) is a different control and is untouched.
