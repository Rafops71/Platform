# Agreed 8 Dec 2026: contact details may not be put in a listing's free text (Block 1, option A)

Owner's decision as relayed by the Overseer, 8 Dec 2026. Serves checklist Item 136.

1. **The rule.** `specification`, `price_conditions` and `notes` of a listing may not hold an email address, a web address or a phone number. The Operator connects members; members do not hand each other contact details.
2. **Where it is enforced.** In the database, before the listing is stored (`sql/086`, trigger `trg_block_listing_contacts`, before insert AND update). The browser form only shows the answer.
3. **The patterns.** The Postgres spelling of the three patterns in `findContacts` (`js/operator.js`); a phone number counts only from 10 digits, so "2026-11-04" and "1 000 000" are fine. Postgres writes `\y` where JavaScript writes `\b`.
4. **What the member sees.** The red line, exactly: "Contact details are not allowed. The Operator connects you." Spanish (formal) is written by the builder and read back by a separate reader; the owner is not shown Spanish.
5. **The new-listing email.** The email is queued by an after-insert trigger, so a refused listing queues none. Proven in `sql/tests/58` (T4, with T5c showing the email WOULD carry the text without the check).
6. **Builder's engineering choice, for the owner to overrule:** on an update only a field that CHANGED is checked, so closing, renewing or re-confirming a listing never fails because of text written earlier. Nothing is rewritten or deleted.
7. **Live check, 8 Dec 2026 (read-only):** 0 listings whose free text holds a contact detail (live holds 1 listing). Nothing was changed.
8. **Revert.** `sql/revert/086_listing_contact_details_check_revert.sql`; proven by `sql/tests/58` (T5).
9. **Proof.** Database: `sql/tests/58_listing_contact_details_check.sql`. Browser: `tests/e2e/listing-contact-block.spec.js` (Item136, needs CI). Demo twin: `tests/demo/demo.spec.js`.
9. **Amendment, 8 Dec 2026 (owner: option A, after the second-opinion review of PR 224).** A date written next to a number ("2026-11-04 1 000 000") was read as one long phone number and refused. `sql/089` blanks ISO dates (YYYY-MM-DD) out before the phone scan. "+32 475 123 456" and "+32 470 12 34 56" are still refused (`sql/tests/61`). Known remaining case: a bare ten-digit number such as "1 000 000 000" is still refused; the member sees the red line and the Operator connects them. Revert: `sql/revert/089_phone_pattern_skips_dates_revert.sql`.
