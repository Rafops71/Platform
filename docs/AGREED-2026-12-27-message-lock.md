# Agreed 27 Dec 2026: a sent message cannot be changed

The owner's decision, in his words: "absolutely lock that issue up", so that "we are not able to edit. We don't have the tools to edit."

- After a message is sent, its text, subject, sender, listing and time are fixed, for members and for the Operator, on the screens and
  through the database interface (sql/101, Item 178).
- The Operator can still forward, ignore, hold, deny and answer a message. Members notice nothing.
- What may be said: "The platform gives nobody, including the Operator, a way to edit a message." Not: "nobody has access to the
  database". Whoever manages the database account can always get in, and can remove the lock.
