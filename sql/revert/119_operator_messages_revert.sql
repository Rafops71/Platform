-- Takes sql/119 back: the two functions go.
begin;
drop function if exists public.operator_messages_waiting();
drop function if exists public.operator_messages();
commit;
