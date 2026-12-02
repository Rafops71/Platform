# AGREED 30 Nov 2026: listing document lines and Translate button (owner's words, from a demo screenshot)

Owner, 30 Nov: "Translate button needs to be on same line as contact button and on the other side."
Owner, 30 Nov: "Documents exchange sentence should not be there at all, and it is redundant to say the person holds documentation and then below your write documents indicated."
Owner, 30 Nov: "In the terms. I cannot force people to share documents ... if both are willing to work without documents [it is not] my [place] to push them to share documents."

Decisions (Browse listings, member app and demo; Operator Read panel follows the same rule):
1. Remove the fixed line "Document exchange: after the introduction, subject to agreement between the parties." from listings.
2. CORRECTED by owner 30 Nov ("2, no"): the documents status is shown ONCE, never twice. If the member made a claim (held / sighted / etc.), show only that claim line; do not add "Documents indicated" below it. If the member made NO claim, the listing must still say so (e.g. the existing "No documents indicated" notice). Exact wording of that notice: unchanged unless the owner says otherwise. "Posted {date}" stays.
3. Translate button moves onto the same line as Contact, on the opposite side.
4. Terms: the point belongs in the Terms only: document exchange is up to the parties; the platform does not require or push it. The exact Terms wording is the owner's choice: draft it and show him before any change. Not yet drafted.
Supersedes the "Document exchange" line of AGREED-2026-11-23-documents-wording.md. Waits for BATCH GO.
5. Owner 30 Nov chose A: the no-claim line reads "No supporting documentation stated" (replaces "No documents indicated"). Spanish: per the 23 Nov route (Builder 3 writes, back-translation check, owner sees only drifted lines).
6. Owner 30 Nov chose B: closed listings never appear in Browse (member app and demo); only the owner sees them, in "My listings". Remove "Closed" from the Browse status filter. Record kept (not deleted). The Operator console is unchanged unless the owner says otherwise.
7. Owner 30 Nov, New listing form: the poster's role field moves to the top, directly below the listing type (Sell offer / Buy request).
8. Owner 30 Nov: on a SELL listing the Principal option wrongly also says "/ I purchase as the contracting party" (the combined text from stmt.role.principal; Buy already has its own principalBuy text). Fix: Sell shows only "Principal - I produce the goods or hold legal title to them"; Buy keeps "Principal - I purchase as the contracting party". Both halves are the owner's existing approved words, split; no new wording.
9. Owner 30 Nov, pricing on New listing (research: docs/RESEARCH-2026-11-30-reference-prices.md):
   - "Price type": Fixed / Reference price (owner's word: "Reference price", not "Benchmark").
   - Fixed: amount + currency + unit (as today).
   - Reference price: drop-down, exactly: LME; LBMA (gold); Brent; WTI; Shanghai exchange (SHFE); Platts; Other (write it).
     Then Premium or Discount; then Amount (currency per unit) or %.
   - Listing reads e.g. "Price: LME + 120 USD per metric ton" / "Price: Brent - 3%". Exact display wording to show owner before merge.
   - Not decided: per-commodity suggestions and "minus treatment charges" for concentrates (not approved; do not build unless owner says).
10. Owner 30 Nov: remove food and food-related commodities. Found ONLY in the demo (js/demo/seed.js): Wheat, Sugar, Soybeans (and the demo listings using them). The real list (sql/seed_commodities.sql) has none. Urea (fertiliser): asked owner whether it counts.
11. Owner 30 Nov: add Gold, Silver, Platinum, Palladium to the commodity drop-down (real site and demo; additive database change).
12. Owner 30 Nov: remove "Bushels" from the units list (existing stored values still display). Urea (fertiliser) STAYS in the demo list.
13. Owner 30 Nov: the member chooses the unit and the reference price themselves. NO pre-selected/suggested reference per commodity. No "Troy ounces" unit added (owner: members choose among existing units; many trade in kilos or metric tons).
14. Owner 30 Nov (worked out with ChatGPT, passed on by owner): SELL form document checklist.
   Heading "Documents you have" -> "Documentation Available". Exactly 13 items in 3 sections:
   MATERIAL / PRODUCT DOCUMENTATION: 1 Certificate of Analysis (COA) / Assay Report; 2 Certificate of Origin; 3 Proof of Title / Ownership Documentation;
   4 Warehouse Receipt, where applicable; 5 Bill of Lading / Shipping Documentation, where applicable; 6 Packing List, where applicable;
   7 Export / Import Permits or Licences, where applicable; 8 Other Relevant Product / Material Documentation.
   MEDIA: 9 Photographs; 10 Videos.
   COMPANY / COMPLIANCE & SUPPORTING DOCUMENTATION: 11 Company Registration / Corporate Documents; 12 KYC Documentation; 13 Written Mandate / Authorisation.
   Removed: "CIS (Customer Information Sheet)", company-section "Other". Merged: COA + Assay Report. New: Proof of Title, Export/Import Permits, Written Mandate.
   Keep design/layout; no unrelated changes. Spanish per the 23 Nov route.
   EXISTING LISTINGS (members' data, needs owner yes): stored ticks are keyed by item name. Proposed: old COA or Assay tick shows as the merged item; old Photos shows as Photographs; ticks for removed items stay stored, not shown; nothing deleted.
   Owner 30 Nov amendment: KEEP "CIS (Customer Information Sheet)" directly below KYC Documentation (14 items). Only the company-section "Other" is removed.
   Owner 30 Nov: no real member listings exist yet (development / demo test-drive). No migration of old ticks needed; just apply the new list.
15. Owner 30 Nov chose A: a BUY request shows no documents line at all (neither a claim nor "No supporting documentation stated").
16. Owner 30 Nov: never ask him about Spanish. All four drifted Spanish lines in PR A: keep.
17. Owner 30 Nov: KEEP the Browse origin/destination filter unchanged. Owner said yes to the cleanup PR and the handover docs PR.
18. Owner 30 Nov: item 4 CANCELLED. No Terms sentence about document sharing ("redundant"). Nothing to draft.
19. Owner 30 Nov: YES to replacing the approved New-listing screenshots (desktop+phone) with the new look. No picture shown to him.
20. Owner 1 Dec: YES to code-review AND security-review on every pull request, before merge.
21. Owner 1 Dec: Operator silent copy, Terms sentence B (exact): "After an introduction, the Operator receives a copy of the messages the two parties exchange through the Platform, so that the Operator can confirm the introduction and its commission entitlement." Goes in Privacy, "Who can see it". New Terms version + build of the silent copy. BATCH GO needed before build/push.
22. Owner rule 1 Dec: every question to him comes with a simple example. Multiple-choice format.
23. Owner 1 Dec, code protection (T8), all four chosen: (a) "All rights reserved" notice file with his name, repo private after soft launch; (b) invisible marks in the code known only to the owner; (c) scrambled (minified/obfuscated) site code served to browsers; (d) copy alarm: page checks its web address and alerts the Operator if not his. Exact notice wording and mark contents are the owner's choice. BATCH GO needed before build.
24. Owner 1 Dec: KEEP the Notifications button. Mail must NOT appear in Notifications; instead a small unread count next to/above "Mailbox". BATCH GO needed. (Open, to resume: first screen after entering, and menu order; owner said "My Listings first" is wrong.)
25. Owner 1 Dec: Notifications become a BELL icon with a red number circle (no Notifications menu button). Replaces the 'keep the button' part of 24; mail count stays on Mailbox. BATCH GO needed.
26. Owner 1 Dec: bell sits top-right, right next to the member's name. Clicking it opens a Notifications PAGE showing the 4 kinds: new listing match, listing reminder, listing status changed, registration approved. No mail there. BATCH GO needed.
27. Owner 1 Dec, My Listings in the chosen look (docs/STYLE-CHOSEN-2026-12-01.md): tabs option 1 = All · Available · Under Review · Negotiation · Closed (archived under Closed), with counts. Table columns: Ref. No. · Type · Commodity · Qty · Incoterm · Status · Updated · ••• (Edit, Renew, Close, Remove) - shown to owner, not yet confirmed. BATCH GO needed.
28. Owner 1 Dec: My Listings columns = Ref. No. · Type · Commodity · Qty · Incoterm · Price · Status · Updated · ••• (price shown as Browse words it, item 9).
29. Owner 1 Dec: 'Saved searches & watchlist' becomes its own (6th) tab on My Listings, no longer a box below the list.
30. Owner 1 Dec: Mailbox = option 2: list left, opened message right (Outlook-like), search box, red unread count, unread rows pale blue with blue dot. Needs additive 'read' record per member+message (no read tracking today). On phone: list, tap opens message full width (to confirm). BATCH GO needed.
31. Owner 1 Dec: Mailbox on phone = option A: list full screen, tap opens the message full screen with "← Back".
32. Owner rule 1 Dec: every option given to him comes WITH PICTURES of each option ("I need to visualise"). Pictures are made in the chosen look (docs/STYLE-CHOSEN-2026-12-01.md).
33. OPEN (owner thinking, 1 Dec): Browse layout (options 1/2/3 sent); one page with Buy/Sell filter vs two pages (Offers / Demands); origin/destination filter is confusing. Today: one 'region' field per listing - SELL shows it as Origin, BUY as Destination; one filter 'Any origin / destination' searches that field.
34. Owner 1 Dec: Browse - NO origin/destination filter or column. Incoterm filter + Incoterm column instead. Country (Origin for sell / Destination for buy) shown only in the listing details after clicking. Replaces item 17's 'keep the country filter'. Layout still open (33).
35. Owner 1 Dec: Browse = look of A (table with SELL/BUY tag column) + the Offers · for sale (n) | Requests · wanted (n) switch of B. Click behaviour: 3 options sent (unfold / right panel / window), awaiting choice.
36. Owner 1 Dec: AUTOMATIC translation of listings. Translated once when posted/edited, stored; each reader sees the listing in their page language; "Show original" link shows the poster's text. NO check step for the poster. Commodity names get fixed EN/ES names (part 1 of the proposal, plan "good"). Fix checklist Item 17 test to really check commodity names. BATCH GO needed.
37. Owner 1 Dec, VERY IMPORTANT: no button says "Ask the Operator"/"Contact the Operator". On a SELL listing the button is "Contact seller", on a BUY listing "Contact buyer". Mentioning the Operator is avoided as much as possible on member screens. (Live button today reads "Contact"; "Ask the Operator" was only in Claude's mock-ups.)
38. Owner 1 Dec: REMOVE (no replacement line) the Mailbox top line 'All messages go through the Operator — no direct contact between participants.' and the message-window line 'Your message goes to the Operator, who will forward it anonymously if appropriate.' Still to confirm: 'You → the Operator' -> 'Sent'; 'Message sent to the Operator.' -> 'Message sent.'; received label 'Forwarded to you' -> 'From the seller/buyer'. Groups B (help), C (problem messages) to follow; D (Terms) recommended unchanged.
39. Owner 1 Dec: clicking a Browse row opens a window with ALL the listing's information: Origin/Destination, Quantity, Incoterm, Price, Specification, Notes, Listing member role (+Producer/Trader), Documents, Status, Posted; 'Show original' link; button 'Contact seller'/'Contact buyer'. Role lives here (not a table column).
40. Owner rule 1 Dec: pictures/mock-ups show ONLY what exists on the platform or what he decided. No invented details (e.g. 'PM fix', 'Ask the Operator'). Price references are exactly the platform's list: LME, LBMA (gold), Brent, WTI, Shanghai exchange (SHFE), Platts; timing of a price is agreed later between the parties, not on the platform.
41. Owner 1 Dec: menu order = Home · Browse · My Listings · New Listing · Mailbox · Help (bell + member name top-right; no Notifications/Profile buttons in the bar). A member Home dashboard exists (layout: owner sends ChatGPT version).
42. Owner 1 Dec: the 'Browse' button and page are renamed 'Trade Board' (English). Menu: Home · Trade Board · My Listings · New Listing · Mailbox · Help. Page title 'Trade Board'. Spanish name: builder uses a standard trade term; never ask the owner about Spanish.
43. Owner 1 Dec, Home dashboard (ref docs/style-ref/dashboard-chatgpt.jpg): blue 'Welcome, Member' banner from 1; icon buttons from 3 but on LIGHT background; 'Your Activity' box from 3 (Active Listings, Unread Messages, Last Login). NO Platform info, Quick links, Key features, Market snapshot. Tagline 'Where opportunity meets discretion' (ChatGPT's) shown - owner to confirm keep/remove.
44. Owner 1 Dec: Home banner tagline 'Where opportunity meets discretion' - KEEP on the live site, REMOVE on both demos.
45. Owner 1 Dec ~17:40 UTC: BATCH GO for decisions 21, 24-31, 34-44 (+ new look per docs/STYLE-CHOSEN-2026-12-01.md). Excluded: 23 code protection (tabled); open items (Mailbox labels, Help texts group B, problem messages group C, New Listing + Profile design). No owner test drives in between: Playwright + checklist + both reviews are the gate. At the end: updated member demo link to owner.
46. Owner rule 1 Dec: whenever the supervisor expects work from the builder, it checks the builder's status every 20 minutes with tools and pushes it at once if idle or not progressing.
47. Owner 1 Dec: YES (option A) to a MEMBER match notification. When a new listing is published that matches one of a member's saved searches (same anonymised view the saved-search counts use; never the member's own listing), that member gets a notification. Words exactly as in the picture shown: line 1 'New listing matches your saved search "{saved search name}"', line 2 '{ref} · {commodity} · {quantity} {unit} · {incoterm}'. Shown on the bell's Notifications page. Own PR in this batch.
48. Owner 1 Dec: AGREED - next job AFTER the UI batch: CI speed by sharding the browser suite (option A: per-worker data, try 4 then 8 parallel packages, measure each; if clashes remain, option B: own private database per machine). Never weaken or skip a test. Research: docs/CI-ALTERNATIVES-2026-12-01.md.
49. Owner 1 Dec: Home 'Last Login' for a member with no earlier sign-in shows 'First login' (option A).
50. Owner 2 Dec: saved searches ALSO remember Offers/Requests (side) and Incoterm (additive migration); reopening restores exactly what was saved.
51. Owner 2 Dec: help.a9 'press Contact' -> 'press Contact seller or Contact buyer'; rest of the Help text unchanged.
52. Owner 2 Dec: the 'Renew' action shows ONLY on Available listings (not Under Review / Negotiation / Closed).
53. Owner 2 Dec: decision 21 (Operator silent copy) ON HOLD. Owner: commission agreement and NCNDA are combined in one document signed per deal (cf. 1 Nov notes: 'before any introduction both parties sign an NCNDA and a commission agreement'); he never said parties must communicate via the platform after signing. Job (g) not built until he clarifies.
54. Owner 2 Dec: after signing the combined NCNDA + commission agreement and the introduction, parties talk DIRECTLY outside the platform; platform keeps no copy. Decision 21 (silent copy + Terms sentence B) CANCELLED; job (g) dropped from the batch. Open: live Terms 3.8 s8 still says 'After an introduction, the Operator remains part of the communication between the parties until the transaction is concluded or abandoned' and does not name the NCNDA - owner to decide.
55. Owner 2 Dec (clarifies 54): after the introduction the parties MUST include the Operator in their communication, whichever channel they use (platform Mailbox or their own email) - e.g. cc the Operator. This is the parties' duty under Terms 3.8 s8 ('the Operator remains part of the communication ... until concluded or abandoned'), which stays as written. Nothing to build: no automatic silent copy (21 stays cancelled). Open: NCNDA not named in Terms 3.8.
56. Owner 2 Dec: there is ONE document per deal: the commission agreement with an NCNDA incorporated (not a separate NCNDA). Signed before the introduction. Terms 3.8 s8 ('commission agreement executed before introduction') matches; no Terms change needed for this.
57. Owner 2 Dec: hygiene - owner presses 'Clean up old test entries' (Operator console > Activity Log) for the old orphaned audit rows; builder makes checklist teardown remove its own audit rows (small PR after (f)).
58. Rule 2 Dec (after a missed block): every overseer check reads get_session for Supervisor 2 AND Builder 3; if either shows 'requires action'/blocked/permission prompt or a usage limit, tell the owner AT ONCE with the exact click. Supervisor/builder must message the overseer the moment they wait on a permission prompt.
59. Owner 2 Dec: saved-search label option A: "Copper · Sell Offer · CIF · Available" (bare incoterm code between side and status).
60. Owner 2 Dec: a search saved from one side (Offers/Requests) counts that side only; older searches keep counting both.
61. Owner 2 Dec: the way-back link after "Show original" reads "Show translation".
62. Owner 2 Dec: member demo mailbox uses the two proposed messages from "the other demo member" (no name shown; R1 read, R2 unread), wording as proposed.
63. Owner 2 Dec: YES - rename live commodity 'copper cathodes' to 'Copper Cathodes — Grade A' (matches staging; 0 listings/searches use it; revert = rename back).
