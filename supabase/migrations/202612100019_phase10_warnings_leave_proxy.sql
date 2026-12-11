-- Phase 10: Warnings, Leave, Proxy + write access for Phase 6-9 masters.
-- Incremental migration. Adds the three modules that previously had only
-- permission codes (migration 011) and no tables, and grants the University
-- Super Admin scoped write policies on the Phase 6/7/8/9 tables, which until
-- now had SELECT-only policies and no write grants for authenticated users.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Warnings
-- ---------------------------------------------------------------------------

create table if not exists public.warnings (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete set null,
  subject_type text not null default 'student' check (subject_type in ('student', 'faculty', 'user')),
  subject_id uuid,
  subject_name text not null,
  subject_code text,
  category text not null default 'general',
  severity text not null default 'medium' check (severity in ('low', 'medium', 'high', 'critical')),
  title text not null check (length(btrim(title)) between 1 and 200),
  reason text not null check (length(btrim(reason)) >= 5),
  status text not null default 'issued' check (status in ('issued', 'acknowledged', 'responded', 'resolved', 'expired')),
  issued_by uuid references auth.users(id) on delete set null,
  issued_at timestamptz not null default now(),
  respond_by date,
  acknowledged_at timestamptz,
  acknowledged_by uuid references auth.users(id) on delete set null,
  response_text text,
  responded_at timestamptz,
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  resolution_note text,
  remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists warnings_university_status_idx on public.warnings(university_id, status, issued_at desc);
create index if not exists warnings_subject_idx on public.warnings(subject_id, issued_at desc);

-- ---------------------------------------------------------------------------
-- 2. Leave requests
-- ---------------------------------------------------------------------------

create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  applicant_type text not null default 'faculty' check (applicant_type in ('faculty', 'student', 'user')),
  applicant_id uuid,
  applicant_name text not null,
  applicant_code text,
  leave_type text not null default 'Casual Leave',
  from_date date not null,
  to_date date not null,
  is_half_day boolean not null default false,
  reason text not null check (length(btrim(reason)) >= 5),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  applied_by uuid references auth.users(id) on delete set null,
  applied_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (to_date >= from_date)
);
create index if not exists leave_requests_university_status_idx on public.leave_requests(university_id, status, from_date desc);
create index if not exists leave_requests_applicant_idx on public.leave_requests(applicant_id, from_date desc);

-- ---------------------------------------------------------------------------
-- 3. Proxy (substitute faculty) allocations
-- ---------------------------------------------------------------------------

