# Agreed 3 Dec 2026: the second opinion reads at most 10 parts

Recorded from the owner's choice "A", 3 Dec 2026, relayed by the Overseer (a setting in the project's own tooling; nothing a member sees):

1. Groq's free tier is moving to 100 requests a day and 10 a minute per model from 14 Dec 2026. The count of 3 Dec (workflow runs, 27 Nov to 3 Dec) put the second opinion at about 85-90% of the calls and over 100 a day on the busiest days.
2. `scripts/review-pr.js`: `MAX_PARTS` goes from 20 to 10. One part is one request, so one review now makes at most 10. A diff that fits in fewer parts is unchanged. Parts beyond the tenth are named as not read, as before ("Not read (more than 10 parts)").
3. Nothing else changes: the model, the part size and the one-minute pause stay.
