# The emails of the sign-in service (owner, 29 Dec 2026: "Use text and connect", "Finish password emails", "Use these texts")

Until 29 Dec 2026 the sign-in service had no mail service: "Forgotten your password?" reached no member. It now sends through the mail service the
platform already uses, and the owner confirmed that the first one arrived.

1. **Forgotten password (Item 54).** The email opens our own page with the form. The link is spent when the new password is saved, not when the page
   is opened, because the mail scanners of some companies open every link first.
2. **Changed address (Item 12).** Only the new address gets an email with a button, to `confirm-email.html`, where the member confirms with one press. Before, both
   addresses got one and one press in either was enough: with a mistyped new address the member was locked out. The old address is told afterwards.
3. **The words** are in `scripts/auth-mail.js` (English as the owner approved them in the pictures of 29 Dec) and `js/i18n.js` (`confirmEmail.*`).
4. **The password page** has the look of the sign-up page; its layout names had never existed in the style file.
5. **Our own tests** cause two emails a run on the live system, both to the mail provider's own test domain, and none to an address that bounces.
   The run on the live system fails when a reset email is not accepted for sending.
6. The daily database check also calls a database timer silent when it has never run.

## Settings (live project, Supabase Auth)
- Connection: `smtp_host` smtp.resend.com, `smtp_port` "465", `smtp_user` resend, `smtp_pass` the Resend key, `smtp_admin_email` the platform's sending
  address, `smtp_sender_name` MyPlatform, `rate_limit_email_sent` 30. Way back, proven: set only smtp_host, smtp_port, smtp_user, smtp_pass and
  smtp_admin_email to null (naming the other two in that call is refused); do `scripts/auth-mail.js undo` first.
- Texts and address change: `scripts/auth-mail.js apply`, after the pages are live.
- A key that is replaced must be replaced here too, next to the database vault and GitHub.
