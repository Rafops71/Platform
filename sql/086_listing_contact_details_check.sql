-- 086: a listing's free text may not carry contact details (owner, 8 Dec 2026, Block 1 option A: docs/AGREED-2026-12-08-listing-contact-block.md).
-- applied-probe: select exists (select 1 from pg_trigger where tgname = 'trg_block_listing_contacts' and tgrelid = 'public.listings'::regclass and not tgisinternal)
--
-- WHAT CHANGES
--   1. public.text_has_contact_details(text): true when the text holds an email address, a web address or a phone number. The three patterns are
--      the Postgres spelling of CONTACT_PATTERNS in js/operator.js (findContacts), and a phone number counts only with 10 digits or more
--      (so "2026-11-04" and "1 000 000" do not). Postgres writes a word boundary \y where JavaScript writes \b.
--   2. trigger trg_block_listing_contacts, BEFORE INSERT OR UPDATE on listings: refuses specification, price_conditions or notes that hold one.
--      The refusal is SQLSTATE CD001 and its message is exactly the sentence the form shows: "Contact details are not allowed. The Operator connects you."
--      On UPDATE only a field that CHANGED is looked at, so closing, renewing or re-confirming a listing never fails because of old text.
--   Everything is before the insert, so a refused listing queues no email (trg_queue_listing_emails is an AFTER INSERT trigger).
--
-- NO DATA IS CHANGED OR DELETED. The live check on 8 Dec 2026 found no listing whose free text holds a contact detail. Nothing a member
-- could do before is refused except putting contact details in these three fields.
-- Idempotent. Revert: sql/revert/086_listing_contact_details_check_revert.sql. Proof: sql/tests/58_listing_contact_details_check.sql.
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
  -- phone number: the shape matches, and it holds at least 10 digits
  for m in select regexp_matches(p_text, '(?:\+|\y00)?\d[\d\s().-]{6,}\d', 'g') loop
    if length(regexp_replace(m[1], '\D', '', 'g')) >= 10 then return true; end if;
  end loop;
  return false;
end;
$function$;

-- Only the trigger below uses it (it runs as the table's owner); no member or visitor can call it as an API.
revoke all on function public.text_has_contact_details(text) from public, anon, authenticated;

create or replace function public.block_listing_contacts()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if tg_op = 'INSERT'
     or new.specification is distinct from old.specification
     or new.price_conditions is distinct from old.price_conditions
     or new.notes is distinct from old.notes then
    if (tg_op = 'INSERT' or new.specification is distinct from old.specification) and public.text_has_contact_details(new.specification)
       or (tg_op = 'INSERT' or new.price_conditions is distinct from old.price_conditions) and public.text_has_contact_details(new.price_conditions)
       or (tg_op = 'INSERT' or new.notes is distinct from old.notes) and public.text_has_contact_details(new.notes) then
      raise exception 'Contact details are not allowed. The Operator connects you.' using errcode = 'CD001';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_block_listing_contacts on public.listings;
create trigger trg_block_listing_contacts
  before insert or update on public.listings
  for each row execute function public.block_listing_contacts();

commit;
