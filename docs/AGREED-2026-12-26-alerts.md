# Alerts, and "Post a Listing" (the owner's decisions, 26 Dec 2026)

1. The menu item, the button in My Listings, the page title and the Home tile "New Listing" read **Post a Listing**. No button moves.
2. **My alerts** is a part of the page under the bell, above the notifications. Sentence: "Select a commodity to receive a notice and an
   email for each matching listing." Fields: Notify me about, Commodity, Quality. Each alert has a red Remove and a tick "Email me too".
   Last row: "Messages from the Operator", Always on.
3. One button, **Add alert**, there and on the Trade Board (it replaces "Save this search"). The saved-searches tab goes away. A new alert
   has its email on. Green bar: 'Alert added. To stop email notifications, untick "Email me too".'
4. One email per matching listing, naming only its reference, with a Sign in button and a one-press "Stop emails for this alert" link.
   There is no once-a-day limit.
5. Exact matches only, for buyers and sellers: an alert for 90% is not sent 89% or 91%.
6. The email about every new listing to every member stops. The Operator keeps it. At most one notice per listing per member.

Emails over the provider's daily allowance wait for the next day; none is lost.

Built in sql/099 (test: sql/tests/72_alerts.sql), js/app.js "MY ALERTS", scripts/send-listing-emails.js. Checklist items 22-25, 105, 110,
113, 115, 120, 131, 174-177.

**Claude's choices, for the owner to overrule:** the words "Any quality", "Alert removed.", "This alert already exists.", the notice line
'New listing matches your alert "…"', and the line after the stop link, "Emails for this alert have been stopped. Notices will continue to
appear on MyPlatform."; Add alert on the Trade Board needs a commodity and leaves the status filter out (a new listing is always Available).

**Emails leave within minutes** (second pull request, sql/100): the database sends the queue itself every minute. Over the provider's free daily allowance the rest go after midnight UTC; none is lost. send-emails.yml stays as the backup.
