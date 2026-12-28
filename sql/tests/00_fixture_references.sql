-- 00_fixture_references.sql
--
-- NOT A TEST. The suites 01 to 80 post listings as members under a readable reference ("SELL-STMT-OK") and look them up by it. Since sql/108
-- the server gives the reference, whatever the caller sends. This one line lets the suites before 81 keep their readable names; everything
-- else sql/108 does stays in force for them. 81_closing_gaps.sql starts by applying sql/108 again, which puts the real rule back, and proves it.
create or replace function public.issued_reference(p_type text, p_reference text) returns text language sql as $$ select p_reference $$;
