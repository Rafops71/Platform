# Stand-in Operators (owner, 19 Dec 2026, relayed by the Overseer)

Decision: the platform gets two levels of stand-in for the Operator, so work continues when the
admin (the owner's own account) is away. Status: agreed; plan and build in progress, nothing
applied live.

1. **Roles.** Admin (the owner's own account). Senior stand-in (appointed by the admin). Junior
   stand-in (appointed by the senior).
2. **Admin.** Everything. No one can demote the admin or remove the admin's access to anything.
3. **Senior.** Full Operator work: approve members, promote and demote regular members, view and
   edit deals and commissions, suspend and delete members. Can make or remove one junior
   stand-in. Cannot touch the admin.
4. **Junior.** The same day-to-day Operator work, except: cannot make or remove any stand-in or
   Operator, cannot delete members (suspend only), and cannot touch the admin or the senior.
5. **No stand-in can change code, rules or the Terms.**
6. **Hard cap: 3 Operators in total, including the admin, enforced in the database.** Raising it
   needs a code change the owner approves on GitHub.
7. **Activity Log.** Stand-ins can read it. No one (the admin included) can edit or delete
   entries.
8. **Demote.** One button on the admin's own account turns any stand-in back into a regular
   member. Demoting the senior leaves the junior unchanged (still junior).

Not decided here: any wording members or stand-ins will see (the owner's choice; options with a
recommendation will be offered when the screens are built).

## The owner's answers to four open points (19 Dec 2026, relayed by the Overseer)

9. **Deleting a member.** Built in this job as an edge function (`delete_member`). Admin and
   senior only. Never the admin's account. Running it on live members still needs the owner's
   own yes, every time.
10. **Activity Log purge.** The activity-log part is removed from `purge_orphaned_activity`; the
    notification and mail clean-up stays. CI teardown is checked first.
11. **Recovery links** (`operator-recovery-link`). Refused for the admin's account. Only the
    admin may make one for the senior. A junior may make one for members only.
12. **Commissions.** Deals access covers commissions. If a separate commission table is found,
    it is reported.

## The owner's further decisions (19 Dec 2026, relayed by the Overseer) - these replace items 1, 3 and 6 where they differ

13. **Seniors.** Anyone the admin appoints is a senior stand-in; up to 2 seniors. The admin does not appoint juniors directly.
14. **Junior.** Anyone a senior appoints is the junior. A senior can never create a senior or an admin.
15. **Cap.** Still 3 Operators in all, the admin included: admin + 2 seniors, or admin + 1 senior + 1 junior.
16. **Seniors and each other.** Seniors cannot demote, suspend or delete each other. Only the admin can act on a senior.
17. **A senior's delete of a member** looks instant and final to the senior, with the same screen and result as the admin's. Behind the
    scenes the member is kept for 30 days and only the admin can restore them. Built as: status 'removed' (profile hidden from everybody
    but the admin, so nothing a senior or junior can see changes), the login blocked, a daily job (`purge_removed_members`) that makes it
    final after 30 days, and a restore function for the admin. The admin's own deletes stay instant. Nothing in a senior's view reveals
    the hold; a restore is written to the log in a way only the admin can read.
18. **Wording.** The Privacy Notice wording about the 30-day hold is the owner's choice later. No member-facing text is written here.

## The owner's decisions later on 19 Dec 2026 (relayed by the Overseer) - built, with the checklist Items that prove them

19. **Held members leave no trace for a stand-in** (Item 166): a member on hold does not appear for a stand-in in the scorecard, the listing checks, the candidate recommendations or the invitations; no email or notice is written to them (except as 21 to 23 say).
20. **A held member's messages** (Item 167): hidden from every member and every stand-in, and back on restore. A member who was forwarded one sees only: "Messages from this member are unavailable while their account is under review." (Spanish added the usual way). The admin still sees them.
21. **A senior's delete needs a reason** (Item 168), typed by the stand-in, required (at most 500 characters). It is kept with the hold and the admin can read it. The held member gets exactly one email: "Your MyPlatform account is under review because: [reason]. If you wish to contest this, reply to this email within 30 days." The reason is cleaned (control characters, template braces). Subject (owner's choice): "Your MyPlatform account: review notice" / "Su cuenta de MyPlatform: aviso de revisión". Every other email to a held member is still blocked.
22. **Restore email** (Item 169): one email, "Good news: your MyPlatform account review is closed and your access is restored. You can log in again now." The old "registration approved" email and notice are not sent again. Sent only to a member who was approved before the hold (Overseer's decision; owner may change later). Subject: "Your MyPlatform account: access restored" / "Su cuenta de MyPlatform: acceso restablecido".
23. **The admin's own delete** (Item 170): the admin must type a reason (required). One email goes to the member before the account is removed: "Your access to MyPlatform has ended because: [reason]. Your account has been removed." No reply invitation. Subject: "Your MyPlatform account: access ended" / "Su cuenta de MyPlatform: acceso finalizado".
24. **Reply-To** for all three member emails is operator@myplatform.trade (never a stand-in's address). The owner creates the mailbox; until he confirms a test mail arrived it is recorded as "mailbox not yet confirmed".
25. **Console** (English only): a held member shows the badge "Held for restore" and, to the admin only, the hint "Removed by a stand-in. Kept 30 days; only you can restore.", the reason given, and the button "Restore member". Delete (admin and senior, not on a held member) opens a required box "Reason (sent to the member)" (label "for now; owner may change later"). Console messages approved by the owner as they are (option A): "Deleting…" / "Member deleted." / "The member could not be deleted."; "Restoring…" / "Member restored." / "The member could not be restored."; "A reason is required." The server's own message is shown first when there is one.
26. **Still not built:** a Privacy Notice wording for the hold (18); the Terms and business-update script still carry the old address (told to leave alone).
27. **Proof status:** the database half is proven by sql/tests 65 to 70 (full `test:sql` "All assertions passed"). The browser tests (tests/e2e/stand-in-console.spec.js), the edge functions, a real Resend send and the live migrations 093 to 097 have not been run.
