# An open page is locked at once (owner, 30 Dec 2026: "Lock it at once")

Found by the delete and restore test (docs/AGREED-2026-12-29-delete-restore-test.md). When a member is suspended, or put on hold by a senior
stand-in, while a page is still open, that page is locked from that moment: it reads, changes and removes nothing any more, not even the member's
own listing. What was already on the screen stays there until the page is used again. After a reinstatement or a restore everything is as it was.

Built as sql/117, proven by sql/tests/90 and Item 202, and tried nightly for a member on hold (scripts/delete-restore-scan.js).
