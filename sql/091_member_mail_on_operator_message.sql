-- 091: a member is emailed ONLY when the Operator replies to them or forwards a message to them (owner, 8 Dec 2026, Block 4).
-- applied-probe: select exists (select 1 from pg_trigger where tgname = 'trg_mail_member_operator_message')
--
-- The email says one thing and carries nothing else: no listing, no counterparty, no reference number, no message text.
--   EN: "You have a new message on MyPlatform. Sign in to read it."
-- It goes to the recipient's own address, in the language they use on the platform (sql/048 pattern). The owner's English sentence is exact;
-- the Spanish sentence and both subjects are drafts until the owner answers route B.
--
-- WHEN: one email per message_forward_log row inserted (the Operator's forward, and the Operator's reply, both write one), to its to_user_id.
-- A member's own message to the Operator mails the Operator (sql/047), never the member. Nothing else mails a member here.
-- TEST ACCOUNTS get none: the reserved domains (RFC 2606) and the e2e prefix, the same marker as sql/047 and sql/048. Nothing is deleted.
begin;

insert into public.email_templates (template_key, lang, subject, body_text) values
('member_new_message', 'en',
 'New message on MyPlatform',
 'You have a new message on MyPlatform. Sign in to read it.'),
('member_new_message', 'es',
 'Mensaje nuevo en MyPlatform',
 'Tiene un mensaje nuevo en MyPlatform. Inicie sesión para leerlo.')
on conflict do nothing;

create or replace function public.trg_mail_member_operator_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email   text;
  v_lang    text;
  v_role    text;
  v_status  text;
  v_subject text;
  v_body    text;
begin
  select p.email, p.language, p.role, p.status into v_email, v_lang, v_role, v_status
    from public.profiles p where p.id = new.to_user_id;
  if v_email is null or v_role is distinct from 'participant' or v_status is distinct from 'approved' then return new; end if;

  -- Test accounts get no mail (same marker as sql/047 and sql/048).
  if v_email ~* '@example\.(invalid|com|org|net)$' or lower(v_email) like 'jericho-e2e-%' then
    return new;
  end if;

  select t.subject, t.body_text into v_subject, v_body
    from public.render_email('member_new_message', coalesce(v_lang, 'en'), '{}'::jsonb) t;

  insert into public.email_outbox (to_email, subject, body_text) values (v_email, v_subject, v_body);
  return new;
end;
$$;
revoke all on function public.trg_mail_member_operator_message() from public, anon, authenticated;

drop trigger if exists trg_mail_member_operator_message on public.message_forward_log;
create trigger trg_mail_member_operator_message
  after insert on public.message_forward_log
  for each row execute function public.trg_mail_member_operator_message();

commit;
