create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id),
  subject_id uuid not null references public.subjects(id),
  faculty_id uuid not null references public.faculty(profile_id),
  title text not null check (length(trim(title)) between 1 and 200),
  description text not null default '',
  due_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists assignments_class_due_idx
  on public.assignments(class_id, due_at);
create index if not exists assignments_faculty_created_idx
  on public.assignments(faculty_id, created_at desc);

create or replace function public.touch_assignment_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

drop trigger if exists assignments_updated_at on public.assignments;
create trigger assignments_updated_at
  before update on public.assignments
  for each row execute function public.touch_assignment_updated_at();

alter table public.assignments disable row level security;
alter table public.assignments enable row level security;

drop policy if exists assignments_read_scope on public.assignments;
create policy assignments_read_scope on public.assignments
  for select to authenticated using (public.can_access_class(class_id));

drop policy if exists assignments_insert_scope on public.assignments;
create policy assignments_insert_scope on public.assignments
  for insert to authenticated with check (
    (
      public.current_app_role() = 'faculty'
      and faculty_id = (select auth.uid())
      and exists (
        select 1 from public.timetables t
        where t.class_id = assignments.class_id
          and t.subject_id = assignments.subject_id
          and t.faculty_id = (select auth.uid())
      )
    )
    or (
      exists (
        select 1 from public.classes c
        where c.id = assignments.class_id
          and public.can_manage_department(c.department_id)
      )
      and exists (
        select 1
        from public.subjects s
        join public.profiles faculty_profile on faculty_profile.id = assignments.faculty_id
        where s.id = assignments.subject_id
          and s.department_id = faculty_profile.department_id
          and s.department_id = (
            select c.department_id from public.classes c where c.id = assignments.class_id
          )
          and faculty_profile.role = 'faculty'
      )
    )
  );

drop policy if exists assignments_update_scope on public.assignments;
create policy assignments_update_scope on public.assignments
  for update to authenticated
  using (
    faculty_id = (select auth.uid())
    or exists (
      select 1 from public.classes c
      where c.id = assignments.class_id
        and public.can_manage_department(c.department_id)
    )
  )
  with check (
    (
      faculty_id = (select auth.uid())
      and public.current_app_role() = 'faculty'
      and exists (
        select 1 from public.timetables t
        where t.class_id = assignments.class_id
          and t.subject_id = assignments.subject_id
          and t.faculty_id = (select auth.uid())
      )
    )
    or (
      exists (
        select 1 from public.classes c
        where c.id = assignments.class_id
          and public.can_manage_department(c.department_id)
      )
      and exists (
        select 1
        from public.subjects s
        join public.profiles faculty_profile on faculty_profile.id = assignments.faculty_id
        where s.id = assignments.subject_id
          and s.department_id = faculty_profile.department_id
          and s.department_id = (
            select c.department_id from public.classes c where c.id = assignments.class_id
          )
          and faculty_profile.role = 'faculty'
      )
    )
  );

grant select, insert, update on public.assignments to authenticated;
