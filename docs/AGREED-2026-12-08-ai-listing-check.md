# AGREED 2026-12-08 - the AI listing check (owner's decisions, relayed by the Overseer)

**Since 28 Dec 2026 the AI only gives an opinion and the Operator decides every listing: see `docs/AGREED-2026-12-28-ai-opinion.md`.**

Serves checklist Items 139, 140, 141 and 142 (`docs/CHECKLIST.md`). Local commit only until BATCH GO.

## What the owner decided
- Build it as designed, with Cloudflare Workers AI; confirm the model on Cloudflare's model page first and name it here.
- **While a listing is held** the member sees exactly: "Your listing is pending approval." (Changed by the owner, 9 Dec 2026, from "Your listing is being checked and will appear shortly."; the Spanish, formal usted, was read back and approved on 9 Dec 2026: "Su publicación está pendiente de aprobación.")
- **Edits:** the OLD approved version stays visible to others until the new text passes. The pending text is stored apart and is never shown before it passes.
- **Operator refusal** (and an AI "contact" verdict): the member sees the same red line, "Contact details are not allowed. The Operator connects you." No reason is given.
- **Fail closed:** if the AI is down, the listing stays held.
- Spanish by route B (the Spanish line in `js/i18n.js` is a draft until the owner's route-B answer comes back).

## The model (confirmed 8 Dec 2026 on Cloudflare's own documentation)
`@cf/google/gemma-4-26b-a4b-it`: Cloudflare-hosted, zero data retention "Yes", context window 256,000 tokens, $0.10 per million input tokens and $0.30 per million output tokens.
**Not verified from here:** whether the Free plan strictly includes this model, and the daily headroom (the free allowance of 10,000 neurons a day is shared with translate-listing, 6,000 of which are reserved for members). The JSON-mode page does not list this model, so the function asks for JSON in the prompt and parses it strictly; anything else is "no answer" and fails closed. The shape of the answer from the model (`result.response` or an OpenAI-style `choices`) is handled both ways but has **not been run against the live model**.

## How it works
1. `sql/090_ai_listing_check.sql`: a member's new listing is inserted `held`; a member's edit of specification, price conditions or notes on a published listing is stored in `listing_checks` and the live text stays as it was. Held listings are left out of `get_public_listings()` and `get_listing_texts()` for others, make no matches and send no notification or email until released.
2. `supabase/functions/check-listing` (takes only `{listing_id}`, owner only, no text logged) asks the model for `clear`, `contact` or `doubtful` and records it with `listing_check_record`: clear releases (side effects fire once, on release), contact keeps it held and refused, doubtful waits for the Operator.
3. No answer (AI down, wrong answer, 503) records nothing: the listing stays held. After five minutes without a verdict it shows in the Operator's "Listings to check" (the Operator console stays English only). The page asks again for any check still pending each time My listings loads.
4. The existing database block on obvious contact details (sql/086) still runs first, at save.
5. Nothing is deleted. A refused listing stays held with verdict `contact`.

## Limits (said plainly)
- A model can be fooled by text written to fool it; the Operator queue and the first-layer block (sql/086) are the other two layers.
- Translations of an approved edit are not regenerated after release (the page asks for a translation on save only).
- The match engine's candidate loop still reads held listings; matches are Operator-only, so no member sees one.
- The sweep is the Operator queue, not a timed job.
- The member-posting end-to-end specs (listing-contact-block, bilingual, my-listings, listing-display, full-flow) now meet held listings in CI: written, not yet run.

## Proof
Database: `sql/tests/62_ai_listing_check.sql` (in `npm run test:sql`). Browser: `tests/e2e/ai-listing-check.spec.js` (Items 139-142) (the demo never holds a listing, so it has no twin; its mock answers the new calls with nothing to check): written, **not yet run** (needs CI). Revert: `sql/revert/090_ai_listing_check_revert.sql`, proven by test 62.
