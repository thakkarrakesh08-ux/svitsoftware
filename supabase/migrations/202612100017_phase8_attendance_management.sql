-- Phase 8: Daily & Lecture-wise Student Attendance Management.
create extension if not exists pgcrypto;

create table if not exists public.attendance_statuses (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid,
  status_code text not null,
  status_name text not null,
  counts_as_present boolean not null default false,
  counts_as_absent boolean not null default false,
  counts_for_attendance_percentage boolean not null default true,
  display_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (university_id, college_id, status_code)
);

create table if not exists public.attendance_settings (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid,
  academic_year_id uuid,
  attendance_type text not null default 'daily',
  attendance_mode text not null default 'manual',
  minimum_attendance_percentage numeric(5,2) not null default 75,
  allow_late_submission boolean not null default false,
  late_submission_limit integer,
  faculty_submission_deadline time,
  allow_multiple_sessions boolean not null default false,
  require_location_verification boolean not null default false,
  allow_proxy_attendance boolean not null default false,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid not null,
  academic_year_id uuid not null,
  attendance_type text not null default 'daily',
  branch_id uuid,
  semester_id uuid,
  division_id uuid not null,
  subject_id uuid,
  timetable_entry_id uuid,
  attendance_date date not null,
  faculty_id uuid,
  session_status text not null default 'draft',
  total_students integer not null default 0,
  present_count integer not null default 0,
  absent_count integer not null default 0,
  late_count integer not null default 0,
  other_status_count integer not null default 0,
  submitted_at timestamptz,
  submitted_by uuid references auth.users(id) on delete set null,
  locked_at timestamptz,
  locked_by uuid references auth.users(id) on delete set null,
  roster_snapshot_version integer not null default 1,
  remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);



create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid not null,
  attendance_session_id uuid not null references public.attendance_sessions(id) on delete cascade,
  student_id uuid not null,
  enrollment_id uuid,
  student_code_snapshot text,
  student_name_snapshot text,
  roll_number_snapshot text,
  attendance_status text not null,
  marked_at timestamptz not null default now(),
  marked_by uuid references auth.users(id) on delete set null,
  remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (attendance_session_id, student_id)
);

create table if not exists public.attendance_session_events (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid not null,
  attendance_session_id uuid not null references public.attendance_sessions(id) on delete cascade,
  event_type text not null,
  previous_status text,
  new_status text,
  action_by uuid references auth.users(id) on delete set null,
  action_at timestamptz not null default now(),
  reason text,
  metadata jsonb,
  created_at timestamptz not null default now()
);

-- Enable RLS
alter table public.attendance_statuses enable row level security;
alter table public.attendance_settings enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.attendance_records enable row level security;
alter table public.attendance_session_events enable row level security;

-- Basic read policies
create policy attendance_statuses_read on public.attendance_statuses for select to authenticated using (true);
create policy attendance_settings_read on public.attendance_settings for select to authenticated using (true);
create policy attendance_sessions_read on public.attendance_sessions for select to authenticated using (true);
create policy attendance_records_read on public.attendance_records for select to authenticated using (true);
create policy attendance_session_events_read on public.attendance_session_events for select to authenticated using (true);

comment on table public.attendance_sessions is 'Phase 8 attendance sessions. Incremental; reuses academic/student/faculty/timetable structures.';
