-- Make faculty designation and employment type masters dynamic/configurable.
-- Adds college-level scope and display ordering without breaking existing data.

alter table public.faculty_designations
  add column if not exists college_id uuid,
  add column if not exists display_order integer not null default 0;

alter table public.employment_types
  add column if not exists college_id uuid,
  add column if not exists display_order integer not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'faculty_designations_college_scope_fkey'
  ) then
    alter table public.faculty_designations
      add constraint faculty_designations_college_scope_fkey
      foreign key (college_id, university_id)
      references public.colleges(id, university_id)
      on delete restrict;
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'employment_types_college_scope_fkey'
  ) then
    alter table public.employment_types
      add constraint employment_types_college_scope_fkey
      foreign key (college_id, university_id)
      references public.colleges(id, university_id)
      on delete restrict;
  end if;
end $$;

-- Replace the old university-only uniqueness with scope-aware uniqueness.
-- University-wide rows use a nil UUID sentinel in the unique index.
alter table public.faculty_designations drop constraint if exists faculty_designations_university_id_designation_code_key;
alter table public.employment_types drop constraint if exists employment_types_university_id_employment_type_code_key;

create unique index if not exists faculty_designations_scope_code_key
  on public.faculty_designations (
    university_id,
    coalesce(college_id, '00000000-0000-0000-0000-000000000000'::uuid),
    upper(btrim(designation_code))
  );

create unique index if not exists employment_types_scope_code_key
  on public.employment_types (
    university_id,
    coalesce(college_id, '00000000-0000-0000-0000-000000000000'::uuid),
    upper(btrim(employment_type_code))
  );

create index if not exists faculty_designations_university_scope_idx
  on public.faculty_designations (university_id, college_id, display_order, designation_name);
create index if not exists employment_types_university_scope_idx
  on public.employment_types (university_id, college_id, display_order, employment_type_name);

-- Faculty master options are writable only by a University Admin in the
-- currently selected university. Existing authenticated read policies remain.
drop policy if exists faculty_designations_manage_admin on public.faculty_designations;
create policy faculty_designations_manage_admin on public.faculty_designations
  for all to authenticated
  using (
    public.current_user_role() = 'university_admin'
    and university_id = public.current_university_id()
  )
  with check (
    public.current_user_role() = 'university_admin'
    and university_id = public.current_university_id()
  );

drop policy if exists employment_types_manage_admin on public.employment_types;
create policy employment_types_manage_admin on public.employment_types
  for all to authenticated
  using (
    public.current_user_role() = 'university_admin'
    and university_id = public.current_university_id()
  )
  with check (
    public.current_user_role() = 'university_admin'
    and university_id = public.current_university_id()
  );

grant select, insert, update, delete on public.faculty_designations, public.employment_types to authenticated;

-- Backfill display order for existing rows (stable, idempotent for null/zero-only sets).
with ranked as (
  select id, row_number() over (partition by university_id, college_id order by designation_name, designation_code) * 10 as rn
  from public.faculty_designations
)
update public.faculty_designations d
set display_order = ranked.rn
from ranked
where d.id = ranked.id and coalesce(d.display_order, 0) = 0;

with ranked as (
  select id, row_number() over (partition by university_id, college_id order by employment_type_name, employment_type_code) * 10 as rn
  from public.employment_types
)
update public.employment_types e
set display_order = ranked.rn
from ranked
where e.id = ranked.id and coalesce(e.display_order, 0) = 0;

comment on column public.faculty_designations.college_id is 'NULL = university-wide designation; non-null = college-specific option.';
comment on column public.employment_types.college_id is 'NULL = university-wide employment type; non-null = college-specific option.';
