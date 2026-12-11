-- Phase 7: Dynamic Timetable Management.
create extension if not exists pgcrypto;

create table if not exists public.timetable_configurations (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid not null,
  configuration_name text not null,
  academic_year_id uuid,
  effective_from date,
  effective_to date,
  timezone text,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (effective_to is null or effective_from is null or effective_to >= effective_from)
);

create table if not exists public.working_days (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid not null,
  timetable_configuration_id uuid not null references public.timetable_configurations(id) on delete cascade,
  day_code text not null,
  day_name text not null,
  day_order integer not null default 0,
  is_working_day boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (timetable_configuration_id, day_code)
);

create table if not exists public.time_slots (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid not null,
  timetable_configuration_id uuid not null references public.timetable_configurations(id) on delete cascade,
  slot_name text not null,
  start_time time not null,
  end_time time not null,
  slot_type text not null default 'Lecture',
  display_order integer not null default 0,
  is_break boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_time > start_time)
);

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid not null,
  room_code text not null,
  room_name text not null,
  room_type text not null default 'Classroom',
  building_name text,
  floor_number integer,
  capacity integer,
  equipment_details text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (college_id, room_code)
);

create table if not exists public.room_availability (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid not null,
  room_id uuid not null references public.rooms(id) on delete cascade,
  day_id uuid references public.working_days(id) on delete cascade,
  start_time time,
  end_time time,
  effective_from date,
  effective_to date,
  is_available boolean not null default true,
  remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (effective_to is null or effective_from is null or effective_to >= effective_from)
);

create table if not exists public.timetable_versions (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid not null,
  academic_year_id uuid not null,
  branch_id uuid,
  semester_id uuid,
  division_id uuid,
  version_name text not null,
  version_number integer not null default 1,
  status text not null default 'Draft',
  effective_from date,
  effective_to date,
  created_by uuid references auth.users(id) on delete set null,
  reviewed_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  published_by uuid references auth.users(id) on delete set null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (effective_to is null or effective_from is null or effective_to >= effective_from)
);

create table if not exists public.timetable_entries (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid not null,
  timetable_version_id uuid not null references public.timetable_versions(id) on delete cascade,
  academic_year_id uuid not null,
  branch_id uuid,
  semester_id uuid,
  division_id uuid,
  subject_id uuid not null,
  faculty_id uuid,
  room_id uuid references public.rooms(id) on delete set null,
  day_id uuid not null references public.working_days(id) on delete cascade,
  time_slot_id uuid not null references public.time_slots(id) on delete cascade,
  session_type text not null default 'Theory',
  start_time time not null,
  end_time time not null,
  effective_from date,
  effective_to date,
  remarks text,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_time > start_time),
  check (effective_to is null or effective_from is null or effective_to >= effective_from)
);

create index if not exists timetable_entries_version_idx on public.timetable_entries(timetable_version_id);
create index if not exists timetable_entries_faculty_idx on public.timetable_entries(faculty_id, day_id);
create index if not exists timetable_entries_room_idx on public.timetable_entries(room_id, day_id);
create index if not exists timetable_entries_division_idx on public.timetable_entries(division_id, day_id);

-- Enable RLS
alter table public.timetable_configurations enable row level security;
alter table public.working_days enable row level security;
alter table public.time_slots enable row level security;
alter table public.rooms enable row level security;
alter table public.room_availability enable row level security;
alter table public.timetable_versions enable row level security;
alter table public.timetable_entries enable row level security;

-- Basic read policies
create policy timetable_configurations_read on public.timetable_configurations for select to authenticated using (true);
create policy working_days_read on public.working_days for select to authenticated using (true);
create policy time_slots_read on public.time_slots for select to authenticated using (true);
create policy rooms_read on public.rooms for select to authenticated using (true);
create policy room_availability_read on public.room_availability for select to authenticated using (true);
create policy timetable_versions_read on public.timetable_versions for select to authenticated using (true);
create policy timetable_entries_read on public.timetable_entries for select to authenticated using (true);

comment on table public.timetable_entries is 'Phase 7 timetable sessions. Incremental; reuses existing academic/faculty structures.';
