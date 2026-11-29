# Both demos: no login on the first page, and no login, sign-up, password or Terms page at all

Decided by the owner on 29 Nov 2026 ("BATCH GO", relayed by the Overseer session). His asks, in his words:

- "no login and password on the first page"
- "a pure demo of the app"
- "the terms and conditions not on the demo"
- "everything works"

## What this serves, and what it replaces
Serves `docs/AGREED-2026-11-23-demo-one-member.md` (the one example member and the one "Enter the demo" button, built on its
branch `demo-one-member-2026-11-23`, which had not been merged; this pull request carries it together with today's change).
**It replaces answer 2 of that file** ("keep the tagline, the sign-in form with 'Forgotten your password?' and the walkthrough
film"): today's decision overrides it, on both demos. Everything else in the 23 Nov file stands: one member (the seeded Member A),
the button text "Enter the demo" (English only), no trailer or film, the language switch on the member demo, the "DEMO" ribbon.

**Owner's answer on the tagline and the walkthrough film (29 Nov 2026, about 03:40 UTC, by button, relayed by the Overseer): "Remove both".**
So the demo's first page is the name "MyPlatform" plus the "Enter the demo" button only (the Operator demo: its one enter button).
Of the 23 Nov file this keeps answers 1 (button "Enter the demo", one member), 3 (the visitor chooses the member type on the posting
form: proven by the posting-form tests) and 4 (no film or trailer in the demo); it replaces answer 2 (the sign-in form, the tagline
and the walkthrough film stay) with today's removal of all three.

## What changes (member demo and Operator demo)
1. **Start page**: only the logo ("MyPlatform"), the language switch (member demo; the Operator demo stays English with no
   switch) and the ONE enter button ("Enter the demo"; the Operator demo: "Enter as Operator"). Taken out of the demo copy of
   `index.html` at build time: the email box, the password box, the Sign In button, the "Forgotten your password?" link and its
   panel, the notice area, the walkthrough film, the line "Access is by invitation only.", and the tagline "Private,
   invitation-only. Sign in to continue." (a demo with no sign-in cannot tell anyone to sign in). The trailer was already out
   of the panel by the 23 Nov decision and stays out: the Overseer's first wording of this order said "the enter button(s) and
   the trailer"; the supervisor's later wording and the 23 Nov decision say only the enter button, which is what is built.
2. **No `terms.html`, `register.html` or `reset.html`** (nor any other login, sign-up or password page) in either build. The
   Operator demo used to carry `terms.html`; it no longer does. **Opened by hand, those addresses (with or without `.html`, with
   or without a query) send the visitor to the demo start page with a 302, not a 404**: each build carries a Cloudflare Pages
   `_redirects` file (one rule per line: source, destination, status; Cloudflare's documentation: developers.cloudflare.com/pages/configuration/redirects)
   and `scripts/serve-demo.js`, which serves the builds for the tests, applies the same static rules. `scripts/build-demo.js`
   REFUSES to build if one of the three pages is copied, if the `_redirects` rule for any of them is missing, if the start page
   still holds a password box, an email box, the login form, a forgotten-password link or panel, the walkthrough film or the
   Sign In button, and (already) if any page links to a file that is not in the build. The links the app pages had to the Terms
   page (the footer link, and the link in the Terms gate that a demo member never sees) are taken out of the demo copy, so no
   link leads to a missing page. (Links the Operator console BUILDS at run time for invitations, `register.html?token=...`, are
   copied text, not links on a page; they point at the real site's register page, as they always did.)
3. **The Invitations tab of the Operator demo** no longer shows the error line "Could not find the function
   public.operator_list_candidate_recommendations": the demo mock answers that call with an empty list (nothing invented).
4. **Tests** (`tests/demo`, `tests/operator-demo`; each of these fails on the old demos): each start page has no password box, no
   email box, no input of any kind, no sign-in form, no forgotten-password link or words, no Sign In button; the member start
   page has no film and its only button besides the language switch is "Enter the demo"; the Operator start page's only button is
   its enter button; `terms.html`, `register.html` and `reset.html` are absent as files and each address redirects to the start
   page (302 to `/index.html`, checked with and without `.html` and with a query, and followed in a browser to the enter
   button); no page links to them; one seeded member only (no "Member B" button); every member tab and every Operator tab shows no
   error line.

## Not changed
No wording that members of the real site see: `index.html`, `app.html`, `js/` and the real site's pages are untouched
(the changes are made on the demo copy at build time, and in `js/demo/`).
