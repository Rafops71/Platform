# Agreed 28 Dec 2026: closing the gaps the code review found

The owner ordered three separate coders to check all the code ("figure if we have weaknesses or if you have missed a spot"), heard the first
group of findings, and said "Yes" to repairing it and putting it live when every check is green. What he was promised: buttons and pages stay
where they are; the AI guard stays; every box a member can fill in is checked; the AI's answer counts only for the exact text it read; only the
system or the Operator can remove the "waiting" mark.

1. **Accounts.** E-mail address, sign-in account, hold and appointment are written by the platform only. Item 183.
2. **Listings and messages.** The waiting mark, the reference, the dates and the queue are the server's. Item 184.
3. **The check.** The AI's answer, and an Operator's approval, carry a fingerprint of the text they are about. Item 185. Every text field is
   covered: a value from the platform's own lists needs no reading, anything the member writes does. A live listing that gets a commodity, unit,
   country or price reference of the member's own words waits again, as a new one does. A text longer than the AI is given goes to the
   Operator. Item 186.
4. **Holds.** Seven more places where a stand-in could tell a hold from a deletion are closed; a member's own activity list says no more than the
   Mailbox. Items 187, 138.
5. **Deletions.** Deleting an Operator's account keeps what they forwarded and whom they invited. Item 188. Messages the Operator's account wrote
   itself still go with it, with the kept copy of `sql/103`.
6. **The new-password page** opens its form only from a recovery link, not for a browser that happens to be signed in. Item 13.

`sql/108`, `supabase/functions/check-listing`, `js/reset.js`, `js/operator.js`, `js/app.js`. Proof: `sql/tests/81_closing_gaps.sql`.
A deal file still shows a stand-in "Deleted member" for a member on hold; the file itself stays, so that the work on the deal can go on.

The AI function (`supabase/functions/check-listing`) is **not switched on in the live system** (checked 28 Dec 2026: it is not among the deployed
functions). Since 9 Dec, by the owner's choice, the Operator reads and approves every new listing and every changed text under "Listings to check";
that keeps working exactly so. The function in the repository is ready for the day the owner switches it on.
