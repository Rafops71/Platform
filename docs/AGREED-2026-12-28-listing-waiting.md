# Agreed 28 Dec 2026: the Operator is told when a listing waits

The owner asked why he had no warning that a listing was waiting for him. There was none: since `sql/090` the "new listing" e-mail went out at
release, so after the approval. He answered "Add the warning" to an e-mail and a bell message as soon as a listing or a changed text waits, with
the e-mail after approval stopping.

1. **E-mail.** "A listing is waiting for your approval: SELL-26-014, Copper." (or "A changed text is waiting ..."), at the moment it starts to
   wait, once. It never names the member.
2. **In the console.** The Operator console has no bell (only the member pages have one). In its place All Listings shows the red dot that
   Approvals already has, while anything waits. No button moved.
3. **At once.** "Listings to check" shows a waiting listing immediately; it used to leave it out for five minutes, for an AI answer that is not
   switched on.

Item 189. `sql/109`, `js/operator.js`, `operator.html`. Proof: `sql/tests/82_listing_waiting.sql`, `tests/e2e/ai-listing-check.spec.js`.
