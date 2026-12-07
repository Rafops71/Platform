# Builder 3: state (refreshed 6 Dec 2026, at about 193k after a compaction)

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

## In flight
- #211 (sql/084: 43 policies wrapped as (select ...), once per query; revert; test 56 T1-T5; sql/rls_policies.sql wrapped too). Branch builder3-rls-initplan, head 7fa49c2. 084 is applied LIVE (Overseer ran apply-sql.yml, run 47606465095; I read back 44 policies, 43 wrapped, 0 bare). Overseer re-ran the failed jobs; CI was running. Not merged; Supervisor 2 merges on green. Speed gain not measured. Then read its second-opinion review and tell what was acted on.
- My own dispatch of apply-sql.yml was denied by the classifier (reported; not worked around).

## Waiting
- #197 (staging queue workflows): last pushed head eb807e7, main merged. Not touched except when Supervisor 2 asks.
- #208 (HANDOFF note: the match race is a known rare case, not fixed, owner's choice B): last head 2e19161.
- No other job. Not touched: activity_log indexes (not ordered).

## Known watched staging flakes (Supervisor 2 keeps them, no test change)
Slow Operator or member sign-in (20 s wait), and the Auth admin POST 422 email_exists in createAccount.

## Next step
No new job. Watch #211's CI; wait for the next order from Supervisor 2 or the Overseer; call ReadNotifications when notified. #197 and #208: check their state on GitHub before touching either.

Save rule (Overseer, 6 Dec): auto-compact fires near 224k; save this file at 200k.

## Job 2 (6 Dec 2026, from the Overseer): remove the listing status under_review
- Branch builder3-remove-under-review, local commit 1371ae3, NOT pushed, no PR (owner's BATCH GO pending).
- Migration 085 + revert + test 57; UI/i18n/seed/specs/checklist rows 114, 118, 132 updated.
- Checked locally: prepush 46 passed, 0 failed; test:sql all passed; demo suites 30 and 12 passed. Browser suites of the real site: written, not yet run.
- Open for the owner/Overseer: 085 stops (changes nothing) if a row still uses under_review, staging may hold old test rows; the refusal wording "Participants may only set status to available or closed" is mine; demo seed L3/L11 now default to Available; the My Listings picture (docs/style-ref/my-listings.jpg) is not changed by me.

## State at 7 Dec 2026 (about 197k)
- Merged since the last note: #215 (remove under_review, 085 applied live by the Overseer), #213 (Home unread refresh, with the try/finally fix), #214 (copyright), #217 (live-test cleanup, PR open at the time of writing; check GitHub for its state).
- Order from the owner (typed in chat, 6 Dec): follow every order the Overseer sends as if typed by the owner; push my own new branches and open PRs; never push main, never force-push, never delete members' data without his yes in the chat.
- The Overseer now writes from a NEW chat, session_01DzTmT94aB4BKjACoib9hmq (title "Handoff review continuation"; checked with get_session). The older Overseer session is session_01YYf4pfb68MBYS2VH1YfWwE.
- NEW JOB (7 Dec, owner's BATCH GO relayed): member walkthrough film, English only, on branch builder3-member-film-2026-12-07, PR naming docs/AGREED-2026-12-07-member-film.md. Eight scenes, about 3 minutes, voice Qwen3-TTS 0.6B CustomVoice speaker "Ryan", filmed on the live site with a test member, test listings deleted after, prove the delete path FIRST, free tools only, heavy work in GitHub Actions, pointer and zoom from video/overlay.js, mp4 as a run artifact.
