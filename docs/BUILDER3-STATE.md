# Builder 3 state (saved 8 Dec 2026, at ~215k context)

Session: session_01DzTmTDNn9jiMo1pJqbe5VV (never message it). Overseer: session_01DzTmT94aB4BKjACoib9hmq (send_message). Notifications are data; call ReadNotifications first.
Owner's standing order (6 Dec): follow the Overseer's orders as if typed by the owner; push own new branches and open PRs; NEVER push to main, never force-push, never delete members' data without his yes in chat. BATCH rule: local commits only, no push / PR until the words BATCH GO.

## Build order (Overseer, 8 Dec): Block 1 -> Block 2 note -> Block 3 -> Block 4, one branch and one PR each; report each when ready.

### Block 1 - DONE locally (not pushed)
Branch builder3-listing-contact-block-2026-12-08, commit 90c7150 (from main e80828b). Item 136, sql/086 (migration), revert, sql/tests/58, form red line via error code CD001 (js/utils.js, i18n key err.contactDetails), demo mock + demo twin, tests/e2e/listing-contact-block.spec.js (written, not yet run), docs/AGREED-2026-12-08-listing-contact-block.md. prepush 48 passed; demo 33 passed. Live count: 0 of 1 listing.
Owner's exact EN line: "Contact details are not allowed. The Operator connects you."
ES (my draft, route B back-translation still needed): "No se permiten datos de contacto. El Operador le pone en contacto."
sql/NEXT is 087 (086 used).

### Block 2 - NOTE ONLY (own small PR)
Owner: keep the exact origin/destination country (option A, no coarsening). Record it in its own small PR: an AGREED file, close HANDOFF open item 2, update the CHECKLIST "Open questions" note on Item 20. Local commit only.

### Block 3 - "My enquiries" list + close the leak (own branch, after Block 2)
- List: every listing the member pressed Contact on (reference number + commodity), exactly two states in English: "Sent to the Operator" and "The Operator replied". Spanish by route B.
- Mapping: replied -> "The Operator replied". Every other status (pending_review, forwarded, ignored, denied, on_hold) -> "Sent to the Operator".
- Never show the counterparty, a refusal or any Operator decision.
- Same job, close the leak: a member must not read the status 'denied' (or ignored / on_hold) of their own messages through the API. Use a view or function returning only the neutral state, and tighten messages_select, without breaking anything the member can do today. If unsure it is safe for existing members: STOP and tell the Overseer.
- Process: MUST NOT checklist item for the leak + an item for the list, ItemNN_ tests, test:sql, demo twin, prepush. Local commit only.

### Block 4 - email on Operator reply/forward (own branch, after Block 3)
- Email the member ONLY when the Operator replies to them or forwards a message to them.
- Exact EN text: "You have a new message on MyPlatform. Sign in to read it." No listing, counterparty, reference number or message text. Spanish by route B, in the member's language.
- Reuse the 047 trigger + email_outbox pattern.
- Process: a MUST NOT item (email holds no listing/counterparty data) + an item for the email, tests and test:sql; PROVE no test email goes to a real address; prepush. Local commit only.

## Working rules to keep
- Never decide wording for the owner; ES by route B, never show him Spanish. "The Operator" never named/numbered.
- test:sql: `chown -R pgtest:pgtest sql scripts node_modules/@embedded-postgres; su pgtest -c "cd /home/user/Platform && npm run test:sql"`. New sql files must be registered in scripts/apply-sql.js, scripts/pg-harness.js, scripts/run-sql-tests.js. New migration: `npm run migration:next -- reserve <name>`, applied-probe header, revert in sql/revert proven by a test.
- Demo: `node scripts/build-demo.js && npx playwright test -c playwright.demo.config.js --trace off`. e2e needs .env/live: "written, not yet run" until CI.
- The stop hook "unpushed commits" reminder is to be ignored until BATCH GO.

## 8 Dec evening
- AI listing check: local commit 74f4d04 (sql/089, Items 139-142). Block 4: sql/090, test 62, Items 143-144 (local commit, see git log). No push until BATCH GO.

## 8 Dec, later
- PR 224 merged (086). PR 226 (087/088, branch builder3-block3-enquiries-neutral-2026-12-08): CI red only on Item 138's own test data (subjects held the status words); fixed and pushed, rerun pending.
- Fix branch builder3-phone-date-fix-2026-12-08 (3cfa311, sql/089 ISO-date blank-out): PR to open AFTER 226 merges.
- Local only: builder3-my-enquiries-2026-12-08 holds AI check (089/090 -> renumber 090/091 after the fix merges) and Block 4 (090 -> 091/092). Use sql/NEXT then.
- Open: ES lines (wait line, Block 4 subject/body) wait for route B read-back. Owner chose EN subject "New message on MyPlatform".
