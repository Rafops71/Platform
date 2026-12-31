# 31 Dec 2026: a clean form for every listing opened to edit

Found by Claude and explained to the owner with an example; his answer: **"Build the fix"**. No new words, no new buttons, no SQL.

- A member opened listing A to edit, left without saving, and opened listing B. A readiness tick of A ("Own production: goods available.") then stood in B,
  and saving B would have stored it. Only the Operator sees those ticks.
- Now the form is emptied before a listing is filled in. (Item 214)

## The document ticks

Also found by Claude and explained; his answer: **"Build the fix"**. When the read of a listing's document ticks failed, the form opened with every box empty and
said nothing, and saving would have stored that. Now the form stays shut and says "Could not load listing.", the sentence the app already had. (Item 215)
