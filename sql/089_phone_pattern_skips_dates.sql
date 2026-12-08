-- 089: a date written next to a number is no longer read as a phone number (owner, 8 Dec 2026, option A, after the second-opinion review of PR 224).
-- applied-probe: select position('\d{4}-\d{2}-\d{2}' in pg_get_functiondef('public.text_has_contact_details(text)'::regprocedure)) > 0
--
-- Before: "2026-11-04 1 000 000" joined into one run of 15 digits and was refused. Now ISO dates (YYYY-MM-DD) are blanked out before the phone scan.
-- Nothing else changes: "+32 475 123 456" and "+32 470 12 34 56" are still refused, and so are email and web addresses.
-- NO DATA IS CHANGED OR DELETED. Idempotent. Revert: sql/revert/089_phone_pattern_skips_dates_revert.sql. Proof: sql/tests/61_phone_pattern_skips_dates.sql.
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
