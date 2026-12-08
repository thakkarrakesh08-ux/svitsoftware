create table public.faculty_attendance (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.profiles(id),
  attendance_date date not null,
  status public.attendance_status not null
    check (status in ('present', 'absent', 'on_leave')),
  marked_by uuid not null references public.profiles(id),
  marked_at timestamptz not null default now(),
  unique (faculty_id, attendance_date)
);

create index faculty_attendance_date_idx
  on public.faculty_attendance(attendance_date desc);

create function public.validate_faculty_attendance_date()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.attendance_date > current_date then
    raise exception 'Faculty attendance cannot be recorded for a future date'
      using errcode = '22023';
  end if;
  return new;
end
$$;

create trigger faculty_attendance_date_guard
  before insert on public.faculty_attendance
  for each row execute function public.validate_faculty_attendance_date();

alter table public.faculty_attendance enable row level security;

create policy faculty_attendance_read_scope on public.faculty_attendance
  for select to authenticated using (
    public.is_institution_manager()
    or faculty_id = (select auth.uid())
    or (
      public.current_app_role() = 'hod'
      and exists (
        select 1
        from public.profiles faculty_profile
        where faculty_profile.id = faculty_attendance.faculty_id
          and faculty_profile.department_id = public.current_department_id()
      )
    )
  );

create policy faculty_attendance_insert_self on public.faculty_attendance
  for insert to authenticated with check (
    public.current_app_role() = 'faculty'
    and faculty_id = (select auth.uid())
    and marked_by = (select auth.uid())
  );

grant select, insert on public.faculty_attendance to authenticated;
