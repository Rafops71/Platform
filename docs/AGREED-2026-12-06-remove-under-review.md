# Agreed 6 Dec 2026: remove the listing status "Under Review"

Owner's words (6 Dec): "It's actually redundant because I know you are in negotiations or it's open for negotiations,
it is not someone is looking at it type of thing." Chosen: **A - remove it everywhere**.

1. Members no longer see or pick "Under Review": status picker, Trade Board filter, badges.
2. My Listings tabs become: All · Available · Negotiation · Closed (archived under Closed).
3. The database stops accepting `under_review` (listings and saved searches check constraints, the participant
   status trigger, and every function or policy that lists it). New migration from sql/NEXT, with revert.
4. Live check, 6 Dec 2026 ~12:30 UTC: 0 listings and 0 saved searches use `under_review` (2 listings, both available).
5. Checklist items naming it (114, 118, 132) are reworded to the four statuses; tests follow.
6. The My Listings pictures change: the owner sees the new picture before it is approved.
7. Batched: nothing is pushed until the owner writes BATCH GO.
