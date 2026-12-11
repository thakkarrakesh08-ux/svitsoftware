create extension if not exists pgcrypto;

do $$
begin
  if not exists (select 1 from pg_type where typname = 'user_role_type') then
    create type public.user_role_type as enum (
      'university_admin', 'principal', 'hod', 'faculty', 'student'
    );
  end if;
end
$$;

create table if not exists public.universities (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.colleges (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id),
  college_name text not null,
  college_code text not null,
  address text,
  logo_url text,
  theme_color text not null default '#142B4A',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (university_id, college_code),
  unique (id, university_id)
);

insert into public.universities (name, code)
values ('Legacy University', 'LEGACY')
on conflict (code) do nothing;

insert into public.colleges (university_id, college_name, college_code)
select id, 'Legacy College', 'LEGACY'
from public.universities
where code = 'LEGACY'
on conflict (university_id, college_code) do nothing;

alter table public.departments
  add column if not exists university_id uuid,
  add column if not exists college_id uuid,
  add column if not exists is_active boolean not null default true;

update public.departments d
set university_id = u.id,
    college_id = c.id
from public.universities u
join public.colleges c on c.university_id = u.id and c.college_code = 'LEGACY'
where u.code = 'LEGACY';

do $$
begin
  alter table public.departments
    alter column university_id set not null,
    alter column college_id set not null;
exception when others then null;
end $$;

do $$
begin
  alter table public.departments
    rename column name to department_name;
exception when others then null;
end $$;

do $$
begin
  alter table public.departments
    rename column code to department_code;
exception when others then null;
end $$;

do $$
begin
  alter table public.departments
    add constraint departments_college_university_fkey
      foreign key (college_id, university_id) references public.colleges(id, university_id),
    add constraint departments_id_scope_key unique (id, college_id, university_id),
    add constraint departments_college_code_key unique (college_id, department_code);
exception when others then null;
end $$;

create or replace function public.attendance_department_summary(
  p_from date default null,
  p_to date default null,
  p_department_id uuid default null
)
returns table (
  department_id uuid,
  department_name text,
  lecture_count bigint,
  present_count bigint,
  absent_count bigint,
  late_count bigint,
  on_leave_count bigint
)
language sql
stable
set search_path = public, pg_temp
as $$
  select
    d.id,
    d.department_name,
    count(distinct s.id),
    count(sa.id) filter (where sa.status = 'present'),
    count(sa.id) filter (where sa.status = 'absent'),
    count(sa.id) filter (where sa.status = 'late'),
    count(sa.id) filter (where sa.status = 'on_leave')
  from public.departments d
  left join public.classes c
    on c.department_id = d.id and c.is_active
  left join public.timetables t
    on t.class_id = c.id
  left join public.attendance_sessions s
    on s.timetable_id = t.id
    and (p_from is null or s.attendance_date >= p_from)
    and (p_to is null or s.attendance_date <= p_to)
  left join public.student_attendance sa
    on sa.attendance_session_id = s.id
  where p_department_id is null or d.id = p_department_id
  group by d.id, d.department_name
  order by d.department_name
$$;

revoke all on function public.attendance_department_summary(date, date, uuid) from public;
grant execute on function public.attendance_department_summary(date, date, uuid) to authenticated;

create table if not exists public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  university_id uuid not null references public.universities(id),
  college_id uuid,
  department_id uuid,
  role public.user_role_type not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint user_roles_college_university_fkey
    foreign key (college_id, university_id) references public.colleges(id, university_id),
  constraint user_roles_department_scope_fkey
    foreign key (department_id, college_id, university_id)
    references public.departments(id, college_id, university_id),
  constraint user_roles_scope_check check (
    (role in ('university_admin') and college_id is null and department_id is null)
    or (role = 'principal' and college_id is not null and department_id is null)
    or (role in ('hod', 'faculty') and college_id is not null and department_id is not null)
    or (role = 'student' and college_id is not null)
  ),
  constraint user_roles_membership_unique unique nulls not distinct
    (user_id, university_id, college_id, department_id, role)
);
create index if not exists user_roles_user_active_idx on public.user_roles(user_id, is_active, role);
create index if not exists user_roles_scope_idx on public.user_roles(university_id, college_id, department_id, role)
  where is_active;

insert into public.user_roles (user_id, university_id, college_id, department_id, role)
select p.id,
  coalesce(d.university_id, legacy_university.id),
  case when p.role in ('admin', 'principal') then legacy_college.id else d.college_id end,
  case when p.role in ('hod', 'faculty') then p.department_id else null end,
  case p.role
    when 'admin' then 'university_admin'::public.user_role_type
    when 'principal' then 'principal'::public.user_role_type
    when 'hod' then 'hod'::public.user_role_type
    when 'faculty' then 'faculty'::public.user_role_type
  end
