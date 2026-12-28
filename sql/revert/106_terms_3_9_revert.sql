-- Revert 106: take Terms 3.9 back out of terms_versions.
-- Only for a version that was never published to members: once members have
-- signed 3.9, removing it would undo signatures that were made against it, and
-- that needs the owner's say-so, not this file. Proven locally before merge.
-- Touches only version '3.9'; the 3.8 rows (sql/065) are left as they are.
begin;

delete from public.terms_versions where version = '3.9';

commit;
