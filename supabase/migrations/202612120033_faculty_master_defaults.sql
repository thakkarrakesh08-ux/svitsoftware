-- Seed standard faculty designations and employment types.
--
-- The Add/Edit Faculty form populates its Designation and Employment type
-- selects from public.faculty_designations and public.employment_types.
-- Those tables shipped empty, so the selects only showed "—" until an admin
-- created masters by hand. Seed a small, editable starter set per university
-- (only when that university has no rows yet) and keep new universities in
-- sync through a trigger. Existing custom masters are never touched.

create or replace function public.seed_faculty_masters(p_university_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Only seed when the university has no designations at all; never mix
  -- defaults into an institution's curated list.
  insert into public.faculty_designations (university_id, designation_code, designation_name)
  select p_university_id, seed.code, seed.name
  from (values
    ('PROF', 'Professor'),
    ('ASSOC_PROF', 'Associate Professor'),
    ('ASST_PROF', 'Assistant Professor'),
    ('LECTURER', 'Lecturer'),
    ('VISITING', 'Visiting Faculty')
  ) as seed(code, name)
  where not exists (
    select 1 from public.faculty_designations d where d.university_id = p_university_id
  )
  on conflict do nothing;

  insert into public.employment_types (university_id, employment_type_code, employment_type_name)
  select p_university_id, seed.code, seed.name
  from (values
    ('PERMANENT', 'Permanent'),
    ('CONTRACT', 'Contract'),
    ('PART_TIME', 'Part-time'),
    ('VISITING', 'Visiting'),
    ('TEMPORARY', 'Temporary')
  ) as seed(code, name)
  where not exists (
    select 1 from public.employment_types e where e.university_id = p_university_id
  )
  on conflict do nothing;
end
$$;

create or replace function public.seed_faculty_masters_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_faculty_masters(new.id);
  return new;
end
$$;

drop trigger if exists universities_seed_faculty_masters on public.universities;
create trigger universities_seed_faculty_masters
  after insert on public.universities
  for each row execute function public.seed_faculty_masters_trigger();

-- Seed existing universities. Per-university exception handling: one bad
-- university row must not abort the whole migration.
do $$
declare
  v_university record;
  v_seeded integer := 0;
  v_failed integer := 0;
begin
  for v_university in select u.id from public.universities u loop
    begin
      perform public.seed_faculty_masters(v_university.id);
      v_seeded := v_seeded + 1;
    exception when others then
      v_failed := v_failed + 1;
      raise warning 'seed_faculty_masters skipped for university %: % (%)',
        v_university.id, sqlerrm, sqlstate;
    end;
  end loop;
  raise notice 'seed_faculty_masters: seeded % university record(s), failed %.', v_seeded, v_failed;
end $$;