from public.profiles p
left join public.departments d on d.id = p.department_id
cross join public.universities legacy_university
cross join public.colleges legacy_college
where p.is_active
  and legacy_university.code = 'LEGACY'
  and legacy_college.university_id = legacy_university.id
  and legacy_college.college_code = 'LEGACY'
  and (p.role = 'admin' or d.id is not null)
on conflict on constraint user_roles_membership_unique do nothing;

alter table public.profiles
  add column if not exists email text,
  add column if not exists mobile text;

do $$
begin
  alter table public.profiles
    alter column role drop not null;
exception when others then null;
end $$;

alter table public.profiles
  drop constraint if exists profile_department_required;

update public.profiles p
set email = u.email
from auth.users u
where u.id = p.id and p.email is null;

alter table public.students
  add column if not exists profile_id uuid references public.profiles(id) on delete set null;
create unique index if not exists students_profile_unique_idx on public.students(profile_id)
  where profile_id is not null;

create table if not exists public.academic_years (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id),
  college_id uuid not null,
  year_name text not null,
  start_date date not null,
  end_date date not null,
  is_current boolean not null default false,
  constraint academic_year_college_university_fkey
    foreign key (college_id, university_id) references public.colleges(id, university_id),
  unique (college_id, year_name),
  check (end_date > start_date)
);
create unique index if not exists academic_year_one_current_per_college_idx
  on public.academic_years(college_id) where is_current;

create or replace function public.list_my_role_assignments()
returns table (
  id uuid,
  role public.user_role_type,
  university_id uuid,
  university_name text,
  college_id uuid,
  college_name text,
  department_id uuid,
  department_name text
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select ur.id, ur.role, ur.university_id, u.name, ur.college_id, c.college_name,
    ur.department_id, d.department_name
  from public.user_roles ur
  join public.universities u on u.id = ur.university_id
  left join public.colleges c on c.id = ur.college_id
  left join public.departments d on d.id = ur.department_id
  where ur.user_id = (select auth.uid()) and ur.is_active
  order by u.name, c.college_name nulls first, d.department_name nulls first, ur.role
$$;

create or replace function public.current_role_assignment_id()
returns uuid
language sql stable security definer
set search_path = public, pg_temp
as $$
  select nullif(
    coalesce(current_setting('request.headers', true), '{}')::jsonb ->> 'x-edutrack-role-id',
    ''
  )::uuid
$$;

create or replace function public.current_user_role()
returns public.user_role_type
language sql stable security definer
set search_path = public, pg_temp
as $$
  select ur.role
  from public.user_roles ur
  where ur.id = public.current_role_assignment_id()
    and ur.user_id = (select auth.uid())
    and ur.is_active
$$;

create or replace function public.current_app_role()
returns public.app_role
language sql stable security definer
set search_path = public, pg_temp
as $$
  select case public.current_user_role()
    when 'university_admin' then 'admin'::public.app_role
    when 'principal' then 'principal'::public.app_role
    when 'hod' then 'hod'::public.app_role
    when 'faculty' then 'faculty'::public.app_role
    else null
  end
$$;

create or replace function public.current_department_id()
returns uuid
language sql stable security definer
set search_path = public, pg_temp
as $$
  select ur.department_id
  from public.user_roles ur
  where ur.id = public.current_role_assignment_id()
    and ur.user_id = (select auth.uid())
    and ur.is_active
$$;

create or replace function public.current_college_id()
returns uuid
language sql stable security definer
set search_path = public, pg_temp
as $$
  select ur.college_id
  from public.user_roles ur
  where ur.id = public.current_role_assignment_id()
    and ur.user_id = (select auth.uid())
    and ur.is_active
$$;

create or replace function public.current_university_id()
returns uuid
language sql stable security definer
set search_path = public, pg_temp
as $$
  select ur.university_id
  from public.user_roles ur
  where ur.id = public.current_role_assignment_id()
    and ur.user_id = (select auth.uid())
    and ur.is_active
$$;

create or replace function public.is_institution_manager()
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.current_user_role() = 'university_admin', false)
$$;

create or replace function public.can_access_university(target_university_id uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    public.current_university_id() = target_university_id
    and public.current_user_role() in ('university_admin', 'principal', 'hod', 'faculty', 'student'),
    false
  )
$$;

create or replace function public.can_access_college(target_college_id uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    public.current_user_role() = 'university_admin'
      and exists (
        select 1 from public.colleges c
        where c.id = target_college_id and c.university_id = public.current_university_id()
      )
    or public.current_college_id() = target_college_id,
    false
  )
$$;

