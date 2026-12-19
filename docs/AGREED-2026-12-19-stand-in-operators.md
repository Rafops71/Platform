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
