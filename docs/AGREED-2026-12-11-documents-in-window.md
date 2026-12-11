# AGREED 2026-12-11 - the document names in the Trade Board window (owner's decision, relayed by the Overseer)

Serves checklist Items 146 and 147 (`docs/CHECKLIST.md`), and carries out item 39 of `docs/AGREED-2026-11-30-listing-documents-lines.md`. Local commit only until BATCH GO.

## What the owner decided
- The Trade Board listing window (member app and demo) shows, for a Sell offer, the names of the documents the seller ticked, as one line, in the reader's language.
- The names are the same list, from the same source and in the same order, as the new-listing email (`document_checklist`, ticked rows, sorted by name).
- The existing yes/no statement line stays.
- A Buy request shows no documents line. A Sell offer with nothing ticked shows no line.
- The new-listing email stays exactly as it is (the owner cancelled the trim on 11 Dec).
- Label (owner picked A, 11 Dec 2026): "Documents: {names}", for example "Documents: Certificate of Origin, Photographs". He accepts that members see the document-type NAMES on Sell offers only. Spanish by route B (the Spanish line in `js/i18n.js` is a draft until the read-back comes back).

## How
- A member cannot read another member's checklist rows (`document_checklist_select`: the owner or an Operator), and that does not change.
  The names come through the same server feed that fills Browse, `get_public_listings()`, as one new last column `documents text[]` (`sql/092`).
  Sell offers only; null for a Buy request; the same gates (approved, current Terms, a held listing left out). Names only, never a file.
- `js/app.js` `documentsLine()` builds the line from `docTypeLabel` (the reader's language). The demo's mock feed gives the same column.
- Revert: `sql/revert/092_documents_in_window_revert.sql` puts back the 090 feed (26 columns). Proven by `sql/tests/64`.

## Proof
- Item 146 (MUST NOT) and 147: `sql/tests/64_documents_in_window.sql` (the feed), `tests/e2e/documents-in-window.spec.js` (the window; written, not yet run, needs CI) and the demo twin in `tests/demo/demo.spec.js`.