create or replace function public.can_access_department(target_department_id uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    exists (
      select 1 from public.departments d
      where d.id = target_department_id
        and (
          (public.current_user_role() = 'university_admin' and d.university_id = public.current_university_id())
          or (public.current_user_role() in ('principal', 'hod') and d.college_id = public.current_college_id()
            and (public.current_user_role() = 'principal' or d.id = public.current_department_id()))
          or (public.current_user_role() = 'faculty' and d.id = public.current_department_id())
          or (public.current_user_role() = 'student' and exists (
            select 1 from public.students s
            join public.classes c on c.id = s.class_id
            where s.profile_id = (select auth.uid()) and c.department_id = d.id
          ))
        )
    ),
    false
  )
$$;

create or replace function public.can_manage_department(target_department_id uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    exists (
      select 1 from public.departments d
      where d.id = target_department_id
        and (
          (public.current_user_role() = 'university_admin' and d.university_id = public.current_university_id())
          or (public.current_user_role() = 'principal' and d.college_id = public.current_college_id())
          or (public.current_user_role() = 'hod' and d.id = public.current_department_id())
        )
    ),
    false
  )
$$;

create or replace function public.can_access_timetable(target_timetable_id uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    exists (
      select 1 from public.timetables t
      join public.classes c on c.id = t.class_id
      where t.id = target_timetable_id
        and (
          public.can_manage_department(c.department_id)
          or (public.current_user_role() = 'faculty' and t.faculty_id = (select auth.uid()))
          or (public.current_user_role() = 'student' and exists (
            select 1 from public.students s
            where s.profile_id = (select auth.uid()) and s.class_id = t.class_id
          ))
        )
    ),
    false
  )
$$;

create or replace function public.can_access_class(target_class_id uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    exists (
      select 1 from public.classes c
      where c.id = target_class_id
        and (
          public.can_manage_department(c.department_id)
          or (public.current_user_role() = 'faculty' and exists (
            select 1 from public.timetables t
            where t.class_id = c.id and t.faculty_id = (select auth.uid())
          ))
          or (public.current_user_role() = 'student' and exists (
            select 1 from public.students s
            where s.class_id = c.id and s.profile_id = (select auth.uid())
          ))
        )
    ),
    false
  )
$$;

create or replace function public.can_access_subject(target_subject_id uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    exists (
      select 1 from public.subjects s
      where s.id = target_subject_id
        and (
          public.can_manage_department(s.department_id)
          or (public.current_user_role() = 'faculty' and exists (
            select 1 from public.timetables t
            where t.subject_id = s.id and t.faculty_id = (select auth.uid())
          ))
          or (public.current_user_role() = 'student' and exists (
            select 1 from public.timetables t
            join public.students st on st.class_id = t.class_id
            where t.subject_id = s.id and st.profile_id = (select auth.uid())
          ))
        )
    ),
    false
  )
$$;

create or replace function public.user_has_department_scope(
  target_user_id uuid,
  target_department_id uuid
)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.user_roles ur
    join public.departments d on d.id = target_department_id
    where ur.user_id = target_user_id
      and ur.is_active
      and (
        (ur.role = 'university_admin' and ur.university_id = d.university_id)
        or (ur.role = 'principal' and ur.college_id = d.college_id)
        or (ur.role in ('hod', 'faculty') and ur.department_id = d.id)
        or (ur.role = 'student' and exists (
          select 1 from public.students st
          join public.classes c on c.id = st.class_id
          where st.profile_id = target_user_id and c.department_id = d.id
        ))
      )
  )
$$;

create or replace function public.can_manage_user_role(
  target_role public.user_role_type,
  target_university_id uuid,
  target_college_id uuid,
  target_department_id uuid
)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (public.current_user_role() = 'university_admin'
      and target_university_id = public.current_university_id())
    or (public.current_user_role() = 'principal'
      and target_college_id = public.current_college_id()
      and target_role in ('hod', 'faculty', 'student')
      and (target_department_id is null or public.can_manage_department(target_department_id))),
    false
  )
$$;

create or replace function public.validate_timetable_department()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  class_department uuid;
  subject_department uuid;
  class_college uuid;
  subject_college uuid;
  class_university uuid;
  faculty_is_assigned boolean;
