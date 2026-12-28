# Agreed 28 Dec 2026: an edit waits as a whole

A published listing said 9500 USD per ton. Its member changed it to 8700 EUR. The amount waited for approval and the currency did not, so everybody
saw 9500 EUR, a price nobody had asked for. Asked what members should see until the approval, the owner chose "The whole old offer".

1. **While it waits** everybody sees the complete old offer: price, currency, unit, quantity, documents and date. A word of the member's own (a
   commodity that is not on the list, for example) no longer takes the published listing off the Trade Board while it is read.
2. **Approve** shows the complete new offer at once. **Refuse** leaves the old one.
3. **Edit again while it waits:** the form opens with the new version. Saving the old offer again takes the waiting edit back.
4. **Unchanged:** an edit with nothing to read (a quantity, a country on the list) is live at once; closing and renewing are too.
5. **The Operator** sees the full new price and, for an edit, each change as "Quantity: 100 → 50".

Item 190. `sql/110`, `js/app.js`, `js/operator.js`. Proof: `sql/tests/83_whole_edit_waits.sql`, `tests/e2e/ai-listing-check.spec.js`.
