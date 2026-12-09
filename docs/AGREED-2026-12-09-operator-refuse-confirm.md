# Agreed 9 Dec 2026: Refuse on the Operator's listing check asks first

Owner's decision (option B), relayed by the Overseer, 9 Dec 2026. Serves checklist Item 145.

1. **Refuse asks.** On the Operator's "Listings to check" screen, Refuse shows the question "Refuse this listing?" with Yes and No. Yes refuses (the listing stays held and its poster sees the red contact-details line, as before). No changes nothing: the listing stays in the queue.
2. **Approve stays one tap**, with no question.
3. **English only.** The Operator console is English only (owner, 29 Oct 2026), so there is no Spanish.
4. **How it is built.** The same browser question the console already uses for "Remove this listing?" (`confirm()` in `js/operator.js`); its buttons are the browser's own (it may read OK and Cancel rather than Yes and No). Raised with the Overseer for the owner to decide whether a custom Yes/No box is wanted.
5. **Proof.** `tests/e2e/operator-refuse-confirm.spec.js` (written, not yet run: needs CI).