begin
  select department_id, college_id, university_id
    into class_department, class_college, class_university
  from public.departments
  where id = (select c.department_id from public.classes c where c.id = new.class_id);
  select department_id into subject_department from public.subjects where id = new.subject_id;
  select exists (
    select 1 from public.user_roles ur
    where ur.user_id = new.faculty_id and ur.role = 'faculty' and ur.is_active
      and ur.department_id = class_department and ur.college_id = class_college
      and ur.university_id = class_university
  ) into faculty_is_assigned;

  if class_department is null or subject_department is distinct from class_department or not faculty_is_assigned then
    raise exception 'Class, subject, and faculty membership must belong to the same department and college'
      using errcode = '23514';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('edutrack:faculty:' || new.weekday::text || ':' || new.faculty_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('edutrack:class:' || new.weekday::text || ':' || new.class_id::text, 0));
  if nullif(trim(new.room), '') is not null then
    perform pg_advisory_xact_lock(hashtextextended(
      'edutrack:room:' || new.weekday::text || ':' || lower(trim(new.room)), 0
    ));
  end if;
  if exists (
    select 1 from public.timetables t
    where t.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
      and t.weekday = new.weekday
      and (
        t.class_id = new.class_id
        or t.faculty_id = new.faculty_id
        or (nullif(trim(new.room), '') is not null and lower(trim(t.room)) = lower(trim(new.room)))
      )
      and t.start_time < new.end_time and new.start_time < t.end_time
  ) then
    raise exception 'Class, faculty, or room already has an overlapping lecture' using errcode = '23P01';
  end if;
  return new;
end
$$;

create or replace function public.attendance_department_summary(
  p_from date default null,
  p_to date default null,
  p_department_id uuid default null
)
returns table (
  department_id uuid,
  department_name text,
  lecture_count bigint,
  present_count bigint,
  absent_count bigint,
  late_count bigint,
  on_leave_count bigint
)
language sql stable
set search_path = public, pg_temp
as $$
  select d.id, d.department_name, count(distinct s.id),
    count(sa.id) filter (where sa.status = 'present'),
    count(sa.id) filter (where sa.status = 'absent'),
    count(sa.id) filter (where sa.status = 'late'),
    count(sa.id) filter (where sa.status = 'on_leave')
  from public.departments d
  left join public.classes c on c.department_id = d.id and c.is_active
  left join public.timetables t on t.class_id = c.id
  left join public.attendance_sessions s on s.timetable_id = t.id
    and (p_from is null or s.attendance_date >= p_from)
    and (p_to is null or s.attendance_date <= p_to)
  left join public.student_attendance sa on sa.attendance_session_id = s.id
  where (p_department_id is null or d.id = p_department_id)
    and public.can_access_department(d.id)
  group by d.id, d.department_name
  order by d.department_name
$$;

create or replace function public.attendance_report(
  p_from date default null,
  p_to date default null,
  p_class_id uuid default null
)
returns table (
  report_type text,
  entity_id uuid,
  entity_label text,
  lecture_count bigint,
  present_count bigint,
  absent_count bigint,
  late_count bigint,
  on_leave_count bigint
)
language sql stable
set search_path = public, pg_temp
as $$
  with records as (
    select sa.status, s.id as session_id, s.attendance_date,
      st.id as student_id, st.roll_number, st.full_name as student_name,
      t.faculty_id, f.full_name as faculty_name,
      t.subject_id, sub.code as subject_code, sub.name as subject_name
    from public.student_attendance sa
    join public.students st on st.id = sa.student_id
    join public.attendance_sessions s on s.id = sa.attendance_session_id
    join public.timetables t on t.id = s.timetable_id
    join public.subjects sub on sub.id = t.subject_id
    join public.profiles f on f.id = t.faculty_id
    where (p_from is null or s.attendance_date >= p_from)
      and (p_to is null or s.attendance_date <= p_to)
      and (p_class_id is null or t.class_id = p_class_id)
  ), grouped as (
    select 'student'::text as kind, student_id as id,
      roll_number || ' · ' || student_name as label,
      count(*) as lectures,
      count(*) filter (where status = 'present') as present,
      count(*) filter (where status = 'absent') as absent,
      count(*) filter (where status = 'late') as late,
      count(*) filter (where status = 'on_leave') as on_leave
    from records group by student_id, roll_number, student_name
    union all
    select 'faculty', faculty_id, faculty_name,
      count(distinct session_id),
      count(*) filter (where status = 'present'),
      count(*) filter (where status = 'absent'),
      count(*) filter (where status = 'late'),
      count(*) filter (where status = 'on_leave')
    from records group by faculty_id, faculty_name
    union all
    select 'subject', subject_id, subject_code || ' · ' || subject_name,
      count(distinct session_id),
      count(*) filter (where status = 'present'),
      count(*) filter (where status = 'absent'),
      count(*) filter (where status = 'late'),
      count(*) filter (where status = 'on_leave')
    from records group by subject_id, subject_code, subject_name
    union all
    select 'monthly', null::uuid, to_char(date_trunc('month', attendance_date), 'YYYY-MM'),
      count(distinct session_id),
      count(*) filter (where status = 'present'),
      count(*) filter (where status = 'absent'),
      count(*) filter (where status = 'late'),
      count(*) filter (where status = 'on_leave')
    from records group by date_trunc('month', attendance_date)
  )
  select kind, id, label, lectures, present, absent, late, on_leave
  from grouped
  where coalesce(public.current_user_role() <> 'student' or kind = 'student', false)
  order by kind, label
