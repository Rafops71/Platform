-- Revert of sql/125: the reading of sql/089 again (only ISO dates are taken out before the phone scan).
begin;

create or replace function public.text_has_contact_details(p_text text)
returns boolean
language plpgsql
immutable
set search_path to 'public'
as $function$
declare
  m text[];
begin
  if p_text is null or p_text = '' then return false; end if;
  -- email
  if p_text ~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' then return true; end if;
  -- web address (case does not matter)
  if p_text ~* '(?:https?://|www\.)\S+' then return true; end if;
  -- phone number: the shape matches, and it holds at least 10 digits. ISO dates (2026-11-04) are blanked out first, so a date next to a
  -- number ("2026-11-04 1 000 000") is not read as one long phone number.
  for m in select regexp_matches(regexp_replace(p_text, '\d{4}-\d{2}-\d{2}', ' ', 'g'), '(?:\+|\y00)?\d[\d\s().-]{6,}\d', 'g') loop
    if length(regexp_replace(m[1], '\D', '', 'g')) >= 10 then return true; end if;
  end loop;
  return false;
end;
$function$;

commit;
