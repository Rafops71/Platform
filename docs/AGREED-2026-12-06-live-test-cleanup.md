# Agreed 6 Dec 2026: the browser tests remove their own activity line (Item 130)

Problem: after every publish the live hygiene check (scripts/verify-live.js, "activity rows about something gone") went red. The cause was one row: `listing_created` for a listing a browser test seeded by SQL and then removed through the page's Remove button (the "Nickel Ingots" listing of tests/e2e/my-listings.spec.js). The listing was gone before the teardown ran, and the row has no actor, so nothing could name it afterwards.
Owner chose **A: the test removes its own activity line.**

What changes: `forgetRemovedListing(id)` in tests/e2e/helpers/fixtures.js deletes the activity rows and notifications naming that one listing id (and refuses if the listing still exists). The spec reads the id before pressing Remove and calls it after the page has removed the listing. Nothing else is touched. Proven by a new Item130 test in tests/e2e/teardown-audit.spec.js.
