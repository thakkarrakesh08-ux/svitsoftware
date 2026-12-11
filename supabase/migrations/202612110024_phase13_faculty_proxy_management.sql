-- Phase 13: Faculty Proxy Management (automatic free-faculty detection + manual allocation)
-- Incremental: extends Phase 10 legacy public.proxy_allocations instead of recreating it,
-- reuses Phase 7 timetable, Phase 6 faculty/workload, Phase 12 leave, Phase 8 attendance,
-- and the existing notifications architecture. Requires migrations 001-023 applied first.
-- Run the whole file in the Supabase SQL Editor. It is idempotent.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Dynamic masters: settings, reasons, statuses, transitions, sequences
-- ---------------------------------------------------------------------------
create table if not exists public.proxy_settings (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  setting_name text not null default 'Default Proxy Settings' check (length(btrim(setting_name)) between 1 and 120),
  same_department_priority numeric(10,2) not null default 30,
  same_subject_priority numeric(10,2) not null default 40,
  same_branch_priority numeric(10,2) not null default 20,
  verified_eligibility_priority numeric(10,2) not null default 10,
  cross_department_allowed boolean not null default true,
  cross_college_allowed boolean not null default false,
  maximum_daily_proxy_lectures integer not null default 0 check (maximum_daily_proxy_lectures >= 0),
  maximum_weekly_proxy_lectures integer not null default 0 check (maximum_weekly_proxy_lectures >= 0),
  maximum_consecutive_lectures integer not null default 0 check (maximum_consecutive_lectures >= 0),
  minimum_break_between_lectures integer not null default 0 check (minimum_break_between_lectures >= 0),
  workload_limit_enabled boolean not null default false,
  workload_calculation_method text not null default 'count_lectures' check (workload_calculation_method in ('count_lectures', 'teaching_minutes')),
  subject_eligibility_policy text not null default 'allocation_or_same_subject'
    check (subject_eligibility_policy in ('allocation_only', 'allocation_or_same_subject', 'any_active_faculty')),
  require_proxy_acceptance boolean not null default true,
  require_hod_approval boolean not null default true,
  require_principal_approval boolean not null default false,
  allow_manual_override boolean not null default true,
  allow_emergency_allocation boolean not null default true,
  auto_suggest_enabled boolean not null default true,
  auto_allocate_enabled boolean not null default false,
  numbering_format text not null default 'PX-{YYYY}-{SEQ5}',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (numbering_format <> '')
);
create unique index if not exists proxy_settings_university_row_key
  on public.proxy_settings (university_id) where college_id is null;
create unique index if not exists proxy_settings_college_row_key
  on public.proxy_settings (university_id, college_id) where college_id is not null;

create table if not exists public.proxy_reasons (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  reason_code text not null check (reason_code ~ '^[A-Z][A-Z0-9_]*$'),
  reason_name text not null check (length(btrim(reason_name)) between 1 and 120),
  description text,
  display_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists proxy_reasons_university_code_key
  on public.proxy_reasons (university_id, reason_code) where college_id is null;
create unique index if not exists proxy_reasons_college_code_key
  on public.proxy_reasons (university_id, college_id, reason_code) where college_id is not null;

create table if not exists public.proxy_statuses (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  status_code text not null,
  status_name text not null,
  applies_to text not null check (applies_to in ('requirement', 'allocation')),
  is_terminal boolean not null default false,
  display_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (university_id, applies_to, status_code)
);

create table if not exists public.proxy_status_transitions (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  applies_to text not null check (applies_to in ('requirement', 'allocation')),
  from_status text not null,
  to_status text not null,
  remarks text,
  created_at timestamptz not null default now(),
  unique (university_id, applies_to, from_status, to_status)
);

create table if not exists public.proxy_sequences (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  scope_college_id uuid not null default '00000000-0000-0000-0000-000000000000'::uuid,
  sequence_year integer not null,
  last_value integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (university_id, scope_college_id, sequence_year)
);

-- ---------------------------------------------------------------------------
-- 2. Extend Phase 10 legacy proxy_allocations (no recreation)
-- ---------------------------------------------------------------------------
alter table public.proxy_allocations
  add column if not exists proxy_requirement_id uuid,
  add column if not exists department_id uuid,
  add column if not exists timetable_entry_id uuid,
  add column if not exists proxy_date date,
  add column if not exists start_time time,
  add column if not exists end_time time,
  add column if not exists subject_id uuid,
  add column if not exists branch_id uuid,
  add column if not exists semester_id uuid,
  add column if not exists division_id uuid,
  add column if not exists room_id uuid,
  add column if not exists allocation_type text not null default 'Manual Allocation'
    check (allocation_type in ('Automatic Suggestion', 'Manual Allocation', 'Emergency Allocation')),
  add column if not exists allocation_reason text,
  add column if not exists allocation_remarks text,
  add column if not exists allocation_status text not null default 'Pending Approval'
    check (allocation_status in ('Required','Suggested','Pending Approval','Assigned','Awaiting Acceptance','Accepted','Rejected','Completed','Cancelled','Reassigned','Unresolved')),
  add column if not exists instructions text not null default '',
  add column if not exists accepted_at timestamptz,
  add column if not exists completed_at timestamptz;

update public.proxy_allocations set proxy_date = allocation_date where proxy_date is null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'proxy_allocations_requirement_fk') then
    alter table public.proxy_allocations add constraint proxy_allocations_requirement_fk
      foreign key (proxy_requirement_id) references public.proxy_requirements(id) on delete set null not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'proxy_allocations_timetable_entry_fk') then
    alter table public.proxy_allocations add constraint proxy_allocations_timetable_entry_fk
      foreign key (timetable_entry_id) references public.timetable_entries(id) on delete set null not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'proxy_allocations_original_faculty_fk') then
    alter table public.proxy_allocations add constraint proxy_allocations_original_faculty_fk
      foreign key (original_faculty_id) references public.faculty_profiles(id) on delete set null not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'proxy_allocations_proxy_faculty_fk') then
    alter table public.proxy_allocations add constraint proxy_allocations_proxy_faculty_fk
      foreign key (proxy_faculty_id) references public.faculty_profiles(id) on delete set null not valid;
  end if;
exception when undefined_table then
  raise notice 'proxy_allocations requirements table not created yet in this run; FK added on re-run';
end $$;

create index if not exists proxy_allocations_requirement_idx on public.proxy_allocations (proxy_requirement_id);
create index if not exists proxy_allocations_proxy_faculty_date_idx on public.proxy_allocations (proxy_faculty_id, proxy_date);
create index if not exists proxy_allocations_original_faculty_date_idx on public.proxy_allocations (original_faculty_id, proxy_date);
create index if not exists proxy_allocations_university_status_idx on public.proxy_allocations (university_id, allocation_status, proxy_date desc);
-- Same-slot double-booking guard at database level (overlap across different slots is
-- additionally serialized by an advisory lock + re-check inside allocate_proxy).
create unique index if not exists proxy_allocations_same_slot_key
  on public.proxy_allocations (university_id, proxy_faculty_id, proxy_date, start_time, end_time)
  where proxy_faculty_id is not null and start_time is not null and end_time is not null
    and allocation_status in ('Assigned', 'Awaiting Acceptance', 'Accepted');

-- ---------------------------------------------------------------------------
-- 3. Phase 8 attendance extension (backward-compatible, nullable)
-- ---------------------------------------------------------------------------
alter table public.attendance_sessions
  add column if not exists conducting_faculty_id uuid references public.faculty_profiles(id) on delete set null,
  add column if not exists original_faculty_id uuid references public.faculty_profiles(id) on delete set null,
  add column if not exists proxy_allocation_id uuid references public.proxy_allocations(id) on delete set null,
  add column if not exists is_proxy_session boolean not null default false;
create index if not exists attendance_sessions_proxy_allocation_idx on public.attendance_sessions (proxy_allocation_id);

-- ---------------------------------------------------------------------------
-- 4. Core proxy tables
-- ---------------------------------------------------------------------------
create table if not exists public.proxy_requirements (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid not null references public.colleges(id) on delete cascade,
  department_id uuid not null references public.departments(id) on delete cascade,
  requirement_number text not null default '',
  original_faculty_id uuid not null references public.faculty_profiles(id) on delete restrict,
  timetable_entry_id uuid not null references public.timetable_entries(id) on delete cascade,
  leave_application_id uuid references public.leave_applications(id) on delete set null,
  proxy_date date not null,
  start_time time not null,
  end_time time not null,
  subject_id uuid,
  branch_id uuid,
  semester_id uuid,
  division_id uuid,
  room_id uuid references public.rooms(id) on delete set null,
  proxy_reason_id uuid references public.proxy_reasons(id) on delete set null,
  reason_details text not null default '',
  requirement_status text not null default 'Required'
    check (requirement_status in ('Required','Suggested','Pending Approval','Assigned','Awaiting Acceptance','Accepted','Rejected','Completed','Cancelled','Reassigned','Unresolved')),
  is_tentative boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_time > start_time)
);
-- One active requirement per timetable entry and date (idempotent generation).
create unique index if not exists proxy_requirements_active_entry_date_key
  on public.proxy_requirements (timetable_entry_id, proxy_date)
  where requirement_status in ('Required','Suggested','Pending Approval','Assigned','Awaiting Acceptance','Accepted','Unresolved');
create index if not exists proxy_requirements_university_date_idx on public.proxy_requirements (university_id, proxy_date desc, requirement_status);
create index if not exists proxy_requirements_department_date_idx on public.proxy_requirements (department_id, proxy_date desc);
create index if not exists proxy_requirements_original_faculty_idx on public.proxy_requirements (original_faculty_id, proxy_date);

create table if not exists public.proxy_suggestions (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  proxy_requirement_id uuid not null references public.proxy_requirements(id) on delete cascade,
  suggested_faculty_id uuid not null references public.faculty_profiles(id) on delete cascade,
  priority_score numeric(12,2) not null default 0,
  priority_rank integer not null default 0,
  eligibility_result jsonb not null default '{}'::jsonb,
  workload_snapshot jsonb not null default '{}'::jsonb,
  suggestion_reason text not null default '',
  is_eligible boolean not null default false,
  status text not null default 'active' check (status in ('active', 'superseded', 'allocated', 'expired')),
  generated_at timestamptz not null default now(),
  expires_at timestamptz,
  unique (proxy_requirement_id, suggested_faculty_id, generated_at)
);
create unique index if not exists proxy_suggestions_active_key
  on public.proxy_suggestions (proxy_requirement_id, suggested_faculty_id) where status = 'active';
create index if not exists proxy_suggestions_requirement_rank_idx on public.proxy_suggestions (proxy_requirement_id, is_eligible desc, priority_rank);

create table if not exists public.proxy_approval_steps (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  proxy_allocation_id uuid not null references public.proxy_allocations(id) on delete cascade,
  step_order integer not null,
  approver_role text not null check (approver_role in ('hod', 'principal', 'university_admin')),
  approver_user_id uuid references auth.users(id) on delete set null,
  step_kind text not null default 'approval' check (step_kind in ('approval', 'review')),
  approval_status text not null default 'Pending'
    check (approval_status in ('Pending', 'Approved', 'Rejected', 'Skipped')),
  remarks text,
  action_at timestamptz,
  created_at timestamptz not null default now(),
  unique (proxy_allocation_id, step_order)
);
create index if not exists proxy_approval_steps_allocation_idx on public.proxy_approval_steps (proxy_allocation_id, step_order);

