# Supervisor 2 state (Sonnet), updated 2026-12-06 03:45 UTC

Role: supervise Builder 3 (session_01DzTmTDNn9jiMo1pJqbe5VV), report to the overseer session_01DzTmT94aB4BKjACoib9hmq (old overseer session_01YYf4pfb68MBYS2VH1YfWwE retired 12 Dec).
After a summary: re-read docs/RULES-OF-THE-ROAD.md and this file first.

## Standing rules
- Merge only when every check is green on the exact head SHA: `gh api -X PUT repos/rafops71/platform/pulls/N/merge -f merge_method=squash -f sha=<head>`.
- Read each PR's second opinion (it may say "Skipped": Groq daily budget) and check every point against the code. Say which points were acted on.
- No blind re-runs: collect failing tests and errors, write a root-cause note, then at most ONE `rerun-failed-jobs`. Never cancel runs.
- Additive live database changes (indexes, columns) are allowed with a proven revert; delete nothing on live.
- Builder 3 pushes only its own branches, never main. Report plainly. Tell Opus at once on a permission prompt or usage limit.

## Merged since 4 Dec (all on main)
#201 Item 78 counter, #199 Groq 10 parts, #197 queue: max, #202 demos, #203 mailbox forward poll, #205 welcome page out of the member demo, #206 "Your desk" + Trade Board All/Sell/Buy, #207 submitListing waits for My Listings, #208 match-race note (owner's choice B), #210 sql/083 seven foreign-key indexes (applied live and staging).
Live REVISION was last proven at 80080b4 (smoke line); runs for 1decd90 green; d9ca64a (#210) running.

## Saving rule (owner, 6 Dec)
Auto-compact is 300k. Save this file at 200k (auto-compact fires about 224k) and again every 25k after; tell Opus in one line each time.

## Overseer rule, 12 Dec (owner's standing order, relayed by session_01DzTmT94aB4BKjACoib9hmq "Handoff review continuation")
Builder 3 now works mostly through Haiku subagents and reviews their results. After each piece of work Builder 3 sends me a summary. I check it against the code, the CI runs and the owner's rules, then report to the overseer in one short message: OK, or the problems with evidence. I do not push, merge or change anything for it myself.

## Open / waiting
- DONE: live run for d9ca64a green (smoke line OK). Security grid dispatched once (run 47602819397): crowd-scan slowest-in-twenty 7546/7177/7893/7615/7221 ms, all over 5000. The seven indexes did not fix it. Reported to Opus; waiting for an order (read-only look at staging; no database tool in my session).
- Live CI run 47599939424 on d9ca64a. When it ends: dispatch `security-grid.yml` ONCE from main (`gh api -X POST repos/rafops71/platform/actions/workflows/security-grid.yml/dispatches -f ref=main`) and report the five slowest-in-twenty crowd-scan times against the 5000 ms limit. Earlier: 5 Dec run 6983/5794/7013/7342/6971 ms (all over); 4 Dec 6182/-/5961/6409/6224; last green about 4000.
- Report the demo-site publishes for any merge that touches demo files.
- Known red, not mine to fix: pictures check needs the owner's approval of the new screenshots after #206; "Live database hygiene" red from the 187 old audit rows (owner decision held); staging sign-in timeouts (flake, counted); Item 126 match FK error and a deadlock (rare, owner chose to leave).
- Next nightly backup restore step (03:17 UTC): read exit code and error-line count only.

## Held for the owner
LICENSE words, lock main, 187 old audit rows, reminders and Groq budget, verify-live.sh presence-only, CLAUDE.md count guard, nightly negative control.
