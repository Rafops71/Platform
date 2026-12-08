# Agreed 8 Dec 2026: "My enquiries" (Block 3, list part)

Owner's decision as relayed by the Overseer, 8 Dec 2026. Serves checklist Item 137. The leak part (hiding Ignored / On hold / denied from the member's own Mailbox and messages_select, and Item 78) is NOT in this file: it waits for the owner's answer on the Mailbox badges.

1. **The list.** Every listing the member pressed Contact on: reference number and commodity, with exactly two states in English: "Sent to the Operator" and "The Operator replied". Spanish (formal) is by route B and not shown to the owner.
2. **Mapping.** `replied` -> "The Operator replied". Every other status (pending_review, forwarded, ignored, denied, on_hold) -> "Sent to the Operator". A listing with several messages is one row; it shows "The Operator replied" if any of them was replied to.
3. **Never shown:** the counterparty, a refusal, or any Operator decision.
4. **How.** `my_enquiries()` (`sql/087`): a definer function that returns only listing id, reference, commodity, date of the latest message and the neutral state, for the caller's own messages. It adds a door, so the door-inventory test (`sql/tests/24`) lists it among what a signed-in caller may call.
5. **Where it lives (builder's placement, awaiting the owner's answer to Q2):** a "My enquiries" button in the Mailbox header, opening its own page, with a Mailbox button back. NOT a new menu-bar entry, because checklist Item 110 and `tests/e2e/menu-bell.spec.js` fix the menu bar at Home, Trade Board, My Listings, New Listing, Mailbox, Help; a menu entry would mean amending Item 110 with the owner's yes.
6. **Proof.** `sql/tests/59_my_enquiries.sql`; browser `tests/e2e/enquiries.spec.js` (Item137, needs CI); demo twin in `tests/demo/demo.spec.js`. Revert: `sql/revert/087_my_enquiries_revert.sql`.
