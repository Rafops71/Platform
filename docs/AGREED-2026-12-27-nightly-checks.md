# The nightly checks run whole again (stress test, part 2)

Serves the owner's order of 26 Dec 2026: "stress test the whole system from A to Z and verify everything".

Found on 27 Dec 2026: the nightly run was red on eight nights in a row (20 to 27 Dec). Cause: the email check's own list did not
know three newer emails (held_notice, member_removed, member_restored). It is a fault in the test, not in the platform. Because the job
stopped at the first failure, four later checks did not run on those nights: every page in Chromium and Firefox, the browser leak
check, and forty members at once.

Changed:
1. `scripts/email-scan.js` knows the three emails (their wording is checked in both languages; they are not made to happen there).
2. `security-grid.yml`: a failed check no longer stops the ones after it. The job is still red if any check fails.
3. The approved pictures of the member pages are refreshed for changes the owner had already approved ("Post a Listing",
   "My alerts", "Add alert", the star at the grade). Nothing in the app changes.
