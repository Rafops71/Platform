# Four commodities split in two, and the grade is required (owner, 26 Dec 2026)

Decision, his words: "batch go and split it because this is insane that we have never ever done this"; "you can do a batch go for all of it."

| Before | After (English) | After (Spanish) |
|---|---|---|
| Aluminum Ingots — A7/A8 | Aluminum Ingots — A7 · Aluminum Ingots — A8 | Lingotes de aluminio — A7 · Lingotes de aluminio — A8 |
| Gold | Gold — Bullion · Gold — Doré | Oro — Refinado (bullion) · Oro — Doré |
| Petroleum Coke | Petroleum Coke — Fuel Grade · Petroleum Coke — Calcined | Coque de petróleo — Grado combustible · Coque de petróleo — Calcinado |
| Ferrochrome | Ferrochrome — High Carbon · Ferrochrome — Low Carbon | Ferrocromo — Alto carbono · Ferrocromo — Bajo carbono |

- "Specification / Grade" is required on every offer and request (Item 173). See the second decision below for the exceptions.
- The commodities are matched by name, so two products under one name were matched with each other. Now they are not (Item 172).
- Listings and saved searches that already carry an old name keep it. There were none on the live database.
- The requirement is in the form. The database itself still accepts a listing without a grade.
- Files: sql/098, its revert, sql/tests/71, app.html, js/app.js, js/i18n.js.
- The English names and the aluminium Spanish names are the owner's. The other Spanish wording is a draft for his review (docs/LANGUAGE-TO-REVIEW.md).
- His condition: "a photograph of before and after", no butterfly effect: the system must work after the change exactly as it did before.
- Known knock-on effect: every new listing already waits for the automatic listing check (docs/AGREED-2026-12-08-ai-listing-check.md). One with no free text
  used to be cleared without asking the model; now that a grade is always there, the model reads every new listing. If the model does not answer, the
  listing waits for the Operator, exactly as a listing with text always has.
- An older listing without a grade is asked for one the next time its member edits it. Nothing else asks for it.
- The same for the automatic translation: a grade written in words is translated once, as any free text is; a bare number ("99.99%") is not sent.

## Second decision, the same day: where the name says the grade, and purity lists for gold

His words: "you dont have to write 99.7% minimum, that is industry standard and implied"; "Make it optional"; "for the alu ok, for the gold a dropdown
list of purities"; "for the dore a dropdown with exact numbers not grouped, so the dropdown starts at 95 and goes down to 70, for the bullion is ok".

- Aluminum Ingots — A7 and — A8: the box may stay empty and has no star.
- Gold — Doré: one of 95%, 94%, ... 70%. Nothing else can be written.
- Gold — Bullion: 99.5%, 99.9%, 99.99%, or "Other (specify)", which opens the text box.
- Every other commodity: the text box, required, as before.
- What is saved is the same field as before (`specification`); the database did not change. Files: app.html, js/app.js, js/i18n.js.
