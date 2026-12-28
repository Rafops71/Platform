-- Jericho Platform — message threading (sql/009).
--
-- The routing decision itself lives in the operator UI and is covered by
-- tests/e2e/mailbox-flow.spec.js. What belongs here is the part of the fix
-- the database is responsible for: that in_reply_to exists, that a message
-- cannot answer itself, and that losing a parent message orphans the link
-- instead of deleting the reply.
--
-- Own accounts throughout, so this does not depend on what 01 or 02 left.

\pset pager off
\set QUIET on

select public.test_invite('thowner@example.com');
select public.test_invite('thasker@example.com');
select public.test_invite('thowner@example.com');
insert into auth.users (id, email, raw_user_meta_data) values
('bbbbbbbb-0000-0000-0000-000000000001','thowner@example.com',
    '{"first_name":"Thea","last_name":"Owner","country":"Chile","phone":"+56"}');
select public.test_invite('thasker@example.com');
insert into auth.users (id, email, raw_user_meta_data) values
('bbbbbbbb-0000-0000-0000-000000000002','thasker@example.com',
    '{"first_name":"Ravi","last_name":"Asker","country":"India","phone":"+91"}');
update public.profiles set status='approved'
 where email in ('thowner@example.com','thasker@example.com');
select public.test_sign_approved();

-- Rows are set up on a direct connection, NOT inside a participant session.
-- Under RLS a participant cannot see the other party's profile or listing at
-- all, so a session-scoped INSERT ... SELECT here quietly matches zero rows
-- and every assertion below then reads an empty table. Who may see what is
-- suite 01's job; this suite is about threading semantics.

-- A listing by Thea, and Ravi's opening enquiry about it.
--
-- Under THEA'S OWN identity, for two reasons. sql/026 made next_reference()
-- refuse a caller who is not an active member, and the insert below is also
-- subject to RLS once a role is set - a listing may only be posted by the
-- member it belongs to. Borrowing somebody else's identity here made the
-- insert fail silently, and with no listing the whole threading suite stopped
-- reporting: M1 to M6 and M8 simply never printed, and only M7 showed as a
-- failure. An assertion that disappears is worse than one that fails.
set role authenticated; set test.uid='bbbbbbbb-0000-0000-0000-000000000001';
insert into public.listings (user_id, type, commodity, quantity, unit, incoterm, specification, origin, status, reference_number, poster_role, principal_kind, docs_seen, docs_showable, truth_confirmed)
 select id,'sell','Antimony',300,'Metric tons','FOB', 'as agreed','Chile','available', public.next_reference('sell'), 'principal','producer','held','on_request',true
 from public.profiles where email='thowner@example.com';
reset role; reset test.uid;

insert into public.messages (sender_id, listing_id, body, status)
 select (select id from public.profiles where email='thasker@example.com'),
        l.id, 'TH enquiry', 'pending_review'
 from public.listings l
 where l.user_id = (select id from public.profiles where email='thowner@example.com');

-- Thea's reply, threaded onto that enquiry.
insert into public.messages (sender_id, listing_id, body, status, in_reply_to)
 select (select id from public.profiles where email='thowner@example.com'),
        m.listing_id, 'TH reply', 'pending_review', m.id
 from public.messages m where m.body='TH enquiry';

\set QUIET off

\echo ''
\echo '=========== MESSAGE THREADING ==========='

select case when in_reply_to is null then 'PASS' else 'FAIL' end
  as "M1 an opening enquiry is not a reply to anything"
from public.messages where body='TH enquiry';

select case when in_reply_to = (select id from public.messages where body='TH enquiry')
            then 'PASS' else 'FAIL' end
  as "M2 a reply records the message it answers"
from public.messages where body='TH reply';

-- The whole point of the fix: the routing target for a reply is the sender of
-- the parent, and it is NOT the listing owner (who wrote the reply).
select case when parent.sender_id = (select id from public.profiles where email='thasker@example.com')
                 and parent.sender_id <> reply.sender_id
            then 'PASS' else 'FAIL' end
  as "M3 Item28 a reply routes to the parent's sender, not the listing owner"
from public.messages reply
join public.messages parent on parent.id = reply.in_reply_to
where reply.body='TH reply';

-- And an opening enquiry still routes to the listing owner, as before.
select case when l.user_id = (select id from public.profiles where email='thowner@example.com')
            then 'PASS' else 'FAIL' end
  as "M4 an enquiry still routes to the listing owner"
from public.messages m join public.listings l on l.id = m.listing_id
where m.body='TH enquiry';

-- A second turn: Ravi answers Thea's reply. The target flips back to Thea,
-- which is what makes this work for any number of turns.
\set QUIET on
insert into public.messages (sender_id, listing_id, body, status, in_reply_to)
 select (select id from public.profiles where email='thasker@example.com'),
        m.listing_id, 'TH second turn', 'pending_review', m.id
 from public.messages m where m.body='TH reply';
\set QUIET off

select case when parent.sender_id = (select id from public.profiles where email='thowner@example.com')
            then 'PASS' else 'FAIL' end
  as "M5 Item28 the next turn routes back to the other party"
from public.messages reply
join public.messages parent on parent.id = reply.in_reply_to
where reply.body='TH second turn';

\echo ''
\echo '=========== THREADING GUARDS ==========='

-- Rejected by messages_no_self_reply; the update must leave the row alone.
alter table public.messages disable trigger trg_lock_message;   -- so that messages_no_self_reply itself is what refuses
update public.messages set in_reply_to = id where body='TH enquiry';
alter table public.messages enable trigger trg_lock_message;
select case when in_reply_to is null then 'PASS' else 'FAIL' end
  as "M6 a message cannot be a reply to itself"
from public.messages where body='TH enquiry';

-- Deleting a parent orphans the link rather than removing the reply.
\set QUIET on
delete from public.messages where body='TH second turn';
delete from public.messages where body='TH enquiry';
\set QUIET off

select case when count(*)=1 then 'PASS' else 'FAIL (reply count '||count(*)||')' end
  as "M7 deleting the parent does not delete the reply"
from public.messages where body='TH reply';

select case when in_reply_to is null then 'PASS' else 'FAIL' end
  as "M8 the orphaned link is nulled, not left dangling"
from public.messages where body='TH reply';

-- 052: 'denied' is an allowed message status (Item 78: the Operator denies a
-- message that holds contact details; it is never delivered).
select case when pg_get_constraintdef(c.oid) like '%''denied''%' then 'PASS' else 'FAIL' end
  as "M9 the messages status rule allows denied"
from pg_constraint c
where c.conrelid = 'public.messages'::regclass and c.conname = 'messages_status_check';

begin;
update public.messages set status = 'denied' where body = 'TH reply';

select case when status = 'denied' then 'PASS' else 'FAIL (status '||status||')' end
  as "M10 a denied message is stored as denied"
from public.messages where body = 'TH reply';
rollback;
