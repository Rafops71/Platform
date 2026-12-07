# Agreed 7 Dec 2026: the member walkthrough film

Owner's decisions, recorded word for word as relayed by the Overseer (owner's BATCH GO, 7 Dec 2026). Nothing here is reworded.

## Decisions

- Video with voice, **English only** now. Spanish later, by route B. The owner is never shown Spanish.
- About 3 minutes.
- Filmed on the **live site** app.myplatform.trade with a test member.
- Only our own made-up test listings may appear. Any screen showing real members' data is covered or cropped. Test listings are deleted after filming.
- **Prove the delete path first** (teardown before setup).
- Voice: **Gemini "Algieba"**, the same voice as the English trailer (owner, 7 Dec 2026, option A). He called the first choice, Qwen3-TTS "Ryan", "horrific" and it is dropped. All lines go in one Gemini request (free tier), slowed with atempo 0.93, listened to by faster-whisper (WER limit 0.15, at most 3 tries), then cut into one file per line. Secret `GEMINI_API_KEY`.
- **Free tools only.** All heavy work outsourced to GitHub Actions. Latest versions of every tool, checked on the day.
- Every button press and field used: drawn pointer + ring + zoom (reuse `video/overlay.js`).
- Output: an mp4 artifact on the run. The owner watches it.

## Scenes and words (exact, owner-approved)

1. **Sign in (10s):** "MyPlatform is private and by invitation only. Sign in with the email and password you chose when you registered."
2. **Home (20s):** "This is your desk. Under Your Activity you see your active listings, your unread messages, and when you last signed in."
3. **New Listing (40s):** "To post, open New Listing. Choose Sell Offer or Buy Request, then the commodity, quantity, specification and Incoterm. Add origin, destination and your price, fixed or based on a reference price. Note the documents you have, and press Save Listing."
4. **My Listings (25s):** "My Listings keeps everything you have posted, with its reference number and status. From each listing's menu you can Edit it, Renew it to show it is still available, Close it when it is no longer available — its messages are kept — or Remove it."
5. **Trade Board (35s):** "The Trade Board shows what other members are offering and looking for. It is anonymous: you never see who posted a listing. Filter by commodity or Incoterm, open a listing to see its details, and press Contact seller or Contact buyer to send your message to the Operator, who passes it on."
6. **Mailbox (35s):** "The Mailbox holds every message. Messages from other members, passed on by the Operator, are marked Forwarded to you; your own are marked You, to the Operator. Open one, and press Reply to answer. Your reply also goes through the Operator. Use the search box to find any message."
7. **Help (10s):** "Still have a question? Open Help. Sixteen common questions, each answered in one tap."
8. **End (5s):** "MyPlatform. Where opportunity meets discretion."

## Rules from the Overseer for this job

`npm run prepush` output in the PR; nothing pushed red; merge only all-green; nothing touches members' data.

## How it is carried out (builder's plan, not the owner's wording)

- Film key `member-walkthrough` in `video/script.json`, English only (`languages: ["en"]`), scenes as above.
- Voice engine `geminibatch` (`video/gemini_batch.py`, a branch in `video/make-narration.js`, an option in `.github/workflows/video.yml`). The earlier `qwen` engine stays in the code but is not used.
- Fixtures: a test member, one other test member's listing and a forwarded message for the Mailbox, all created through `createAccount` and removed by `cleanup()`.
- **Delete path proven first:** `video/prove-teardown.js` creates the same fixtures, runs the teardown, and fails unless zero rows with the run tag remain (accounts, listings, messages, forward log, activity, notifications). The film job runs it before recording, and recording starts only if it passed.
- Nothing from real members is shown: the film signs in as the test member, and the Trade Board is filtered so only the test listings appear (see the script's scenes).

## Next batch

- **Owner, 7 Dec 2026 (via the Overseer):** scene 2 words changed to the text above (the earlier text said "recent activity is listed below", but Home has no such list). The two typed on-screen messages stay as drafted by the builder, both approved: "We are interested in this offer. Please tell us more." and "Thank you. We are interested in your offer."

## Sync (owner, 7 Dec 2026, on the Gemini run: "the voice doesn't match the animation, be more precise")
- Each line starts when its scene's ring is proved on its target. The next scene starts only when that scene's action and its line have both finished (silence pads; nothing is shortened, the voice never runs ahead).
- The recorder writes the start second of every line (`video/out/<film>-<lang>.marks.json`); `video/assemble.js` places the voice there; `video/check-sync.js` listens to the finished film and writes a table (line, ring-on-target time, voice start, offset) into the run summary. It fails above 0.4 s, or if a ring was not proved on its target. Film flag `syncVoice` in `video/script.json`.

## Music (owner's choice, 7 Dec 2026)

Nastelbom "Corporate advertising" (Pixabay; the file is NOT in the repository), played twice with a 3 s crossfade, volume 0.07, fade in 1.5 s, fade out 2.5 s. Mixed locally by the Overseer, not by the film job.
