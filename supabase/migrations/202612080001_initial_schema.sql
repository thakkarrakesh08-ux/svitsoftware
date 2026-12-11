create extension if not exists pgcrypto;

do $$
begin
  if not exists (select 1 from pg_type where typname = 'app_role') then
    create type public.app_role as enum ('admin', 'principal', 'hod', 'faculty');
  end if;
  if not exists (select 1 from pg_type where typname = 'attendance_status') then
    create type public.attendance_status as enum ('present', 'absent', 'late', 'on_leave');
  end if;
  if not exists (select 1 from pg_type where typname = 'correction_status') then
    create type public.correction_status as enum ('pending', 'approved', 'rejected');
  end if;
end
$$;

create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  code text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role public.app_role not null,
  department_id uuid references public.departments(id),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint profile_department_required check (role not in ('hod', 'faculty') or department_id is not null)
);
create index if not exists profiles_department_idx on public.profiles(department_id, role);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, full_name, role, is_active)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.email, 'User'),
    'admin',
    true
  )
  on conflict (id) do nothing;
  return new;
end
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.departments(id),
  name text not null,
  semester smallint not null check (semester between 1 and 12),
  division text not null,
  is_active boolean not null default true,
  unique (department_id, name, semester, division)
);

create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.departments(id),
  code text not null,
  name text not null,
  is_active boolean not null default true,
  unique (department_id, code)
);

create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id),
  roll_number text not null,
  full_name text not null,
  enrollment_number text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (class_id, roll_number),
  unique (enrollment_number)
);
create index if not exists students_class_active_idx on public.students(class_id, is_active, roll_number);

create table if not exists public.faculty (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  employee_number text not null unique
);

create table if not exists public.timetables (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id),
  subject_id uuid not null references public.subjects(id),
  faculty_id uuid not null references public.faculty(profile_id),
  weekday smallint not null check (weekday between 1 and 7),
  lecture_number smallint not null check (lecture_number > 0),
  start_time time not null,
  end_time time not null,
  room text,
  created_at timestamptz not null default now(),
  constraint timetable_time_order check (end_time > start_time),
  unique (class_id, weekday, lecture_number)
);
create index if not exists timetables_faculty_weekday_idx on public.timetables(faculty_id, weekday, start_time);

create table if not exists public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  timetable_id uuid not null references public.timetables(id),
  attendance_date date not null,
  submitted_by uuid not null references public.profiles(id),
  submitted_at timestamptz not null default now(),
  unique (timetable_id, attendance_date)
);

create table if not exists public.student_attendance (
  id uuid primary key default gen_random_uuid(),
  attendance_session_id uuid not null references public.attendance_sessions(id),
  student_id uuid not null references public.students(id),
  status public.attendance_status not null,
  created_at timestamptz not null default now(),
  unique (attendance_session_id, student_id)
);
create index if not exists student_attendance_student_idx on public.student_attendance(student_id, attendance_session_id);

create table if not exists public.attendance_edit_requests (
  id uuid primary key default gen_random_uuid(),
  student_attendance_id uuid not null references public.student_attendance(id),
  requester_id uuid not null references public.profiles(id),
  requested_status public.attendance_status not null,
  reason text not null check (length(trim(reason)) >= 5),
  status public.correction_status not null default 'pending',
  reviewer_id uuid references public.profiles(id),
  review_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create unique index if not exists attendance_one_pending_correction_idx
  on public.attendance_edit_requests(student_attendance_id) where status = 'pending';

create table if not exists public.attendance_audit_logs (
  id uuid primary key default gen_random_uuid(),
  student_attendance_id uuid not null references public.student_attendance(id),
  correction_request_id uuid not null unique references public.attendance_edit_requests(id),
  actor_id uuid not null references public.profiles(id),
  original_status public.attendance_status not null,
  modified_status public.attendance_status not null,
  created_at timestamptz not null default now()
);
create index if not exists attendance_audit_student_idx on public.attendance_audit_logs(student_attendance_id, created_at desc);
create index if not exists attendance_sessions_date_idx on public.attendance_sessions(attendance_date desc);
create index if not exists timetables_subject_idx on public.timetables(subject_id, faculty_id);

create or replace function public.current_app_role()
returns public.app_role
language sql stable security definer
set search_path = public, pg_temp
as $$
  select role from public.profiles where id = (select auth.uid()) and is_active
$$;

create or replace function public.current_department_id()
returns uuid
language sql stable security definer
set search_path = public, pg_temp
as $$
  select department_id from public.profiles where id = (select auth.uid()) and is_active
$$;

create or replace function public.is_institution_manager()
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.current_app_role() in ('admin', 'principal'), false)
$$;

