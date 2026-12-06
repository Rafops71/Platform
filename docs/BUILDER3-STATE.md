# Builder 3: state (refreshed 6 Dec 2026, at about 341k)

I am Builder 3 (code, migrations, tests). Parent: Supervisor 2. Relay: Overseer (Opus). I never merge; Supervisor 2 merges on green. After any summary: re-read docs/RULES-OF-THE-ROAD.md and this file.

## Standing rules (short)
- One job, one branch, one PR; each PR names a checklist Item or a docs/AGREED file, and carries the prepush output.
- Never weaken, skip or quarantine a test. No force-push. No push to a PR while its run is in progress unless Supervisor 2 says so.
- No member-visible wording of my own without saying so; never name or count "the Operator".
- Additive migrations only. Nothing from memory: check with a tool.
- A permission denial is reported, not worked around. Use `gh api` REST only.
- Owner batching: nothing owner-batched is pushed as a PR until BATCH GO.
- Local `main` here is stale and diverged; work from a branch cut from `origin/main`.

## Done and merged (this stretch)
#198, #199, #200, #201 (Item 78 counter), #202 (demo gaps), #205 (welcome page out of the demo), #206 (Your desk + All · Sell · Buy), #207 (submitListing waits for My Listings, Item 107), #210 (sql/083: seven foreign-key indexes, merged as d9ca64a; applied to live and read back, staging takes it from CI).

## Waiting
- #197 (staging queue workflows): last pushed head eb807e7, main merged. Not touched except when Supervisor 2 asks.
- #208 (HANDOFF note: the match race is a known rare case, not fixed, owner's choice B): last head 2e19161.
- Nothing assigned. Not touched: activity_log indexes and the policy rewrite (the owner ordered neither).

## Known watched staging flakes (Supervisor 2 keeps them, no test change)
Slow Operator or member sign-in (20 s wait), and the Auth admin POST 422 email_exists in createAccount.

## Next step
No job yet. Wait for the next order from Supervisor 2 or the Overseer; call ReadNotifications when notified. #197 and #208: check their state on GitHub before touching either.