$$;

create or replace function public.review_attendance_correction(
  p_request_id uuid,
  p_decision public.correction_status,
  p_review_note text default null
)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  correction public.attendance_edit_requests%rowtype;
  old_status public.attendance_status;
  target_department uuid;
begin
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected' using errcode = '22023';
  end if;
  select * into correction
  from public.attendance_edit_requests where id = p_request_id and status = 'pending'
  for update;
  if correction.id is null then
    raise exception 'Pending correction request not found' using errcode = 'P0002';
  end if;
  select c.department_id into target_department
  from public.student_attendance sa
  join public.attendance_sessions s on s.id = sa.attendance_session_id
  join public.timetables t on t.id = s.timetable_id
  join public.classes c on c.id = t.class_id
  where sa.id = correction.student_attendance_id;
  if not public.can_manage_department(target_department) then
    raise exception 'You cannot review corrections for this department' using errcode = '42501';
  end if;

  select status into old_status from public.student_attendance where id = correction.student_attendance_id;
  if p_decision = 'approved' then
    insert into public.attendance_audit_logs(
      student_attendance_id, correction_request_id, actor_id, original_status, modified_status
    ) values (
      correction.student_attendance_id, correction.id, (select auth.uid()), old_status, correction.requested_status
    );
    update public.attendance_edit_requests
    set status = p_decision, reviewer_id = (select auth.uid()),
        review_note = p_review_note, reviewed_at = now()
    where id = correction.id;
    perform set_config('edutrack.correction_request_id', correction.id::text, true);
    update public.student_attendance set status = correction.requested_status
    where id = correction.student_attendance_id;
  else
    update public.attendance_edit_requests
    set status = p_decision, reviewer_id = (select auth.uid()),
        review_note = p_review_note, reviewed_at = now()
    where id = correction.id;
  end if;
  return correction.id;
end
$$;

create or replace function public.review_lesson_plan(
  p_lesson_plan_id uuid,
  p_decision text,
  p_rejection_reason text default null
)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  plan public.lesson_plans%rowtype;
  target_department uuid;
  next_status public.lesson_plan_status;
begin
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected' using errcode = '22023';
  end if;
  if p_decision = 'rejected' and length(trim(coalesce(p_rejection_reason, ''))) < 5 then
    raise exception 'A rejection reason of at least five characters is required' using errcode = '22023';
  end if;
  select * into plan from public.lesson_plans where id = p_lesson_plan_id for update;
  if plan.id is null or plan.status <> 'submitted' then
    raise exception 'Submitted lesson plan not found' using errcode = 'P0002';
  end if;
  select c.department_id into target_department
  from public.timetables t join public.classes c on c.id = t.class_id
  where t.id = plan.timetable_id;
  if not public.can_manage_department(target_department) then
    raise exception 'You cannot review lesson plans for this department' using errcode = '42501';
  end if;
  next_status := p_decision::public.lesson_plan_status;
  update public.lesson_plans
  set status = next_status,
      rejection_reason = case when next_status = 'rejected' then trim(p_rejection_reason) else null end,
      reviewed_by = (select auth.uid()), reviewed_at = now()
  where id = plan.id;
  insert into public.lesson_plan_audit_logs(lesson_plan_id, actor_id, from_status, to_status, note)
  values (plan.id, (select auth.uid()), plan.status, next_status, nullif(trim(p_rejection_reason), ''));
  return plan.id;
end
$$;

create or replace function public.create_notification_receipts()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  target public.departments%rowtype;
begin
  select * into target from public.departments where id = new.department_id;
  insert into public.notification_receipts(notification_id, user_id)
  select distinct new.id, ur.user_id
  from public.user_roles ur
  where ur.is_active
    and (
      (new.recipient_id is not null and ur.user_id = new.recipient_id
        and public.user_has_department_scope(ur.user_id, target.id))
      or (new.recipient_id is null and (
        (ur.role = 'university_admin' and ur.university_id = target.university_id)
        or (ur.role = 'principal' and ur.college_id = target.college_id)
        or (ur.role = 'hod' and ur.department_id = target.id)
        or (ur.role = 'faculty' and ur.department_id = target.id)
      ))
    )
  on conflict (notification_id, user_id) do nothing;
  return new;
end
$$;

