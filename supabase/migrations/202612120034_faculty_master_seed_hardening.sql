-- Keep the faculty master seed helpers internal.
--
-- 202612120033 exposed seed_faculty_masters(uuid) as a SECURITY DEFINER RPC
-- callable with the anon key, which let unauthenticated callers insert default
-- master rows for an arbitrary university id. These helpers are only meant to
-- run from the universities trigger and from the seeding migration.

revoke all on function public.seed_faculty_masters(uuid) from public;
revoke all on function public.seed_faculty_masters(uuid) from anon;
revoke all on function public.seed_faculty_masters(uuid) from authenticated;

revoke all on function public.seed_faculty_masters_trigger() from public;
revoke all on function public.seed_faculty_masters_trigger() from anon;
revoke all on function public.seed_faculty_masters_trigger() from authenticated;

-- Remove rows that the pre-hardening RPC could create for a non-existent
-- university id (the nil UUID used when probing the endpoint).
delete from public.faculty_designations
where university_id = '00000000-0000-0000-0000-000000000000';
delete from public.employment_types
where university_id = '00000000-0000-0000-0000-000000000000';
