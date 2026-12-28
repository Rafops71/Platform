# Agreed 28 Dec 2026: four faults that met honest members

Found by the code review, shown to the owner one by one; his answer: "Fix all four", in the same batch as the whole-edit fix.

1. **Item 191. The wrong form.** Edit, then Home, then Post a Listing still held the old listing, and saving overwrote it. The buttons now always open
   an empty form.
2. **Item 192. Stuck on the signing page.** Sign out did nothing and the language could not be switched. Both work; the signature is for the text in the
   language shown.
3. **Item 193. Invitation in the wrong language.** Resend sent the English text for a Spanish invitation. It keeps the language of the invitation.
4. **Item 194. Wrong reminders** (`sql/111`). The 30-day reminder counted from the day of posting, also for a listing renewed yesterday, and made a quiet
   listing look fresh. It now follows the rule of the question in My Listings: Available, and unconfirmed for 30 days.

Proof: `tests/e2e/four-member-fixes.spec.js`, `sql/tests/84_honest_reminders.sql`.
