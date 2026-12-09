# Agreed 8 Dec 2026: a member is emailed only when the Operator replies or forwards (Block 4)

Owner's decisions as relayed by the Overseer, 8-9 Dec 2026. Serves checklist Items 143 (MUST NOT) and 144.

1. **When.** A member gets an email about a message only when the Operator replies to them or forwards a message to them. Never for anything else (a message they sent, an Operator's decision on it, a held or denied message).
2. **One email per forward or reply**, as it is for now. (Several in a row mean several emails; the owner may change that later.)
3. **The wording (English, exact).** Subject: "New message on MyPlatform". Body: "You have a new message on MyPlatform. Sign in to read it." (Subject: owner's option A.) The email says nothing of the message itself.
4. **Spanish (formal, usted), read back and approved on 9 Dec 2026 by the separate reader (route B).** Subject: "Mensaje nuevo en MyPlatform". Body: "Tiene un mensaje nuevo en MyPlatform. Inicie sesión para leerlo."
5. **Test accounts** (`@example.invalid/.com/.org/.net`, e2e prefix) are not emailed, by the same marker sql/047-048 use.
6. **Proof.** `sql/091_member_mail_on_operator_message.sql` (+ revert), `sql/tests/63_member_mail_on_operator_message.sql` (in `npm run test:sql`), browser `tests/e2e/member-mail-on-operator-message.spec.js` (written, not yet run: needs CI).
