# 30 Dec 2026: the Operator sees who writes to whom

The owner: "As the operator, I'm supposed to see who we are talking to, who is sending to whom the message. We need to know the company name or the
broker name or the person representing the company as well."

- Every message in the Operator's Mailbox shows two lines: From and To, each with the company, the person, Seller or Buyer, and the position stated on the listing when the
  listing is theirs (Producer, Trader, Broker, Mandated intermediary). The Forward window shows the same two lines. Item 204.
- Matches had the same gap (found by Claude): the member behind each of the two listings is now named.
- Operator console only. Members still never see each other's name. An Operator is written as "the Operator", never by name.
- Each message stands in its own white box, apart from the names and the buttons (his ask, same day).
- A member who only writes about a listing stated no position in the deal: the Operator then sees their job title from their profile. They are never
  asked for a role in the message window (his no, same day): everything is drawn from the listing and the profile.
- **No Ignore button** ("why would I ignore a message from one member to another member? That doesn't make sense"; "Build without both"): a message
  between members has Forward and Reply; one that breaks a rule goes back with "Ask member to rewrite". A member's answer to the Operator's own message
  has Reply only, the label "Answer to you", and no "Mark as read" button. Item 201 is rewritten. This replaces "Ignore asks for a reason" of 29 Dec;
  the database keeps the old state and log name, unused.
- **No hidden code** ("make sure member dont get any glimpse of each others id"): the writer's random code no longer travels with a forwarded message;
  the database refuses it to members. Built in two steps so that no Mailbox breaks: sql/119 and the page first, then the lock itself (sql/120, Item 205). This ends the point he parked on 19 Oct 2026 (HANDOFF, -2).