create or replace function public.can_manage_department(target_department_id uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    public.is_institution_manager()
    or (public.current_app_role() = 'hod' and public.current_department_id() = target_department_id),
    false
  )
$$;

create or replace function public.can_access_timetable(target_timetable_id uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    public.is_institution_manager()
    or exists (
      select 1
      from public.timetables t
      join public.classes c on c.id = t.class_id
      where t.id = target_timetable_id
        and (
          (public.current_app_role() = 'hod' and c.department_id = public.current_department_id())
          or (public.current_app_role() = 'faculty' and t.faculty_id = (select auth.uid()))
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
    public.is_institution_manager()
    or exists (
      select 1 from public.classes c
      where c.id = target_class_id and c.department_id = public.current_department_id()
        and public.current_app_role() = 'hod'
    )
    or exists (
      select 1 from public.timetables t
      where t.class_id = target_class_id and t.faculty_id = (select auth.uid())
        and public.current_app_role() = 'faculty'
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
    public.is_institution_manager()
    or exists (
      select 1 from public.subjects s
      where s.id = target_subject_id and s.department_id = public.current_department_id()
        and public.current_app_role() = 'hod'
    )
    or exists (
      select 1 from public.timetables t
      where t.subject_id = target_subject_id and t.faculty_id = (select auth.uid())
        and public.current_app_role() = 'faculty'
    ),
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
  faculty_department uuid;
  faculty_role public.app_role;
begin
  select department_id into class_department from public.classes where id = new.class_id;
  select department_id into subject_department from public.subjects where id = new.subject_id;
  select department_id, role into faculty_department, faculty_role from public.profiles where id = new.faculty_id;
  if class_department is null or subject_department is null or faculty_department is null
     or faculty_role is distinct from 'faculty'::public.app_role
     or class_department <> subject_department or class_department <> faculty_department then
    raise exception 'Class, subject, and faculty must belong to the same department' using errcode = '23514';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('edutrack:faculty:' || new.weekday::text || ':' || new.faculty_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('edutrack:class:' || new.weekday::text || ':' || new.class_id::text, 0));
  if exists (
    select 1 from public.timetables t
    where t.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
      and t.weekday = new.weekday
      and (t.class_id = new.class_id or t.faculty_id = new.faculty_id)
      and t.start_time < new.end_time and new.start_time < t.end_time
  ) then
    raise exception 'Class or faculty already has an overlapping lecture' using errcode = '23P01';
  end if;
  return new;
end
$$;
drop trigger if exists timetable_department_guard on public.timetables;
create trigger timetable_department_guard
  before insert or update on public.timetables
  for each row execute function public.validate_timetable_department();

create or replace function public.prevent_attendance_mutation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  correction_id text;
begin
  if tg_op = 'UPDATE' then
    correction_id := current_setting('edutrack.correction_request_id', true);
    if correction_id is not null and exists (
      select 1
      from public.attendance_edit_requests r
      where r.id = correction_id::uuid
        and r.student_attendance_id = old.id
        and r.status = 'approved'
        and r.reviewer_id = (select auth.uid())
        and r.requested_status = new.status
    ) then
      return new;
    end if;
  end if;
  raise exception 'Submitted attendance is immutable; use an approved correction request'
    using errcode = '42501';
end
$$;
drop trigger if exists attendance_immutable on public.student_attendance;
create trigger attendance_immutable
  before update or delete on public.student_attendance
  for each row execute function public.prevent_attendance_mutation();

create or replace function public.prevent_session_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Submitted attendance sessions are immutable'
    using errcode = '42501';
end
$$;
drop trigger if exists attendance_session_immutable on public.attendance_sessions;
create trigger attendance_session_immutable
  before update or delete on public.attendance_sessions
  for each row execute function public.prevent_session_mutation();

create or replace function public.submit_attendance(
  p_timetable_id uuid,
  p_attendance_date date,
  p_records jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  result_id uuid;
  caller_role public.app_role;
  timetable_class uuid;
  roster_count bigint;
  record_count bigint;
begin
  select role into caller_role
  from public.profiles
  where id = (select auth.uid()) and is_active;
  if caller_role <> 'faculty' then
    raise exception 'Only active faculty can submit attendance' using errcode = '42501';
  end if;

  select class_id into timetable_class
  from public.timetables
  where id = p_timetable_id and faculty_id = (select auth.uid());
  if timetable_class is null then
    raise exception 'The lecture is not assigned to this faculty member' using errcode = '42501';
  end if;
  if p_attendance_date > current_date then
    raise exception 'Attendance cannot be submitted for a future date' using errcode = '22023';
  end if;
  if p_records is null or jsonb_typeof(p_records) is distinct from 'array' then
    raise exception 'Attendance records must be a non-empty array' using errcode = '22023';
  end if;
  if jsonb_array_length(p_records) = 0 then
    raise exception 'Attendance records must be a non-empty array' using errcode = '22023';
  end if;

  select count(*) into record_count from jsonb_to_recordset(p_records) as r(student_id uuid, status text);
  if record_count <> jsonb_array_length(p_records)
     or exists (
       select 1 from jsonb_to_recordset(p_records) as r(student_id uuid, status text)
       where r.student_id is null or r.status is null or r.status not in ('present', 'absent', 'late', 'on_leave')
     )
     or exists (
       select student_id from jsonb_to_recordset(p_records) as r(student_id uuid, status text)
       group by student_id having count(*) > 1
     )
     or exists (
       select 1 from jsonb_to_recordset(p_records) as r(student_id uuid, status text)
       left join public.students s on s.id = r.student_id
       where s.id is null or s.class_id <> timetable_class or not s.is_active
     ) then
    raise exception 'Attendance roster contains invalid or duplicate students/statuses' using errcode = '22023';
  end if;

  select count(*) into roster_count
  from public.students where class_id = timetable_class and is_active;
  if roster_count <> record_count then
    raise exception 'Attendance must include every active student exactly once' using errcode = '22023';
  end if;

  insert into public.attendance_sessions(timetable_id, attendance_date, submitted_by)
  values (p_timetable_id, p_attendance_date, (select auth.uid()))
  returning id into result_id;

  insert into public.student_attendance(attendance_session_id, student_id, status)
  select result_id, r.student_id, r.status::public.attendance_status
  from jsonb_to_recordset(p_records) as r(student_id uuid, status text);

  return result_id;
end
$$;

create or replace function public.request_attendance_correction(
  p_student_attendance_id uuid,
  p_requested_status public.attendance_status,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  result_id uuid;
begin
  if not exists (
    select 1
    from public.student_attendance sa
    join public.attendance_sessions s on s.id = sa.attendance_session_id
    join public.timetables t on t.id = s.timetable_id
    where sa.id = p_student_attendance_id and t.faculty_id = (select auth.uid())
  ) then
    raise exception 'Only the assigned faculty may request a correction' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.student_attendance
    where id = p_student_attendance_id and status = p_requested_status
  ) then
    raise exception 'The requested status is already recorded' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then
    raise exception 'A correction reason of at least five characters is required' using errcode = '22023';
  end if;
  insert into public.attendance_edit_requests(student_attendance_id, requester_id, requested_status, reason)
  values (p_student_attendance_id, (select auth.uid()), p_requested_status, trim(p_reason))
  returning id into result_id;
  return result_id;
end
$$;

create or replace function public.review_attendance_correction(
  p_request_id uuid,
  p_decision public.correction_status,
  p_review_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  correction public.attendance_edit_requests%rowtype;
  old_status public.attendance_status;
  department_id uuid;
begin
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected' using errcode = '22023';
  end if;
  select * into correction
  from public.attendance_edit_requests
  where id = p_request_id and status = 'pending'
  for update;
  if correction.id is null then
    raise exception 'Pending correction request not found' using errcode = 'P0002';
  end if;

  select c.department_id into department_id
  from public.student_attendance sa
  join public.attendance_sessions s on s.id = sa.attendance_session_id
  join public.timetables t on t.id = s.timetable_id
  join public.classes c on c.id = t.class_id
  where sa.id = correction.student_attendance_id;

  if not (
    public.is_institution_manager()
    or (public.current_app_role() = 'hod' and public.current_department_id() = department_id)
  ) then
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
    set status = p_decision,
        reviewer_id = (select auth.uid()),
        review_note = p_review_note,
        reviewed_at = now()
    where id = correction.id;
    perform set_config('edutrack.correction_request_id', correction.id::text, true);
    update public.student_attendance
    set status = correction.requested_status
    where id = correction.student_attendance_id;
  else
    update public.attendance_edit_requests
    set status = p_decision,
        reviewer_id = (select auth.uid()),
        review_note = p_review_note,
        reviewed_at = now()
    where id = correction.id;
  end if;

  return correction.id;
end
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
  order by kind, label
$$;

alter table public.departments disable row level security;
alter table public.departments enable row level security;
alter table public.profiles disable row level security;
alter table public.profiles enable row level security;
alter table public.classes disable row level security;
alter table public.classes enable row level security;
alter table public.subjects disable row level security;
alter table public.subjects enable row level security;
alter table public.students disable row level security;
alter table public.students enable row level security;
alter table public.faculty disable row level security;
alter table public.faculty enable row level security;
alter table public.timetables disable row level security;
alter table public.timetables enable row level security;
alter table public.attendance_sessions disable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.student_attendance disable row level security;
alter table public.student_attendance enable row level security;
alter table public.attendance_edit_requests disable row level security;
alter table public.attendance_edit_requests enable row level security;
alter table public.attendance_audit_logs disable row level security;
alter table public.attendance_audit_logs enable row level security;

drop policy if exists departments_read_authenticated on public.departments;
create policy departments_read_authenticated on public.departments
  for select to authenticated using (true);

drop policy if exists profiles_read_scope on public.profiles;
create policy profiles_read_scope on public.profiles
  for select to authenticated using (
    id = (select auth.uid())
    or public.is_institution_manager()
    or (department_id = public.current_department_id())
  );

drop policy if exists classes_read_scope on public.classes;
create policy classes_read_scope on public.classes
  for select to authenticated using (public.can_access_class(id));
drop policy if exists classes_manage_scope on public.classes;
create policy classes_manage_scope on public.classes
  for all to authenticated
  using (public.can_manage_department(department_id))
  with check (public.can_manage_department(department_id));

drop policy if exists subjects_read_scope on public.subjects;
create policy subjects_read_scope on public.subjects
  for select to authenticated using (public.can_access_subject(id));
drop policy if exists subjects_manage_scope on public.subjects;
create policy subjects_manage_scope on public.subjects
  for all to authenticated
  using (public.can_manage_department(department_id))
  with check (public.can_manage_department(department_id));

drop policy if exists students_read_scope on public.students;
create policy students_read_scope on public.students
  for select to authenticated using (public.can_access_class(class_id));
drop policy if exists students_manage_scope on public.students;
create policy students_manage_scope on public.students
  for insert to authenticated with check (
    exists (select 1 from public.classes c where c.id = students.class_id and public.can_manage_department(c.department_id))
  );

drop policy if exists faculty_read_scope on public.faculty;
create policy faculty_read_scope on public.faculty
  for select to authenticated using (
    public.is_institution_manager()
    or profile_id = (select auth.uid())
    or exists (
      select 1 from public.profiles p
      where p.id = faculty.profile_id and p.department_id = public.current_department_id()
    )
  );
drop policy if exists faculty_manage_scope on public.faculty;
create policy faculty_manage_scope on public.faculty
  for all to authenticated
  using (
    public.is_institution_manager()
    or exists (select 1 from public.profiles p where p.id = faculty.profile_id and public.can_manage_department(p.department_id))
  )
  with check (
    public.is_institution_manager()
    or exists (select 1 from public.profiles p where p.id = faculty.profile_id and public.can_manage_department(p.department_id))
  );

drop policy if exists timetables_read_scope on public.timetables;
create policy timetables_read_scope on public.timetables
  for select to authenticated using (public.can_access_timetable(id));
drop policy if exists timetables_manage_scope on public.timetables;
create policy timetables_manage_scope on public.timetables
  for all to authenticated
  using (
    exists (select 1 from public.classes c where c.id = timetables.class_id and public.can_manage_department(c.department_id))
  )
  with check (
    exists (select 1 from public.classes c where c.id = timetables.class_id and public.can_manage_department(c.department_id))
  );

drop policy if exists sessions_read_scope on public.attendance_sessions;
create policy sessions_read_scope on public.attendance_sessions
  for select to authenticated using (public.can_access_timetable(timetable_id));
drop policy if exists attendance_read_scope on public.student_attendance;
create policy attendance_read_scope on public.student_attendance
  for select to authenticated using (
    exists (
      select 1 from public.attendance_sessions s
      where s.id = student_attendance.attendance_session_id and public.can_access_timetable(s.timetable_id)
    )
  );
drop policy if exists correction_read_scope on public.attendance_edit_requests;
create policy correction_read_scope on public.attendance_edit_requests
  for select to authenticated using (
    requester_id = (select auth.uid())
    or public.is_institution_manager()
    or exists (
      select 1
      from public.student_attendance sa
      join public.attendance_sessions s on s.id = sa.attendance_session_id
      join public.timetables t on t.id = s.timetable_id
      join public.classes c on c.id = t.class_id
      where sa.id = attendance_edit_requests.student_attendance_id
        and c.department_id = public.current_department_id()
        and public.current_app_role() = 'hod'
    )
  );
drop policy if exists audit_read_scope on public.attendance_audit_logs;
create policy audit_read_scope on public.attendance_audit_logs
  for select to authenticated using (
    public.is_institution_manager()
    or (public.current_app_role() = 'hod' and exists (
      select 1
      from public.student_attendance sa
      join public.attendance_sessions s on s.id = sa.attendance_session_id
      join public.timetables t on t.id = s.timetable_id
      join public.classes c on c.id = t.class_id
      where sa.id = attendance_audit_logs.student_attendance_id
        and c.department_id = public.current_department_id()
    ))
  );

revoke all on function public.current_app_role() from public;
revoke all on function public.current_department_id() from public;
revoke all on function public.is_institution_manager() from public;
revoke all on function public.can_manage_department(uuid) from public;
revoke all on function public.can_access_timetable(uuid) from public;
revoke all on function public.can_access_class(uuid) from public;
revoke all on function public.can_access_subject(uuid) from public;
revoke all on function public.submit_attendance(uuid, date, jsonb) from public;
revoke all on function public.request_attendance_correction(uuid, public.attendance_status, text) from public;
revoke all on function public.review_attendance_correction(uuid, public.correction_status, text) from public;
revoke all on function public.attendance_report(date, date, uuid) from public;
grant execute on function public.current_app_role() to authenticated;
grant execute on function public.current_department_id() to authenticated;
grant execute on function public.is_institution_manager() to authenticated;
grant execute on function public.can_manage_department(uuid) to authenticated;
grant execute on function public.can_access_timetable(uuid) to authenticated;
grant execute on function public.can_access_class(uuid) to authenticated;
grant execute on function public.can_access_subject(uuid) to authenticated;
grant execute on function public.submit_attendance(uuid, date, jsonb) to authenticated;
grant execute on function public.request_attendance_correction(uuid, public.attendance_status, text) to authenticated;
grant execute on function public.review_attendance_correction(uuid, public.correction_status, text) to authenticated;
grant execute on function public.attendance_report(date, date, uuid) to authenticated;

grant select on public.departments, public.profiles, public.classes, public.subjects,
  public.students, public.faculty, public.timetables, public.attendance_sessions,
  public.student_attendance, public.attendance_edit_requests, public.attendance_audit_logs
to authenticated;
grant insert on public.students to authenticated;
grant insert, update, delete on public.classes, public.subjects, public.faculty, public.timetables to authenticated;
