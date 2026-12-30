-- 120: a member is never sent the code of the member who wrote to them (owner, 30 Dec 2026: "make sure member dont get any glimpse of each
-- others id"; docs/AGREED-2026-12-30-mailbox-names.md; Items 29 and 205).
-- applied-probe: select not has_column_privilege('authenticated', 'public.messages', 'sender_id', 'select')
--
-- WHY. A forwarded message reached its receiver with sender_id in it: a random code, never shown and leading to no name, but the same on every
-- message of one writer.
-- WHAT. Nobody signed in to the app can read messages.sender_id any more: SELECT is granted per column. Which rows a caller may read does not
-- change (messages_select stays as it is). Operators read the writer through operator_messages() (sql/119).
-- A column added to messages later is unreadable until it is granted here.
-- No row changes. Safe to run twice. Revert: sql/revert/120_no_writer_code_revert.sql. Proof: sql/tests/93_no_writer_code.sql.
begin;

revoke select on public.messages from anon, authenticated;
grant select (id, listing_id, in_reply_to, subject, body, status, created_at, reviewed_at) on public.messages to anon, authenticated;

commit;
