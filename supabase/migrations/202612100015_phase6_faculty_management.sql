-- Phase 6: Dynamic Faculty Management.
create extension if not exists pgcrypto;

create table if not exists public.faculty_designations (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  designation_code text not null,
  designation_name text not null,
  description text,
  applicable_employee_category text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (university_id, designation_code)
);

create table if not exists public.employment_types (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  employment_type_code text not null,
  employment_type_name text not null,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (university_id, employment_type_code)
);

create table if not exists public.faculty_profiles (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid not null,
  profile_id uuid references auth.users(id) on delete set null,
  employee_code text,
  first_name text not null,
  middle_name text,
  last_name text,
  full_name text,
  date_of_birth date,
  gender text,
  personal_email text,
  official_email text,
  mobile_number text,
  alternate_mobile_number text,
  emergency_contact_name text,
  emergency_contact_number text,
  photo_path text,
  joining_date date,
  confirmation_date date,
  designation_id uuid references public.faculty_designations(id),
  employment_type_id uuid references public.employment_types(id),
  employment_status text not null default 'Draft',
  reporting_to_user_id uuid references auth.users(id) on delete set null,
  primary_department_id uuid,
  primary_branch_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null
);

create unique index if not exists faculty_profiles_college_code_ci_key
  on public.faculty_profiles(college_id, upper(btrim(employee_code))) where employee_code is not null;
create index if not exists faculty_profiles_university_status_idx on public.faculty_profiles(university_id, employment_status);
create index if not exists faculty_profiles_college_status_idx on public.faculty_profiles(college_id, employment_status);

create table if not exists public.faculty_addresses (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.faculty_profiles(id) on delete cascade,
  address_type text not null default 'Current',
  address_line_1 text,
  address_line_2 text,
  city text,
  district text,
  state text,
  country text,
  pin_code text,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.faculty_emergency_contacts (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.faculty_profiles(id) on delete cascade,
  contact_name text not null,
  relationship text,
  mobile_number text,
  email text,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.faculty_qualifications (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.faculty_profiles(id) on delete cascade,
  qualification_level text,
  degree_name text not null,
  specialization text,
  discipline text,
  university_name text,
  institution_name text,
  passing_year integer,
  result_type text,
  percentage numeric(5,2),
  cgpa numeric(4,2),
  grade text,
  enrollment_or_registration_number text,
  certificate_path text,
  verification_status text not null default 'Pending',
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.faculty_experiences (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.faculty_profiles(id) on delete cascade,
  experience_type text not null default 'Teaching',
  organization_name text not null,
  designation text,
  department_or_subject text,
  employment_start_date date not null,
  employment_end_date date,
  is_current boolean not null default false,
  experience_certificate_path text,
  verification_status text not null default 'Pending',
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (employment_end_date is null or employment_end_date >= employment_start_date)
);

create table if not exists public.faculty_department_assignments (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid not null,
  faculty_id uuid not null references public.faculty_profiles(id) on delete cascade,
  department_id uuid not null,
  branch_id uuid,
  assignment_type text not null default 'Primary',
  is_primary boolean not null default false,
  effective_from date not null default current_date,
  effective_to date,
  is_active boolean not null default true,
  assigned_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from)
);

create table if not exists public.faculty_subject_allocations (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid not null,
  faculty_id uuid not null references public.faculty_profiles(id) on delete cascade,
  academic_year_id uuid not null,
  department_id uuid not null,
  branch_id uuid not null,
  semester_id uuid not null,
  division_id uuid,
  subject_id uuid not null,
  allocation_type text not null default 'Theory',
  effective_from date not null default current_date,
  effective_to date,
  is_active boolean not null default true,
  assigned_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from)
);

create table if not exists public.faculty_service_history (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid not null,
  faculty_id uuid not null references public.faculty_profiles(id) on delete cascade,
  event_type text not null,
  previous_value text,
  new_value text,
  effective_date date not null default current_date,
  reason text,
  order_or_document_number text,
  supporting_document_path text,
  approved_by uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.faculty_documents (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid not null,
  faculty_id uuid not null references public.faculty_profiles(id) on delete cascade,
  document_type text not null,
  document_title text,
  storage_path text not null,
  original_file_name text,
  mime_type text,
  file_size bigint,
  verification_status text not null default 'Pending',
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  rejection_reason text,
  uploaded_by uuid references auth.users(id) on delete set null,
  uploaded_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.faculty_workload_settings (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid,
  designation_id uuid references public.faculty_designations(id),
  employment_type_id uuid references public.employment_types(id),
  maximum_weekly_hours numeric(6,2),
  effective_from date not null default current_date,
  effective_to date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from)
);

create table if not exists public.employment_statuses (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  status_code text not null,
  status_name text not null,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (university_id, status_code)
);

-- Enable RLS
alter table public.faculty_designations enable row level security;
alter table public.employment_types enable row level security;
alter table public.faculty_profiles enable row level security;
alter table public.faculty_addresses enable row level security;
alter table public.faculty_emergency_contacts enable row level security;
alter table public.faculty_qualifications enable row level security;
alter table public.faculty_experiences enable row level security;
alter table public.faculty_department_assignments enable row level security;
alter table public.faculty_subject_allocations enable row level security;
alter table public.faculty_service_history enable row level security;
alter table public.faculty_documents enable row level security;
alter table public.faculty_workload_settings enable row level security;
alter table public.employment_statuses enable row level security;

-- Basic authenticated read policies (scope tightened by app layer; adjust per phase)
create policy faculty_designations_read on public.faculty_designations for select to authenticated using (true);
create policy employment_types_read on public.employment_types for select to authenticated using (true);
create policy faculty_profiles_read on public.faculty_profiles for select to authenticated using (true);
create policy faculty_addresses_read on public.faculty_addresses for select to authenticated using (true);
create policy faculty_emergency_contacts_read on public.faculty_emergency_contacts for select to authenticated using (true);
create policy faculty_qualifications_read on public.faculty_qualifications for select to authenticated using (true);
create policy faculty_experiences_read on public.faculty_experiences for select to authenticated using (true);
create policy faculty_department_assignments_read on public.faculty_department_assignments for select to authenticated using (true);
create policy faculty_subject_allocations_read on public.faculty_subject_allocations for select to authenticated using (true);
create policy faculty_service_history_read on public.faculty_service_history for select to authenticated using (true);
create policy faculty_documents_read on public.faculty_documents for select to authenticated using (true);
create policy faculty_workload_settings_read on public.faculty_workload_settings for select to authenticated using (true);
create policy employment_statuses_read on public.employment_statuses for select to authenticated using (true);

comment on table public.faculty_profiles is 'Phase 6 faculty master. Incremental; reuses existing profiles/auth users.';