drop policy if exists assignments_insert_scope on public.assignments;
drop policy if exists assignments_insert_scope on public.assignments;
create policy assignments_insert_scope on public.assignments
  for insert to authenticated with check (
    (
      public.current_user_role() = 'faculty'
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
        where c.id = assignments.class_id and public.can_manage_department(c.department_id)
      )
      and exists (
        select 1 from public.subjects s
        join public.departments d on d.id = s.department_id
        join public.user_roles faculty_role on faculty_role.user_id = assignments.faculty_id
          and faculty_role.role = 'faculty' and faculty_role.is_active
        where s.id = assignments.subject_id
          and d.id = (select c.department_id from public.classes c where c.id = assignments.class_id)
          and faculty_role.department_id = d.id
          and faculty_role.college_id = d.college_id
          and faculty_role.university_id = d.university_id
      )
    )
  );

drop policy if exists assignments_update_scope on public.assignments;
drop policy if exists assignments_update_scope on public.assignments;
create policy assignments_update_scope on public.assignments
  for update to authenticated
  using (
    (faculty_id = (select auth.uid()) and public.current_user_role() = 'faculty')
    or exists (
      select 1 from public.classes c
      where c.id = assignments.class_id and public.can_manage_department(c.department_id)
    )
  )
  with check (
    (
      faculty_id = (select auth.uid())
      and public.current_user_role() = 'faculty'
      and exists (
        select 1 from public.timetables t
        where t.class_id = assignments.class_id and t.subject_id = assignments.subject_id
          and t.faculty_id = (select auth.uid())
      )
    )
    or (
      exists (
        select 1 from public.classes c
        where c.id = assignments.class_id and public.can_manage_department(c.department_id)
      )
      and exists (
        select 1 from public.subjects s
        join public.departments d on d.id = s.department_id
        join public.user_roles faculty_role on faculty_role.user_id = assignments.faculty_id
          and faculty_role.role = 'faculty' and faculty_role.is_active
        where s.id = assignments.subject_id
          and d.id = (select c.department_id from public.classes c where c.id = assignments.class_id)
          and faculty_role.department_id = d.id
          and faculty_role.college_id = d.college_id
          and faculty_role.university_id = d.university_id
      )
    )
  );

drop policy if exists departments_read_authenticated on public.departments;
drop policy if exists departments_read_scope on public.departments;
drop policy if exists departments_read_scope on public.departments;
create policy departments_read_scope on public.departments
  for select to authenticated using (public.can_access_department(id));

drop policy if exists profiles_read_scope on public.profiles;
drop policy if exists profiles_read_scope on public.profiles;
create policy profiles_read_scope on public.profiles
  for select to authenticated using (
    id = (select auth.uid())
    or exists (
      select 1 from public.user_roles target_role
      where target_role.user_id = profiles.id and target_role.is_active
        and public.can_access_university(target_role.university_id)
        and (target_role.college_id is null or public.can_access_college(target_role.college_id))
    )
  );

drop policy if exists classes_read_scope on public.classes;
drop policy if exists classes_read_scope on public.classes;
create policy classes_read_scope on public.classes
  for select to authenticated using (public.can_access_class(id));

drop policy if exists subjects_read_scope on public.subjects;
drop policy if exists subjects_read_scope on public.subjects;
create policy subjects_read_scope on public.subjects
  for select to authenticated using (public.can_access_subject(id));

drop policy if exists students_read_scope on public.students;
drop policy if exists students_read_scope on public.students;
create policy students_read_scope on public.students
  for select to authenticated using (
    public.can_access_class(class_id)
    and (public.current_user_role() <> 'student' or profile_id = (select auth.uid()))
  );

drop policy if exists faculty_read_scope on public.faculty;
drop policy if exists faculty_manage_scope on public.faculty;
drop policy if exists faculty_read_scope on public.faculty;
create policy faculty_read_scope on public.faculty
  for select to authenticated using (
    public.is_institution_manager()
    or public.current_user_role() = 'principal' and public.can_access_college(
      (select d.college_id from public.profiles p
       join public.user_roles ur on ur.user_id = p.id and ur.role = 'faculty' and ur.is_active
       join public.departments d on d.id = ur.department_id
       where p.id = faculty.profile_id limit 1)
    )
    or public.current_user_role() = 'hod' and exists (
      select 1 from public.user_roles ur
      where ur.user_id = faculty.profile_id and ur.role = 'faculty'
        and ur.is_active and ur.department_id = public.current_department_id()
    )
    or profile_id = (select auth.uid())
  );
