# Agreed 27 Dec 2026: test emails never leave

On 27 Dec 17 emails caused by automatic tests on the live system were really sent. The owner's decision: fix it and switch the faster
emails back on.

- An email to a test account, or about a listing a test account posted, never leaves: not from the database timer, not from the backup
  sender (sql/102, Item 179).
- Every other email goes out exactly as before, within minutes.
