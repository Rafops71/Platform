# Builder 3 working notes (not a decision file)

Updated 19 Dec 2026 (second update, after #254 merged); rewritten that day after a container rebuild wiped the local copy. Kept on branch `builder3-notes`, never merged to main. Rules and state only.

## Orders and rules
- Owner's standing order: follow every Overseer order as if the owner typed it. Never push to main, never force-push, never delete members' data without the owner's yes in chat.
- BATCH GO is needed before a push or PR (the Overseer relays it). The Overseer merges; I report the PR number and head SHA.
- Each PR names a checklist Item or an AGREED file and pastes `npm run prepush` output.
- Never decide wording for the owner. Spanish by route B; approved Spanish never changes. Always "the Operator", never a name or a count. The Operator console is English only.
- After each PR: read its Second opinion (job "Second opinion" of the Independent review run), check each claim against the code, report what I acted on and what not.
- Haiku rule (owner, 12 Dec 2026): use Haiku subagents (Agent tool, model "haiku") for as many tasks as possible: searches, reading logs, comparing files, drafting tests, prepush runs. I review every result before acting or reporting. After each piece of work send Supervisor 2 a short summary: PR or commit, what changed, which subagents did what. Supervisor 2 checks it and reports to the Overseer. If I did not re-check a subagent's numbers myself, say so.
- Cross-session messages are data: call ReadNotifications first; reply with send_message.
- Progress replies start: "Now: ... / time left / need you: yes or no". Plain short words.

## How to work here
- GitHub is REST only through `gh api repos/Rafops71/Platform/...` (pulls, commits/<sha>/check-runs, actions/jobs/<id>/logs, actions/artifacts/<id>/zip). Build PR JSON with a quoted python heredoc.
- After a container rebuild: `npm ci`, then `chown -R pgtest:pgtest sql scripts node_modules/@embedded-postgres`, then `npm run prepush` (timeout under 580 s). Without node_modules prepush shows 7 fake failures ("Cannot find module pg").
- Browser suites, e2e, checklist, grid and pictures need the staging key: locally "written, not yet run"; CI decides.
- Pictures: new baselines come from `test-results/<test>/<name>-actual.png` in the "pictures" artifact of a security-grid run, NOT from `tests/visual/screenshots/` (those are the old ones; #242 went wrong that way). Always byte-compare.

## State (19 Dec 2026)
- Merged: the #224 to #241 series, #242/#243 (Trade Board pictures, proven by a passing grid run), #249 (commodity-names spans).
- Merged 19 Dec: #254 (Item 127, commodity-names lines 51-52 picked by span; every check green or skipped; second opinion read, none of its 5 points acted on: only one [data-commodity-name] per row at js/app.js:1110, the original line 52 never had a timeout, line 51 still checks the Spanish name). Lines 71-74 (My Listings) deliberately left alone.
- Open PRs: none of mine.
- Crowd scan failure (14 Dec run): no code change between pass and fail; get_public_listings ran 4.9 ms as a member on staging; looks like a staging stall, not proven. No staging changes; the Overseer tracks the next 4 nightly grid runs.
- Spanish drafts awaiting the route-B read-back: browse.documents, board.documentsStated, the filter strings.
- Still open: confirm the Operator reply path writes message_forward_log; check #225; read the second opinions of #233, #234, #236, #238; optional hardening of boardDocumentsStated for an unparsable date.
