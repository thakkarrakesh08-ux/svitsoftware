-- Phase 9: Attendance Correction & HOD Approval Management.
create extension if not exists pgcrypto;

create table if not exists public.attendance_correction_reasons (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid,
  reason_code text not null,
  reason_name text not null,
  description text,
  requires_escalation boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (university_id, college_id, reason_code)
);

create table if not exists public.attendance_correction_requests (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid not null,
  attendance_session_id uuid not null references public.attendance_sessions(id) on delete cascade,
  requested_by uuid not null references auth.users(id) on delete cascade,
  requested_by_faculty_id uuid,
  department_id uuid,
  branch_id uuid,
  semester_id uuid,
  division_id uuid,
  correction_request_number text not null,
  request_type text not null default 'Individual Student Correction',
  request_reason_id uuid references public.attendance_correction_reasons(id),
  request_reason text,
  request_description text,
  supporting_document_path text,
  request_status text not null default 'Draft',
  submitted_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  reviewer_remarks text,
  rejected_reason text,
  approved_at timestamptz,
  applied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (college_id, correction_request_number)
);

create table if not exists public.attendance_correction_items (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid not null,
  correction_request_id uuid not null references public.attendance_correction_requests(id) on delete cascade,
  attendance_record_id uuid not null references public.attendance_records(id) on delete cascade,
  attendance_session_id uuid not null references public.attendance_sessions(id) on delete cascade,
  student_id uuid not null,
  old_status_id uuid,
  requested_status_id uuid not null,
  original_remarks text,
  requested_remarks text,
  applied_old_status_id uuid,
  applied_new_status_id uuid,
  applied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (correction_request_id, attendance_record_id)
);

create table if not exists public.attendance_correction_history (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null,
  college_id uuid not null,
  correction_request_id uuid references public.attendance_correction_requests(id) on delete cascade,
  correction_item_id uuid references public.attendance_correction_items(id) on delete cascade,
  attendance_session_id uuid references public.attendance_sessions(id) on delete cascade,
  attendance_record_id uuid references public.attendance_records(id) on delete cascade,
  student_id uuid,
  previous_status_id uuid,
  new_status_id uuid,
  action_type text not null,
  action_by uuid references auth.users(id) on delete set null,
  action_role text,
  action_at timestamptz not null default now(),
  action_reason text,
  remarks text,
  metadata jsonb,
  created_at timestamptz not null default now()
);

-- Enable RLS
alter table public.attendance_correction_reasons enable row level security;
alter table public.attendance_correction_requests enable row level security;
alter table public.attendance_correction_items enable row level security;
alter table public.attendance_correction_history enable row level security;

-- Basic read policies
drop policy if exists attendance_correction_reasons_read on public.attendance_correction_reasons;
create policy attendance_correction_reasons_read on public.attendance_correction_reasons for select to authenticated using (true);
drop policy if exists attendance_correction_requests_read on public.attendance_correction_requests;
create policy attendance_correction_requests_read on public.attendance_correction_requests for select to authenticated using (true);
drop policy if exists attendance_correction_items_read on public.attendance_correction_items;
create policy attendance_correction_items_read on public.attendance_correction_items for select to authenticated using (true);
drop policy if exists attendance_correction_history_read on public.attendance_correction_history;
create policy attendance_correction_history_read on public.attendance_correction_history for select to authenticated using (true);

comment on table public.attendance_correction_requests is 'Phase 9 attendance correction requests. Incremental.';
