# 31 Dec 2026: an amount or a date is not a phone number

Found by Claude and explained to the owner with two examples; his answer: **"Build the fix"**. No new words, no new buttons.

- A listing with "10000-15000 MT per month" or "Shipment 15.01.2027 - 28.02.2027" was refused as if it held a phone number, and a message with such text
  could not be forwarded.
- Now a written date passes, and an amount or a range of amounts passes when a unit or a currency stands next to it, or when every amount is a round thousand.
- A number that starts with + or 0 is never an amount. A phone number next to an amount or a date is still refused.
- **Known limit.** A member who disguises a phone number as a range of tonnes on purpose can still get it past this rule (for example five digits, a hyphen
  and five higher digits, then "MT"). Writing a number in words always did.
- sql/125, Item 213. The examples are in `tests/contact-numbers.json`.
