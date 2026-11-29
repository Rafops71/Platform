# Both demos: no login on the first page, and no login, sign-up, password or Terms page at all

Decided by the owner on 29 Nov 2026 ("BATCH GO", relayed by the Overseer session). His asks, in his words:

- "no login and password on the first page"
- "a pure demo of the app"
- "the terms and conditions not on the demo"
- "everything works"

## What changes (member demo and Operator demo)
1. **The start page** shows only the logo, the language switch (member demo only) and the demo's own enter button(s):
   the member demo keeps its trailer and its two buttons ("Enter as Member A", "Enter as Member B"); the Operator demo keeps
   its one button ("Enter as Operator"). Taken out of the demo copy of `index.html`: the email box, the password box, the
   Sign In button, the "Forgotten your password?" link and its panel, the notice area, the walkthrough film under the sign-in
   box, the line "Access is by invitation only.", and the tagline "Private, invitation-only. Sign in to continue."
   (a demo with no sign-in cannot tell anyone to sign in). The two films and the tagline are the points where I read
   "ONLY the enter button(s) and the trailer" strictly: each is one line to put back if the owner wants it.
2. **No `terms.html`, `register.html` or `reset.html`** (nor any other login, sign-up or password page) in either build.
   The Operator demo used to carry `terms.html`; it no longer does. `scripts/build-demo.js` REFUSES to build if one of the
   three is copied, if the start page still holds a password box, an email box, the login form, a forgotten-password
   link or panel, the walkthrough film or the Sign In button, and (already) if any page links to a file that is not in the
   build. The links the app pages had to the Terms page (the footer link, and the link in the Terms gate that a demo member
   never sees) are taken out of the demo copy, so no link leads to a missing page. (Links the Operator console BUILDS at
   run time for invitations, `register.html?token=...`, are copied text, not links on a page; they point at the real site's
   register page, as they always did.)
3. **The Invitations tab of the Operator demo** no longer shows the error line "Could not find the function
   public.operator_list_candidate_recommendations": the demo mock answers that call with an empty list (nothing invented).
4. **Tests** (`tests/demo`, `tests/operator-demo`): each start page has no password box, no email box, no input of any kind,
   no forgotten-password link or words, no Sign In button; the member start page's only buttons are the language switch
   and the two enter buttons, and only the trailer film is there; the Operator start page's only button is its enter button
   and it has no film; `terms.html`, `register.html` and `reset.html` are absent (no file, a 404 when asked) and no page links
   to them; every member tab (both members) and every Operator tab shows no error line (the Operator test now reads each
   tab's text for the same error phrases the member test already used).

## Not changed
No wording that members of the real site see: `index.html`, `app.html`, `js/` and the real site's pages are untouched
(the changes are made on the demo copy at build time, and in `js/demo/`).
