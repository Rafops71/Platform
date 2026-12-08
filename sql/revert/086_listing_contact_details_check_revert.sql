-- Revert of sql/086: listings take free text with contact details again. Removes the trigger and the two functions; no data is touched.
begin;
drop trigger if exists trg_block_listing_contacts on public.listings;
drop function if exists public.block_listing_contacts();
drop function if exists public.text_has_contact_details(text);
commit;