drop policy if exists faculty_manage_scope on public.faculty;
create policy faculty_manage_scope on public.faculty
  for all to authenticated
  using (
    public.is_institution_manager()
    or exists (
      select 1 from public.user_roles ur
      where ur.user_id = faculty.profile_id and ur.role = 'faculty' and ur.is_active
        and public.can_manage_department(ur.department_id)
    )
  )
  with check (
    public.is_institution_manager()
    or exists (
      select 1 from public.user_roles ur
      where ur.user_id = faculty.profile_id and ur.role = 'faculty' and ur.is_active
        and public.can_manage_department(ur.department_id)
    )
  );

drop policy if exists attendance_read_scope on public.student_attendance;
drop policy if exists attendance_read_scope on public.student_attendance;
create policy attendance_read_scope on public.student_attendance
  for select to authenticated using (
    exists (
      select 1 from public.attendance_sessions s
      where s.id = student_attendance.attendance_session_id
        and public.can_access_timetable(s.timetable_id)
    )
    and (public.current_user_role() <> 'student' or exists (
      select 1 from public.students st
      where st.id = student_attendance.student_id and st.profile_id = (select auth.uid())
    ))
  );

drop policy if exists faculty_attendance_read_scope on public.faculty_attendance;
drop policy if exists faculty_attendance_read_scope on public.faculty_attendance;
create policy faculty_attendance_read_scope on public.faculty_attendance
  for select to authenticated using (
    public.is_institution_manager()
    or faculty_id = (select auth.uid())
    or public.current_user_role() = 'principal' and exists (
      select 1 from public.user_roles ur
      where ur.user_id = faculty_attendance.faculty_id and ur.role = 'faculty'
        and ur.is_active and ur.college_id = public.current_college_id()
    )
    or public.current_user_role() = 'hod' and exists (
      select 1 from public.user_roles ur
      where ur.user_id = faculty_attendance.faculty_id and ur.role = 'faculty'
        and ur.is_active and ur.department_id = public.current_department_id()
    )
  );

drop policy if exists lesson_plans_read_scope on public.lesson_plans;
drop policy if exists lesson_plans_read_scope on public.lesson_plans;
create policy lesson_plans_read_scope on public.lesson_plans
  for select to authenticated using (
    faculty_id = (select auth.uid())
    or exists (
      select 1 from public.timetables t join public.classes c on c.id = t.class_id
      where t.id = lesson_plans.timetable_id and public.can_manage_department(c.department_id)
    )
  );

drop policy if exists lesson_plan_audit_read_scope on public.lesson_plan_audit_logs;
drop policy if exists lesson_plan_audit_read_scope on public.lesson_plan_audit_logs;
create policy lesson_plan_audit_read_scope on public.lesson_plan_audit_logs
  for select to authenticated using (
    exists (
      select 1 from public.lesson_plans p
      join public.timetables t on t.id = p.timetable_id
      join public.classes c on c.id = t.class_id
      where p.id = lesson_plan_audit_logs.lesson_plan_id
        and (p.faculty_id = (select auth.uid()) or public.can_manage_department(c.department_id))
    )
  );

drop policy if exists notifications_read_scope on public.notifications;
drop policy if exists notifications_read_scope on public.notifications;
create policy notifications_read_scope on public.notifications
  for select to authenticated using (
    recipient_id = (select auth.uid())
    or (recipient_id is null and public.can_access_department(department_id))
  );

drop policy if exists notifications_send_scope on public.notifications;
drop policy if exists notifications_send_scope on public.notifications;
create policy notifications_send_scope on public.notifications
  for insert to authenticated with check (
    sender_id = (select auth.uid())
    and public.can_manage_department(department_id)
    and (
      recipient_id is null
      or public.user_has_department_scope(recipient_id, department_id)
    )
  );

drop policy if exists correction_read_scope on public.attendance_edit_requests;
drop policy if exists correction_read_scope on public.attendance_edit_requests;
create policy correction_read_scope on public.attendance_edit_requests
  for select to authenticated using (
    requester_id = (select auth.uid())
    or exists (
      select 1
      from public.student_attendance sa
      join public.attendance_sessions s on s.id = sa.attendance_session_id
      join public.timetables t on t.id = s.timetable_id
      join public.classes c on c.id = t.class_id
      where sa.id = attendance_edit_requests.student_attendance_id
        and public.can_manage_department(c.department_id)
    )
  );

drop policy if exists audit_read_scope on public.attendance_audit_logs;
drop policy if exists audit_read_scope on public.attendance_audit_logs;
create policy audit_read_scope on public.attendance_audit_logs
  for select to authenticated using (
    exists (
      select 1
      from public.student_attendance sa
      join public.attendance_sessions s on s.id = sa.attendance_session_id
      join public.timetables t on t.id = s.timetable_id
      join public.classes c on c.id = t.class_id
      where sa.id = attendance_audit_logs.student_attendance_id
        and public.can_manage_department(c.department_id)
    )
  );

