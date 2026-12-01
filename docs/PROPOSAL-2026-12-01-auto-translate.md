# Proposal for the owner: automatic translation of offers and requests (1 Dec 2026, for his return)

## Facts checked today (code + live database)
- A listing goes live the moment it is saved (status default 'available'); no Operator step before it shows.
- Fixed choices (Sell/Buy, units, Incoterm, country, status) already show in the reader's language.
- Commodity names: ONE English list of 27 in the database, never translated (checklist Item 17 claims otherwise - a gap).
- Typed text (specification, notes, price conditions, "Other" commodity) stays as typed; reader presses Translate (owner, 19 Nov).
- Translation engine today: Cloudflare Workers AI m2m100 + owner's 10-term glossary. Limits: 10,000 units/day (6,000 members, 4,000 Operator), 30 presses/member/hour, 2,000 chars/field. Known weakness: words outside the glossary drift.

## Recommendation (3 parts)
1. Commodity names: fixed EN/ES name per commodity (no machine). Reader always sees their language.
2. Translate ONCE when posted/edited, store it, show it automatically: each reader sees the listing in their language; a small "Show original" link shows what the poster typed. Cheaper than today (one translation per listing instead of one per reader press) and nobody has to press anything.
3. The poster sees the translation of their own listing after saving ("This is how English members will see it") so a bad machine translation can be caught by the person who knows the goods.

## Alternatives
- B: translate automatically every time a reader opens it (no storage): costs per view, can hit the daily limit with many members.
- C: keep today's Translate button only.

## Open for the owner
- Yes/no to 1, 2, 3. Pictures to be shown on return (owner rule 32).
