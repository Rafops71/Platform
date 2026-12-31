-- 125: an amount or a written date is no longer read as a phone number (owner, 31 Dec 2026: "Build the fix"; docs/AGREED-2026-12-31-amounts-not-phones.md; Item 213).
-- applied-probe: select position('v_amount' in pg_get_functiondef('public.text_has_contact_details(text)'::regprocedure)) > 0
--
-- BEFORE. "10000-15000 MT per month" and "Shipment 15.01.2027 - 28.02.2027" each hold 10 digits or more in one run, so the listing was refused with
--         "Contact details are not allowed. The Operator connects you."
-- NOW.    A run that starts with + or 00 is a phone number, whatever follows it. After that written dates are taken out, and a run that is one
--         amount or a rising range of amounts passes when a unit or a currency stands next to it, or when every amount is a round thousand.
--         An amount never starts with 0 and never has loose groups under 1000, so "0475 123 456 MT" and "212-555-1234 MT" are still refused.
--         Email and web addresses: nothing changes.
-- The same reading is in js/operator.js (findPhones) and js/demo/mock-supabase.js; scripts/check-contact-numbers.js holds the three to tests/contact-numbers.json.
-- NO DATA IS CHANGED OR DELETED. Safe to run twice. Revert: sql/revert/125_amounts_are_not_phones_revert.sql. Proof: sql/tests/97_amounts_are_not_phones.sql.
begin;

create or replace function public.text_has_contact_details(p_text text)
returns boolean
language plpgsql
immutable
set search_path to 'public'
as $function$
declare
  c_day    constant text := '(?:0?[1-9]|[12]\d|3[01])';
  c_month  constant text := '(?:0?[1-9]|1[0-2])';
  c_year   constant text := '20[2-4]\d';
  c_short  constant text := '(?:2[6-9]|3\d)';
  c_phone  constant text := '(?:\+|\y00)?\d[\d\s().-]{6,}\d';
  v_amount constant text := '(?:[1-9]\d{0,2}(?:[ .]\d{3}){1,2}|[1-9]\d{0,8})(?:\.\d{1,2})?';
  c_money  constant text := '(?:usd|eur|gbp|us\$|[$€£])\s*$';
  c_unit   constant text := '^\s*(?:metric\s+)?(?:mt|m/t|m3|m³|cbm|tm|t|tons?|tonnes?|toneladas?|kgs?|kilos?|kilograms?|kilogramos?|g|grams?|gramos?|lbs?|bbls?|barrels?|barriles|barril|l|litres?|liters?|litros?|gal|gallons?|galones|oz|ounces?|onzas?|mmbtu|units?|unidades|bags?|sacos?|drums?|teus?|containers?|contenedores|usd|eur|gbp)(?![a-z0-9])|^\s*[$€£]';
  v_rest   text;
  v_run    text;
  v_before text;
  v_part   text;
  v_whole  bigint;
  v_first  bigint;
  v_last   bigint;
  v_cents  boolean;
  v_round  boolean;
  v_ok     boolean;
  v_at     int;
begin
  if p_text is null or p_text = '' then return false; end if;
  -- email
  if p_text ~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' then return true; end if;
  -- web address (case does not matter)
  if p_text ~* '(?:https?://|www\.)\S+' then return true; end if;

  -- phone number: the shape matches, and it holds at least 10 digits. ISO dates (2026-11-04) are blanked out first (sql/089).
  v_rest := regexp_replace(p_text, '\d{4}-\d{2}-\d{2}', ' ', 'g');
  -- A number that starts with + or 00 is a phone number before anything else is taken out of it.
  for v_run in select (regexp_matches(v_rest, '(' || c_phone || ')', 'g'))[1] loop
    if v_run ~ '^(?:\+|00)' and length(regexp_replace(v_run, '\D', '', 'g')) >= 10 then return true; end if;
  end loop;

  -- Written dates, and ranges of them: 15.01.2027, 15-20.01.2027, 15.01 - 28.02.2027; 01.2027 - 03.2027; 15.01.27 - 28.02.27.
  v_rest := regexp_replace(v_rest, '(^|\D)(?:' || c_day || '(?:[./-]' || c_month || ')?\s*-\s*)?' || c_day || '[./-]' || c_month || '[./-]' || c_year || '(?!\d)', '\1 ', 'g');
  v_rest := regexp_replace(v_rest, '(^|\D)' || c_month || '[./-]' || c_year || '\s*-\s*' || c_month || '[./-]' || c_year || '(?!\d)', '\1 ', 'g');
  v_rest := regexp_replace(v_rest, '(^|\D)' || c_day || '[./]' || c_month || '[./]' || c_short || '\s*-\s*' || c_day || '[./]' || c_month || '[./]' || c_short || '(?!\d)', '\1 ', 'g');

  loop
    v_run := (regexp_match(v_rest, '(' || c_phone || ')'))[1];
    exit when v_run is null;
    v_at     := strpos(v_rest, v_run);
    v_before := left(v_rest, v_at - 1);
    v_rest   := substr(v_rest, v_at + length(v_run));
    continue when length(regexp_replace(v_run, '\D', '', 'g')) < 10;

    -- One amount, or a range of up to four that goes up, not more than twentyfold, without loose groups under 1000.
    if v_run !~ ('^' || v_amount || '(?:\s*-\s*' || v_amount || '){0,3}$') then return true; end if;
    v_ok := true; v_round := true; v_first := null; v_last := null;
    foreach v_part in array string_to_array(v_run, '-') loop
      v_part  := btrim(v_part, E' \t\r\n');
      v_cents := v_part ~ '\.\d{1,2}$';
      v_whole := regexp_replace(regexp_replace(v_part, '\.\d{1,2}$', ''), '\D', '', 'g')::bigint;
      if v_whole < 1000 and not v_cents then v_ok := false; end if;
      if v_last is not null and (v_whole < v_last or v_whole > v_first * 20) then v_ok := false; end if;
      if v_whole % 1000 <> 0 then v_round := false; end if;
      v_first := coalesce(v_first, v_whole);
      v_last  := v_whole;
    end loop;
    if not v_ok or not (v_round or v_rest ~* c_unit or v_before ~* c_money) then return true; end if;
  end loop;
  return false;
end;
$function$;

commit;