create table if not exists public.proxy_allocations (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete set null,
  allocation_date date not null,
  period_label text,
  timetable_id uuid,
  class_label text,
  subject_label text,
  original_faculty_id uuid,
  original_faculty_name text not null,
  proxy_faculty_id uuid,
  proxy_faculty_name text not null,
  reason text not null check (length(btrim(reason)) >= 5),
  status text not null default 'proposed' check (status in ('proposed', 'approved', 'rejected', 'completed', 'cancelled')),
  allocated_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  review_remarks text,
  remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists proxy_university_date_idx on public.proxy_allocations(university_id, allocation_date desc, status);

-- ---------------------------------------------------------------------------
-- 4. RLS + grants for the new tables (University Super Admin manages own
--    university; other roles read their university scope via helper).
-- ---------------------------------------------------------------------------

alter table public.warnings enable row level security;
alter table public.leave_requests enable row level security;
alter table public.proxy_allocations enable row level security;

drop policy if exists warnings_read_scope on public.warnings;
create policy warnings_read_scope on public.warnings
  for select to authenticated
  using (public.can_access_university(university_id));
drop policy if exists warnings_manage_admin on public.warnings;
create policy warnings_manage_admin on public.warnings
  for all to authenticated
  using (public.current_user_role() = 'university_admin' and university_id = public.current_university_id())
  with check (public.current_user_role() = 'university_admin' and university_id = public.current_university_id());

drop policy if exists leave_read_scope on public.leave_requests;
create policy leave_read_scope on public.leave_requests
  for select to authenticated
  using (public.can_access_university(university_id));
drop policy if exists leave_manage_admin on public.leave_requests;
create policy leave_manage_admin on public.leave_requests
  for all to authenticated
  using (public.current_user_role() = 'university_admin' and university_id = public.current_university_id())
  with check (public.current_user_role() = 'university_admin' and university_id = public.current_university_id());

drop policy if exists proxy_read_scope on public.proxy_allocations;
create policy proxy_read_scope on public.proxy_allocations
  for select to authenticated
  using (public.can_access_university(university_id));
drop policy if exists proxy_manage_admin on public.proxy_allocations;
create policy proxy_manage_admin on public.proxy_allocations
  for all to authenticated
  using (public.current_user_role() = 'university_admin' and university_id = public.current_university_id())
  with check (public.current_user_role() = 'university_admin' and university_id = public.current_university_id());

grant select, insert, update, delete on public.warnings, public.leave_requests, public.proxy_allocations to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Scoped write access for Phase 6-9 masters (Super Admin). Existing
--    read policies stay untouched; these add INSERT/UPDATE/DELETE.
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
  scoped_tables text[] := array[
    'faculty_designations', 'employment_types', 'faculty_profiles',
    'faculty_department_assignments', 'faculty_subject_allocations',
    'faculty_service_history', 'faculty_documents', 'faculty_workload_settings',
    'employment_statuses',
    'timetable_configurations', 'working_days', 'time_slots', 'rooms',
    'room_availability', 'timetable_versions', 'timetable_entries',
    'attendance_statuses', 'attendance_settings',
    'attendance_correction_reasons', 'attendance_correction_requests'
  ];
begin
  foreach t in array scoped_tables loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists %I_manage_admin on public.%I;', t || '_phase10', t);
      execute format(
        'create policy %I on public.%I for all to authenticated '
        || 'using (public.current_user_role() = ''university_admin'' and university_id = public.current_university_id()) '
        || 'with check (public.current_user_role() = ''university_admin'' and university_id = public.current_university_id());',
        t || '_phase10', t);
      execute format('grant select, insert, update, delete on public.%I to authenticated;', t);
    end if;
  end loop;
end $$;

-- Child tables without university_id: scope through the parent faculty row.
do $$
declare
  t text;
  child_tables text[] := array[
    'faculty_addresses', 'faculty_emergency_contacts', 'faculty_qualifications',
    'faculty_experiences', 'attendance_correction_items', 'attendance_correction_history'
  ];
begin
  foreach t in array child_tables loop
    if to_regclass('public.' || t) is not null then
      execute format('grant select, insert, update, delete on public.%I to authenticated;', t);
    end if;
  end loop;
end $$;

drop policy if exists faculty_children_manage_admin on public.faculty_addresses;
create policy faculty_children_manage_admin on public.faculty_addresses
  for all to authenticated
  using (exists (select 1 from public.faculty_profiles fp where fp.id = faculty_addresses.faculty_id
    and public.current_user_role() = 'university_admin' and fp.university_id = public.current_university_id()))
  with check (exists (select 1 from public.faculty_profiles fp where fp.id = faculty_addresses.faculty_id
    and public.current_user_role() = 'university_admin' and fp.university_id = public.current_university_id()));

drop policy if exists faculty_children_manage_admin on public.faculty_emergency_contacts;
create policy faculty_children_manage_admin on public.faculty_emergency_contacts
  for all to authenticated
  using (exists (select 1 from public.faculty_profiles fp where fp.id = faculty_emergency_contacts.faculty_id
    and public.current_user_role() = 'university_admin' and fp.university_id = public.current_university_id()))
  with check (exists (select 1 from public.faculty_profiles fp where fp.id = faculty_emergency_contacts.faculty_id
    and public.current_user_role() = 'university_admin' and fp.university_id = public.current_university_id()));

drop policy if exists faculty_children_manage_admin on public.faculty_qualifications;
create policy faculty_children_manage_admin on public.faculty_qualifications
  for all to authenticated
  using (exists (select 1 from public.faculty_profiles fp where fp.id = faculty_qualifications.faculty_id
    and public.current_user_role() = 'university_admin' and fp.university_id = public.current_university_id()))
  with check (exists (select 1 from public.faculty_profiles fp where fp.id = faculty_qualifications.faculty_id
    and public.current_user_role() = 'university_admin' and fp.university_id = public.current_university_id()));

drop policy if exists faculty_children_manage_admin on public.faculty_experiences;
create policy faculty_children_manage_admin on public.faculty_experiences
  for all to authenticated
  using (exists (select 1 from public.faculty_profiles fp where fp.id = faculty_experiences.faculty_id
    and public.current_user_role() = 'university_admin' and fp.university_id = public.current_university_id()))
  with check (exists (select 1 from public.faculty_profiles fp where fp.id = faculty_experiences.faculty_id
    and public.current_user_role() = 'university_admin' and fp.university_id = public.current_university_id()));
