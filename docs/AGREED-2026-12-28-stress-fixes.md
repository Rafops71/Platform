# Agreed 28 Dec 2026: the fixes after the stress test

The owner ordered a stress test "from A to Z" on 26 Dec, went through the fixes one at a time on 28 Dec, and wrote BATCH GO.

1. **Messages of a deleted member are kept** ("Agree. Add the fix."). Before a member is deleted, every message that was forwarded to or from
   them, the Operator's own included, is copied with names, companies, dates and listing. Messages never forwarded go, as before. If the copy
   fails, the delete stops. Only the admin account reads the copies; nobody changes them. `sql/103`, Item 180. Terms 3.9, section 10, says so:
   "and the audit trail of introductions made, including the messages forwarded through the Operator". `sql/106`.
2. **No introduction without a signed commission agreement** ("Agree fix 2"). The deal file has "Commission agreement signed on"; without that
   date the database refuses Introduced and a deal closed as done. A deal that falls through needs none. Deals introduced before keep working.
   `sql/104`, Item 181.
3. **No listing without a grade, by any way in** ("I'm agreeing with the fix"). The database refuses it too, except Aluminum A7 and A8.
   `sql/105`, Item 182. A buyer's range: "Leave it as it be. Buyers can put their preference in the comments box." Nothing changes there.
4. **Films.** "No more walkthroughs because the intro has a walkthrough as well in there." The new film replaces the trailer on the front page and
   the walkthrough on the registration page; the sign-in page has no film ("Yes"). The older films stay in `films/`, in the repository only.
   Line above the film: "A short film about MyPlatform. Nothing is downloaded until you press play." Item 80 is reworded to match.
5. **Two slips on the Spanish pages** corrected: the message window's heading and the title of the member's home page.
6. **Database tidy**, invisible: two functions get a fixed search_path, one foreign key an index. `sql/107`.

Found while testing this batch, and repaired with it (the owner's standing rule: find the cause before running a failed test again):

- The browser tests of a pull request run on two machines at a time instead of four (`ci.yml`, max-parallel). The staging database could not
  serve four. Every test still runs.
- The printed checklist table was cut off near its end in the CI log; it is printed whole now (`scripts/checklist-report.js`).

Not included: the leaked-password check (not known whether the current plan offers it).

Also said on 28 Dec, and in `CLAUDE.md`: many members means paid services, so free-plan limits are not a problem to report; no pictures are
needed for the Operator side, only words.