create table if not exists public.proxy_responses (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  proxy_allocation_id uuid not null references public.proxy_allocations(id) on delete cascade,
  faculty_user_id uuid not null references auth.users(id) on delete cascade,
  faculty_id uuid references public.faculty_profiles(id) on delete set null,
  response_type text not null check (response_type in ('Accepted', 'Rejected', 'Clarification Requested')),
  response_remarks text,
  responded_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists proxy_responses_allocation_idx on public.proxy_responses (proxy_allocation_id, responded_at desc);

create table if not exists public.proxy_events (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  proxy_requirement_id uuid references public.proxy_requirements(id) on delete cascade,
  proxy_allocation_id uuid references public.proxy_allocations(id) on delete cascade,
  event_type text not null check (length(btrim(event_type)) between 1 and 60),
  old_status text,
  new_status text,
  remarks text check (remarks is null or length(btrim(remarks)) <= 2000),
  performed_by uuid references auth.users(id) on delete set null,
  event_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists proxy_events_requirement_idx on public.proxy_events (proxy_requirement_id, created_at);
create index if not exists proxy_events_allocation_idx on public.proxy_events (proxy_allocation_id, created_at);
create index if not exists proxy_events_university_idx on public.proxy_events (university_id, created_at desc);

create table if not exists public.proxy_workload_snapshots (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  faculty_id uuid not null references public.faculty_profiles(id) on delete cascade,
  proxy_date date not null,
  scheduled_lecture_count integer not null default 0,
  allocated_proxy_count integer not null default 0,
  completed_proxy_count integer not null default 0,
  daily_workload numeric(10,2) not null default 0,
  weekly_workload numeric(10,2) not null default 0,
  snapshot_data jsonb not null default '{}'::jsonb,
  calculated_at timestamptz not null default now(),
  unique (faculty_id, proxy_date)
);

create table if not exists public.proxy_manual_overrides (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  proxy_allocation_id uuid references public.proxy_allocations(id) on delete cascade,
  override_type text not null check (override_type in ('Workload Limit Exceeded','Cross Department','Cross College','Subject Eligibility Exception','Emergency Conflict Exception','Consecutive Limit Exceeded','Minimum Break Exception')),
  reason text not null check (length(btrim(reason)) >= 5),
  requested_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  approval_status text not null default 'Pending Approval'
    check (approval_status in ('Pending Approval', 'Approved', 'Rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists proxy_manual_overrides_allocation_idx on public.proxy_manual_overrides (proxy_allocation_id);

-- Re-apply allocation FKs now that referenced tables exist (idempotent guard).
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'proxy_allocations_requirement_fk') then
    alter table public.proxy_allocations add constraint proxy_allocations_requirement_fk
      foreign key (proxy_requirement_id) references public.proxy_requirements(id) on delete set null not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'proxy_allocations_timetable_entry_fk') then
    alter table public.proxy_allocations add constraint proxy_allocations_timetable_entry_fk
      foreign key (timetable_entry_id) references public.timetable_entries(id) on delete set null not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'proxy_allocations_original_faculty_fk') then
    alter table public.proxy_allocations add constraint proxy_allocations_original_faculty_fk
      foreign key (original_faculty_id) references public.faculty_profiles(id) on delete set null not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'proxy_allocations_proxy_faculty_fk') then
    alter table public.proxy_allocations add constraint proxy_allocations_proxy_faculty_fk
      foreign key (proxy_faculty_id) references public.faculty_profiles(id) on delete set null not valid;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Core helpers
-- ---------------------------------------------------------------------------
create or replace function public.proxy_effective_settings(p_university_id uuid, p_college_id uuid)
returns public.proxy_settings
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.proxy_settings%rowtype;
begin
  select * into v_row from public.proxy_settings
  where university_id = p_university_id and college_id = p_college_id
  order by created_at
  limit 1;
  if found then return v_row; end if;
  select * into v_row from public.proxy_settings
  where university_id = p_university_id and college_id is null
  order by created_at
  limit 1;
  if found then return v_row; end if;
  raise exception 'Proxy settings are not configured for this university. Run seed_proxy_masters or add university proxy settings.'
    using errcode = 'P0002';
end
$$;

create or replace function public.next_proxy_number(p_university_id uuid, p_college_id uuid, p_on date)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.proxy_settings%rowtype;
  v_scope uuid := '00000000-0000-0000-0000-000000000000'::uuid;
  v_year integer := extract(year from p_on)::integer;
  v_seq integer;
  v_college_code text := '';
  v_result text;
begin
  v_settings := public.proxy_effective_settings(p_university_id, p_college_id);
  select college_code into v_college_code from public.colleges where id = p_college_id;
  insert into public.proxy_sequences (university_id, scope_college_id, sequence_year, last_value)
  values (p_university_id, v_scope, v_year, 1)
  on conflict (university_id, scope_college_id, sequence_year)
  do update set last_value = public.proxy_sequences.last_value + 1, updated_at = now()
  returning last_value into v_seq;
  v_result := replace(v_settings.numbering_format, '{YYYY}', to_char(p_on, 'YYYY'));
  v_result := replace(v_result, '{MM}', to_char(p_on, 'MM'));
  v_result := replace(v_result, '{COLLEGE}', coalesce(nullif(v_college_code, ''), 'UNI'));
  v_result := replace(v_result, '{SEQ5}', lpad(v_seq::text, 5, '0'));
  v_result := replace(v_result, '{SEQ4}', lpad(v_seq::text, 4, '0'));
  v_result := replace(v_result, '{SEQ}', v_seq::text);
  return v_result;
end
$$;

create or replace function public.log_proxy_event(
  p_university_id uuid, p_requirement_id uuid, p_allocation_id uuid, p_event_type text,
  p_old_status text, p_new_status text, p_remarks text, p_data jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  insert into public.proxy_events (university_id, proxy_requirement_id, proxy_allocation_id, event_type, old_status, new_status, remarks, performed_by, event_data)
  values (p_university_id, p_requirement_id, p_allocation_id, p_event_type, p_old_status, p_new_status, p_remarks, (select auth.uid()), coalesce(p_data, '{}'::jsonb))
  returning id into v_id;
  return v_id;
end
$$;

create or replace function public.notify_proxy_users(
  p_user_ids uuid[], p_title text, p_message text, p_fallback_department_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_department uuid;
  v_notification_id uuid;
  v_sender uuid;
  v_count integer := 0;
begin
  if p_user_ids is null or array_length(p_user_ids, 1) is null then return 0; end if;
  for v_user in select distinct u from unnest(p_user_ids) as u where u is not null loop
    select ur.department_id into v_department
    from public.user_roles ur
    where ur.user_id = v_user and ur.is_active and ur.department_id is not null
    order by ur.created_at limit 1;
    v_department := coalesce(v_department, p_fallback_department_id);
    if v_department is null then
      select d.id into v_department from public.departments d
      where d.university_id = public.current_university_id()
      order by d.department_name limit 1;
    end if;
    if v_department is null then continue; end if;
    v_sender := (select auth.uid());
    if v_sender is null then
      select ur.user_id into v_sender
      from public.departments d
      join public.user_roles ur on ur.university_id = d.university_id and ur.is_active
      where d.id = v_department
      order by case when ur.role::text = 'university_admin' then 0 else 1 end, ur.created_at
      limit 1;
    end if;
    if v_sender is null then continue; end if;
    insert into public.notifications (sender_id, department_id, recipient_id, title, message)
    values (v_sender, v_department, v_user, left(p_title, 160), left(p_message, 4000))
    returning id into v_notification_id;
    insert into public.notification_receipts (notification_id, user_id)
    values (v_notification_id, v_user)
    on conflict do nothing;
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$$;

create or replace function public.proxy_weekday_codes(p_date date)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case extract(dow from p_date)::integer
    when 0 then array['0','sun','sunday']
    when 1 then array['1','mon','monday']
    when 2 then array['2','tue','tues','tuesday']
    when 3 then array['3','wed','wednesday']
    when 4 then array['4','thu','thur','thurs','thursday']
    when 5 then array['5','fri','friday']
    when 6 then array['6','sat','saturday']
  end
$$;

create or replace function public.proxy_actor_faculty()
returns public.faculty_profiles
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_row public.faculty_profiles%rowtype;
begin
  select * into v_row from public.faculty_profiles
  where profile_id = (select auth.uid())
  order by created_at
  limit 1;
  return v_row;
end
$$;

create or replace function public.proxy_transition_allowed(
  p_university_id uuid, p_entity text, p_from text, p_to text
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_count integer;
begin
  if p_from is null or p_from = p_to then return true; end if;
  select count(*) into v_count from public.proxy_status_transitions
  where university_id = p_university_id and applies_to = p_entity;
  if v_count = 0 then return true; end if;
  return exists (
    select 1 from public.proxy_status_transitions
    where university_id = p_university_id and applies_to = p_entity
      and from_status = p_from and to_status = p_to
  );
end
$$;

create or replace function public.proxy_check_transition(
  p_university_id uuid, p_entity text, p_from text, p_to text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.proxy_transition_allowed(p_university_id, p_entity, p_from, p_to) then
    raise exception 'Proxy % status cannot move from % to %', p_entity, p_from, p_to
      using errcode = '23514';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 6. Free-faculty detection / candidate evaluation engine
--    Hard exclusions (never overridable): inactive employment, on approved leave,
--    overlapping timetable lecture, overlapping confirmed proxy, original faculty.
--    Soft exclusions (override workflow only): cross-department/college scope,
--    subject eligibility, daily/weekly/consecutive/break/workload limits.
-- ---------------------------------------------------------------------------
create or replace function public.evaluate_proxy_candidate(p_requirement_id uuid, p_faculty_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_req public.proxy_requirements%rowtype;
  v_fac public.faculty_profiles%rowtype;
  v_settings public.proxy_settings%rowtype;
  v_hard text[] := array[]::text[];
  v_soft text[] := array[]::text[];
  v_soft_kinds text[] := array[]::text[];
  v_has_allocation boolean := false;
  v_teaches_same boolean := false;
  v_same_dept boolean := false;
  v_same_college boolean := false;
  v_same_branch boolean := false;
  v_daily_proxy integer := 0;
  v_weekly_proxy integer := 0;
  v_scheduled_today integer := 0;
  v_week_start date;
  v_week_end date;
  v_scheduled_week_minutes integer := 0;
  v_proxy_week_minutes integer := 0;
  v_day_offset integer;
  v_day_minutes integer := 0;
  v_max_hours numeric := null;
  v_new_start_min integer;
  v_new_end_min integer;
  v_chain_start integer;
  v_chain_guard integer := 0;
  v_chain_end integer;
  v_chain_count integer;
  v_changed boolean;
  v_gap_min integer := null;
  v_score numeric := 0;
  v_reason_parts text[] := array[]::text[];
begin
  select * into v_req from public.proxy_requirements where id = p_requirement_id;
  if not found then raise exception 'Proxy requirement not found' using errcode = 'P0002'; end if;
  select * into v_fac from public.faculty_profiles where id = p_faculty_id;
  if not found then raise exception 'Faculty not found' using errcode = 'P0002'; end if;
  v_settings := public.proxy_effective_settings(v_req.university_id, v_req.college_id);

  v_week_start := v_req.proxy_date - (((extract(dow from v_req.proxy_date)::integer + 6) % 7)::integer);
  v_week_end := v_week_start + 6;
  v_new_start_min := (extract(hour from v_req.start_time)::integer * 60 + extract(minute from v_req.start_time)::integer);
  v_new_end_min := (extract(hour from v_req.end_time)::integer * 60 + extract(minute from v_req.end_time)::integer);

  -- Hard: identity / employment / scope-of-university
  if v_fac.id = v_req.original_faculty_id then
    v_hard := v_hard || array['Original faculty cannot be their own proxy'];
  end if;
  if v_fac.university_id <> v_req.university_id then
    v_hard := v_hard || array['Faculty belongs to another university'];
  end if;
  if lower(coalesce(v_fac.employment_status, '')) <> 'active' then
    v_hard := v_hard || array[format('Employment status is %s, not Active', coalesce(v_fac.employment_status, 'unknown'))];
  end if;

  -- Scope (soft / overrideable)
  v_same_dept := v_fac.primary_department_id is not null and v_fac.primary_department_id = v_req.department_id;
  v_same_college := v_fac.college_id = v_req.college_id;
  if not v_same_college and not v_settings.cross_college_allowed then
    v_soft := v_soft || array['Cross-college proxy is not allowed by college settings'];
    v_soft_kinds := v_soft_kinds || array['Cross College'];
  elsif v_same_college and not v_same_dept and not v_settings.cross_department_allowed then
    v_soft := v_soft || array['Cross-department proxy is not allowed by college settings'];
    v_soft_kinds := v_soft_kinds || array['Cross Department'];
  end if;

  -- Subject eligibility (soft / overrideable)
  select exists (
    select 1 from public.faculty_subject_allocations fsa
    where fsa.faculty_id = v_fac.id and fsa.subject_id = v_req.subject_id
      and fsa.is_active and fsa.effective_from <= v_req.proxy_date
      and (fsa.effective_to is null or fsa.effective_to >= v_req.proxy_date)
  ) into v_has_allocation;
  select exists (
    select 1 from public.timetable_entries te
    where te.faculty_id = v_fac.id and te.subject_id = v_req.subject_id
  ) into v_teaches_same;
  if v_req.subject_id is not null then
    if v_settings.subject_eligibility_policy = 'allocation_only' and not v_has_allocation then
      v_soft := v_soft || array['No active faculty subject allocation for this subject (policy: allocation only)'];
      v_soft_kinds := v_soft_kinds || array['Subject Eligibility Exception'];
    elsif v_settings.subject_eligibility_policy = 'allocation_or_same_subject' and not v_has_allocation and not v_teaches_same then
      v_soft := v_soft || array['Faculty neither holds a subject allocation nor teaches this subject (policy: allocation or same subject)'];
      v_soft_kinds := v_soft_kinds || array['Subject Eligibility Exception'];
    end if;
  end if;
  v_same_branch := v_req.branch_id is not null and (
    v_fac.primary_branch_id = v_req.branch_id
    or exists (select 1 from public.timetable_entries te where te.faculty_id = v_fac.id and te.branch_id = v_req.branch_id)
  );

  -- Hard: approved leave overlap (counted day + session window)
  if exists (
    select 1 from public.leave_application_days d
    join public.leave_applications a on a.id = d.leave_application_id
    where a.faculty_id = v_fac.id
      and a.status in ('approved', 'cancellation_requested')
      and d.leave_date = v_req.proxy_date
      and d.is_counted_as_leave
      and (
        d.session_type = 'full_day'
        or (d.session_type = 'first_half' and v_req.start_time < time '12:00:00')
        or (d.session_type = 'second_half' and v_req.start_time >= time '12:00:00')
      )
  ) then
    v_hard := v_hard || array['Faculty is on approved leave at this time'];
  end if;

  -- Hard: timetable overlap (interval rule: existing_start < requested_end AND existing_end > requested_start)
  if exists (
    select 1 from public.timetable_entries te
    join public.working_days wd on wd.id = te.day_id
    where te.faculty_id = v_fac.id
      and te.id <> v_req.timetable_entry_id
      and (te.effective_from is null or te.effective_from <= v_req.proxy_date)
      and (te.effective_to is null or te.effective_to >= v_req.proxy_date)
      and lower(btrim(wd.day_code)) = any (public.proxy_weekday_codes(v_req.proxy_date))
      and te.start_time < v_req.end_time and te.end_time > v_req.start_time
  ) then
    v_hard := v_hard || array['Faculty already has a timetable lecture overlapping this slot'];
  end if;

  -- Hard: confirmed proxy overlap (excluding proxies for this same requirement)
  if exists (
    select 1 from public.proxy_allocations pa
    where pa.proxy_faculty_id = v_fac.id
      and coalesce(pa.proxy_date, pa.allocation_date) = v_req.proxy_date
      and pa.allocation_status in ('Assigned', 'Awaiting Acceptance', 'Accepted')
      and pa.proxy_requirement_id is distinct from v_req.id
      and pa.start_time is not null and pa.end_time is not null
      and pa.start_time < v_req.end_time and pa.end_time > v_req.start_time
  ) then
    v_hard := v_hard || array['Faculty already has a confirmed proxy lecture overlapping this slot'];
  end if;

  -- Workload counts
  select count(*) into v_daily_proxy from public.proxy_allocations pa
  where pa.proxy_faculty_id = v_fac.id
    and coalesce(pa.proxy_date, pa.allocation_date) = v_req.proxy_date
    and pa.allocation_status in ('Assigned', 'Awaiting Acceptance', 'Accepted', 'Completed');
  select count(*) into v_weekly_proxy from public.proxy_allocations pa
  where pa.proxy_faculty_id = v_fac.id
    and coalesce(pa.proxy_date, pa.allocation_date) between v_week_start and v_week_end
    and pa.allocation_status in ('Assigned', 'Awaiting Acceptance', 'Accepted', 'Completed');

  select count(*) into v_scheduled_today from public.timetable_entries te
  join public.working_days wd on wd.id = te.day_id
  where te.faculty_id = v_fac.id
    and (te.effective_from is null or te.effective_from <= v_req.proxy_date)
    and (te.effective_to is null or te.effective_to >= v_req.proxy_date)
    and lower(btrim(wd.day_code)) = any (public.proxy_weekday_codes(v_req.proxy_date));

  for v_day_offset in 0..6 loop
    select coalesce(sum(extract(epoch from (te.end_time - te.start_time)) / 60), 0)::integer
      into v_day_minutes
    from public.timetable_entries te
    join public.working_days wd on wd.id = te.day_id
    where te.faculty_id = v_fac.id
      and (te.effective_from is null or te.effective_from <= v_week_start + v_day_offset)
      and (te.effective_to is null or te.effective_to >= v_week_start + v_day_offset)
      and lower(btrim(wd.day_code)) = any (public.proxy_weekday_codes(v_week_start + v_day_offset));
    v_scheduled_week_minutes := v_scheduled_week_minutes + coalesce(v_day_minutes, 0);
  end loop;

  select coalesce(sum(extract(epoch from (pa.end_time - pa.start_time)) / 60), 0)::integer
    into v_proxy_week_minutes
  from public.proxy_allocations pa
  where pa.proxy_faculty_id = v_fac.id
    and coalesce(pa.proxy_date, pa.allocation_date) between v_week_start and v_week_end
    and pa.allocation_status in ('Assigned', 'Awaiting Acceptance', 'Accepted', 'Completed')
    and pa.start_time is not null and pa.end_time is not null;

  if v_settings.maximum_daily_proxy_lectures > 0 and v_daily_proxy + 1 > v_settings.maximum_daily_proxy_lectures then
    v_soft := v_soft || array[format('Maximum daily proxy lectures (%s) already reached', v_settings.maximum_daily_proxy_lectures)];
    v_soft_kinds := v_soft_kinds || array['Workload Limit Exceeded'];
  end if;
  if v_settings.maximum_weekly_proxy_lectures > 0 and v_weekly_proxy + 1 > v_settings.maximum_weekly_proxy_lectures then
    v_soft := v_soft || array[format('Maximum weekly proxy lectures (%s) already reached', v_settings.maximum_weekly_proxy_lectures)];
    v_soft_kinds := v_soft_kinds || array['Workload Limit Exceeded'];
  end if;

  if v_settings.workload_limit_enabled then
    select fws.maximum_weekly_hours into v_max_hours
    from public.faculty_workload_settings fws
    where fws.university_id = v_req.university_id
      and (fws.college_id is null or fws.college_id = v_fac.college_id)
      and (fws.designation_id is null or fws.designation_id = v_fac.designation_id)
      and (fws.employment_type_id is null or fws.employment_type_id = v_fac.employment_type_id)
      and fws.is_active and fws.maximum_weekly_hours is not null
      and fws.effective_from <= v_req.proxy_date
      and (fws.effective_to is null or fws.effective_to >= v_req.proxy_date)
    order by (fws.designation_id is not null)::integer desc,
             (fws.employment_type_id is not null)::integer desc,
             (fws.college_id is not null)::integer desc,
             fws.effective_from desc
    limit 1;
    if v_max_hours is not null
       and (v_scheduled_week_minutes + v_proxy_week_minutes + (v_new_end_min - v_new_start_min)) > v_max_hours * 60 then
      v_soft := v_soft || array[format('Weekly workload limit (%s hours from faculty workload settings) would be exceeded', v_max_hours)];
      v_soft_kinds := v_soft_kinds || array['Workload Limit Exceeded'];
    end if;
  end if;

  -- Consecutive chain + minimum break, using today's busy intervals
  v_chain_start := v_new_start_min;
  v_chain_end := v_new_end_min;
  v_chain_count := 1;
  v_changed := true;
  v_chain_guard := 0;
  while v_changed and v_chain_guard < 100 loop
    v_chain_guard := v_chain_guard + 1;
    v_changed := false;
    select true into v_changed from public.timetable_entries te
    join public.working_days wd on wd.id = te.day_id
    where te.faculty_id = v_fac.id and te.id <> v_req.timetable_entry_id
      and (te.effective_from is null or te.effective_from <= v_req.proxy_date)
      and (te.effective_to is null or te.effective_to >= v_req.proxy_date)
      and lower(btrim(wd.day_code)) = any (public.proxy_weekday_codes(v_req.proxy_date))
      and ((extract(hour from te.end_time)::integer * 60 + extract(minute from te.end_time)::integer) = v_chain_start
        or (extract(hour from te.start_time)::integer * 60 + extract(minute from te.start_time)::integer) = v_chain_end)
    limit 1;
    if v_changed then
      select least(v_chain_start, min(extract(hour from te.start_time)::integer * 60 + extract(minute from te.start_time)::integer)),
             greatest(v_chain_end, max(extract(hour from te.end_time)::integer * 60 + extract(minute from te.end_time)::integer))
        into v_chain_start, v_chain_end
      from public.timetable_entries te
      join public.working_days wd on wd.id = te.day_id
      where te.faculty_id = v_fac.id and te.id <> v_req.timetable_entry_id
        and (te.effective_from is null or te.effective_from <= v_req.proxy_date)
        and (te.effective_to is null or te.effective_to >= v_req.proxy_date)
        and lower(btrim(wd.day_code)) = any (public.proxy_weekday_codes(v_req.proxy_date))
        and ((extract(hour from te.end_time)::integer * 60 + extract(minute from te.end_time)::integer) = v_chain_start
          or (extract(hour from te.start_time)::integer * 60 + extract(minute from te.start_time)::integer) = v_chain_end);
      v_chain_count := v_chain_count + 1;
    end if;
    -- also extend through confirmed proxies adjacent to the chain
    select true into v_changed from public.proxy_allocations pa
    where pa.proxy_faculty_id = v_fac.id
      and coalesce(pa.proxy_date, pa.allocation_date) = v_req.proxy_date
      and pa.allocation_status in ('Assigned', 'Awaiting Acceptance', 'Accepted')
      and pa.proxy_requirement_id is distinct from v_req.id
      and pa.start_time is not null and pa.end_time is not null
      and ((extract(hour from pa.end_time)::integer * 60 + extract(minute from pa.end_time)::integer) = v_chain_start
        or (extract(hour from pa.start_time)::integer * 60 + extract(minute from pa.start_time)::integer) = v_chain_end)
    limit 1;
    if v_changed then
      select least(v_chain_start, min(extract(hour from pa.start_time)::integer * 60 + extract(minute from pa.start_time)::integer)),
             greatest(v_chain_end, max(extract(hour from pa.end_time)::integer * 60 + extract(minute from pa.end_time)::integer))
        into v_chain_start, v_chain_end
      from public.proxy_allocations pa
      where pa.proxy_faculty_id = v_fac.id
        and coalesce(pa.proxy_date, pa.allocation_date) = v_req.proxy_date
        and pa.allocation_status in ('Assigned', 'Awaiting Acceptance', 'Accepted')
        and pa.proxy_requirement_id is distinct from v_req.id
        and pa.start_time is not null and pa.end_time is not null
        and ((extract(hour from pa.end_time)::integer * 60 + extract(minute from pa.end_time)::integer) = v_chain_start
          or (extract(hour from pa.start_time)::integer * 60 + extract(minute from pa.start_time)::integer) = v_chain_end);
      v_chain_count := v_chain_count + 1;
    end if;
  end loop;

  if v_settings.maximum_consecutive_lectures > 0 and v_chain_count > v_settings.maximum_consecutive_lectures then
    v_soft := v_soft || array[format('Consecutive lecture limit (%s) would be exceeded (%s in a row)', v_settings.maximum_consecutive_lectures, v_chain_count)];
    v_soft_kinds := v_soft_kinds || array['Consecutive Limit Exceeded'];
  end if;

  if v_settings.minimum_break_between_lectures > 0 then
    select min(gap) into v_gap_min from (
      select (v_new_start_min - (extract(hour from te.end_time)::integer * 60 + extract(minute from te.end_time)::integer)) as gap
      from public.timetable_entries te
      join public.working_days wd on wd.id = te.day_id
      where te.faculty_id = v_fac.id and te.id <> v_req.timetable_entry_id
        and (te.effective_from is null or te.effective_from <= v_req.proxy_date)
        and (te.effective_to is null or te.effective_to >= v_req.proxy_date)
        and lower(btrim(wd.day_code)) = any (public.proxy_weekday_codes(v_req.proxy_date))
        and te.end_time <= v_req.start_time
      union all
      select ((extract(hour from te.start_time)::integer * 60 + extract(minute from te.start_time)::integer) - v_new_end_min) as gap
      from public.timetable_entries te
      join public.working_days wd on wd.id = te.day_id
      where te.faculty_id = v_fac.id and te.id <> v_req.timetable_entry_id
        and (te.effective_from is null or te.effective_from <= v_req.proxy_date)
        and (te.effective_to is null or te.effective_to >= v_req.proxy_date)
        and lower(btrim(wd.day_code)) = any (public.proxy_weekday_codes(v_req.proxy_date))
        and te.start_time >= v_req.end_time
    ) gaps;
    if v_gap_min is not null and v_gap_min < v_settings.minimum_break_between_lectures then
      v_soft := v_soft || array[format('Minimum break of %s minutes between lectures is not satisfied (nearest gap %s minutes)', v_settings.minimum_break_between_lectures, v_gap_min)];
      v_soft_kinds := v_soft_kinds || array['Minimum Break Exception'];
    end if;
  end if;

  -- Score (configurable weights; workload penalty keeps distribution fair)
  if v_has_allocation or v_teaches_same then
    v_score := v_score + v_settings.same_subject_priority;
    v_reason_parts := v_reason_parts || array['Teaches the same subject'];
  end if;
  if v_has_allocation then
    v_score := v_score + v_settings.verified_eligibility_priority;
    v_reason_parts := v_reason_parts || array['Holds a subject allocation for this subject'];
  end if;
  if v_same_dept then
    v_score := v_score + v_settings.same_department_priority;
    v_reason_parts := v_reason_parts || array['Same department'];
  end if;
  if v_same_branch then
    v_score := v_score + v_settings.same_branch_priority;
    v_reason_parts := v_reason_parts || array['Same branch'];
  end if;
  v_score := greatest(0, v_score - (v_daily_proxy * 5 + v_weekly_proxy * 2));

  return jsonb_build_object(
    'eligible', (array_length(v_hard, 1) is null and array_length(v_soft, 1) is null),
    'hard_exclusions', coalesce(to_jsonb(v_hard), '[]'::jsonb),
    'soft_exclusions', coalesce(to_jsonb(v_soft), '[]'::jsonb),
    'soft_kinds', coalesce(to_jsonb(v_soft_kinds), '[]'::jsonb),
    'score', round(v_score, 2),
    'factors', jsonb_build_object(
      'same_subject', (v_has_allocation or v_teaches_same),
      'has_subject_allocation', v_has_allocation,
      'teaches_same_subject', v_teaches_same,
      'same_department', v_same_dept,
      'same_college', v_same_college,
      'same_branch', v_same_branch
    ),
    'workload_snapshot', jsonb_build_object(
      'daily_proxy_count', v_daily_proxy,
      'weekly_proxy_count', v_weekly_proxy,
      'scheduled_today', v_scheduled_today,
      'scheduled_week_minutes', v_scheduled_week_minutes,
      'proxy_week_minutes', v_proxy_week_minutes,
      'consecutive_run', v_chain_count,
      'nearest_gap_minutes', v_gap_min,
      'maximum_weekly_hours', v_max_hours
    ),
    'reason', array_to_string(v_reason_parts, '; ')
  );
end
$$;

-- ---------------------------------------------------------------------------
-- 7. Requirement generation (approved leave + manual emergency absence)
-- ---------------------------------------------------------------------------
create or replace function public.proxy_reason_for_leave(
  p_university_id uuid, p_college_id uuid, p_application_id uuid
)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_app public.leave_applications%rowtype;
  v_code text;
  v_reason uuid;
begin
  select * into v_app from public.leave_applications where id = p_application_id;
  if not found then return null; end if;
  select lt.leave_code into v_code from public.leave_types lt where lt.id = v_app.leave_type_id;
  v_code := upper(coalesce(v_code, ''));
  if v_app.is_emergency then
    v_code := 'EMERGENCY_LEAVE';
  elsif v_code in ('ML', 'SL') then
    v_code := 'MEDICAL_LEAVE';
  elsif v_code = 'OD' then
    v_code := 'OFFICIAL_DUTY';
  else
    v_code := 'APPROVED_LEAVE';
  end if;
  select id into v_reason from public.proxy_reasons
  where university_id = p_university_id and reason_code = v_code
    and (college_id = p_college_id or college_id is null) and is_active
  order by (college_id is not null) desc
  limit 1;
  if v_reason is null then
    select id into v_reason from public.proxy_reasons
    where university_id = p_university_id and reason_code = 'APPROVED_LEAVE'
      and (college_id = p_college_id or college_id is null) and is_active
    order by (college_id is not null) desc
    limit 1;
  end if;
  return v_reason;
end
$$;

create or replace function public.generate_proxy_requirements_for_leave_internal(p_application_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app public.leave_applications%rowtype;
  v_day record;
  v_entry record;
  v_department uuid;
  v_reason_id uuid;
  v_existing uuid;
  v_new_id uuid;
  v_created integer := 0;
  v_existing_count integer := 0;
  v_settings public.proxy_settings%rowtype;
  v_has_settings boolean := false;
begin
  select * into v_app from public.leave_applications where id = p_application_id;
  if not found then return jsonb_build_object('created', 0, 'existing', 0, 'reason', 'leave application not found'); end if;
  if v_app.status not in ('approved', 'cancellation_requested') then
    return jsonb_build_object('created', 0, 'existing', 0, 'reason', 'leave is not approved');
  end if;
  v_reason_id := public.proxy_reason_for_leave(v_app.university_id, v_app.college_id, v_app.id);
  begin
    v_settings := public.proxy_effective_settings(v_app.university_id, v_app.college_id);
    v_has_settings := true;
  exception when others then
    v_settings := null;
  end;

  for v_day in
    select d.leave_date, d.session_type from public.leave_application_days d
    where d.leave_application_id = v_app.id and d.is_counted_as_leave
    order by d.leave_date
  loop
    for v_entry in
      select e.id, e.subject_id, e.branch_id, e.semester_id, e.division_id, e.room_id,
             e.start_time, e.end_time, e.session_type, ts.start_time as slot_start, ts.is_break,
             s.department_id as subject_department_id, b.department_id as branch_department_id
      from public.timetable_entries e
      join public.timetable_versions tv on tv.id = e.timetable_version_id
      join public.working_days wd on wd.id = e.day_id
      left join public.time_slots ts on ts.id = e.time_slot_id
      left join public.subjects s on s.id = e.subject_id
      left join public.branches b on b.id = e.branch_id
      where e.faculty_id = v_app.faculty_id
        and e.university_id = v_app.university_id
        and lower(coalesce(tv.status, '')) like '%publish%'
        and (e.effective_from is null or e.effective_from <= v_day.leave_date)
        and (e.effective_to is null or e.effective_to >= v_day.leave_date)
        and lower(btrim(wd.day_code)) = any (public.proxy_weekday_codes(v_day.leave_date))
        and coalesce(ts.is_break, false) = false
        and (
          v_day.session_type = 'full_day'
          or (v_day.session_type = 'first_half' and coalesce(ts.start_time, e.start_time) < time '12:00:00')
          or (v_day.session_type = 'second_half' and coalesce(ts.start_time, e.start_time) >= time '12:00:00')
        )
      order by e.start_time
    loop
      v_department := coalesce(v_entry.subject_department_id, v_entry.branch_department_id, v_app.department_id);
      if v_department is null then continue; end if;

      select id into v_existing from public.proxy_requirements
      where timetable_entry_id = v_entry.id and proxy_date = v_day.leave_date
        and requirement_status in ('Required','Suggested','Pending Approval','Assigned','Awaiting Acceptance','Accepted','Unresolved')
      limit 1;
      if v_existing is not null then
        v_existing_count := v_existing_count + 1;
        continue;
      end if;

      begin
        v_new_id := null;
        insert into public.proxy_requirements (
          university_id, college_id, department_id, requirement_number, original_faculty_id,
          timetable_entry_id, leave_application_id, proxy_date, start_time, end_time,
          subject_id, branch_id, semester_id, division_id, room_id, proxy_reason_id,
          reason_details, requirement_status, created_by
        ) values (
          v_app.university_id, v_app.college_id, v_department,
          public.next_proxy_number(v_app.university_id, v_app.college_id, v_day.leave_date),
          v_app.faculty_id, v_entry.id, v_app.id, v_day.leave_date, v_entry.start_time, v_entry.end_time,
          v_entry.subject_id, v_entry.branch_id, v_entry.semester_id, v_entry.division_id, v_entry.room_id,
          v_reason_id,
          format('Approved leave %s (%s to %s)', v_app.leave_application_number, v_day.leave_date, v_day.leave_date),
          'Required', v_app.applicant_user_id
        ) returning id into v_new_id;
      exception when unique_violation then
        v_existing_count := v_existing_count + 1;
        continue;
      end;
      v_created := v_created + 1;
      perform public.log_proxy_event(
        v_app.university_id, v_new_id, null, 'Proxy Required', null, 'Required',
        'Generated from approved leave ' || v_app.leave_application_number,
        jsonb_build_object('leave_application_id', v_app.id, 'timetable_entry_id', v_entry.id)
      );
      if v_has_settings and v_settings.auto_suggest_enabled then
        perform public.generate_proxy_suggestions_internal(v_new_id, v_app.applicant_user_id);
      end if;
    end loop;
  end loop;
  return jsonb_build_object('created', v_created, 'existing', v_existing_count);
end
$$;

create or replace function public.proxy_leave_manageable(p_application_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_app public.leave_applications%rowtype;
begin
  select * into v_app from public.leave_applications where id = p_application_id;
  if not found then return false; end if;
  if public.current_user_role()::text = 'university_admin' then return true; end if;
  if public.current_user_role()::text = 'principal' and v_app.college_id = public.current_college_id() then return true; end if;
  if public.current_user_role()::text = 'hod' and v_app.department_id = public.current_department_id() then return true; end if;
  return false;
end
$$;

create or replace function public.generate_proxy_requirements_for_leave(p_application_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if not public.proxy_leave_manageable(p_application_id) then
    raise exception 'You are not authorized to generate proxy requirements for this leave application' using errcode = '42501';
  end if;
  return public.generate_proxy_requirements_for_leave_internal(p_application_id);
end
$$;

create or replace function public.generate_proxy_requirements_for_range(p_from date, p_to date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app record;
  v_result jsonb;
  v_created integer := 0;
  v_existing integer := 0;
  v_role text := public.current_user_role()::text;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if v_role not in ('university_admin', 'principal', 'hod') then
    raise exception 'Only University Admin, Principal or HOD can generate proxy requirements' using errcode = '42501';
  end if;
  if p_to < p_from then raise exception 'To date must be on or after From date' using errcode = '23514'; end if;
  for v_app in
    select a.id from public.leave_applications a
    where a.university_id = public.current_university_id()
      and a.status in ('approved', 'cancellation_requested')
      and a.from_date <= p_to and a.to_date >= p_from
      and (
        v_role = 'university_admin'
        or (v_role = 'principal' and a.college_id = public.current_college_id())
        or (v_role = 'hod' and a.department_id = public.current_department_id())
      )
    order by a.from_date
  loop
    v_result := public.generate_proxy_requirements_for_leave_internal(v_app.id);
    v_created := v_created + coalesce((v_result ->> 'created')::integer, 0);
    v_existing := v_existing + coalesce((v_result ->> 'existing')::integer, 0);
  end loop;
  return jsonb_build_object('created', v_created, 'existing', v_existing, 'from_date', p_from, 'to_date', p_to);
end
$$;

create or replace function public.create_proxy_requirement(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.timetable_entries%rowtype;
  v_faculty public.faculty_profiles%rowtype;
  v_department uuid;
  v_date date := coalesce(nullif(p_payload ->> 'proxy_date', '')::date, current_date);
  v_existing uuid;
  v_reason_id uuid := nullif(p_payload ->> 'proxy_reason_id', '')::uuid;
  v_details text := coalesce(nullif(p_payload ->> 'reason_details', ''), 'Manually reported absence');
  v_new_id uuid;
  v_role text := public.current_user_role()::text;
  v_subject_department uuid;
  v_branch_department uuid;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if v_role not in ('university_admin', 'principal', 'hod') then
    raise exception 'Only University Admin, Principal or HOD can create a proxy requirement' using errcode = '42501';
  end if;
  select * into v_entry from public.timetable_entries where id = nullif(p_payload ->> 'timetable_entry_id', '')::uuid;
  if not found then raise exception 'Timetable entry not found' using errcode = 'P0002'; end if;
  if v_entry.faculty_id is null then raise exception 'Timetable entry has no assigned faculty' using errcode = '23514'; end if;
  select * into v_faculty from public.faculty_profiles where id = v_entry.faculty_id;
  if not found then raise exception 'Original faculty profile not found' using errcode = 'P0002'; end if;
  select department_id into v_subject_department from public.subjects where id = v_entry.subject_id;
  select department_id into v_branch_department from public.branches where id = v_entry.branch_id;
  v_department := coalesce(v_subject_department, v_branch_department, v_faculty.primary_department_id);
  if v_department is null then raise exception 'Cannot determine department for this timetable entry' using errcode = '23514'; end if;
  if v_role = 'principal' and v_entry.college_id is distinct from public.current_college_id() then
    raise exception 'Timetable entry is outside your college' using errcode = '42501';
  end if;
  if v_role = 'hod' and v_department is distinct from public.current_department_id() then
    raise exception 'Timetable entry is outside your department' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.working_days wd
    where wd.id = v_entry.day_id
      and lower(btrim(wd.day_code)) <> all (public.proxy_weekday_codes(v_date))
  ) then
    raise exception 'Timetable entry does not run on %', v_date using errcode = '23514';
  end if;

  select id into v_existing from public.proxy_requirements
  where timetable_entry_id = v_entry.id and proxy_date = v_date
    and requirement_status in ('Required','Suggested','Pending Approval','Assigned','Awaiting Acceptance','Accepted','Unresolved')
  limit 1;
  if v_existing is not null then return v_existing; end if;

  if v_reason_id is null then
    select id into v_reason_id from public.proxy_reasons
    where university_id = v_entry.university_id and reason_code in ('FACULTY_ABSENT', 'APPROVED_LEAVE', 'EMERGENCY_LEAVE')
      and (college_id = v_entry.college_id or college_id is null) and is_active
    order by (college_id is not null) desc,
             case reason_code when 'FACULTY_ABSENT' then 0 when 'EMERGENCY_LEAVE' then 1 else 2 end
    limit 1;
  end if;

  begin
    insert into public.proxy_requirements (
      university_id, college_id, department_id, requirement_number, original_faculty_id,
      timetable_entry_id, leave_application_id, proxy_date, start_time, end_time,
      subject_id, branch_id, semester_id, division_id, room_id, proxy_reason_id,
      reason_details, requirement_status, created_by
    ) values (
      v_entry.university_id, v_entry.college_id, v_department,
      public.next_proxy_number(v_entry.university_id, v_entry.college_id, v_date),
      v_entry.faculty_id, v_entry.id, null, v_date, v_entry.start_time, v_entry.end_time,
      v_entry.subject_id, v_entry.branch_id, v_entry.semester_id, v_entry.division_id, v_entry.room_id,
      v_reason_id, v_details, 'Required', (select auth.uid())
    ) returning id into v_new_id;
  exception when unique_violation then
    select id into v_new_id from public.proxy_requirements
    where timetable_entry_id = v_entry.id and proxy_date = v_date
      and requirement_status in ('Required','Suggested','Pending Approval','Assigned','Awaiting Acceptance','Accepted','Unresolved')
    limit 1;
    return v_new_id;
  end;
  perform public.log_proxy_event(
    v_entry.university_id, v_new_id, null, 'Proxy Required', null, 'Required',
    v_details, jsonb_build_object('manual', true, 'timetable_entry_id', v_entry.id)
  );
  return v_new_id;
end
$$;

-- ---------------------------------------------------------------------------
-- 8. Workload snapshots + suggestion engine
-- ---------------------------------------------------------------------------
create or replace function public.proxy_requirement_manageable(p_requirement_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_req public.proxy_requirements%rowtype;
begin
  select * into v_req from public.proxy_requirements where id = p_requirement_id;
  if not found then return false; end if;
  if public.current_user_role()::text = 'university_admin' then return true; end if;
  if public.current_user_role()::text = 'principal' and v_req.college_id = public.current_college_id() then return true; end if;
  if public.current_user_role()::text = 'hod' and v_req.department_id = public.current_department_id() then return true; end if;
  return false;
end
$$;

create or replace function public.refresh_proxy_workload_internal(p_faculty_id uuid, p_date date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fac public.faculty_profiles%rowtype;
  v_settings public.proxy_settings%rowtype;
  v_has_settings boolean := false;
  v_scheduled_today integer := 0;
  v_scheduled_minutes integer := 0;
  v_allocated integer := 0;
  v_completed integer := 0;
  v_proxy_minutes integer := 0;
  v_week_start date := p_date - (((extract(dow from p_date)::integer + 6) % 7)::integer);
  v_week_end date := v_week_start + 6;
  v_week_scheduled_minutes integer := 0;
  v_week_proxy_minutes integer := 0;
  v_week_proxy_count integer := 0;
  v_day_offset integer;
  v_day_minutes integer := 0;
  v_id uuid;
begin
  select * into v_fac from public.faculty_profiles where id = p_faculty_id;
  if not found then raise exception 'Faculty not found' using errcode = 'P0002'; end if;
  begin
    v_settings := public.proxy_effective_settings(v_fac.university_id, v_fac.college_id);
    v_has_settings := true;
  exception when others then
    v_settings := null;
  end;

  select count(*), coalesce(sum(extract(epoch from (te.end_time - te.start_time)) / 60), 0)::integer
    into v_scheduled_today, v_scheduled_minutes
  from public.timetable_entries te
  join public.working_days wd on wd.id = te.day_id
  where te.faculty_id = v_fac.id
    and (te.effective_from is null or te.effective_from <= p_date)
    and (te.effective_to is null or te.effective_to >= p_date)
    and lower(btrim(wd.day_code)) = any (public.proxy_weekday_codes(p_date));

  select
    count(*) filter (where pa.allocation_status in ('Assigned', 'Awaiting Acceptance', 'Accepted')),
    count(*) filter (where pa.allocation_status = 'Completed'),
    coalesce(sum(extract(epoch from (pa.end_time - pa.start_time)) / 60) filter (where pa.start_time is not null), 0)::integer
    into v_allocated, v_completed, v_proxy_minutes
  from public.proxy_allocations pa
  where pa.proxy_faculty_id = v_fac.id and coalesce(pa.proxy_date, pa.allocation_date) = p_date;

  for v_day_offset in 0..6 loop
    select coalesce(sum(extract(epoch from (te.end_time - te.start_time)) / 60), 0)::integer
      into v_day_minutes
    from public.timetable_entries te
    join public.working_days wd on wd.id = te.day_id
    where te.faculty_id = v_fac.id
      and (te.effective_from is null or te.effective_from <= v_week_start + v_day_offset)
      and (te.effective_to is null or te.effective_to >= v_week_start + v_day_offset)
      and lower(btrim(wd.day_code)) = any (public.proxy_weekday_codes(v_week_start + v_day_offset));
    v_week_scheduled_minutes := v_week_scheduled_minutes + coalesce(v_day_minutes, 0);
  end loop;

  select count(*), coalesce(sum(extract(epoch from (pa.end_time - pa.start_time)) / 60) filter (where pa.start_time is not null), 0)::integer
    into v_week_proxy_count, v_week_proxy_minutes
  from public.proxy_allocations pa
  where pa.proxy_faculty_id = v_fac.id
    and coalesce(pa.proxy_date, pa.allocation_date) between v_week_start and v_week_end
    and pa.allocation_status in ('Assigned', 'Awaiting Acceptance', 'Accepted', 'Completed');

  insert into public.proxy_workload_snapshots (
    university_id, faculty_id, proxy_date, scheduled_lecture_count, allocated_proxy_count,
    completed_proxy_count, daily_workload, weekly_workload, snapshot_data, calculated_at
  ) values (
    v_fac.university_id, v_fac.id, p_date, v_scheduled_today, v_allocated, v_completed,
    case when v_has_settings and v_settings.workload_calculation_method = 'teaching_minutes'
      then (v_scheduled_minutes + v_proxy_minutes)::numeric else (v_scheduled_today + v_allocated)::numeric end,
    case when v_has_settings and v_settings.workload_calculation_method = 'teaching_minutes'
      then (v_week_scheduled_minutes + v_week_proxy_minutes)::numeric else (v_week_proxy_count)::numeric end,
    jsonb_build_object(
      'scheduled_minutes', v_scheduled_minutes,
      'proxy_minutes', v_proxy_minutes,
      'week_scheduled_minutes', v_week_scheduled_minutes,
      'week_proxy_minutes', v_week_proxy_minutes,
      'week_start', v_week_start, 'week_end', v_week_end,
      'method', coalesce(v_settings.workload_calculation_method, 'count_lectures')
    ),
    now()
  )
  on conflict (faculty_id, proxy_date) do update set
    scheduled_lecture_count = excluded.scheduled_lecture_count,
    allocated_proxy_count = excluded.allocated_proxy_count,
    completed_proxy_count = excluded.completed_proxy_count,
    daily_workload = excluded.daily_workload,
    weekly_workload = excluded.weekly_workload,
    snapshot_data = excluded.snapshot_data,
    calculated_at = now()
  returning id into v_id;
  return v_id;
end
$$;

create or replace function public.refresh_proxy_workload(p_faculty_id uuid, p_date date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_fac public.faculty_profiles%rowtype;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select * into v_fac from public.faculty_profiles where id = p_faculty_id;
  if not found then raise exception 'Faculty not found' using errcode = 'P0002'; end if;
  if public.current_user_role()::text = 'university_admin' then return public.refresh_proxy_workload_internal(p_faculty_id, p_date); end if;
  if public.current_user_role()::text = 'principal' and v_fac.college_id = public.current_college_id() then return public.refresh_proxy_workload_internal(p_faculty_id, p_date); end if;
  if public.current_user_role()::text = 'hod' and v_fac.primary_department_id = public.current_department_id() then return public.refresh_proxy_workload_internal(p_faculty_id, p_date); end if;
  if v_fac.profile_id = (select auth.uid()) then return public.refresh_proxy_workload_internal(p_faculty_id, p_date); end if;
  raise exception 'You are not authorized to refresh this faculty workload' using errcode = '42501';
end
$$;

create or replace function public.generate_proxy_suggestions_internal(p_requirement_id uuid, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.proxy_requirements%rowtype;
  v_settings public.proxy_settings%rowtype;
  v_candidate record;
  v_eval jsonb;
  v_eligible integer := 0;
  v_ineligible integer := 0;
  v_expires timestamptz;
  v_allocated_id uuid := null;
  v_top_faculty uuid;
  v_reason_text text := '';
  v_hod_users uuid[] := array[]::uuid[];
begin
  select * into v_req from public.proxy_requirements where id = p_requirement_id;
  if not found then raise exception 'Proxy requirement not found' using errcode = 'P0002'; end if;
  if v_req.requirement_status not in ('Required', 'Suggested', 'Unresolved') then
    raise exception 'Suggestions can only be generated for an open proxy requirement (current: %)', v_req.requirement_status
      using errcode = '23514';
  end if;
  v_settings := public.proxy_effective_settings(v_req.university_id, v_req.college_id);
  v_expires := least((v_req.proxy_date + v_req.start_time)::timestamp at time zone 'UTC', now() + interval '7 days');

  update public.proxy_suggestions set status = 'superseded'
  where proxy_requirement_id = v_req.id and status = 'active';

  for v_candidate in
    select fp.id, fp.full_name from public.faculty_profiles fp
    where fp.university_id = v_req.university_id
      and fp.id <> v_req.original_faculty_id
      and (fp.college_id = v_req.college_id or v_settings.cross_college_allowed)
    order by fp.full_name
    limit 600
  loop
    v_eval := public.evaluate_proxy_candidate(v_req.id, v_candidate.id);
    v_reason_text := case when coalesce((v_eval ->> 'eligible')::boolean, false)
      then coalesce(nullif(v_eval ->> 'reason', ''), 'Eligible')
      else 'Excluded: ' || coalesce((select string_agg(x, '; ') from jsonb_array_elements_text(coalesce(v_eval -> 'hard_exclusions', '[]'::jsonb)) x), '')
        || case when jsonb_array_length(coalesce(v_eval -> 'soft_exclusions', '[]'::jsonb)) > 0
            then (case when coalesce((select string_agg(x, '; ') from jsonb_array_elements_text(coalesce(v_eval -> 'hard_exclusions', '[]'::jsonb)) x), '') <> '' then '; ' else '' end)
              || 'Overrideable: ' || (select string_agg(x, '; ') from jsonb_array_elements_text(coalesce(v_eval -> 'soft_exclusions', '[]'::jsonb)) x)
            else '' end
      end;
    insert into public.proxy_suggestions (
      university_id, proxy_requirement_id, suggested_faculty_id, priority_score, priority_rank,
      eligibility_result, workload_snapshot, suggestion_reason, is_eligible, status, expires_at
    ) values (
      v_req.university_id, v_req.id, v_candidate.id,
      coalesce((v_eval ->> 'score')::numeric, 0), 0,
      v_eval, coalesce(v_eval -> 'workload_snapshot', '{}'::jsonb),
      v_reason_text,
      coalesce((v_eval ->> 'eligible')::boolean, false), 'active', v_expires
    );
    if coalesce((v_eval ->> 'eligible')::boolean, false) then v_eligible := v_eligible + 1; else v_ineligible := v_ineligible + 1; end if;
  end loop;

  with ranked as (
    select s.id, row_number() over (order by s.priority_score desc, fp.full_name asc) as rn
    from public.proxy_suggestions s
    join public.faculty_profiles fp on fp.id = s.suggested_faculty_id
    where s.proxy_requirement_id = v_req.id and s.status = 'active' and s.is_eligible
  )
  update public.proxy_suggestions s set priority_rank = ranked.rn::integer
  from ranked where s.id = ranked.id;

  update public.proxy_requirements set requirement_status = 'Suggested', updated_at = now()
  where id = v_req.id and requirement_status in ('Required', 'Unresolved');

  perform public.log_proxy_event(
    v_req.university_id, v_req.id, null, 'Suggestions Generated', v_req.requirement_status, 'Suggested',
    format('%s eligible, %s ineligible candidate(s) evaluated', v_eligible, v_ineligible),
    jsonb_build_object('eligible', v_eligible, 'ineligible', v_ineligible)
  );

  select array_agg(user_id) into v_hod_users from public.user_roles
  where university_id = v_req.university_id and role::text = 'hod'
    and department_id = v_req.department_id and is_active;
  perform public.notify_proxy_users(
    v_hod_users, 'Proxy suggestions generated',
    format('Suggestions are ready for proxy requirement %s on %s at %s.', v_req.requirement_number, v_req.proxy_date, v_req.start_time),
    v_req.department_id
  );

  for v_candidate in
    select suggested_faculty_id from public.proxy_suggestions
    where proxy_requirement_id = v_req.id and status = 'active' and is_eligible
  loop
    perform public.refresh_proxy_workload_internal(v_candidate.suggested_faculty_id, v_req.proxy_date);
  end loop;

  if v_settings.auto_allocate_enabled and not v_settings.require_hod_approval and not v_settings.require_principal_approval then
    select suggested_faculty_id into v_top_faculty from public.proxy_suggestions
    where proxy_requirement_id = v_req.id and status = 'active' and is_eligible and priority_rank = 1
    limit 1;
    if v_top_faculty is not null then
      begin
        v_allocated_id := public.allocate_proxy_internal(
          v_req.id, v_top_faculty, 'Automatic Suggestion', 'Auto-allocated rank-1 suggestion', '', p_actor, null, null
        );
        perform public.log_proxy_event(
          v_req.university_id, v_req.id, v_allocated_id, 'Proxy Assigned', 'Suggested', null,
          'Automatic allocation of rank-1 suggestion', jsonb_build_object('automatic', true)
        );
      exception when others then
        perform public.log_proxy_event(
          v_req.university_id, v_req.id, null, 'Suggestions Generated', null, null,
          'Automatic allocation failed safely: ' || sqlerrm, jsonb_build_object('auto_allocate_failed', true)
        );
        v_allocated_id := null;
      end;
    end if;
  end if;

  return jsonb_build_object(
    'eligible', v_eligible, 'ineligible', v_ineligible,
    'allocated_id', v_allocated_id,
    'requirement_id', v_req.id
  );
end
$$;

create or replace function public.generate_proxy_suggestions(p_requirement_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.proxy_requirements%rowtype;
  v_settings public.proxy_settings%rowtype;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if not public.proxy_requirement_manageable(p_requirement_id) then
    raise exception 'You are not authorized to generate suggestions for this requirement' using errcode = '42501';
  end if;
  select * into v_req from public.proxy_requirements where id = p_requirement_id;
  v_settings := public.proxy_effective_settings(v_req.university_id, v_req.college_id);
  if not v_settings.auto_suggest_enabled then
    raise exception 'Automatic suggestions are disabled in proxy settings; manual allocation remains available' using errcode = '23514';
  end if;
  return public.generate_proxy_suggestions_internal(p_requirement_id, (select auth.uid()));
end
$$;

-- ---------------------------------------------------------------------------
-- 9. Allocation engine (advisory-lock serialized, revalidated at write time)
-- ---------------------------------------------------------------------------
create or replace function public.allocate_proxy_internal(
  p_requirement_id uuid, p_faculty_id uuid, p_allocation_type text, p_reason text,
  p_remarks text, p_actor uuid, p_override_type text, p_override_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.proxy_requirements%rowtype;
  v_fac public.faculty_profiles%rowtype;
  v_original public.faculty_profiles%rowtype;
  v_settings public.proxy_settings%rowtype;
  v_eval jsonb;
  v_hard text[] := array[]::text[];
  v_soft_kinds text[] := array[]::text[];
  v_actor_role text := '';
  v_alloc_id uuid;
  v_step_order integer := 0;
  v_blocking_pending boolean := false;
  v_final_status text;
  v_reason text := coalesce(nullif(btrim(p_reason), ''), nullif((select reason_details from public.proxy_requirements where id = p_requirement_id), ''), 'Proxy allocation');
  v_override_kind text := nullif(btrim(coalesce(p_override_type, '')), '');
  v_existing_active integer;
  v_step_role text;
  v_step_kind text;
  v_is_emergency boolean := (p_allocation_type = 'Emergency Allocation');
  v_notify_users uuid[] := array[]::uuid[];
begin
  select * into v_req from public.proxy_requirements where id = p_requirement_id for update;
  if not found then raise exception 'Proxy requirement not found' using errcode = 'P0002'; end if;
  if v_req.requirement_status not in ('Required', 'Suggested', 'Unresolved') then
    raise exception 'Requirement % is not open for allocation (current: %)', v_req.requirement_number, v_req.requirement_status
      using errcode = '23514';
  end if;
  select * into v_fac from public.faculty_profiles where id = p_faculty_id;
  if not found then raise exception 'Proxy faculty not found' using errcode = 'P0002'; end if;
  select * into v_original from public.faculty_profiles where id = v_req.original_faculty_id;
  v_settings := public.proxy_effective_settings(v_req.university_id, v_req.college_id);

  -- Serialize concurrent allocations for the same faculty member on this date.
  perform pg_advisory_xact_lock(hashtext(v_req.university_id::text || '|' || v_fac.id::text || '|' || v_req.proxy_date::text));

  select count(*) into v_existing_active from public.proxy_allocations
  where proxy_requirement_id = v_req.id
    and allocation_status in ('Pending Approval', 'Assigned', 'Awaiting Acceptance', 'Accepted');
  if v_existing_active > 0 then
    raise exception 'Requirement already has an active proxy allocation; reassign it instead' using errcode = '23514';
  end if;

  if p_actor is not null then
    select role::text into v_actor_role from public.user_roles
    where user_id = p_actor and university_id = v_req.university_id and is_active
    order by case role::text when 'university_admin' then 0 when 'principal' then 1 when 'hod' then 2 else 3 end
    limit 1;
  end if;

  v_eval := public.evaluate_proxy_candidate(v_req.id, v_fac.id);
  select coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(v_eval -> 'hard_exclusions', '[]'::jsonb)) x), array[]::text[]) into v_hard;
  select coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(v_eval -> 'soft_kinds', '[]'::jsonb)) x), array[]::text[]) into v_soft_kinds;

  if array_length(v_hard, 1) is not null then
    raise exception 'Faculty is not eligible: %', array_to_string(v_hard, '; ') using errcode = '23514';
  end if;
  if array_length(v_soft_kinds, 1) is not null then
    if v_override_kind is null or not (v_override_kind = any (v_soft_kinds)) then
      raise exception 'Faculty needs an authorized override (%): %',
        array_to_string(v_soft_kinds, ', '),
        coalesce((select string_agg(x, '; ') from jsonb_array_elements_text(coalesce(v_eval -> 'soft_exclusions', '[]'::jsonb)) x), '')
        using errcode = '23514';
    end if;
    if not v_settings.allow_manual_override and not (v_is_emergency and v_settings.allow_emergency_allocation) then
      raise exception 'Manual overrides are disabled in proxy settings' using errcode = '42501';
    end if;
    if length(btrim(coalesce(p_override_reason, ''))) < 5 then
      raise exception 'An override reason (at least 5 characters) is required' using errcode = '23514';
    end if;
  end if;
  if length(v_reason) < 5 then v_reason := 'Proxy allocation - ' || v_reason; end if;

  insert into public.proxy_allocations (
    university_id, college_id, department_id, allocation_date, period_label, timetable_id,
    class_label, subject_label, original_faculty_id, original_faculty_name,
    proxy_faculty_id, proxy_faculty_name, reason, status, allocated_by,
    proxy_requirement_id, timetable_entry_id, proxy_date, start_time, end_time,
    subject_id, branch_id, semester_id, division_id, room_id,
    allocation_type, allocation_reason, allocation_remarks, allocation_status, instructions
  ) values (
    v_req.university_id, v_req.college_id, v_req.department_id, v_req.proxy_date,
    format('%s - %s', v_req.start_time, v_req.end_time), v_req.timetable_entry_id,
    '', '',
    v_req.original_faculty_id, coalesce(v_original.full_name, 'Original Faculty'),
    v_fac.id, coalesce(v_fac.full_name, 'Proxy Faculty'),
    left(v_reason, 1000), 'proposed', p_actor,
    v_req.id, v_req.timetable_entry_id, v_req.proxy_date, v_req.start_time, v_req.end_time,
    v_req.subject_id, v_req.branch_id, v_req.semester_id, v_req.division_id, v_req.room_id,
    p_allocation_type, left(v_reason, 1000), p_remarks, 'Pending Approval',
    coalesce(p_remarks, '')
  ) returning id into v_alloc_id;

  -- Approval steps: HOD (if required and allocator is not HOD), Principal (if required
  -- or forced by a non-emergency override). Emergency allocations get a non-blocking
  -- principal review step instead of a blocking approval.
  for v_step_role, v_step_kind in
    select * from (values
      ('hod', 'approval'),
      ('principal', 'approval')
    ) as t(role_name, kind_name)
    where (t.role_name = 'hod' and v_settings.require_hod_approval and v_actor_role <> 'hod'
           and not (v_override_kind is not null and not v_is_emergency and v_step_role = 'hod' and false))
       or (t.role_name = 'principal' and (
             (v_settings.require_principal_approval and v_actor_role <> 'principal')
             or (v_override_kind is not null and not v_is_emergency)
             or v_is_emergency
           ))
  loop
    v_step_order := v_step_order + 1;
    insert into public.proxy_approval_steps (
      university_id, proxy_allocation_id, step_order, approver_role, step_kind, approval_status
    ) values (
      v_req.university_id, v_alloc_id, v_step_order, v_step_role, v_step_kind,
      case when v_step_kind = 'review' then 'Pending' else 'Pending' end
    );
    if v_step_kind = 'approval' then v_blocking_pending := true; end if;
  end loop;

  -- Steps the allocator personally satisfies are recorded as approved by them.
  if v_actor_role in ('hod', 'principal', 'university_admin') then
    update public.proxy_approval_steps
    set approval_status = 'Approved', approver_user_id = p_actor,
        remarks = 'Recorded by allocating ' || v_actor_role, action_at = now()
    where proxy_allocation_id = v_alloc_id and step_kind = 'approval'
      and approver_role = v_actor_role;
    if not exists (
      select 1 from public.proxy_approval_steps
      where proxy_allocation_id = v_alloc_id and step_kind = 'approval' and approval_status = 'Pending'
    ) then
      v_blocking_pending := false;
    end if;
  end if;

  if v_override_kind is not null then
    insert into public.proxy_manual_overrides (
      university_id, proxy_allocation_id, override_type, reason, requested_by, approved_by, approval_status
    ) values (
      v_req.university_id, v_alloc_id, v_override_kind, p_override_reason, p_actor,
      case when v_is_emergency then p_actor else null end,
      case when v_is_emergency then 'Approved' else 'Pending Approval' end
    );
  end if;

  if v_blocking_pending then
    v_final_status := 'Pending Approval';
  elsif v_settings.require_proxy_acceptance then
    v_final_status := 'Awaiting Acceptance';
  else
    v_final_status := 'Assigned';
  end if;

  update public.proxy_allocations set
    allocation_status = v_final_status,
    status = case when v_final_status = 'Pending Approval' then 'proposed' else 'approved' end,
    updated_at = now()
  where id = v_alloc_id;

  perform public.proxy_check_transition(v_req.university_id, 'requirement', v_req.requirement_status, v_final_status);
  update public.proxy_requirements set requirement_status = v_final_status, updated_at = now()
  where id = v_req.id;

  update public.proxy_suggestions set status = 'allocated'
  where proxy_requirement_id = v_req.id and suggested_faculty_id = v_fac.id and status = 'active';

  perform public.log_proxy_event(
    v_req.university_id, v_req.id, v_alloc_id, 'Proxy Assigned', v_req.requirement_status, v_final_status,
    coalesce(nullif(p_remarks, ''), v_reason),
    jsonb_build_object('allocation_type', p_allocation_type, 'proxy_faculty_id', v_fac.id, 'override_type', v_override_kind, 'evaluation', v_eval)
  );
  if v_blocking_pending then
    perform public.log_proxy_event(
      v_req.university_id, v_req.id, v_alloc_id, 'Approval Requested', null, 'Pending Approval',
      'Proxy allocation awaits approval', jsonb_build_object('allocation_id', v_alloc_id)
    );
  end if;
  if v_override_kind is not null and v_is_emergency then
    perform public.log_proxy_event(
      v_req.university_id, v_req.id, v_alloc_id, 'Emergency Override', null, v_final_status,
      p_override_reason, jsonb_build_object('override_type', v_override_kind)
    );
  end if;

  if v_fac.profile_id is not null then
    v_notify_users := v_notify_users || array[v_fac.profile_id];
  end if;
  if v_original.profile_id is not null then
    v_notify_users := v_notify_users || array[v_original.profile_id];
  end if;
  perform public.notify_proxy_users(
    v_notify_users,
    case when v_final_status = 'Awaiting Acceptance' then 'Proxy lecture: acceptance needed'
         when v_final_status = 'Pending Approval' then 'Proxy allocation created'
         else 'Proxy lecture assigned' end,
    format('Proxy for %s on %s %s-%s. Status: %s. Reason: %s',
      coalesce(v_original.full_name, 'a faculty member'), v_req.proxy_date, v_req.start_time, v_req.end_time, v_final_status, v_reason),
    v_req.department_id
  );

  perform public.refresh_proxy_workload_internal(v_fac.id, v_req.proxy_date);
  return v_alloc_id;
end
$$;

create or replace function public.allocate_proxy(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req_id uuid := nullif(p_payload ->> 'proxy_requirement_id', '')::uuid;
  v_faculty_id uuid := nullif(p_payload ->> 'proxy_faculty_id', '')::uuid;
  v_type text := coalesce(nullif(p_payload ->> 'allocation_type', ''), 'Manual Allocation');
  v_req public.proxy_requirements%rowtype;
  v_settings public.proxy_settings%rowtype;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if public.current_user_role()::text not in ('university_admin', 'principal', 'hod') then
    raise exception 'Only University Admin, Principal or HOD can allocate a proxy' using errcode = '42501';
  end if;
  if v_req_id is null or v_faculty_id is null then
    raise exception 'proxy_requirement_id and proxy_faculty_id are required' using errcode = '23514';
  end if;
  if v_type not in ('Manual Allocation', 'Emergency Allocation') then
    raise exception 'Automatic allocations are created only by the suggestion engine' using errcode = '23514';
  end if;
  if not public.proxy_requirement_manageable(v_req_id) then
    raise exception 'Requirement is outside your authorized scope' using errcode = '42501';
  end if;
  select * into v_req from public.proxy_requirements where id = v_req_id;
  v_settings := public.proxy_effective_settings(v_req.university_id, v_req.college_id);
  if v_type = 'Emergency Allocation' and not v_settings.allow_emergency_allocation then
    raise exception 'Emergency allocation is not enabled in proxy settings' using errcode = '42501';
  end if;
  return public.allocate_proxy_internal(
    v_req_id, v_faculty_id, v_type,
    coalesce(nullif(p_payload ->> 'allocation_reason', ''), nullif(p_payload ->> 'reason', '')),
    coalesce(p_payload ->> 'remarks', ''),
    (select auth.uid()),
    nullif(p_payload ->> 'override_type', ''),
    nullif(p_payload ->> 'override_reason', '')
  );
end
$$;

-- ---------------------------------------------------------------------------
-- 10. Approval, response, cancel, reassign, completion
-- ---------------------------------------------------------------------------
create or replace function public.act_proxy_approval(p_allocation_id uuid, p_decision text, p_remarks text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_alloc public.proxy_allocations%rowtype;
  v_req public.proxy_requirements%rowtype;
  v_step public.proxy_approval_steps%rowtype;
  v_settings public.proxy_settings%rowtype;
  v_role text := public.current_user_role()::text;
  v_uid uuid := (select auth.uid());
  v_final_status text;
  v_new_req_status text;
  v_has_suggestions boolean;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if p_decision not in ('approve', 'reject') then raise exception 'Decision must be approve or reject' using errcode = '23514'; end if;
  if p_decision = 'reject' and length(btrim(coalesce(p_remarks, ''))) < 3 then
    raise exception 'Remarks are mandatory when rejecting a proxy allocation' using errcode = '23514';
  end if;
  select * into v_alloc from public.proxy_allocations where id = p_allocation_id for update;
  if not found then raise exception 'Proxy allocation not found' using errcode = 'P0002'; end if;
  if v_alloc.allocation_status <> 'Pending Approval' then
    raise exception 'Allocation is not awaiting approval (current: %)', v_alloc.allocation_status using errcode = '23514';
  end if;
  if v_alloc.allocated_by = v_uid then
    raise exception 'The allocator cannot approve their own allocation' using errcode = '42501';
  end if;
  select * into v_req from public.proxy_requirements where id = v_alloc.proxy_requirement_id;
  v_settings := public.proxy_effective_settings(v_alloc.university_id, v_alloc.college_id);

  select * into v_step from public.proxy_approval_steps
  where proxy_allocation_id = v_alloc.id and step_kind = 'approval' and approval_status = 'Pending'
  order by step_order limit 1;
  if not found then raise exception 'No pending approval step found' using errcode = '23514'; end if;

  if v_step.approver_user_id is not null and v_step.approver_user_id <> v_uid then
    raise exception 'This step is assigned to a specific approver' using errcode = '42501';
  end if;
  if v_step.approver_role = 'hod' and not (v_role = 'hod' and v_alloc.department_id = public.current_department_id()) then
    raise exception 'Only the HOD of this department can act on this step' using errcode = '42501';
  end if;
  if v_step.approver_role = 'principal' and not (v_role = 'principal' and v_alloc.college_id = public.current_college_id()) then
    raise exception 'Only the Principal of this college can act on this step' using errcode = '42501';
  end if;
  if v_step.approver_role = 'university_admin' and v_role <> 'university_admin' then
    raise exception 'Only a University Admin can act on this step' using errcode = '42501';
  end if;

  if p_decision = 'reject' then
    update public.proxy_approval_steps
    set approval_status = 'Rejected', approver_user_id = v_uid, remarks = p_remarks, action_at = now()
    where id = v_step.id;
    update public.proxy_approval_steps set approval_status = 'Skipped'
    where proxy_allocation_id = v_alloc.id and approval_status = 'Pending';
    update public.proxy_manual_overrides
    set approval_status = 'Rejected', approved_by = v_uid
    where proxy_allocation_id = v_alloc.id and approval_status = 'Pending Approval';
    update public.proxy_allocations
    set allocation_status = 'Rejected', status = 'rejected', updated_at = now()
    where id = v_alloc.id;
    select exists (select 1 from public.proxy_suggestions where proxy_requirement_id = v_alloc.proxy_requirement_id and status = 'active') into v_has_suggestions;
    v_new_req_status := case when v_has_suggestions then 'Suggested' else 'Unresolved' end;
    perform public.proxy_check_transition(v_alloc.university_id, 'requirement', v_req.requirement_status, v_new_req_status);
    update public.proxy_requirements set requirement_status = v_new_req_status, updated_at = now() where id = v_req.id;
    perform public.log_proxy_event(v_alloc.university_id, v_alloc.proxy_requirement_id, v_alloc.id, 'Rejected', 'Pending Approval', 'Rejected', p_remarks, jsonb_build_object('step_order', v_step.step_order, 'approver_role', v_step.approver_role));
    if v_alloc.allocated_by is not null then
      perform public.notify_proxy_users(array[v_alloc.allocated_by], 'Proxy allocation rejected', format('Proxy allocation for %s was rejected at %s step: %s', v_alloc.proxy_date, v_step.approver_role, coalesce(p_remarks, '')), v_alloc.department_id);
    end if;
    return jsonb_build_object('status', 'Rejected');
  end if;

  update public.proxy_approval_steps
  set approval_status = 'Approved', approver_user_id = v_uid, remarks = p_remarks, action_at = now()
  where id = v_step.id;
  perform public.log_proxy_event(v_alloc.university_id, v_alloc.proxy_requirement_id, v_alloc.id, 'Approved', 'Pending Approval', 'Pending Approval', coalesce(p_remarks, ''), jsonb_build_object('step_order', v_step.step_order, 'approver_role', v_step.approver_role));

  if exists (
    select 1 from public.proxy_approval_steps
    where proxy_allocation_id = v_alloc.id and step_kind = 'approval' and approval_status = 'Pending'
  ) then
    return jsonb_build_object('status', 'Pending Approval');
  end if;

  update public.proxy_manual_overrides
  set approval_status = 'Approved', approved_by = v_uid
  where proxy_allocation_id = v_alloc.id and approval_status = 'Pending Approval';

  v_final_status := case when v_settings.require_proxy_acceptance then 'Awaiting Acceptance' else 'Assigned' end;
  update public.proxy_allocations
  set allocation_status = v_final_status, status = 'approved', updated_at = now()
  where id = v_alloc.id;
  perform public.proxy_check_transition(v_alloc.university_id, 'requirement', v_req.requirement_status, v_final_status);
  update public.proxy_requirements set requirement_status = v_final_status, updated_at = now() where id = v_req.id;
  perform public.log_proxy_event(v_alloc.university_id, v_alloc.proxy_requirement_id, v_alloc.id, 'Proxy Assigned', 'Pending Approval', v_final_status, 'All approvals complete', jsonb_build_object('allocation_id', v_alloc.id));

  if v_alloc.proxy_faculty_id is not null then
    perform public.notify_proxy_users(
      (select array_agg(profile_id) from public.faculty_profiles where id = v_alloc.proxy_faculty_id and profile_id is not null),
      case when v_final_status = 'Awaiting Acceptance' then 'Proxy lecture: acceptance needed' else 'Proxy lecture assigned' end,
      format('Proxy approved for %s %s-%s. Status: %s. Please %s.', v_alloc.proxy_date, v_alloc.start_time, v_alloc.end_time, v_final_status,
        case when v_final_status = 'Awaiting Acceptance' then 'accept or decline it' else 'check your proxy dashboard' end),
      v_alloc.department_id
    );
  end if;
  return jsonb_build_object('status', v_final_status);
end
$$;

create or replace function public.respond_proxy(p_allocation_id uuid, p_response text, p_remarks text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_alloc public.proxy_allocations%rowtype;
  v_fac public.faculty_profiles%rowtype;
  v_uid uuid := (select auth.uid());
  v_has_suggestions boolean;
  v_new_req_status text;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if p_response not in ('Accepted', 'Rejected', 'Clarification Requested') then
    raise exception 'Response must be Accepted, Rejected or Clarification Requested' using errcode = '23514';
  end if;
  select * into v_fac from public.faculty_profiles where profile_id = v_uid order by created_at limit 1;
  if not found then raise exception 'No faculty profile is linked to your account' using errcode = 'P0002'; end if;
  select * into v_alloc from public.proxy_allocations where id = p_allocation_id for update;
  if not found then raise exception 'Proxy allocation not found' using errcode = 'P0002'; end if;
  if v_alloc.proxy_faculty_id <> v_fac.id then
    raise exception 'You can only respond to a proxy assigned to you' using errcode = '42501';
  end if;
  if v_alloc.allocation_status not in ('Awaiting Acceptance', 'Assigned') then
    raise exception 'This proxy is not awaiting your response (current: %)', v_alloc.allocation_status using errcode = '23514';
  end if;
  if p_response = 'Rejected' and length(btrim(coalesce(p_remarks, ''))) < 3 then
    raise exception 'A reason is required when declining a proxy' using errcode = '23514';
  end if;

  insert into public.proxy_responses (university_id, proxy_allocation_id, faculty_user_id, faculty_id, response_type, response_remarks)
  values (v_alloc.university_id, v_alloc.id, v_uid, v_fac.id, p_response, p_remarks);

  if p_response = 'Accepted' then
    update public.proxy_allocations
    set allocation_status = 'Accepted', status = 'approved', accepted_at = now(), updated_at = now()
    where id = v_alloc.id;
    perform public.proxy_check_transition(v_alloc.university_id, 'requirement', 'Awaiting Acceptance', 'Accepted');
    update public.proxy_requirements set requirement_status = 'Accepted', updated_at = now() where id = v_alloc.proxy_requirement_id;
    perform public.log_proxy_event(v_alloc.university_id, v_alloc.proxy_requirement_id, v_alloc.id, 'Proxy Accepted', 'Awaiting Acceptance', 'Accepted', coalesce(p_remarks, ''), jsonb_build_object('faculty_id', v_fac.id));
    if v_alloc.allocated_by is not null then
      perform public.notify_proxy_users(array[v_alloc.allocated_by], 'Proxy accepted', format('Proxy for %s %s was accepted.', v_alloc.proxy_date, v_alloc.start_time), v_alloc.department_id);
    end if;
    perform public.refresh_proxy_workload_internal(v_fac.id, coalesce(v_alloc.proxy_date, v_alloc.allocation_date));
    return jsonb_build_object('status', 'Accepted');
  end if;

  if p_response = 'Rejected' then
    update public.proxy_allocations
    set allocation_status = 'Rejected', status = 'rejected', updated_at = now()
    where id = v_alloc.id;
    select exists (select 1 from public.proxy_suggestions where proxy_requirement_id = v_alloc.proxy_requirement_id and status = 'active') into v_has_suggestions;
    v_new_req_status := case when v_has_suggestions then 'Suggested' else 'Unresolved' end;
    update public.proxy_requirements set requirement_status = v_new_req_status, updated_at = now() where id = v_alloc.proxy_requirement_id;
    perform public.log_proxy_event(v_alloc.university_id, v_alloc.proxy_requirement_id, v_alloc.id, 'Proxy Declined', v_alloc.allocation_status, 'Rejected', p_remarks, jsonb_build_object('faculty_id', v_fac.id));
    if v_alloc.allocated_by is not null then
      perform public.notify_proxy_users(array[v_alloc.allocated_by], 'Proxy declined - reassignment needed', format('Proxy for %s %s was declined: %s', v_alloc.proxy_date, v_alloc.start_time, p_remarks), v_alloc.department_id);
    end if;
    perform public.refresh_proxy_workload_internal(v_fac.id, coalesce(v_alloc.proxy_date, v_alloc.allocation_date));
    return jsonb_build_object('status', 'Rejected');
  end if;

  perform public.log_proxy_event(v_alloc.university_id, v_alloc.proxy_requirement_id, v_alloc.id, 'Clarification Requested', v_alloc.allocation_status, v_alloc.allocation_status, coalesce(p_remarks, ''), jsonb_build_object('faculty_id', v_fac.id));
  if v_alloc.allocated_by is not null then
    perform public.notify_proxy_users(array[v_alloc.allocated_by], 'Proxy clarification requested', format('Proxy faculty asked for clarification for %s %s: %s', v_alloc.proxy_date, v_alloc.start_time, coalesce(p_remarks, '')), v_alloc.department_id);
  end if;
  return jsonb_build_object('status', v_alloc.allocation_status);
end
$$;

create or replace function public.cancel_proxy_allocation(p_allocation_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_alloc public.proxy_allocations%rowtype;
  v_can_manage boolean := false;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select * into v_alloc from public.proxy_allocations where id = p_allocation_id for update;
  if not found then raise exception 'Proxy allocation not found' using errcode = 'P0002'; end if;
  v_can_manage := v_alloc.allocated_by = (select auth.uid())
    or public.current_user_role()::text = 'university_admin'
    or (public.current_user_role()::text = 'principal' and v_alloc.college_id = public.current_college_id())
    or (public.current_user_role()::text = 'hod' and v_alloc.department_id = public.current_department_id());
  if not v_can_manage then
    raise exception 'You are not authorized to cancel this proxy allocation' using errcode = '42501';
  end if;
  if v_alloc.allocation_status = 'Completed' then
    raise exception 'A completed proxy lecture cannot be cancelled; its history is preserved' using errcode = '23514';
  end if;
  if v_alloc.allocation_status in ('Cancelled', 'Reassigned', 'Rejected') then
    raise exception 'Allocation is already %', v_alloc.allocation_status using errcode = '23514';
  end if;
  update public.proxy_allocations
  set allocation_status = 'Cancelled', status = 'cancelled', updated_at = now()
  where id = v_alloc.id;
  update public.proxy_requirements set requirement_status = 'Unresolved', updated_at = now()
  where id = v_alloc.proxy_requirement_id and requirement_status not in ('Completed', 'Cancelled');
  perform public.log_proxy_event(v_alloc.university_id, v_alloc.proxy_requirement_id, v_alloc.id, 'Cancelled', null, 'Cancelled', coalesce(nullif(btrim(p_reason), ''), 'Cancelled by authorized user'), jsonb_build_object('allocation_id', v_alloc.id));
  perform public.refresh_proxy_workload_internal(v_alloc.proxy_faculty_id, coalesce(v_alloc.proxy_date, v_alloc.allocation_date));
  return jsonb_build_object('status', 'Cancelled');
end
$$;

create or replace function public.reassign_proxy(
  p_allocation_id uuid, p_new_faculty_id uuid, p_remarks text, p_override_type text, p_override_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_alloc public.proxy_allocations%rowtype;
  v_new_id uuid;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select * into v_alloc from public.proxy_allocations where id = p_allocation_id for update;
  if not found then raise exception 'Proxy allocation not found' using errcode = 'P0002'; end if;
  if not (
    v_alloc.allocated_by = (select auth.uid())
    or public.current_user_role()::text = 'university_admin'
    or (public.current_user_role()::text = 'principal' and v_alloc.college_id = public.current_college_id())
    or (public.current_user_role()::text = 'hod' and v_alloc.department_id = public.current_department_id())
  ) then
    raise exception 'You are not authorized to reassign this proxy allocation' using errcode = '42501';
  end if;
  if v_alloc.allocation_status not in ('Pending Approval', 'Assigned', 'Awaiting Acceptance', 'Accepted') then
    raise exception 'Only an active allocation can be reassigned (current: %)', v_alloc.allocation_status using errcode = '23514';
  end if;
  if v_alloc.completed_at is not null then
    raise exception 'A completed proxy lecture cannot be reassigned' using errcode = '23514';
  end if;
  update public.proxy_allocations
  set allocation_status = 'Reassigned', status = 'cancelled', updated_at = now()
  where id = v_alloc.id;
  perform public.log_proxy_event(v_alloc.university_id, v_alloc.proxy_requirement_id, v_alloc.id, 'Reassigned', null, 'Reassigned', coalesce(nullif(btrim(p_remarks), ''), 'Reassigned to another faculty member'), jsonb_build_object('old_allocation_id', v_alloc.id));
  update public.proxy_requirements set requirement_status = 'Suggested', updated_at = now() where id = v_alloc.proxy_requirement_id;
  v_new_id := public.allocate_proxy_internal(
    v_alloc.proxy_requirement_id, p_new_faculty_id, 'Manual Allocation',
    'Reassigned proxy allocation', coalesce(p_remarks, ''), (select auth.uid()), p_override_type, p_override_reason
  );
  return v_new_id;
end
$$;

create or replace function public.refresh_proxy_completions()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := public.current_user_role()::text;
  v_row record;
  v_count integer := 0;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if v_role not in ('university_admin', 'principal', 'hod', 'faculty') then
    raise exception 'Your role cannot refresh proxy completions' using errcode = '42501';
  end if;
  for v_row in
    select pa.id as allocation_id, pa.university_id, pa.proxy_requirement_id, pa.allocation_status, pa.proxy_faculty_id, coalesce(pa.proxy_date, pa.allocation_date) as pdate
    from public.proxy_allocations pa
    where pa.university_id = public.current_university_id()
      and pa.allocation_status in ('Assigned', 'Accepted')
      and coalesce(pa.proxy_date, pa.allocation_date) < current_date
      and (
        v_role = 'university_admin'
        or (v_role = 'principal' and pa.college_id = public.current_college_id())
        or (v_role = 'hod' and pa.department_id = public.current_department_id())
        or (v_role = 'faculty' and pa.proxy_faculty_id = (select id from public.proxy_actor_faculty()))
      )
    for update of pa
  loop
    update public.proxy_allocations
    set allocation_status = 'Completed', status = 'completed', completed_at = now(), updated_at = now()
    where id = v_row.allocation_id;
    update public.proxy_requirements set requirement_status = 'Completed', updated_at = now()
    where id = v_row.proxy_requirement_id and requirement_status in ('Assigned', 'Accepted', 'Awaiting Acceptance');
    perform public.log_proxy_event(v_row.university_id, v_row.proxy_requirement_id, v_row.allocation_id, 'Proxy Completed', v_row.allocation_status, 'Completed', 'Lecture date has passed', jsonb_build_object('allocation_id', v_row.allocation_id));
    if v_row.proxy_faculty_id is not null then
      perform public.refresh_proxy_workload_internal(v_row.proxy_faculty_id, v_row.pdate);
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$$;

-- ---------------------------------------------------------------------------
-- 11. Leave cancellation cascade + trigger; Phase 12 impact RPC column fix
-- ---------------------------------------------------------------------------
create or replace function public.get_leave_timetable_impact(p_application_id uuid)
returns table (
  lecture_date date, start_time time, end_time time, subject_label text,
  room_label text, division_id uuid, session_type text, slot_name text,
  is_published_version boolean, timetable_version_id uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_app public.leave_applications%rowtype;
begin
  select * into v_app from public.leave_applications a where a.id = p_application_id;
  if not found then
    raise exception 'Leave application not found' using errcode = 'P0002';
  end if;
  if not public.leave_application_can_read(p_application_id) then
    raise exception 'You are not authorized to view this leave application' using errcode = '42501';
  end if;
  return query
  select
    d.leave_date,
    e.start_time,
    e.end_time,
    coalesce(nullif(s.name, ''), 'Subject'),
    coalesce(nullif(r.room_name, ''), nullif(r.room_code, ''), 'Room'),
    e.division_id,
    coalesce(e.session_type, 'Theory'),
    coalesce(ts.slot_name, ''),
    coalesce(exists (
      select 1 from public.timetable_versions tv
      where tv.id = e.timetable_version_id
        and lower(coalesce(tv.status, '')) like '%publish%'
    ), false),
    e.timetable_version_id
  from public.leave_application_days d
  join public.leave_applications a on a.id = d.leave_application_id
  join public.timetable_entries e on e.faculty_id = a.faculty_id
  join public.working_days wd on wd.id = e.day_id
  left join public.time_slots ts on ts.id = e.time_slot_id
  left join public.subjects s on s.id = e.subject_id
  left join public.rooms r on r.id = e.room_id
  where a.id = p_application_id
    and d.is_counted_as_leave
    and (e.effective_from is null or e.effective_from <= d.leave_date)
    and (e.effective_to is null or e.effective_to >= d.leave_date)
    and lower(btrim(wd.day_code)) = any (
      case extract(dow from d.leave_date)::integer
        when 0 then array['0','sun','sunday']
        when 1 then array['1','mon','monday']
        when 2 then array['2','tue','tues','tuesday']
        when 3 then array['3','wed','wednesday']
        when 4 then array['4','thu','thur','thurs','thursday']
        when 5 then array['5','fri','friday']
        when 6 then array['6','sat','saturday']
      end
    )
    and coalesce(ts.is_break, false) = false
    and (
      d.session_type = 'full_day'
      or (d.session_type = 'first_half' and coalesce(ts.start_time, e.start_time) < time '12:00:00')
      or (d.session_type = 'second_half' and coalesce(ts.start_time, e.start_time) >= time '12:00:00')
    )
  order by d.leave_date, e.start_time;
end
$$;

create or replace function public.cancel_proxy_for_leave_internal(p_application_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req record;
  v_alloc record;
  v_cancelled integer := 0;
begin
  for v_req in
    select * from public.proxy_requirements
    where leave_application_id = p_application_id
      and requirement_status in ('Required','Suggested','Pending Approval','Assigned','Awaiting Acceptance','Accepted','Unresolved')
  loop
    for v_alloc in
      select * from public.proxy_allocations
      where proxy_requirement_id = v_req.id
        and allocation_status in ('Pending Approval', 'Assigned', 'Awaiting Acceptance', 'Accepted')
    loop
      update public.proxy_allocations
      set allocation_status = 'Cancelled', status = 'cancelled', updated_at = now()
      where id = v_alloc.id;
      perform public.log_proxy_event(v_req.university_id, v_req.id, v_alloc.id, 'Cancelled', v_alloc.allocation_status, 'Cancelled', 'Source leave application was cancelled or rejected', jsonb_build_object('leave_application_id', p_application_id));
      v_cancelled := v_cancelled + 1;
    end loop;
    update public.proxy_requirements set requirement_status = 'Cancelled', updated_at = now() where id = v_req.id;
    perform public.log_proxy_event(v_req.university_id, v_req.id, null, 'Cancelled', null, 'Cancelled', 'Source leave application was cancelled or rejected', jsonb_build_object('leave_application_id', p_application_id));
  end loop;
  return jsonb_build_object('cancelled_requirements', v_cancelled);
end
$$;

create or replace function public.proxy_leave_status_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.status is distinct from new.status then
    if new.status in ('approved', 'cancellation_requested') and old.status not in ('approved', 'cancellation_requested') then
      begin
        perform public.generate_proxy_requirements_for_leave_internal(new.id);
      exception when others then
        raise warning 'Proxy requirement generation failed for leave %: % (%)', new.id, sqlerrm, sqlstate;
      end;
    end if;
    if new.status in ('cancelled', 'rejected') and old.status in ('approved', 'cancellation_requested') then
      begin
        perform public.cancel_proxy_for_leave_internal(new.id);
      exception when others then
        raise warning 'Proxy cancellation cascade failed for leave %: % (%)', new.id, sqlerrm, sqlstate;
      end;
    end if;
  end if;
  return new;
end
$$;

drop trigger if exists leave_applications_proxy_sync on public.leave_applications;
create trigger leave_applications_proxy_sync
  after update of status on public.leave_applications
  for each row execute function public.proxy_leave_status_trigger();

-- ---------------------------------------------------------------------------
-- 12. Attendance + student published-proxy integration RPCs
-- ---------------------------------------------------------------------------
create or replace function public.get_proxy_attendance_context(p_timetable_entry_id uuid, p_date date)
returns table (
  allocation_id uuid, conducting_faculty_id uuid, original_faculty_id uuid, is_proxy boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_entry public.timetable_entries%rowtype;
  v_alloc public.proxy_allocations%rowtype;
  v_department uuid;
  v_role text := public.current_user_role()::text;
  v_actor public.faculty_profiles%rowtype;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select * into v_entry from public.timetable_entries where id = p_timetable_entry_id;
  if not found then raise exception 'Timetable entry not found' using errcode = 'P0002'; end if;
  select department_id into v_department from public.subjects where id = v_entry.subject_id;
  if v_department is null then select department_id into v_department from public.branches where id = v_entry.branch_id; end if;
  select * into v_actor from public.proxy_actor_faculty();

  select * into v_alloc from public.proxy_allocations
  where timetable_entry_id = v_entry.id
    and coalesce(proxy_date, allocation_date) = p_date
    and allocation_status in ('Accepted', 'Assigned')
  order by created_at desc
  limit 1;

  if v_role = 'university_admin' then
    null;
  elsif v_role = 'principal' and v_entry.college_id = public.current_college_id() then
    null;
  elsif v_role = 'hod' and v_department = public.current_department_id() then
    null;
  elsif v_role = 'faculty' and v_actor.id is not null and (
    v_actor.id = v_entry.faculty_id or (v_alloc.id is not null and v_actor.id = v_alloc.proxy_faculty_id)
  ) then
    null;
  else
    raise exception 'You are not authorized to take attendance for this lecture' using errcode = '42501';
  end if;

  if found and v_alloc.id is not null then
    return query select v_alloc.id, v_alloc.proxy_faculty_id, v_entry.faculty_id, true;
  else
    return query select null::uuid, v_entry.faculty_id, v_entry.faculty_id, false;
  end if;
end
$$;

create or replace function public.student_published_proxy(p_from date, p_to date)
returns table (
  allocation_id uuid, proxy_date date, start_time time, end_time time,
  subject_label text, division_id uuid, room_label text,
  proxy_faculty_name text, requirement_number text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if public.current_user_role()::text <> 'student' then
    raise exception 'Only students can use the published proxy timetable' using errcode = '42501';
  end if;
  return query
  select
    pa.id,
    coalesce(pa.proxy_date, pa.allocation_date),
    pa.start_time,
    pa.end_time,
    coalesce(nullif(s.name, ''), 'Subject'),
    pa.division_id,
    coalesce(nullif(r.room_name, ''), nullif(r.room_code, ''), 'Room'),
    coalesce(pa.proxy_faculty_name, ''),
    coalesce(pr.requirement_number, '')
  from public.proxy_allocations pa
  left join public.proxy_requirements pr on pr.id = pa.proxy_requirement_id
  left join public.subjects s on s.id = pa.subject_id
  left join public.rooms r on r.id = pa.room_id
  where pa.university_id = public.current_university_id()
    and pa.allocation_status in ('Accepted', 'Completed')
    and coalesce(pa.proxy_date, pa.allocation_date) between p_from and p_to
    and (public.current_college_id() is null or pa.college_id = public.current_college_id())
  order by coalesce(pa.proxy_date, pa.allocation_date), pa.start_time;
end
$$;

-- ---------------------------------------------------------------------------
-- 13. Master upserts (settings / reasons)
-- ---------------------------------------------------------------------------
create or replace function public.upsert_proxy_settings(p_row jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.proxy_settings%rowtype;
  v_role text := public.current_user_role()::text;
  v_university uuid := public.current_university_id();
  v_id uuid;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if v_role not in ('university_admin', 'principal') then
    raise exception 'Only University Admin or Principal can manage proxy settings' using errcode = '42501';
  end if;
  v_row := jsonb_populate_record(null::public.proxy_settings, p_row);
  v_row.university_id := v_university;
  if v_role = 'principal' then
    v_row.college_id := public.current_college_id();
    if v_row.college_id is null then raise exception 'Principal has no college scope' using errcode = '42501'; end if;
  end if;
  v_row.updated_at := now();
  if v_row.id is null then v_row.id := gen_random_uuid(); end if;
  if v_row.college_id is null then
    insert into public.proxy_settings as s select v_row.*
    on conflict (university_id) where college_id is null do update set
      setting_name = excluded.setting_name,
      same_department_priority = excluded.same_department_priority,
      same_subject_priority = excluded.same_subject_priority,
      same_branch_priority = excluded.same_branch_priority,
      verified_eligibility_priority = excluded.verified_eligibility_priority,
      cross_department_allowed = excluded.cross_department_allowed,
      cross_college_allowed = excluded.cross_college_allowed,
      maximum_daily_proxy_lectures = excluded.maximum_daily_proxy_lectures,
      maximum_weekly_proxy_lectures = excluded.maximum_weekly_proxy_lectures,
      maximum_consecutive_lectures = excluded.maximum_consecutive_lectures,
      minimum_break_between_lectures = excluded.minimum_break_between_lectures,
      workload_limit_enabled = excluded.workload_limit_enabled,
      workload_calculation_method = excluded.workload_calculation_method,
      subject_eligibility_policy = excluded.subject_eligibility_policy,
      require_proxy_acceptance = excluded.require_proxy_acceptance,
      require_hod_approval = excluded.require_hod_approval,
      require_principal_approval = excluded.require_principal_approval,
      allow_manual_override = excluded.allow_manual_override,
      allow_emergency_allocation = excluded.allow_emergency_allocation,
      auto_suggest_enabled = excluded.auto_suggest_enabled,
      auto_allocate_enabled = excluded.auto_allocate_enabled,
      numbering_format = excluded.numbering_format,
      is_active = excluded.is_active,
      updated_at = now()
    returning s.id into v_id;
  else
    insert into public.proxy_settings as s select v_row.*
    on conflict (university_id, college_id) where college_id is not null do update set
      setting_name = excluded.setting_name,
      same_department_priority = excluded.same_department_priority,
      same_subject_priority = excluded.same_subject_priority,
      same_branch_priority = excluded.same_branch_priority,
      verified_eligibility_priority = excluded.verified_eligibility_priority,
      cross_department_allowed = excluded.cross_department_allowed,
      cross_college_allowed = excluded.cross_college_allowed,
      maximum_daily_proxy_lectures = excluded.maximum_daily_proxy_lectures,
      maximum_weekly_proxy_lectures = excluded.maximum_weekly_proxy_lectures,
      maximum_consecutive_lectures = excluded.maximum_consecutive_lectures,
      minimum_break_between_lectures = excluded.minimum_break_between_lectures,
      workload_limit_enabled = excluded.workload_limit_enabled,
      workload_calculation_method = excluded.workload_calculation_method,
      subject_eligibility_policy = excluded.subject_eligibility_policy,
      require_proxy_acceptance = excluded.require_proxy_acceptance,
      require_hod_approval = excluded.require_hod_approval,
      require_principal_approval = excluded.require_principal_approval,
      allow_manual_override = excluded.allow_manual_override,
      allow_emergency_allocation = excluded.allow_emergency_allocation,
      auto_suggest_enabled = excluded.auto_suggest_enabled,
      auto_allocate_enabled = excluded.auto_allocate_enabled,
      numbering_format = excluded.numbering_format,
      is_active = excluded.is_active,
      updated_at = now()
    returning s.id into v_id;
  end if;
  return v_id;
end
$$;

create or replace function public.upsert_proxy_reason(p_row jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.proxy_reasons%rowtype;
  v_role text := public.current_user_role()::text;
  v_university uuid := public.current_university_id();
  v_id uuid;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if v_role not in ('university_admin', 'principal') then
    raise exception 'Only University Admin or Principal can manage proxy reasons' using errcode = '42501';
  end if;
  v_row := jsonb_populate_record(null::public.proxy_reasons, p_row);
  v_row.university_id := v_university;
  v_row.reason_code := upper(btrim(v_row.reason_code));
  if v_role = 'principal' then
    v_row.college_id := public.current_college_id();
    if v_row.college_id is null then raise exception 'Principal has no college scope' using errcode = '42501'; end if;
  end if;
  v_row.updated_at := now();
  if v_row.id is null then v_row.id := gen_random_uuid(); end if;
  if v_row.college_id is null then
    insert into public.proxy_reasons as r select v_row.*
    on conflict (university_id, reason_code) where college_id is null do update set
      reason_name = excluded.reason_name, description = excluded.description,
      display_order = excluded.display_order, is_active = excluded.is_active, updated_at = now()
    returning r.id into v_id;
  else
    insert into public.proxy_reasons as r select v_row.*
    on conflict (university_id, college_id, reason_code) where college_id is not null do update set
      reason_name = excluded.reason_name, description = excluded.description,
      display_order = excluded.display_order, is_active = excluded.is_active, updated_at = now()
    returning r.id into v_id;
  end if;
  return v_id;
end
$$;

create or replace function public.set_proxy_reason_active(p_reason_id uuid, p_is_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason public.proxy_reasons%rowtype;
  v_role text := public.current_user_role()::text;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select * into v_reason from public.proxy_reasons where id = p_reason_id;
  if not found then raise exception 'Proxy reason not found' using errcode = 'P0002'; end if;
  if v_role = 'university_admin' then
    null;
  elsif v_role = 'principal' and v_reason.college_id = public.current_college_id() then
    null;
  else
    raise exception 'You are not authorized to change this proxy reason' using errcode = '42501';
  end if;
  update public.proxy_reasons set is_active = p_is_active, updated_at = now() where id = p_reason_id;
end
$$;

-- ---------------------------------------------------------------------------
-- 14. Read-access helpers + RLS
-- ---------------------------------------------------------------------------
create or replace function public.proxy_requirement_can_read(p_requirement_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_req public.proxy_requirements%rowtype;
  v_own_faculty uuid;
  v_role text := public.current_user_role()::text;
begin
  select * into v_req from public.proxy_requirements where id = p_requirement_id;
  if not found then return false; end if;
  if public.can_access_university(v_req.university_id) and v_role = 'university_admin' then return true; end if;
  if v_role = 'principal' and v_req.college_id = public.current_college_id() then return true; end if;
  if v_role = 'hod' and v_req.department_id = public.current_department_id() then return true; end if;
  if v_role in ('faculty', 'hod', 'principal') then
    select id into v_own_faculty from public.proxy_actor_faculty();
    if v_own_faculty is not null and (
      v_req.original_faculty_id = v_own_faculty
      or exists (select 1 from public.proxy_allocations pa where pa.proxy_requirement_id = v_req.id and pa.proxy_faculty_id = v_own_faculty)
    ) then return true; end if;
  end if;
  if v_role = 'student' then
    return (public.current_college_id() is null or v_req.college_id = public.current_college_id())
      and v_req.university_id = public.current_university_id()
      and exists (select 1 from public.proxy_allocations pa where pa.proxy_requirement_id = v_req.id and pa.allocation_status in ('Accepted', 'Completed'));
  end if;
  return false;
end
$$;

create or replace function public.proxy_allocation_can_read(p_allocation_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_alloc public.proxy_allocations%rowtype;
  v_own_faculty uuid;
  v_role text := public.current_user_role()::text;
begin
  select * into v_alloc from public.proxy_allocations where id = p_allocation_id;
  if not found then return false; end if;
  if public.can_access_university(v_alloc.university_id) and v_role = 'university_admin' then return true; end if;
  if v_role = 'principal' and v_alloc.college_id = public.current_college_id() then return true; end if;
  if v_role = 'hod' and v_alloc.department_id = public.current_department_id() then return true; end if;
  if v_role in ('faculty', 'hod', 'principal') then
    select id into v_own_faculty from public.proxy_actor_faculty();
    if v_own_faculty is not null and (v_alloc.proxy_faculty_id = v_own_faculty or v_alloc.original_faculty_id = v_own_faculty) then return true; end if;
  end if;
  if v_role = 'student' then
    return (public.current_college_id() is null or v_alloc.college_id = public.current_college_id())
      and v_alloc.university_id = public.current_university_id()
      and v_alloc.allocation_status in ('Accepted', 'Completed');
  end if;
  return false;
end
$$;

create or replace function public.proxy_suggestion_can_read(p_suggestion_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_sug public.proxy_suggestions%rowtype;
begin
  select * into v_sug from public.proxy_suggestions where id = p_suggestion_id;
  if not found then return false; end if;
  return public.proxy_requirement_can_read(v_sug.proxy_requirement_id)
    and public.current_user_role()::text in ('university_admin', 'principal', 'hod');
end
$$;

create or replace function public.proxy_event_can_read(p_event_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_ev public.proxy_events%rowtype;
begin
  select * into v_ev from public.proxy_events where id = p_event_id;
  if not found then return false; end if;
  if v_ev.proxy_allocation_id is not null and public.proxy_allocation_can_read(v_ev.proxy_allocation_id) then return true; end if;
  if v_ev.proxy_requirement_id is not null and public.proxy_requirement_can_read(v_ev.proxy_requirement_id) then return true; end if;
  return public.can_access_university(v_ev.university_id) and public.current_user_role()::text = 'university_admin';
end
$$;

create or replace function public.proxy_snapshot_can_read(p_snapshot_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_snap public.proxy_workload_snapshots%rowtype;
  v_fac public.faculty_profiles%rowtype;
  v_own uuid;
  v_role text := public.current_user_role()::text;
begin
  select * into v_snap from public.proxy_workload_snapshots where id = p_snapshot_id;
  if not found then return false; end if;
  select * into v_fac from public.faculty_profiles where id = v_snap.faculty_id;
  if v_role = 'university_admin' and public.can_access_university(v_snap.university_id) then return true; end if;
  if v_role = 'principal' and v_fac.college_id = public.current_college_id() then return true; end if;
  if v_role = 'hod' and v_fac.primary_department_id = public.current_department_id() then return true; end if;
  select id into v_own from public.proxy_actor_faculty();
  return v_own is not null and v_own = v_snap.faculty_id;
end
$$;

create or replace function public.proxy_override_can_read(p_override_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_ov public.proxy_manual_overrides%rowtype;
begin
  select * into v_ov from public.proxy_manual_overrides where id = p_override_id;
  if not found then return false; end if;
  if public.current_user_role()::text not in ('university_admin', 'principal', 'hod') then return false; end if;
  if v_ov.proxy_allocation_id is null then
    return public.current_user_role()::text = 'university_admin';
  end if;
  return public.proxy_allocation_can_read(v_ov.proxy_allocation_id);
end
$$;

alter table public.proxy_settings enable row level security;
alter table public.proxy_reasons enable row level security;
alter table public.proxy_statuses enable row level security;
alter table public.proxy_status_transitions enable row level security;
alter table public.proxy_sequences enable row level security;
alter table public.proxy_requirements enable row level security;
alter table public.proxy_suggestions enable row level security;
alter table public.proxy_approval_steps enable row level security;
alter table public.proxy_responses enable row level security;
alter table public.proxy_events enable row level security;
alter table public.proxy_workload_snapshots enable row level security;
alter table public.proxy_manual_overrides enable row level security;

drop policy if exists proxy_settings_read on public.proxy_settings;
create policy proxy_settings_read on public.proxy_settings for select to authenticated
  using (public.can_access_university(university_id));
drop policy if exists proxy_reasons_read on public.proxy_reasons;
create policy proxy_reasons_read on public.proxy_reasons for select to authenticated
  using (public.can_access_university(university_id));
drop policy if exists proxy_statuses_read on public.proxy_statuses;
create policy proxy_statuses_read on public.proxy_statuses for select to authenticated
  using (public.can_access_university(university_id));
drop policy if exists proxy_transitions_read on public.proxy_status_transitions;
create policy proxy_transitions_read on public.proxy_status_transitions for select to authenticated
  using (public.can_access_university(university_id));

drop policy if exists proxy_requirements_read on public.proxy_requirements;
create policy proxy_requirements_read on public.proxy_requirements for select to authenticated
  using (public.proxy_requirement_can_read(id));
drop policy if exists proxy_suggestions_read on public.proxy_suggestions;
create policy proxy_suggestions_read on public.proxy_suggestions for select to authenticated
  using (public.proxy_suggestion_can_read(id));
drop policy if exists proxy_read_scope on public.proxy_allocations;
drop policy if exists proxy_manage_admin on public.proxy_allocations;
drop policy if exists proxy_allocations_read on public.proxy_allocations;
create policy proxy_allocations_read on public.proxy_allocations for select to authenticated
  using (public.proxy_allocation_can_read(id));
drop policy if exists proxy_approval_steps_read on public.proxy_approval_steps;
create policy proxy_approval_steps_read on public.proxy_approval_steps for select to authenticated
  using (public.proxy_allocation_can_read(proxy_allocation_id));
drop policy if exists proxy_responses_read on public.proxy_responses;
create policy proxy_responses_read on public.proxy_responses for select to authenticated
  using (public.proxy_allocation_can_read(proxy_allocation_id));
drop policy if exists proxy_events_read on public.proxy_events;
create policy proxy_events_read on public.proxy_events for select to authenticated
  using (public.proxy_event_can_read(id));
drop policy if exists proxy_snapshots_read on public.proxy_workload_snapshots;
create policy proxy_snapshots_read on public.proxy_workload_snapshots for select to authenticated
  using (public.proxy_snapshot_can_read(id));
drop policy if exists proxy_overrides_read on public.proxy_manual_overrides;
create policy proxy_overrides_read on public.proxy_manual_overrides for select to authenticated
  using (public.proxy_override_can_read(id));

-- Append-only history: events and ledger-adjacent tables get no write grants.
revoke all on public.proxy_settings, public.proxy_reasons, public.proxy_statuses,
  public.proxy_status_transitions, public.proxy_sequences, public.proxy_requirements,
  public.proxy_suggestions, public.proxy_approval_steps, public.proxy_responses,
  public.proxy_events, public.proxy_workload_snapshots, public.proxy_manual_overrides
  from anon;
revoke insert, update, delete on public.proxy_allocations from authenticated;
revoke all on public.proxy_allocations from anon;
grant select on public.proxy_settings, public.proxy_reasons, public.proxy_statuses,
  public.proxy_status_transitions, public.proxy_requirements, public.proxy_suggestions,
  public.proxy_allocations, public.proxy_approval_steps, public.proxy_responses,
  public.proxy_events, public.proxy_workload_snapshots, public.proxy_manual_overrides
  to authenticated;

-- ---------------------------------------------------------------------------
-- 15. Function privileges
-- ---------------------------------------------------------------------------
revoke all on function public.proxy_effective_settings(uuid, uuid) from public;
revoke all on function public.next_proxy_number(uuid, uuid, date) from public;
revoke all on function public.log_proxy_event(uuid, uuid, uuid, text, text, text, text, jsonb) from public;
revoke all on function public.notify_proxy_users(uuid[], text, text, uuid) from public;
revoke all on function public.proxy_weekday_codes(date) from public;
revoke all on function public.proxy_actor_faculty() from public;
revoke all on function public.proxy_transition_allowed(uuid, text, text, text) from public;
revoke all on function public.proxy_check_transition(uuid, text, text, text) from public;
revoke all on function public.proxy_reason_for_leave(uuid, uuid, uuid) from public;
revoke all on function public.proxy_requirement_manageable(uuid) from public;
revoke all on function public.proxy_leave_manageable(uuid) from public;
revoke all on function public.generate_proxy_requirements_for_leave_internal(uuid) from public, authenticated, anon;
revoke all on function public.generate_proxy_suggestions_internal(uuid, uuid) from public, authenticated, anon;
revoke all on function public.allocate_proxy_internal(uuid, uuid, text, text, text, uuid, text, text) from public, authenticated, anon;
revoke all on function public.refresh_proxy_workload_internal(uuid, date) from public, authenticated, anon;
revoke all on function public.cancel_proxy_for_leave_internal(uuid) from public, authenticated, anon;
revoke all on function public.evaluate_proxy_candidate(uuid, uuid) from public, authenticated, anon;
revoke all on function public.proxy_leave_status_trigger() from public, authenticated, anon;
revoke all on function public.proxy_requirement_can_read(uuid) from public;
revoke all on function public.proxy_allocation_can_read(uuid) from public;
revoke all on function public.proxy_suggestion_can_read(uuid) from public;
revoke all on function public.proxy_event_can_read(uuid) from public;
revoke all on function public.proxy_snapshot_can_read(uuid) from public;
revoke all on function public.proxy_override_can_read(uuid) from public;

grant execute on function public.generate_proxy_requirements_for_leave(uuid) to authenticated;
grant execute on function public.generate_proxy_requirements_for_range(date, date) to authenticated;
grant execute on function public.create_proxy_requirement(jsonb) to authenticated;
grant execute on function public.generate_proxy_suggestions(uuid) to authenticated;
grant execute on function public.allocate_proxy(jsonb) to authenticated;
grant execute on function public.act_proxy_approval(uuid, text, text) to authenticated;
grant execute on function public.respond_proxy(uuid, text, text) to authenticated;
grant execute on function public.cancel_proxy_allocation(uuid, text) to authenticated;
grant execute on function public.reassign_proxy(uuid, uuid, text, text, text) to authenticated;
grant execute on function public.refresh_proxy_completions() to authenticated;
grant execute on function public.refresh_proxy_workload(uuid, date) to authenticated;
grant execute on function public.get_proxy_attendance_context(uuid, date) to authenticated;
grant execute on function public.student_published_proxy(date, date) to authenticated;
grant execute on function public.upsert_proxy_settings(jsonb) to authenticated;
grant execute on function public.upsert_proxy_reason(jsonb) to authenticated;
grant execute on function public.set_proxy_reason_active(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 16. Seed masters per university (settings defaults, reasons, statuses,
--     transitions). No entitlements or limits are imposed beyond safe defaults:
--     daily/weekly/consecutive limits default to 0 = unlimited until configured.
-- ---------------------------------------------------------------------------
create or replace function public.seed_proxy_masters(p_university_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason record;
  v_pair record;
begin
  if not exists (select 1 from public.proxy_settings where university_id = p_university_id and college_id is null) then
    insert into public.proxy_settings (university_id, college_id, setting_name)
    values (p_university_id, null, 'University Default Proxy Settings');
  end if;

  for v_reason in
    select * from (values
      (1, 'APPROVED_LEAVE', 'Approved Leave'),
      (2, 'MEDICAL_LEAVE', 'Medical Leave'),
      (3, 'EMERGENCY_LEAVE', 'Emergency Leave'),
      (4, 'FACULTY_ABSENT', 'Faculty Absent'),
      (5, 'OFFICIAL_DUTY', 'Official Duty'),
      (6, 'MEETING', 'Meeting'),
      (7, 'EXAMINATION_DUTY', 'Examination Duty'),
      (8, 'TRAINING', 'Training'),
      (9, 'OTHER', 'Other')
    ) as t(ord, code, name)
  loop
    insert into public.proxy_reasons (university_id, college_id, reason_code, reason_name, display_order)
    select p_university_id, null, v_reason.code, v_reason.name, v_reason.ord
    where not exists (
      select 1 from public.proxy_reasons r
      where r.university_id = p_university_id and r.college_id is null and r.reason_code = v_reason.code
    );
  end loop;

  for v_reason in
    select * from (values
      (1, 'Required', false), (2, 'Suggested', false), (3, 'Pending Approval', false),
      (4, 'Assigned', false), (5, 'Awaiting Acceptance', false), (6, 'Accepted', false),
      (7, 'Rejected', true), (8, 'Completed', true), (9, 'Cancelled', true),
      (10, 'Reassigned', true), (11, 'Unresolved', false)
    ) as t(ord, code, terminal)
  loop
    insert into public.proxy_statuses (university_id, status_code, status_name, applies_to, is_terminal, display_order)
    values (p_university_id, v_reason.code, v_reason.code, 'requirement', v_reason.terminal, v_reason.ord)
    on conflict (university_id, applies_to, status_code) do nothing;
    insert into public.proxy_statuses (university_id, status_code, status_name, applies_to, is_terminal, display_order)
    values (p_university_id, v_reason.code, v_reason.code, 'allocation', v_reason.terminal, v_reason.ord)
    on conflict (university_id, applies_to, status_code) do nothing;
  end loop;

  for v_pair in
    select * from (values
      ('requirement','Required','Suggested'),('requirement','Required','Assigned'),('requirement','Required','Awaiting Acceptance'),
      ('requirement','Required','Pending Approval'),('requirement','Required','Cancelled'),('requirement','Required','Unresolved'),
      ('requirement','Suggested','Assigned'),('requirement','Suggested','Awaiting Acceptance'),('requirement','Suggested','Pending Approval'),
      ('requirement','Suggested','Cancelled'),('requirement','Suggested','Unresolved'),('requirement','Suggested','Required'),
      ('requirement','Unresolved','Required'),('requirement','Unresolved','Suggested'),('requirement','Unresolved','Assigned'),
      ('requirement','Unresolved','Awaiting Acceptance'),('requirement','Unresolved','Pending Approval'),('requirement','Unresolved','Cancelled'),
      ('requirement','Pending Approval','Assigned'),('requirement','Pending Approval','Awaiting Acceptance'),
      ('requirement','Pending Approval','Rejected'),('requirement','Pending Approval','Suggested'),('requirement','Pending Approval','Cancelled'),
      ('requirement','Assigned','Accepted'),('requirement','Assigned','Completed'),('requirement','Assigned','Cancelled'),('requirement','Assigned','Reassigned'),
      ('requirement','Awaiting Acceptance','Accepted'),('requirement','Awaiting Acceptance','Assigned'),
      ('requirement','Awaiting Acceptance','Rejected'),('requirement','Awaiting Acceptance','Suggested'),('requirement','Awaiting Acceptance','Cancelled'),
      ('requirement','Accepted','Completed'),('requirement','Accepted','Cancelled'),('requirement','Accepted','Reassigned'),
      ('requirement','Rejected','Suggested'),('requirement','Rejected','Required'),('requirement','Rejected','Unresolved'),
      ('allocation','Pending Approval','Assigned'),('allocation','Pending Approval','Awaiting Acceptance'),
      ('allocation','Pending Approval','Rejected'),('allocation','Pending Approval','Cancelled'),
      ('allocation','Awaiting Acceptance','Accepted'),('allocation','Awaiting Acceptance','Assigned'),
      ('allocation','Awaiting Acceptance','Rejected'),('allocation','Awaiting Acceptance','Cancelled'),
      ('allocation','Assigned','Accepted'),('allocation','Assigned','Completed'),('allocation','Assigned','Cancelled'),('allocation','Assigned','Reassigned'),
      ('allocation','Accepted','Completed'),('allocation','Accepted','Cancelled'),('allocation','Accepted','Reassigned'),
      ('allocation','Rejected','Cancelled')
    ) as t(entity, from_status, to_status)
  loop
    insert into public.proxy_status_transitions (university_id, applies_to, from_status, to_status)
    values (p_university_id, v_pair.entity, v_pair.from_status, v_pair.to_status)
    on conflict (university_id, applies_to, from_status, to_status) do nothing;
  end loop;
end
$$;

create or replace function public.proxy_seed_university_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform public.seed_proxy_masters(new.id);
  exception when others then
    raise warning 'seed_proxy_masters skipped for university %: % (%)', new.id, sqlerrm, sqlstate;
  end;
  return new;
end
$$;

revoke all on function public.seed_proxy_masters(uuid) from public;
revoke all on function public.proxy_seed_university_trigger() from public, authenticated, anon;
grant execute on function public.seed_proxy_masters(uuid) to service_role;

drop trigger if exists universities_seed_proxy_masters on public.universities;
create trigger universities_seed_proxy_masters
  after insert on public.universities
  for each row execute function public.proxy_seed_university_trigger();

do $$
declare
  v_university record;
  v_seeded integer := 0;
  v_failed integer := 0;
begin
  for v_university in select id from public.universities loop
    begin
      perform public.seed_proxy_masters(v_university.id);
      v_seeded := v_seeded + 1;
    exception when others then
      v_failed := v_failed + 1;
      raise warning 'seed_proxy_masters skipped for university %: % (%)', v_university.id, sqlerrm, sqlstate;
    end;
  end loop;
  raise notice 'seed_proxy_masters: seeded % university record(s), failed %.', v_seeded, v_failed;
end $$;

comment on table public.proxy_requirements is 'Phase 13: a lecture needing a proxy (from approved leave or manual absence report). Original timetable entries are never modified.';
comment on table public.proxy_suggestions is 'Phase 13: ranked eligible/ineligible free-faculty suggestions with full evaluation reasons.';
comment on table public.proxy_events is 'Phase 13 append-only proxy audit history. No update/delete grants or policies for normal users.';
comment on function public.evaluate_proxy_candidate(uuid, uuid) is 'Phase 13 free-faculty engine: hard exclusions are never overridable; soft exclusions need the audited override workflow.';
comment on function public.generate_proxy_requirements_for_leave_internal(uuid) is 'Phase 13: idempotent requirement generation from approved leave over published timetable versions.';
