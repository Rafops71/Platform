-- Revert of 091: no email to a member when the Operator replies or forwards. Emails already queued stay queued.
begin;
drop trigger if exists trg_mail_member_operator_message on public.message_forward_log;
drop function if exists public.trg_mail_member_operator_message();
delete from public.email_templates where template_key = 'member_new_message';
commit;
