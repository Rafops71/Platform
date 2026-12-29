-- Revert 115: take Terms 4.0 back out of terms_versions.
-- Only for a version that was never published to members: once members have
-- signed 4.0, removing it would undo signatures that were made against it, and
-- that needs the owner's say-so, not this file. Proven locally before merge.
-- Touches only version '4.0'; the 3.9 rows (sql/106) are left as they are.
begin;

delete from public.terms_versions where version = '4.0';

commit;
