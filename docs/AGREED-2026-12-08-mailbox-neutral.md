# Agreed 8 Dec 2026: the Mailbox shows only neutral states (Block 3, leak part; owner's Q1 = A)

Owner's decision as relayed by the Overseer, 8 Dec 2026. Serves checklist Item 138 (new, MUST NOT) and amends the tests of Item 78.

1. **Decision.** In the Mailbox, a member's own sent messages show only "Sent to the Operator" or "The Operator replied", never Ignored, On hold or Pending Review. The labels are the ones of "My enquiries" (Item 137). A message sent TO the member keeps its own label.
2. **The API leak is closed with it.** `sql/088`: `my_sent_messages()` (a definer function; returns the member's own sent messages, denied ones left out as the Mailbox always did, with only `sent` or `replied`), and `messages_select` no longer lets a sender read their own rows from the table. Operators still read everything; a member still reads messages forwarded to them; sending a message needs no read access, so nothing a member could do before stops working. No row is changed or deleted.
3. **Item 78.** The member still receives the reconcile reply (forwarded to them) exactly as before. The only change is that their own message no longer carries an "On hold" badge: `tests/e2e/item78-reconcile.spec.js` now expects the neutral state. The wording of the Item 78 row in `docs/CHECKLIST.md` does not mention the badge and is left as the owner wrote it.
4. **Test change.** `sql/tests/01_security_suite.sql` T24b used to prove Bob's message was created by reading it from the table; it now reads it through `my_sent_messages()`. The assertion is the same (one message exists); only the door changed, on purpose.
5. **Proof.** `sql/tests/60_member_mailbox_neutral.sql`; browser `tests/e2e/mailbox-neutral.spec.js` (Item138, needs CI); demo twin in `tests/demo/demo.spec.js`. Revert: `sql/revert/088_member_mailbox_neutral_revert.sql`, proven by test 60.
6. **Spanish.** The Spanish for the two labels is already in `js/i18n.js` (enquiries.sent / enquiries.replied, route B pending).
