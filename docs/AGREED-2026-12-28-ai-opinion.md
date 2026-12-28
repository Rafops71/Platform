# Agreed 28 Dec 2026: the AI gives an opinion, the Operator decides (stage 1)

The owner asked what the system does now (every listing waits for the Operator) and chose "Prepare the AI". Stage 1, in his words of the choice put to
him: the AI reads every waiting listing and only writes an opinion; the Operator still decides everything. Letting the AI decide anything is stage 2 and
needs a separate yes. **Switched on in the live app on 28 Dec 2026** (his words: "Try, then switch on", "Run trial on live").

1. **What the Operator sees:** one line beside the listing in "Listings to check": "AI opinion: no contact details seen", "contact details seen" or
   "not sure". No line when there is no opinion.
2. **What the member sees:** nothing new, and no answer of the function tells them.
3. **What it is asked:** only whether the text holds contact details. Not whether an offer is true or good. A person's name, the trader's own company
   name and a street or office address count too ("Flag them too", 28 Dec 2026); a port, a city, an exchange or an inspection firm does not.
4. **Free units:** 500 of the 10,000 a day are set aside, taken from the Operator's translations (4,000 to 3,500). Members keep 6,000. A text is read once.
5. **Judging it later:** `ai_opinion_results` keeps what the AI said beside what the Operator decided: no listing, no member, no text.

This replaces the behaviour described in `docs/AGREED-2026-12-08-ai-listing-check.md` (there the AI published and refused by itself).

Model, read 28 Dec 2026 on Cloudflare's pages: `@cf/google/gemma-4-26b-a4b-it`, on the Free plan, zero data retention; it "thinks" by default, which is
turned off (`chat_template_kwargs.enable_thinking: false`). **Tried 28 Dec 2026** on made-up texts, English and Spanish, with a
temporary function that was removed: 46 of 46 as expected with the instructions in this file's version of the function. A small test, not a guarantee.

To stop it: delete the `check-listing` function (proven on staging). After a change to it: deploy it again from main.

Item 195. `sql/112`, `supabase/functions/check-listing`, `js/operator.js`. Proof: `sql/tests/85_ai_opinion.sql`, `scripts/test-check-listing.js`,
`tests/e2e/ai-listing-check.spec.js`.
