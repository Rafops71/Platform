# The safety net (owner's yes, 28 Dec 2026: "Start safety net")

Weak spots the code review of 28 Dec found in the alarms and the backups. Members see no difference.

1. **Emails wait when the key is refused.** When the mail provider refuses our key or our sender, no email is given up: they wait and leave once it is
   put right (`sql/113`, `scripts/send-listing-emails.js`). An email that is itself refused, for instance a wrong address, is still given up.
2. **Alarms turn red.** The reminders job and the heartbeat fail when the answer is an error. `scripts/check-safety-net.js` fails the build when a
   workflow hides one again.
3. **What is silent is noticed.** The morning report names a scheduled job that did not start or was switched off. The daily database check names
   emails given up on, a refused key, a table without protection, and a database timer that is missing, failed or silent.
4. **A lost platform can come back.** `scripts/restore-to-new-project.sh` puts a nightly backup into a new project; `docs/BACKUP_RECOVERY.md` 4b has
   every step; `scripts/test-restore-new-project.js` rehearses it with made-up data on every change. Not yet done with a real backup in a real new project.
5. **The AI count leaves out our own tests** (`sql/113`).

Still to do in a later pull request: the publish gate's own check (23), the page protections (24), a test of the delete and restore functions (25).
