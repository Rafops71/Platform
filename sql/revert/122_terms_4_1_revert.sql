-- Revert 122: take Terms 4.1 back out of terms_versions.
-- Only for a version that was never published to members: once members have
-- signed 4.1, removing it would undo signatures that were made against it, and
-- that needs the owner's say-so, not this file. Proven locally before merge.
-- Touches only version '4.1'; the 4.0 rows (sql/115) are left as they are.
begin;

delete from public.terms_versions where version = '4.1';

commit;
