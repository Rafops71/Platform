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
