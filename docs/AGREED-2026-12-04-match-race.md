# AGREED 2026-12-04: the match-trigger race is left as it is (owner's choice B)

Recorded by Builder 3 on the Overseer's word. Documentation only; nothing in the app or the database changes.

1. **The case.** A member's listing insert or edit runs the trigger `on_listing_matchable`, which calls `generate_matches_for_listing` (sql/rls_policies.sql). It loops over the opposite-side listings it read at the start and inserts a row into `matches` for each. There is no exception handler. If one of those listings is deleted and the delete commits before that row is inserted, the foreign key (`matches_listing_a_id_fkey` or `_b_`) fails and the member's own save is rolled back, so they see an error.
2. **Who can cause it.** A member removing their own listing (js/app.js `removeListing`) or an Operator deleting one (js/operator.js), within a few milliseconds of another member's matching post. It has also shown in the test suite (Item 126).
3. **The owner's choice: B, leave it.** It is rare, the member can simply post again, and nothing is lost but that one save.
4. **If it is ever fixed:** a new additive migration putting the `matches` insert in its own sub-block with its own exception handler, as sql/079 does (it catches `when others`). For this case `when foreign_key_violation then continue` would be the narrower choice. It needs a revert file and a two-connection test.
5. **Where it is noted:** HANDOFF.md, "Volume and concurrency".
