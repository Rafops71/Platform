# 31 Dec 2026: a clean form for every listing opened to edit

Found by Claude and explained to the owner with an example; his answer: **"Build the fix"**. No new words, no new buttons, no SQL.

- A member opened listing A to edit, left without saving, and opened listing B. A readiness tick of A ("Own production: goods available.") then stood in B,
  and saving B would have stored it. Only the Operator sees those ticks.
- Now the form is emptied before a listing is filled in. (Item 214)

## The document ticks

Also found by Claude and explained; his answer: **"Build the fix"**. When the read of a listing's document ticks failed, the form opened with every box empty and
said nothing, and saving would have stored that. Now the form stays shut and says "Could not load listing.", the sentence the app already had. (Item 215)

## Saving the document ticks

Also found by Claude and explained; his answer: **"Agree, build the fix"**, with the sentence **"Your document selection was not saved. Please press Save Listing
again."** The listing and its ticks are saved one after the other. When the second save failed, the app said "Listing saved." and the ticks were lost. Now the form
stays open as it was filled in and says that sentence; pressing Save Listing again changes the same listing. (Item 216)

## Plain faults are repaired without a question per fault

His words the same day: **"If you need to change things, then you ask me. But improvements in the little stuff that I have no say."** Repaired under that rule:
- A price typed the Spanish way, "9.500", was shown as "9.5". A number with one point and three digits after it can mean either, so it is shown as typed. (Item 217)
- In the Operator console, text typed in a deal file was gone after a look at another page. (Item 218)
- Saving a deal file sent every field on the screen, also the untouched ones, and so could put an old note back over a newer one. (Item 219)