drop policy if exists universities_read_scope on public.universities;
create policy universities_read_scope on public.universities
  for select to authenticated using (
    public.can_access_university(id)
    or exists (
      select 1 from public.user_roles own_role
      where own_role.user_id = (select auth.uid())
        and own_role.university_id = universities.id and own_role.is_active
    )
  );
drop policy if exists universities_manage_scope on public.universities;
create policy universities_manage_scope on public.universities
  for all to authenticated
  using (public.current_user_role() = 'university_admin' and id = public.current_university_id())
  with check (public.current_user_role() = 'university_admin' and id = public.current_university_id());

drop policy if exists colleges_read_scope on public.colleges;
create policy colleges_read_scope on public.colleges
  for select to authenticated using (
    public.can_access_college(id)
    or exists (
      select 1 from public.user_roles own_role
      where own_role.user_id = (select auth.uid())
        and own_role.college_id = colleges.id and own_role.is_active
    )
  );
drop policy if exists colleges_manage_scope on public.colleges;
create policy colleges_manage_scope on public.colleges
  for all to authenticated
  using (public.current_user_role() = 'university_admin' and university_id = public.current_university_id())
  with check (public.current_user_role() = 'university_admin' and university_id = public.current_university_id());

drop policy if exists academic_years_read_scope on public.academic_years;
create policy academic_years_read_scope on public.academic_years
  for select to authenticated using (public.can_access_college(college_id));
drop policy if exists academic_years_manage_scope on public.academic_years;
create policy academic_years_manage_scope on public.academic_years
  for all to authenticated
  using (
    public.current_user_role() = 'university_admin' and university_id = public.current_university_id()
    or public.current_user_role() = 'principal' and college_id = public.current_college_id()
  )
  with check (
    public.current_user_role() = 'university_admin' and university_id = public.current_university_id()
    or public.current_user_role() = 'principal' and college_id = public.current_college_id()
  );

drop policy if exists departments_manage_scope on public.departments;
create policy departments_manage_scope on public.departments
  for all to authenticated
  using (
    public.current_user_role() = 'university_admin'
    and university_id = public.current_university_id()
  )
  with check (
    public.current_user_role() = 'university_admin'
    and university_id = public.current_university_id()
  );

alter table public.universities disable row level security;
alter table public.universities enable row level security;
alter table public.colleges disable row level security;
alter table public.colleges enable row level security;
alter table public.user_roles disable row level security;
alter table public.user_roles enable row level security;
alter table public.academic_years disable row level security;
alter table public.academic_years enable row level security;

drop policy if exists user_roles_read_scope on public.user_roles;
create policy user_roles_read_scope on public.user_roles
  for select to authenticated using (
    user_id = (select auth.uid())
    or (
      public.can_access_university(university_id)
      and (college_id is null or public.can_access_college(college_id))
    )
  );
drop policy if exists user_roles_manage_scope on public.user_roles;
create policy user_roles_manage_scope on public.user_roles
  for all to authenticated
  using (public.can_manage_user_role(role, university_id, college_id, department_id))
  with check (public.can_manage_user_role(role, university_id, college_id, department_id));

grant select on public.universities, public.colleges, public.user_roles, public.academic_years to authenticated;
grant insert, update, delete on public.universities, public.colleges, public.academic_years,
  public.departments, public.user_roles to authenticated;
grant execute on function public.current_role_assignment_id() to authenticated;
grant execute on function public.current_user_role() to authenticated;
grant execute on function public.list_my_role_assignments() to authenticated;
grant execute on function public.current_college_id() to authenticated;
grant execute on function public.current_university_id() to authenticated;
grant execute on function public.can_access_university(uuid) to authenticated;
grant execute on function public.can_access_college(uuid) to authenticated;
grant execute on function public.can_access_department(uuid) to authenticated;
grant execute on function public.user_has_department_scope(uuid, uuid) to authenticated;
grant execute on function public.can_manage_user_role(public.user_role_type, uuid, uuid, uuid) to authenticated;

revoke all on function public.current_role_assignment_id() from public;
revoke all on function public.current_user_role() from public;
revoke all on function public.list_my_role_assignments() from public;
revoke all on function public.current_college_id() from public;
revoke all on function public.current_university_id() from public;
revoke all on function public.can_access_university(uuid) from public;
revoke all on function public.can_access_college(uuid) from public;
revoke all on function public.can_access_department(uuid) from public;
revoke all on function public.user_has_department_scope(uuid, uuid) from public;
revoke all on function public.can_manage_user_role(public.user_role_type, uuid, uuid, uuid) from public;
