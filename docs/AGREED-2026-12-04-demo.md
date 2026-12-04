# AGREED 2026-12-04: the two demos (decisions of the owner, carried out by Builder 3)

Serves checklist Items 57, 67, 69, 70, 72, 77, 78, 82, 83, 85, 89, 90, 91 (docs/CHECKLIST.md): the demos now show these, and each has a demo test. Nothing on the live site changes. The demo files only.

1. **Choice B: the two demos stay separate sites.** A message sent in the member demo does not reach the Operator demo, and the other way round. Each demo's start page says so in these exact words: "messages stay in this demo only" (English only, in the entry panel; the member demo's ES switch does not translate it).
2. **Choice A: the welcome page (Item 77) shows once each time the demo is opened**, so again after a reload (the demo's data goes back to the start on a reload). It is the existing welcome page with no new wording. The member demo's seed has `welcome_seen_at` empty for the demo member.
3. **Seed wording approved by the owner:** the 21 English/Spanish translation pairs in js/demo/seed.js and the seeded message that carries contact details (message 3006), as written in the demo branch.
4. **What was added to the demo** (js/demo/mock-supabase.js and seed.js): the recommendation functions and the five-open limit (Items 82, 83, 85), Translate for messages and match listings (78, 89, 90, 91), the Operator's recovery link (57), the deal file opening on a forward and keeping its history (70, 72), the refusals for an offer more than two steps from the principal and for a listing with no truth tick, and the truth stamp (67, 69).
5. **Not done:** match notices (gap 6, invisible with one member); items that need real services or owner choices stay out of the demo.
