# Agreed 12 Dec 2026: documents on the Trade Board (option B)

Decided by the owner on 12 Dec 2026 after seeing mock-ups, relayed by the Overseer. Serves checklist Items 148 to 151. It follows `docs/AGREED-2026-12-11-documents-in-window.md` (the window line stays as it is).

1. **The mark.** On a Trade Board row of a Sell offer, one small grey line under the commodity name: "📄 Documents stated by seller · <date>". The date is the statement date (`truth_confirmed_at`) as a short day and month, for example "10 Dec".
2. **When.** Only when the seller ticked at least one document (the `documents` list from sql/092 is not empty). Never on a Buy request. No count. The words verified, checked and trusted are never used.
3. **The filter.** A drop-down in the filter row, next to Sort: "All offers" (where it starts) and "Only offers with documents stated". It only narrows the list. It does not sort or rank. A Buy request is not an offer with documents stated, so it is left out while the filter is on.
4. **Spanish** by route B: "Documentos indicados por el vendedor · <fecha>", "Todas las ofertas", "Solo ofertas con documentos indicados". Drafts until the read-back.
5. **Open for the owner (Claude's choices, not his words).** (a) the screen-reader label of the filter, "Filter by documents" / "Filtrar por documentos"; (b) a Sell offer with documents but no statement date shows no mark (so the mark never appears without its date); (c) the filter is not part of "Save this search".
6. **No database change.** The feed already carries `documents` and `truth_confirmed_at`.
7. **Proof.** Items 148 (the mark and its date), 149 (not on Buy, not without documents, no count), 150 (the banned words), 151 (the filter only narrows). Browser tests `tests/e2e/documents-on-board.spec.js`; demo twin in `tests/demo/demo.spec.js`.
8. **On a phone (owner, 26 Dec 2026: "BATCH GO phone fix").** The mark had been squeezed in beside the commodity on a phone, which broke words in two ("Commo / dity", "Manganes / e Ore"). The label and the commodity each stay whole on one line, and "Documents stated by seller" is on its own line under them, as point 1 says. The computer view does not change. Proof: Item 148's test and its demo twin at 390 pixels wide.
