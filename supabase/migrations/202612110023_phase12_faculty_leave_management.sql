-- Phase 12: Complete Faculty Leave Management & Approval Workflow
-- ---------------------------------------------------------------------------
-- Incremental migration: reuses universities/colleges/departments/profiles/
-- user_roles/academic_years, Phase 6 faculty_profiles + employment_types +
-- faculty_designations, Phase 7 timetable_*, and Phase 5 notifications.
-- The legacy generic `leave_requests` table (Phase 10, migration 019) is
-- untouched; Phase 12 faculty leave lives in leave_applications.
--
-- Design:
--   * Dynamic masters: leave_types, leave_policies, holidays, weekly-off
--     rules, approval workflows, settings (university + college override).
--     No entitlement is assumed anywhere: if no valid policy exists for a
--     faculty member there is no balance credit and a configuration
--     warning is recorded (admins configure policies per institution).
--   * Server-side calculation is the single source of truth:
--     calculate_leave_days() is used by preview and submit. Holidays /
--     weekly offs are counted only when settings say so.
--   * Balances are ledger based (leave_balance_transactions, append-only).
--     Pending units are a reservation column recomputed from pending
--     applications; approval debits exactly once (unique ledger guard +
--     application row lock); rejection releases the reservation; an
--     approved cancellation reverses through a new ledger entry. Ledger
--     rows are never updated or deleted.
--   * All mutations go through SECURITY DEFINER RPCs (search_path = '',
--     fully qualified, PUBLIC/anon revoked). Scope is derived from
--     current_university_id()/college/department/role and the caller's
--     faculty_profiles row; browser-supplied ids are never trusted.
--   * Private storage bucket `faculty-leave-documents`; signed URLs only.
--   * Timetable impact (Phase 7) is read-only here. No proxy is allocated
--     in Phase 12; get_leave_timetable_impact() is the Phase 13 seam.
-- ---------------------------------------------------------------------------

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Dynamic settings
-- ---------------------------------------------------------------------------

create table if not exists public.leave_settings (
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  numbering_format text not null default 'LV-{YYYY}-{SEQ5}' check (length(btrim(numbering_format)) between 1 and 60),
  leave_year_type text not null default 'calendar' check (leave_year_type in ('calendar', 'financial', 'academic')),
  leave_year_start_month integer not null default 1 check (leave_year_start_month between 1 and 12),
  first_half_name text not null default 'First Half' check (length(btrim(first_half_name)) between 1 and 40),
  second_half_name text not null default 'Second Half' check (length(btrim(second_half_name)) between 1 and 40),
  allow_half_day boolean not null default true,
  count_holidays_as_leave boolean not null default false,
  count_weekly_off_as_leave boolean not null default false,
  allow_overlap_pending boolean not null default false,
  pending_reservation_enabled boolean not null default true,
  cancellation_requires_approval boolean not null default true,
  max_file_size_bytes bigint not null default 10485760 check (max_file_size_bytes between 1024 and 52428800),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create unique index if not exists leave_settings_university_level_key
  on public.leave_settings(university_id) where college_id is null;
create unique index if not exists leave_settings_college_level_key
  on public.leave_settings(university_id, college_id) where college_id is not null;

create table if not exists public.leave_sequences (
  university_id uuid not null references public.universities(id) on delete cascade,
  college_scope uuid not null default '00000000-0000-0000-0000-000000000000'::uuid,
  year integer not null,
  last_value bigint not null default 0,
  primary key (university_id, college_scope, year)
);
alter table public.leave_sequences enable row level security;

-- ---------------------------------------------------------------------------
-- 2. Leave types + policies
-- ---------------------------------------------------------------------------

create table if not exists public.leave_types (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  leave_code text not null check (length(btrim(leave_code)) between 1 and 40),
  leave_name text not null check (length(btrim(leave_name)) between 1 and 120),
  description text not null default '',
  is_paid boolean not null default true,
  requires_approval boolean not null default true,
  requires_document boolean not null default false,
  document_required_after_days numeric(6,2) not null default 0 check (document_required_after_days >= 0),
  maximum_consecutive_days integer not null default 0 check (maximum_consecutive_days >= 0),
  minimum_notice_days integer not null default 0 check (minimum_notice_days >= 0),
  maximum_days_per_application numeric(6,2) not null default 0 check (maximum_days_per_application >= 0),
  allow_half_day boolean not null default true,
  allow_past_date_application boolean not null default false,
  allow_negative_balance boolean not null default false,
  carry_forward_allowed boolean not null default false,
  maximum_carry_forward_days numeric(6,2) not null default 0 check (maximum_carry_forward_days >= 0),
  encashment_allowed boolean not null default false,
  gender_restriction text check (gender_restriction is null or lower(gender_restriction) in ('female', 'male', 'other')),
  -- JSONB arrays of employment_type / designation codes (ids also accepted).
  -- Empty array or NULL means "applicable to everyone".
  applicable_employment_types jsonb not null default '[]'::jsonb,
  applicable_designations jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  display_order integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists leave_types_scope_code_key
  on public.leave_types(university_id, coalesce(college_id, '00000000-0000-0000-0000-000000000000'::uuid), upper(btrim(leave_code)));
create index if not exists leave_types_university_idx
  on public.leave_types(university_id, college_id, is_active, display_order);

create table if not exists public.leave_policies (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  policy_name text not null check (length(btrim(policy_name)) between 1 and 160),
  effective_from date not null,
  effective_to date,
  employment_type_id uuid references public.employment_types(id) on delete set null,
  designation_id uuid references public.faculty_designations(id) on delete set null,
  leave_type_id uuid not null references public.leave_types(id) on delete cascade,
  annual_entitlement numeric(8,2) not null default 0 check (annual_entitlement >= 0),
  monthly_accrual numeric(8,2) not null default 0 check (monthly_accrual >= 0),
  accrual_method text not null default 'annual_credit' check (accrual_method in ('annual_credit', 'monthly_accrual', 'manual')),
  carry_forward_allowed boolean not null default false,
  maximum_carry_forward numeric(8,2) not null default 0 check (maximum_carry_forward >= 0),
  allow_negative_balance boolean not null default false,
  maximum_negative_balance numeric(8,2) not null default 0 check (maximum_negative_balance >= 0),
  minimum_service_days integer not null default 0 check (minimum_service_days >= 0),
  probation_applicable boolean not null default false,
  encashment_allowed boolean not null default false,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from)
);
create unique index if not exists leave_policies_scope_key
  on public.leave_policies(
    university_id,
    coalesce(college_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(employment_type_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(designation_id, '00000000-0000-0000-0000-000000000000'::uuid),
    leave_type_id, effective_from);
create index if not exists leave_policies_lookup_idx
  on public.leave_policies(university_id, college_id, leave_type_id, is_active, effective_from desc);

-- ---------------------------------------------------------------------------
-- 3. Holidays, weekly offs, approval workflows
-- ---------------------------------------------------------------------------

create table if not exists public.leave_holidays (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  holiday_name text not null check (length(btrim(holiday_name)) between 1 and 160),
  holiday_date date not null,
  holiday_type text not null default 'public' check (holiday_type in ('public', 'college', 'department', 'restricted', 'festival', 'other')),
  -- JSONB arrays of department ids / employment-type codes; NULL = everyone.
  applicable_departments jsonb,
  applicable_employment_types jsonb,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists leave_holidays_lookup_idx
  on public.leave_holidays(university_id, college_id, holiday_date);

create table if not exists public.leave_weekly_off_rules (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid not null references public.colleges(id) on delete cascade,
  department_id uuid references public.departments(id) on delete cascade,
  weekday integer not null check (weekday between 0 and 6),
  is_weekly_off boolean not null default true,
  effective_from date not null default current_date,
  effective_to date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from)
);
create unique index if not exists leave_weekly_off_rules_scope_key
  on public.leave_weekly_off_rules(
    university_id, college_id,
    coalesce(department_id, '00000000-0000-0000-0000-000000000000'::uuid),
    weekday, effective_from);

create table if not exists public.leave_approval_workflows (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  department_id uuid references public.departments(id) on delete cascade,
  leave_type_id uuid references public.leave_types(id) on delete cascade,
  employment_type_id uuid references public.employment_types(id) on delete set null,
  designation_id uuid references public.faculty_designations(id) on delete set null,
  workflow_name text not null check (length(btrim(workflow_name)) between 1 and 160),
  workflow_code text not null check (length(btrim(workflow_code)) between 1 and 60),
  min_leave_days numeric(8,2) check (min_leave_days is null or min_leave_days >= 0),
  max_leave_days numeric(8,2) check (max_leave_days is null or max_leave_days >= 0),
  effective_from date,
  effective_to date,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (effective_to is null or effective_from is null or effective_to >= effective_from),
  check (max_leave_days is null or min_leave_days is null or max_leave_days >= min_leave_days)
);
create unique index if not exists leave_workflows_scope_code_key
  on public.leave_approval_workflows(
    university_id,
    coalesce(college_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(department_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(leave_type_id, '00000000-0000-0000-0000-000000000000'::uuid),
    upper(btrim(workflow_code)));
create index if not exists leave_workflows_lookup_idx
  on public.leave_approval_workflows(university_id, college_id, is_active);

create table if not exists public.leave_approval_workflow_steps (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references public.leave_approval_workflows(id) on delete cascade,
  step_order integer not null check (step_order >= 1),
  approver_role text not null check (approver_role in ('hod', 'principal', 'university_admin')),
  created_at timestamptz not null default now(),
  unique (workflow_id, step_order)
);

-- ---------------------------------------------------------------------------
-- 4. Leave applications + days + documents + approval steps
-- ---------------------------------------------------------------------------

create table if not exists public.leave_applications (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid not null references public.colleges(id) on delete cascade,
  department_id uuid references public.departments(id) on delete set null,
  faculty_id uuid not null references public.faculty_profiles(id) on delete restrict,
  applicant_user_id uuid not null references auth.users(id) on delete restrict,
  leave_application_number text not null,
  leave_type_id uuid not null references public.leave_types(id) on delete restrict,
  from_date date not null,
  to_date date not null,
  start_session text not null default 'full_day' check (start_session in ('full_day', 'first_half', 'second_half')),
  end_session text not null default 'full_day' check (end_session in ('full_day', 'first_half', 'second_half')),
  total_calendar_days numeric(8,2) not null default 0 check (total_calendar_days >= 0),
  total_leave_days numeric(8,2) not null default 0 check (total_leave_days >= 0),
  reason text not null check (length(btrim(reason)) between 5 and 2000),
  contact_during_leave text not null default '' check (length(contact_during_leave) <= 300),
  emergency_contact text not null default '' check (length(emergency_contact) <= 300),
  address_during_leave text not null default '' check (length(address_during_leave) <= 1000),
  is_emergency boolean not null default false,
  requires_document boolean not null default false,
  status text not null default 'pending' check (status in (
    'pending', 'clarification_requested', 'approved', 'rejected', 'cancelled', 'cancellation_requested')),
  current_step_order integer,
  policy_id uuid references public.leave_policies(id) on delete set null,
  workflow_id uuid references public.leave_approval_workflows(id) on delete set null,
  cancellation_reason text check (cancellation_reason is null or length(btrim(cancellation_reason)) between 1 and 1000),
  cancellation_requested_at timestamptz,
  cancellation_requested_by uuid references auth.users(id) on delete set null,
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users(id) on delete set null,
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (to_date >= from_date)
);
create index if not exists leave_applications_faculty_idx
  on public.leave_applications(faculty_id, status, from_date desc);
create index if not exists leave_applications_scope_idx
  on public.leave_applications(university_id, college_id, department_id, status, from_date desc);
create unique index if not exists leave_applications_number_key
  on public.leave_applications(university_id, leave_application_number);

create table if not exists public.leave_application_days (
  id uuid primary key default gen_random_uuid(),
  leave_application_id uuid not null references public.leave_applications(id) on delete cascade,
  leave_date date not null,
  session_type text not null check (session_type in ('full_day', 'first_half', 'second_half')),
  is_holiday boolean not null default false,
  is_weekly_off boolean not null default false,
  is_counted_as_leave boolean not null default true,
  leave_units numeric(6,2) not null default 0 check (leave_units >= 0),
  calculation_reason text not null default '',
  created_at timestamptz not null default now(),
  unique (leave_application_id, leave_date, session_type)
);
create index if not exists leave_application_days_date_idx
  on public.leave_application_days(leave_date, is_counted_as_leave);

create table if not exists public.leave_documents (
  id uuid primary key default gen_random_uuid(),
  leave_application_id uuid not null references public.leave_applications(id) on delete cascade,
  storage_path text not null check (length(btrim(storage_path)) between 1 and 1000),
  original_file_name text not null check (length(btrim(original_file_name)) between 1 and 300),
  mime_type text not null default '',
  file_size bigint not null default 0 check (file_size >= 0),
  uploaded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
create index if not exists leave_documents_application_idx
  on public.leave_documents(leave_application_id, created_at desc);

create table if not exists public.leave_approval_steps (
  id uuid primary key default gen_random_uuid(),
  leave_application_id uuid not null references public.leave_applications(id) on delete cascade,
  step_order integer not null check (step_order >= 1),
  approver_role text not null check (approver_role in ('hod', 'principal', 'university_admin')),
  approver_user_id uuid references auth.users(id) on delete set null,
  approval_status text not null default 'Pending' check (approval_status in (
    'Pending', 'Approved', 'Rejected', 'Returned for Clarification', 'Skipped', 'Cancelled')),
  remarks text check (remarks is null or length(btrim(remarks)) <= 2000),
  acted_by uuid references auth.users(id) on delete set null,
  action_at timestamptz,
  delegated_from_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (leave_application_id, step_order)
);
create index if not exists leave_approval_steps_pending_idx
  on public.leave_approval_steps(approver_role, approval_status, created_at);

-- ---------------------------------------------------------------------------
-- 5. Balances + immutable ledger + adjustments + delegations + events
-- ---------------------------------------------------------------------------

create table if not exists public.leave_balance_accounts (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid not null references public.colleges(id) on delete cascade,
  faculty_id uuid not null references public.faculty_profiles(id) on delete cascade,
  leave_type_id uuid not null references public.leave_types(id) on delete cascade,
  policy_id uuid references public.leave_policies(id) on delete set null,
  period_start date not null,
  period_end date not null,
  opening_balance numeric(10,2) not null default 0,
  credited numeric(10,2) not null default 0,
  used numeric(10,2) not null default 0 check (used >= 0),
  pending numeric(10,2) not null default 0 check (pending >= 0),
  adjusted numeric(10,2) not null default 0,
  carry_forward numeric(10,2) not null default 0,
  closing_balance numeric(10,2) not null default 0,
  updated_at timestamptz not null default now(),
  check (period_end >= period_start),
  unique (faculty_id, leave_type_id, period_start, period_end)
);
create index if not exists leave_balance_accounts_faculty_idx
  on public.leave_balance_accounts(faculty_id, leave_type_id, period_start desc);

create table if not exists public.leave_balance_transactions (
  id uuid primary key default gen_random_uuid(),
  leave_balance_account_id uuid not null references public.leave_balance_accounts(id) on delete restrict,
  faculty_id uuid not null references public.faculty_profiles(id) on delete restrict,
  leave_type_id uuid not null references public.leave_types(id) on delete restrict,
  transaction_type text not null check (transaction_type in (
    'Opening Balance', 'Monthly Credit', 'Annual Credit', 'Leave Approved',
    'Leave Cancelled', 'Manual Credit', 'Manual Debit', 'Carry Forward',
    'Encashment', 'Adjustment')),
  units numeric(10,2) not null check (units >= 0),
  reference_type text not null default '',
  reference_id uuid,
  transaction_date date not null default current_date,
  remarks text not null default '' check (length(remarks) <= 1000),
  performed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
-- Idempotency guard: the same ledger effect for the same reference can
-- never be posted twice (double debit on concurrent approval, etc.).
create unique index if not exists leave_balance_txn_reference_key
  on public.leave_balance_transactions(reference_type, reference_id, transaction_type, leave_type_id)
  where reference_id is not null;
create index if not exists leave_balance_txn_account_idx
  on public.leave_balance_transactions(leave_balance_account_id, created_at desc);

create table if not exists public.leave_balance_adjustments (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid not null references public.colleges(id) on delete cascade,
  faculty_id uuid not null references public.faculty_profiles(id) on delete restrict,
  leave_type_id uuid not null references public.leave_types(id) on delete restrict,
  adjustment_type text not null check (adjustment_type in ('credit', 'debit', 'encashment')),
  units numeric(10,2) not null check (units > 0),
  reason text not null check (length(btrim(reason)) between 5 and 1000),
  requested_by uuid not null references auth.users(id) on delete restrict,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  decision_remarks text check (decision_remarks is null or length(btrim(decision_remarks)) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists leave_adjustments_scope_idx
  on public.leave_balance_adjustments(university_id, college_id, status, created_at desc);

create table if not exists public.leave_delegations (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid not null references public.colleges(id) on delete cascade,
  original_approver_id uuid not null references auth.users(id) on delete restrict,
  delegated_approver_id uuid not null references auth.users(id) on delete restrict,
  valid_from date not null,
  valid_to date not null,
  reason text not null default '' check (length(reason) <= 1000),
  approved_by uuid references auth.users(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (valid_to >= valid_from),
  check (original_approver_id <> delegated_approver_id)
);
create index if not exists leave_delegations_active_idx
  on public.leave_delegations(delegated_approver_id, is_active, valid_from, valid_to);

create table if not exists public.leave_events (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  leave_application_id uuid references public.leave_applications(id) on delete cascade,
  event_type text not null check (length(btrim(event_type)) between 1 and 60),
  old_status text,
  new_status text,
  remarks text check (remarks is null or length(btrim(remarks)) <= 2000),
  performed_by uuid references auth.users(id) on delete set null,
  event_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists leave_events_application_idx
  on public.leave_events(leave_application_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 6. Touch triggers + append-only protection (ledger + events)
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
  tables text[] := array[
    'leave_types', 'leave_policies', 'leave_holidays', 'leave_weekly_off_rules',
    'leave_approval_workflows', 'leave_applications', 'leave_approval_steps',
    'leave_balance_accounts', 'leave_balance_adjustments', 'leave_delegations',
    'leave_settings'
  ];
begin
  foreach t in array tables loop
    execute format('drop trigger if exists %I on public.%I;', t || '_touch', t);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.touch_updated_at();',
      t || '_touch', t);
  end loop;
end $$;

create or replace function public.prevent_leave_history_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'Leave ledger and event history are append-only and cannot be edited or deleted'
    using errcode = '42501';
end
$$;

drop trigger if exists leave_events_no_update on public.leave_events;
create trigger leave_events_no_update
  before update or delete on public.leave_events
  for each row execute function public.prevent_leave_history_mutation();

drop trigger if exists leave_balance_txn_no_update on public.leave_balance_transactions;
create trigger leave_balance_txn_no_update
  before update or delete on public.leave_balance_transactions
  for each row execute function public.prevent_leave_history_mutation();

-- ---------------------------------------------------------------------------
-- 7. Access helpers (all SECURITY DEFINER, search_path = '')
-- ---------------------------------------------------------------------------

create or replace function public.leave_application_can_read(p_application_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce(exists (
    select 1
    from public.leave_applications a
    where a.id = p_application_id
      and (
        a.applicant_user_id = (select auth.uid())
        or (public.current_user_role()::text = 'university_admin'
            and a.university_id = public.current_university_id())
        or (public.current_user_role()::text = 'principal'
            and a.university_id = public.current_university_id()
            and a.college_id = public.current_college_id())
        or (public.current_user_role()::text = 'hod'
            and a.university_id = public.current_university_id()
            and a.department_id is not null
            and a.department_id = public.current_department_id())
        or exists (
          select 1 from public.leave_approval_steps s
          where s.leave_application_id = a.id
            and (s.approver_user_id = (select auth.uid()) or s.acted_by = (select auth.uid()))
        )
      )
  ), false)
$$;

create or replace function public.leave_faculty_can_read(p_faculty_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce(exists (
    select 1
    from public.faculty_profiles fp
    where fp.id = p_faculty_id
      and (
        fp.profile_id = (select auth.uid())
        or (public.current_user_role()::text = 'university_admin'
            and fp.university_id = public.current_university_id())
        or (public.current_user_role()::text = 'principal'
            and fp.university_id = public.current_university_id()
            and fp.college_id = public.current_college_id())
        or (public.current_user_role()::text = 'hod'
            and fp.university_id = public.current_university_id()
            and fp.primary_department_id is not null
            and fp.primary_department_id = public.current_department_id())
      )
  ), false)
$$;

create or replace function public.leave_master_can_read(p_university_id uuid, p_college_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce(
    p_university_id = public.current_university_id()
    and (p_college_id is null
         or public.current_user_role()::text = 'university_admin'
         or p_college_id = public.current_college_id()),
    false
  )
$$;

create or replace function public.leave_document_can_read(p_object_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select case
    when split_part(p_object_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.leave_application_can_read(split_part(p_object_name, '/', 1)::uuid)
    else false
  end
$$;

create or replace function public.leave_document_can_upload(p_object_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select case
    when split_part(p_object_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      and split_part(p_object_name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then split_part(p_object_name, '/', 2) = (select auth.uid())::text
        and exists (
          select 1
          from public.leave_applications a
          where a.id = split_part(p_object_name, '/', 1)::uuid
            and a.applicant_user_id = (select auth.uid())
            and a.status in ('pending', 'clarification_requested')
        )
    else false
  end
$$;

revoke all on function public.leave_application_can_read(uuid) from public;
revoke all on function public.leave_faculty_can_read(uuid) from public;
revoke all on function public.leave_master_can_read(uuid, uuid) from public;
revoke all on function public.leave_document_can_read(text) from public;
revoke all on function public.leave_document_can_upload(text) from public;
grant execute on function public.leave_application_can_read(uuid) to authenticated;
grant execute on function public.leave_faculty_can_read(uuid) to authenticated;
grant execute on function public.leave_master_can_read(uuid, uuid) to authenticated;
grant execute on function public.leave_document_can_read(text) to authenticated;
grant execute on function public.leave_document_can_upload(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Internal helpers: settings, numbering, events, notifications
-- ---------------------------------------------------------------------------

create or replace function public.effective_leave_settings(
  p_university_id uuid, p_college_id uuid
)
returns table (
  university_id uuid, college_id uuid, numbering_format text, leave_year_type text,
  leave_year_start_month integer, first_half_name text, second_half_name text,
  allow_half_day boolean, count_holidays_as_leave boolean, count_weekly_off_as_leave boolean,
  allow_overlap_pending boolean, pending_reservation_enabled boolean,
  cancellation_requires_approval boolean, max_file_size_bytes bigint,
  updated_by uuid, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
    select s.university_id, s.college_id, s.numbering_format, s.leave_year_type,
           s.leave_year_start_month, s.first_half_name, s.second_half_name,
           s.allow_half_day, s.count_holidays_as_leave, s.count_weekly_off_as_leave,
           s.allow_overlap_pending, s.pending_reservation_enabled,
           s.cancellation_requires_approval, s.max_file_size_bytes, s.updated_by, s.updated_at
    from public.leave_settings s
    where s.university_id = p_university_id and s.college_id is not distinct from p_college_id;
  if found then return; end if;

  return query
    select s.university_id, s.college_id, s.numbering_format, s.leave_year_type,
           s.leave_year_start_month, s.first_half_name, s.second_half_name,
           s.allow_half_day, s.count_holidays_as_leave, s.count_weekly_off_as_leave,
           s.allow_overlap_pending, s.pending_reservation_enabled,
           s.cancellation_requires_approval, s.max_file_size_bytes, s.updated_by, s.updated_at
    from public.leave_settings s
    where s.university_id = p_university_id and s.college_id is null;
  if found then return; end if;

  -- No row configured anywhere: safe built-in defaults (no entitlement implied).
  return query select p_university_id, p_college_id, 'LV-{YYYY}-{SEQ5}'::text, 'calendar'::text,
           1, 'First Half'::text, 'Second Half'::text, true, false, false, false, true, true,
           10485760::bigint, null::uuid, now();
end
$$;

create or replace function public.next_leave_number(
  p_university_id uuid, p_college_id uuid, p_format text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year integer := extract(year from current_date)::integer;
  -- University-wide sequence scope: application numbers are unique per
  -- university, so a per-college sequence with a format lacking {COLLEGE}
  -- would collide across colleges (LV-2026-00001 twice).
  v_scope uuid := '00000000-0000-0000-0000-000000000000'::uuid;
  v_next bigint;
  v_college_code text := '';
  v_fmt text := coalesce(nullif(btrim(p_format), ''), 'LV-{YYYY}-{SEQ5}');
begin
  if p_college_id is not null then
    select upper(coalesce(c.college_code, '')) into v_college_code
    from public.colleges c where c.id = p_college_id;
  end if;

  insert into public.leave_sequences(university_id, college_scope, year, last_value)
  values (p_university_id, v_scope, v_year, 1)
  on conflict (university_id, college_scope, year)
  do update set last_value = public.leave_sequences.last_value + 1
  returning last_value into v_next;

  return replace(
    replace(
      replace(v_fmt, '{YYYY}', v_year::text),
      '{SEQ5}', lpad(v_next::text, 5, '0')),
    '{COLLEGE}', coalesce(nullif(v_college_code, ''), 'UNIV'));
end
$$;

create or replace function public.log_leave_event(
  p_university_id uuid,
  p_application_id uuid,
  p_event_type text,
  p_old_status text,
  p_new_status text,
  p_remarks text,
  p_event_data jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.leave_events (
    university_id, leave_application_id, event_type, old_status, new_status,
    remarks, performed_by, event_data
  ) values (
    p_university_id, p_application_id, p_event_type, p_old_status, p_new_status,
    p_remarks, (select auth.uid()), coalesce(p_event_data, '{}'::jsonb)
  )
  returning id into v_id;
  return v_id;
end
$$;

-- In-app notification through the existing Phase 5 architecture.
create or replace function public.notify_leave_users(
  p_user_ids uuid[],
  p_title text,
  p_message text,
  p_fallback_department_id uuid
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
  if p_user_ids is null or array_length(p_user_ids, 1) is null then
    return 0;
  end if;

  for v_user in select distinct u from unnest(p_user_ids) as u where u is not null loop
    select ur.department_id into v_department
    from public.user_roles ur
    where ur.user_id = v_user and ur.is_active and ur.department_id is not null
    order by ur.created_at
    limit 1;
    v_department := coalesce(v_department, p_fallback_department_id);
    if v_department is null then
      select d.id into v_department
      from public.departments d
      where d.university_id = public.current_university_id()
      order by d.department_name
      limit 1;
    end if;
    if v_department is null then
      continue;
    end if;

    v_sender := (select auth.uid());
    if v_sender is null then
      select ur.user_id into v_sender
      from public.departments d
      join public.user_roles ur
        on ur.university_id = d.university_id and ur.is_active
      where d.id = v_department
      order by case when ur.role::text = 'university_admin' then 0 else 1 end, ur.created_at
      limit 1;
    end if;
    if v_sender is null then
      continue;
    end if;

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

-- Leave year period containing p_date, per settings.
create or replace function public.leave_period_for_date(
  p_year_type text, p_start_month integer, p_date date
)
returns table (period_start date, period_end date)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_start_month integer := case
    when p_year_type = 'financial' then 4
    when p_year_type = 'academic' then greatest(1, least(12, coalesce(p_start_month, 1)))
    else 1 end;
  v_year integer := extract(year from p_date)::integer;
  v_start date;
begin
  if extract(month from p_date)::integer >= v_start_month then
    v_start := make_date(v_year, v_start_month, 1);
  else
    v_start := make_date(v_year - 1, v_start_month, 1);
  end if;
  return query select v_start, (v_start + interval '1 year - 1 day')::date;
end
$$;

-- Effective policy for a faculty member on a date. Specificity:
-- college-specific > employment-type-specific > designation-specific,
-- then latest effective_from. Returns an all-NULL row when none applies.
create or replace function public.resolve_leave_policy(
  p_faculty_id uuid, p_leave_type_id uuid, p_on_date date
)
returns public.leave_policies
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_fp public.faculty_profiles%rowtype;
  v_policy public.leave_policies%rowtype;
begin
  select * into v_fp from public.faculty_profiles fp where fp.id = p_faculty_id;
  if not found then return v_policy; end if;

  select p.* into v_policy
  from public.leave_policies p
  where p.university_id = v_fp.university_id
    and p.leave_type_id = p_leave_type_id
    and p.is_active
    and p.effective_from <= p_on_date
    and (p.effective_to is null or p.effective_to >= p_on_date)
    and (p.college_id is null or p.college_id = v_fp.college_id)
    and (p.employment_type_id is null or p.employment_type_id is not distinct from v_fp.employment_type_id)
    and (p.designation_id is null or p.designation_id is not distinct from v_fp.designation_id)
    and (v_fp.joining_date is null or p.minimum_service_days <= (p_on_date - v_fp.joining_date))
    and (p.probation_applicable
         or v_fp.confirmation_date is null
         or v_fp.confirmation_date <= p_on_date)
  order by (p.college_id is not null) desc,
           (p.employment_type_id is not null) desc,
           (p.designation_id is not null) desc,
           p.effective_from desc
  limit 1;

  return v_policy;
end
$$;

-- Units credited by a policy up to p_on_date inside its period.
create or replace function public.leave_policy_credit(
  p_policy public.leave_policies, p_period_start date, p_period_end date, p_on_date date
)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_up_to date := least(p_on_date, p_period_end);
  v_months integer;
begin
  if p_policy.id is null then return 0; end if;
  if p_policy.accrual_method = 'annual_credit' then
    return p_policy.annual_entitlement;
  elsif p_policy.accrual_method = 'monthly_accrual' then
    if v_up_to < p_period_start then return 0; end if;
    v_months := (extract(year from v_up_to)::integer - extract(year from p_period_start)::integer) * 12
              + (extract(month from v_up_to)::integer - extract(month from p_period_start)::integer) + 1;
    return p_policy.monthly_accrual * greatest(0, least(12, v_months));
  else
    return 0; -- manual accrual: credited only via authorized adjustments
  end if;
end
$$;

create or replace function public.is_leave_holiday(
  p_university_id uuid, p_college_id uuid, p_department_id uuid,
  p_employment_type_id uuid, p_date date
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(exists (
    select 1
    from public.leave_holidays h
    where h.university_id = p_university_id
      and (h.college_id is null or h.college_id = p_college_id)
      and h.holiday_date = p_date
      and h.is_active
      and (h.applicable_departments is null
           or (p_department_id is not null
               and h.applicable_departments @> jsonb_build_array(p_department_id::text)))
      and (h.applicable_employment_types is null
           or (p_employment_type_id is not null
               and h.applicable_employment_types @> jsonb_build_array(
                     p_employment_type_id::text,
                     coalesce((select et.employment_type_code
                               from public.employment_types et
                               where et.id = p_employment_type_id), ''))))
  ), false)
$$;

create or replace function public.is_leave_weekly_off(
  p_university_id uuid, p_college_id uuid, p_department_id uuid, p_date date
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(exists (
    select 1
    from public.leave_weekly_off_rules r
    where r.university_id = p_university_id
      and r.college_id = p_college_id
      and (r.department_id is null or r.department_id = p_department_id)
      and r.weekday = extract(dow from p_date)::integer
      and r.is_weekly_off
      and r.effective_from <= p_date
      and (r.effective_to is null or r.effective_to >= p_date)
  ), false)
$$;

-- Day-wise calculation. Single source of truth for preview + submit.
create or replace function public.calculate_leave_days(
  p_university_id uuid, p_college_id uuid, p_department_id uuid,
  p_employment_type_id uuid, p_from date, p_to date,
  p_start_session text, p_end_session text,
  p_count_holidays boolean, p_count_weekly_off boolean
)
returns table (
  leave_date date, session_type text, is_holiday boolean, is_weekly_off boolean,
  is_counted_as_leave boolean, leave_units numeric, calculation_reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_day date;
  v_session text;
  v_holiday boolean;
  v_weekly boolean;
  v_counted boolean;
  v_units numeric;
  v_reason text;
begin
  for v_day in select gs::date from generate_series(p_from, p_to, interval '1 day') gs loop
    if v_day = p_from and v_day = p_to then
      v_session := p_start_session;
    elsif v_day = p_from then
      v_session := p_start_session;
    elsif v_day = p_to then
      v_session := p_end_session;
    else
      v_session := 'full_day';
    end if;

    v_holiday := public.is_leave_holiday(p_university_id, p_college_id, p_department_id, p_employment_type_id, v_day);
    v_weekly := public.is_leave_weekly_off(p_university_id, p_college_id, p_department_id, v_day);
    v_counted := (not v_holiday or p_count_holidays) and (not v_weekly or p_count_weekly_off);

    if not v_counted then
      v_units := 0;
      v_reason := case
        when v_holiday and v_weekly then 'Holiday and weekly off (not counted)'
        when v_holiday then 'Holiday (not counted as leave)'
        else 'Weekly off (not counted as leave)' end;
    else
      v_units := case when v_session = 'full_day' then 1.0 else 0.5 end;
      v_reason := case
        when v_holiday and p_count_holidays then 'Holiday counted as leave per settings'
        when v_weekly and p_count_weekly_off then 'Weekly off counted as leave per settings'
        when v_session = 'full_day' then 'Full day'
        when v_session = 'first_half' then 'First half day (0.5)'
        else 'Second half day (0.5)' end;
    end if;

    leave_date := v_day;
    session_type := v_session;
    is_holiday := v_holiday;
    is_weekly_off := v_weekly;
    is_counted_as_leave := v_counted;
    leave_units := v_units;
    calculation_reason := v_reason;
    return next;
  end loop;
end
$$;

-- Configured workflow for this request; most specific wins. NULL row = none.
create or replace function public.resolve_leave_workflow(
  p_faculty_id uuid, p_leave_type_id uuid, p_on_date date, p_units numeric
)
returns public.leave_approval_workflows
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_fp public.faculty_profiles%rowtype;
  v_wf public.leave_approval_workflows%rowtype;
begin
  select * into v_fp from public.faculty_profiles fp where fp.id = p_faculty_id;
  if not found then return v_wf; end if;

  select w.* into v_wf
  from public.leave_approval_workflows w
  where w.university_id = v_fp.university_id
    and w.is_active
    and (w.effective_from is null or w.effective_from <= p_on_date)
    and (w.effective_to is null or w.effective_to >= p_on_date)
    and (w.college_id is null or w.college_id = v_fp.college_id)
    and (w.department_id is null or w.department_id = v_fp.primary_department_id)
    and (w.leave_type_id is null or w.leave_type_id = p_leave_type_id)
    and (w.employment_type_id is null or w.employment_type_id is not distinct from v_fp.employment_type_id)
    and (w.designation_id is null or w.designation_id is not distinct from v_fp.designation_id)
    and (w.min_leave_days is null or p_units >= w.min_leave_days)
    and (w.max_leave_days is null or p_units <= w.max_leave_days)
  order by ((w.department_id is not null)::integer * 4
          + (w.leave_type_id is not null)::integer * 3
          + (w.college_id is not null)::integer * 2
          + (w.employment_type_id is not null)::integer
          + (w.designation_id is not null)::integer) desc,
           w.created_at desc
  limit 1;

  return v_wf;
end
$$;

-- Users who may act on a step with this role for this application,
-- including active delegates of role holders (validity-window checked).
create or replace function public.leave_step_approver_ids(
  p_application_id uuid, p_role text
)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  with app as (
    select * from public.leave_applications where id = p_application_id
  )
  select coalesce(array_agg(distinct uid), '{}'::uuid[]) from (
    select ur.user_id as uid
    from public.user_roles ur, app a
    where ur.is_active
      and ur.role::text = p_role
      and ur.university_id = a.university_id
      and (p_role <> 'hod' or ur.department_id = a.department_id)
      and (p_role <> 'principal' or ur.college_id = a.college_id)
    union
    select d.delegated_approver_id
    from public.leave_delegations d, app a
    where d.is_active
      and d.university_id = a.university_id
      and current_date between d.valid_from and d.valid_to
      and exists (
        select 1 from public.user_roles ur2
        where ur2.user_id = d.original_approver_id
          and ur2.is_active
          and ur2.role::text = p_role
          and ur2.university_id = a.university_id
          and (p_role <> 'hod' or ur2.department_id = a.department_id)
          and (p_role <> 'principal' or ur2.college_id = a.college_id)
      )
  ) eligible
$$;

-- ---------------------------------------------------------------------------
-- 9. Balance accounts + ledger
-- ---------------------------------------------------------------------------

create or replace function public.recompute_leave_account(p_account_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_opening numeric := 0;
  v_credited numeric := 0;
  v_adjusted numeric := 0;
  v_carry numeric := 0;
  v_used numeric := 0;
begin
  select
    coalesce(sum(t.units) filter (where t.transaction_type = 'Opening Balance'), 0),
    coalesce(sum(t.units) filter (where t.transaction_type in ('Monthly Credit', 'Annual Credit')), 0),
    coalesce(sum(t.units) filter (where t.transaction_type = 'Manual Credit'), 0)
      - coalesce(sum(t.units) filter (where t.transaction_type = 'Manual Debit'), 0)
      + coalesce(sum(t.units) filter (where t.transaction_type = 'Adjustment'), 0),
    coalesce(sum(t.units) filter (where t.transaction_type = 'Carry Forward'), 0),
    coalesce(sum(t.units) filter (where t.transaction_type in ('Leave Approved', 'Encashment')), 0)
      - coalesce(sum(t.units) filter (where t.transaction_type = 'Leave Cancelled'), 0)
  into v_opening, v_credited, v_adjusted, v_carry, v_used
  from public.leave_balance_transactions t
  where t.leave_balance_account_id = p_account_id;

  update public.leave_balance_accounts a
  set opening_balance = v_opening,
      credited = v_credited,
      adjusted = v_adjusted,
      carry_forward = v_carry,
      used = greatest(v_used, 0),
      closing_balance = v_opening + v_credited + v_adjusted + v_carry - greatest(v_used, 0)
  where a.id = p_account_id;
end
$$;

-- Posts one ledger entry (idempotent per reference) and refreshes totals.
-- Returns false when the entry was already posted (duplicate debit guard).
create or replace function public.add_leave_balance_transaction(
  p_account_id uuid, p_transaction_type text, p_units numeric,
  p_reference_type text, p_reference_id uuid, p_remarks text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc public.leave_balance_accounts%rowtype;
  v_inserted uuid;
begin
  select * into v_acc from public.leave_balance_accounts a where a.id = p_account_id;
  if not found then
    raise exception 'Leave balance account not found' using errcode = 'P0002';
  end if;

  if p_reference_id is not null then
    insert into public.leave_balance_transactions (
      leave_balance_account_id, faculty_id, leave_type_id, transaction_type,
      units, reference_type, reference_id, transaction_date, remarks, performed_by
    ) values (
      p_account_id, v_acc.faculty_id, v_acc.leave_type_id, p_transaction_type,
      p_units, coalesce(p_reference_type, ''), p_reference_id, current_date,
      left(coalesce(p_remarks, ''), 1000), (select auth.uid())
    )
    on conflict (reference_type, reference_id, transaction_type, leave_type_id)
      where reference_id is not null
    do nothing
    returning id into v_inserted;
  else
    insert into public.leave_balance_transactions (
      leave_balance_account_id, faculty_id, leave_type_id, transaction_type,
      units, reference_type, reference_id, transaction_date, remarks, performed_by
    ) values (
      p_account_id, v_acc.faculty_id, v_acc.leave_type_id, p_transaction_type,
      p_units, coalesce(p_reference_type, ''), null, current_date,
      left(coalesce(p_remarks, ''), 1000), (select auth.uid())
    )
    returning id into v_inserted;
  end if;

  if v_inserted is null then return false; end if;
  perform public.recompute_leave_account(p_account_id);
  return true;
end
$$;

-- Recomputes the pending (reserved) column from live pending applications.
create or replace function public.refresh_leave_pending(p_faculty_id uuid, p_leave_type_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc public.leave_balance_accounts%rowtype;
  v_settings record;
  v_pending numeric;
begin
  for v_acc in
    select * from public.leave_balance_accounts
    where faculty_id = p_faculty_id and leave_type_id = p_leave_type_id
  loop
    select * into v_settings
    from public.effective_leave_settings(v_acc.university_id, v_acc.college_id);

    if v_settings.pending_reservation_enabled then
      select coalesce(sum(d.leave_units), 0) into v_pending
      from public.leave_application_days d
      join public.leave_applications a on a.id = d.leave_application_id
      where a.faculty_id = p_faculty_id
        and a.leave_type_id = p_leave_type_id
        and a.status in ('pending', 'clarification_requested')
        and d.is_counted_as_leave
        and d.leave_date between v_acc.period_start and v_acc.period_end;
    else
      v_pending := 0;
    end if;

    update public.leave_balance_accounts
    set pending = v_pending
    where id = v_acc.id;
  end loop;
end
$$;

-- Finds or creates the balance account for the period containing p_on_date.
-- Returns NULL when no policy applies (no entitlement is assumed).
create or replace function public.ensure_leave_balance_account(
  p_faculty_id uuid, p_leave_type_id uuid, p_on_date date
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fp public.faculty_profiles%rowtype;
  v_policy public.leave_policies%rowtype;
  v_settings record;
  v_period record;
  v_acc public.leave_balance_accounts%rowtype;
  v_credit numeric;
  v_prev public.leave_balance_accounts%rowtype;
  v_carry numeric;
begin
  select * into v_fp from public.faculty_profiles fp where fp.id = p_faculty_id;
  if not found then return null; end if;

  v_policy := public.resolve_leave_policy(p_faculty_id, p_leave_type_id, p_on_date);
  if v_policy.id is null then return null; end if;

  select * into v_settings from public.effective_leave_settings(v_fp.university_id, v_fp.college_id);
  select * into v_period from public.leave_period_for_date(
    v_settings.leave_year_type, v_settings.leave_year_start_month, p_on_date);

  select * into v_acc
  from public.leave_balance_accounts a
  where a.faculty_id = p_faculty_id
    and a.leave_type_id = p_leave_type_id
    and a.period_start = v_period.period_start
    and a.period_end = v_period.period_end;
  if found then return v_acc.id; end if;

  insert into public.leave_balance_accounts (
    university_id, college_id, faculty_id, leave_type_id, policy_id, period_start, period_end
  ) values (
    v_fp.university_id, v_fp.college_id, p_faculty_id, p_leave_type_id,
    v_policy.id, v_period.period_start, v_period.period_end
  )
  returning id into v_acc.id;

  -- Initial credit for this period (recorded in the ledger, never implicit).
  v_credit := public.leave_policy_credit(v_policy, v_period.period_start, v_period.period_end, p_on_date);
  if v_policy.accrual_method = 'annual_credit' and v_credit > 0 then
    perform public.add_leave_balance_transaction(
      v_acc.id, 'Annual Credit', v_credit, '', null,
      'Annual entitlement credit per policy ' || v_policy.policy_name);
  elsif v_policy.accrual_method = 'monthly_accrual' and v_credit > 0 then
    perform public.add_leave_balance_transaction(
      v_acc.id, 'Monthly Credit', v_credit, '', null,
      'Accrued credit to date per policy ' || v_policy.policy_name);
  end if;

  -- Carry forward from the immediately previous period, only when the
  -- applicable policy allows it and only up to its configured maximum.
  if v_policy.carry_forward_allowed and v_policy.maximum_carry_forward > 0 then
    select * into v_prev
    from public.leave_balance_accounts a
    where a.faculty_id = p_faculty_id
      and a.leave_type_id = p_leave_type_id
      and a.period_end < v_period.period_start
    order by a.period_end desc
    limit 1;
    if found then
      v_carry := least(v_policy.maximum_carry_forward, greatest(v_prev.closing_balance, 0));
      if v_carry > 0 then
        perform public.add_leave_balance_transaction(
          v_acc.id, 'Carry Forward', v_carry, 'carry_forward', v_prev.id,
          'Carried forward from previous leave period');
      end if;
    end if;
  end if;

  perform public.refresh_leave_pending(p_faculty_id, p_leave_type_id);
  return v_acc.id;
end
$$;

-- The caller's own faculty_profiles row (never browser-supplied).
create or replace function public.leave_actor_faculty()
returns public.faculty_profiles
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_fp public.faculty_profiles%rowtype;
begin
  select * into v_fp
  from public.faculty_profiles fp
  where fp.profile_id = (select auth.uid())
    and fp.university_id = public.current_university_id()
  order by fp.created_at
  limit 1;
  return v_fp;
end
$$;

-- Shared validation + server-side calculation for preview and submit.
-- Raises hard errors (42501 scope, 23514 validation); soft issues (missing
-- policy, document requirement) come back in the warnings array.
create or replace function public.leave_request_preview(
  p_faculty_id uuid, p_leave_type_id uuid, p_from date, p_to date,
  p_start_session text, p_end_session text, p_emergency boolean,
  p_exclude_application_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fp public.faculty_profiles%rowtype;
  v_type public.leave_types%rowtype;
  v_settings record;
  v_period record;
  v_policy public.leave_policies%rowtype;
  v_wf public.leave_approval_workflows%rowtype;
  v_emp_code text;
  v_des_code text;
  v_units numeric := 0;
  v_calendar_days numeric;
  v_holiday_days integer := 0;
  v_weekly_days integer := 0;
  v_counted_days integer := 0;
  v_days jsonb := '[]'::jsonb;
  v_warnings text[] := '{}';
  v_requires_document boolean := false;
  v_overlap boolean := false;
  v_acc public.leave_balance_accounts%rowtype;
  v_closing numeric := 0;
  v_pending numeric := 0;
  v_available numeric := 0;
  v_projected numeric := 0;
  v_negative_allowed boolean := false;
  v_steps jsonb := '[]'::jsonb;
  v_workflow_name text := null;
  v_workflow_id uuid := null;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  select * into v_fp from public.faculty_profiles fp where fp.id = p_faculty_id;
  if not found then
    raise exception 'No faculty profile is linked to your account. Ask an administrator to complete your faculty profile.' using errcode = 'P0002';
  end if;
  if v_fp.university_id <> public.current_university_id() then
    raise exception 'Faculty profile is outside your university scope' using errcode = '42501';
  end if;

  select * into v_type from public.leave_types t where t.id = p_leave_type_id;
  if not found or not v_type.is_active
     or v_type.university_id <> v_fp.university_id
     or (v_type.college_id is not null and v_type.college_id <> v_fp.college_id) then
    raise exception 'Selected leave type is not active or not applicable to you' using errcode = '23514';
  end if;

  -- Eligibility: gender restriction + employment-type / designation arrays.
  if v_type.gender_restriction is not null
     and lower(coalesce(nullif(btrim(v_fp.gender), ''), '')) <> lower(v_type.gender_restriction) then
    raise exception 'This leave type is restricted by gender per institutional rules' using errcode = '42501';
  end if;
  if v_type.applicable_employment_types is not null
     and jsonb_typeof(v_type.applicable_employment_types) = 'array'
     and jsonb_array_length(v_type.applicable_employment_types) > 0 then
    select et.employment_type_code into v_emp_code
    from public.employment_types et where et.id = v_fp.employment_type_id;
    if not (v_type.applicable_employment_types @> jsonb_build_array(coalesce(v_fp.employment_type_id::text, ''))
            or v_type.applicable_employment_types @> jsonb_build_array(coalesce(v_emp_code, ''))) then
      raise exception 'This leave type is not applicable to your employment type' using errcode = '42501';
    end if;
  end if;
  if v_type.applicable_designations is not null
     and jsonb_typeof(v_type.applicable_designations) = 'array'
     and jsonb_array_length(v_type.applicable_designations) > 0 then
    select d.designation_code into v_des_code
    from public.faculty_designations d where d.id = v_fp.designation_id;
    if not (v_type.applicable_designations @> jsonb_build_array(coalesce(v_fp.designation_id::text, ''))
            or v_type.applicable_designations @> jsonb_build_array(coalesce(v_des_code, ''))) then
      raise exception 'This leave type is not applicable to your designation' using errcode = '42501';
    end if;
  end if;

  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'From date and To date must be valid (To date on/after From date)' using errcode = '23514';
  end if;
  if p_from = p_to and p_start_session <> p_end_session then
    raise exception 'For a single day, start session and end session must be the same' using errcode = '23514';
  end if;
  if p_start_session not in ('full_day', 'first_half', 'second_half')
     or p_end_session not in ('full_day', 'first_half', 'second_half') then
    raise exception 'Unknown leave session' using errcode = '23514';
  end if;

  select * into v_settings from public.effective_leave_settings(v_fp.university_id, v_fp.college_id);

  if (p_start_session <> 'full_day' or p_end_session <> 'full_day')
     and not (v_type.allow_half_day and v_settings.allow_half_day) then
    raise exception 'Half-day leave is not enabled for this leave type / institution settings' using errcode = '23514';
  end if;

  select
    coalesce(sum(c.leave_units), 0),
    count(*) filter (where c.is_holiday),
    count(*) filter (where c.is_weekly_off),
    count(*) filter (where c.is_counted_as_leave)
  into v_units, v_holiday_days, v_weekly_days, v_counted_days
  from public.calculate_leave_days(
    v_fp.university_id, v_fp.college_id, v_fp.primary_department_id,
    v_fp.employment_type_id, p_from, p_to, p_start_session, p_end_session,
    v_settings.count_holidays_as_leave, v_settings.count_weekly_off_as_leave
  ) c;

  select coalesce(jsonb_agg(row_to_json(c.*)::jsonb order by c.leave_date), '[]'::jsonb)
  into v_days
  from public.calculate_leave_days(
    v_fp.university_id, v_fp.college_id, v_fp.primary_department_id,
    v_fp.employment_type_id, p_from, p_to, p_start_session, p_end_session,
    v_settings.count_holidays_as_leave, v_settings.count_weekly_off_as_leave
  ) c;

  v_calendar_days := (p_to - p_from + 1)::numeric;

  if v_units <= 0 then
    raise exception 'These dates fall entirely on holidays/weekly offs and count as 0 leave days. Adjust the dates.' using errcode = '23514';
  end if;

  -- Notice / past-date rules.
  if p_from < current_date and not v_type.allow_past_date_application and not p_emergency then
    raise exception 'Past-date applications are not allowed for this leave type (mark Emergency only for genuine emergencies)' using errcode = '23514';
  end if;
  if not p_emergency and v_type.minimum_notice_days > 0
     and p_from < current_date + v_type.minimum_notice_days then
    raise exception '%', format('Minimum notice is %s day(s) for this leave type. Earliest start date: %s (tick Emergency only for genuine emergencies)', v_type.minimum_notice_days, current_date + v_type.minimum_notice_days)
      using errcode = '23514';
  end if;
  if v_type.maximum_consecutive_days > 0 and v_calendar_days > v_type.maximum_consecutive_days then
    raise exception '%', format('This leave type allows at most %s consecutive calendar day(s) per application', v_type.maximum_consecutive_days)
      using errcode = '23514';
  end if;
  if v_type.maximum_days_per_application > 0 and v_units > v_type.maximum_days_per_application then
    raise exception '%', format('This leave type allows at most %s leave day(s) per application; this request counts %s', v_type.maximum_days_per_application, v_units)
      using errcode = '23514';
  end if;

  -- Overlap (session-aware): approved always blocks; pending blocks unless
  -- settings explicitly allow overlapping pending applications.
  select exists (
    select 1
    from public.calculate_leave_days(
      v_fp.university_id, v_fp.college_id, v_fp.primary_department_id,
      v_fp.employment_type_id, p_from, p_to, p_start_session, p_end_session,
      v_settings.count_holidays_as_leave, v_settings.count_weekly_off_as_leave
    ) c
    join public.leave_application_days d
      on d.leave_date = c.leave_date and d.is_counted_as_leave
    join public.leave_applications a on a.id = d.leave_application_id
    where a.faculty_id = v_fp.id
      and a.id is distinct from p_exclude_application_id
      and (
        a.status in ('approved', 'cancellation_requested')
        or (a.status in ('pending', 'clarification_requested')
            and not v_settings.allow_overlap_pending)
      )
      and c.is_counted_as_leave
      and (c.session_type = 'full_day' or d.session_type = 'full_day'
           or c.session_type = d.session_type)
  ) into v_overlap;
  if v_overlap then
    raise exception 'These dates overlap an existing leave application (approved, or pending where overlapping pending applications are not allowed)' using errcode = '23514';
  end if;

  -- Policy + balance (missing policy => warning, no assumed entitlement).
  v_policy := public.resolve_leave_policy(v_fp.id, v_type.id, p_from);
  select * into v_period from public.leave_period_for_date(
    v_settings.leave_year_type, v_settings.leave_year_start_month, p_from);

  if v_policy.id is null then
    v_warnings := array_append(v_warnings,
      'No leave policy is configured for you for this leave type (see your administrator). No balance will be reserved or debited for this application.');
  end if;

  select * into v_acc
  from public.leave_balance_accounts a
  where a.faculty_id = v_fp.id
    and a.leave_type_id = v_type.id
    and a.period_start <= p_from and a.period_end >= p_from
  order by a.period_start desc
  limit 1;

  if found then
    v_closing := v_acc.closing_balance;
    v_pending := v_acc.pending;
  else
    v_closing := public.leave_policy_credit(v_policy, v_period.period_start, v_period.period_end, p_from);
    select coalesce(sum(d.leave_units), 0) into v_pending
    from public.leave_application_days d
    join public.leave_applications a on a.id = d.leave_application_id
    where a.faculty_id = v_fp.id
      and a.leave_type_id = v_type.id
      and a.status in ('pending', 'clarification_requested')
      and d.is_counted_as_leave
      and d.leave_date between v_period.period_start and v_period.period_end;
  end if;
  if not v_settings.pending_reservation_enabled then
    v_pending := 0;
  end if;

  v_available := v_closing - v_pending;
  v_projected := v_available - v_units;
  v_negative_allowed := v_type.allow_negative_balance or coalesce(v_policy.allow_negative_balance, false);

  if v_policy.id is not null and v_projected < 0 and not v_negative_allowed then
    raise exception '%', format('Insufficient leave balance for %s: projected balance would be %s (available %s, this request %s)', v_type.leave_name, v_projected, v_available, v_units)
      using errcode = '23514';
  end if;
  if v_policy.id is not null and v_negative_allowed
     and v_policy.maximum_negative_balance > 0
     and v_projected < -v_policy.maximum_negative_balance then
    raise exception '%', format('Projected negative balance %s exceeds the permitted negative limit of -%s', v_projected, v_policy.maximum_negative_balance)
      using errcode = '23514';
  end if;
  if v_projected < 0 and v_negative_allowed then
    v_warnings := array_append(v_warnings,
      'This application will take your projected balance negative; negative balance is permitted for this leave type/policy.');
  end if;

  -- Supporting document requirement (soft at submit: application records
  -- the requirement; approvers see it and documents can be uploaded next).
  v_requires_document := v_type.requires_document
    and v_units > v_type.document_required_after_days;
  if v_requires_document then
    v_warnings := array_append(v_warnings,
      'Supporting document is required for this leave after ' || v_type.document_required_after_days || ' day(s). Please upload it from the application page after submitting.');
  end if;

  -- Approval workflow preview.
  v_wf := public.resolve_leave_workflow(v_fp.id, v_type.id, p_from, v_units);
  if v_wf.id is not null then
    v_workflow_id := v_wf.id;
    v_workflow_name := v_wf.workflow_name;
    select coalesce(jsonb_agg(s.approver_role order by s.step_order), '[]'::jsonb)
    into v_steps
    from public.leave_approval_workflow_steps s
    where s.workflow_id = v_wf.id;
    if jsonb_array_length(v_steps) = 0 then
      v_warnings := array_append(v_warnings,
        'Configured workflow "' || v_wf.workflow_name || '" has no steps; fallback HOD then Principal approval will be used.');
      v_steps := '["hod","principal"]'::jsonb;
    end if;
  elsif v_type.requires_approval then
    v_steps := '["hod","principal"]'::jsonb;
    v_warnings := array_append(v_warnings,
      'No approval workflow is configured for this leave; fallback HOD then Principal approval will be used.');
  end if;

  return jsonb_build_object(
    'faculty_id', v_fp.id,
    'college_id', v_fp.college_id,
    'department_id', v_fp.primary_department_id,
    'leave_type_id', v_type.id,
    'leave_code', v_type.leave_code,
    'leave_name', v_type.leave_name,
    'is_paid', v_type.is_paid,
    'requires_approval', v_type.requires_approval,
    'requires_document', v_requires_document,
    'is_emergency', coalesce(p_emergency, false),
    'from_date', p_from,
    'to_date', p_to,
    'start_session', p_start_session,
    'end_session', p_end_session,
    'total_calendar_days', v_calendar_days,
    'holiday_days', v_holiday_days,
    'weekly_off_days', v_weekly_days,
    'counted_days', v_counted_days,
    'total_leave_units', v_units,
    'policy_id', v_policy.id,
    'policy_name', v_policy.policy_name,
    'has_policy', v_policy.id is not null,
    'workflow_id', v_workflow_id,
    'workflow_name', v_workflow_name,
    'workflow_steps', v_steps,
    'warnings', to_jsonb(v_warnings),
    'balance', jsonb_build_object(
      'closing_balance', v_closing,
      'pending_reserved', v_pending,
      'available_balance', v_available,
      'projected_after', v_projected,
      'negative_allowed', v_negative_allowed
    ),
    'period', jsonb_build_object('period_start', v_period.period_start, 'period_end', v_period.period_end),
    'settings', jsonb_build_object(
      'first_half_name', v_settings.first_half_name,
      'second_half_name', v_settings.second_half_name,
      'count_holidays_as_leave', v_settings.count_holidays_as_leave,
      'count_weekly_off_as_leave', v_settings.count_weekly_off_as_leave
    ),
    'days', v_days
  );
end
$$;

create or replace function public.preview_leave(p_payload jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_fp public.faculty_profiles%rowtype;
begin
  v_fp := public.leave_actor_faculty();
  if v_fp.id is null then
    raise exception 'No faculty profile is linked to your account. Ask an administrator to complete your faculty profile.' using errcode = 'P0002';
  end if;
  return public.leave_request_preview(
    v_fp.id,
    nullif(p_payload ->> 'leave_type_id', '')::uuid,
    nullif(p_payload ->> 'from_date', '')::date,
    nullif(p_payload ->> 'to_date', '')::date,
    coalesce(nullif(p_payload ->> 'start_session', ''), 'full_day'),
    coalesce(nullif(p_payload ->> 'end_session', ''), 'full_day'),
    coalesce((p_payload ->> 'is_emergency')::boolean, false),
    null
  );
end
$$;

-- ---------------------------------------------------------------------------
-- 10. Submit application (atomic: application + days + steps + reservation)
-- ---------------------------------------------------------------------------

create or replace function public.submit_leave_application(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_fp public.faculty_profiles%rowtype;
  v_preview jsonb;
  v_settings record;
  v_app_id uuid;
  v_number text;
  v_department uuid;
  v_requires_approval boolean;
  v_first_role text;
  v_account uuid;
  v_debited boolean := false;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  v_fp := public.leave_actor_faculty();
  if v_fp.id is null then
    raise exception 'No faculty profile is linked to your account. Ask an administrator to complete your faculty profile.' using errcode = 'P0002';
  end if;

  if length(btrim(coalesce(p_payload ->> 'reason', ''))) < 5 then
    raise exception 'Leave reason is required (at least 5 characters)' using errcode = '23514';
  end if;

  v_preview := public.leave_request_preview(
    v_fp.id,
    nullif(p_payload ->> 'leave_type_id', '')::uuid,
    nullif(p_payload ->> 'from_date', '')::date,
    nullif(p_payload ->> 'to_date', '')::date,
    coalesce(nullif(p_payload ->> 'start_session', ''), 'full_day'),
    coalesce(nullif(p_payload ->> 'end_session', ''), 'full_day'),
    coalesce((p_payload ->> 'is_emergency')::boolean, false),
    null
  );

  select * into v_settings from public.effective_leave_settings(v_fp.university_id, v_fp.college_id);
  v_number := public.next_leave_number(v_fp.university_id, v_fp.college_id, v_settings.numbering_format);
  v_requires_approval := coalesce((v_preview ->> 'requires_approval')::boolean, true);

  v_department := (v_preview ->> 'department_id')::uuid;
  if v_department is null then
    select ur.department_id into v_department
    from public.user_roles ur
    where ur.user_id = v_uid and ur.is_active and ur.department_id is not null
    order by ur.created_at limit 1;
  end if;

  insert into public.leave_applications (
    university_id, college_id, department_id, faculty_id, applicant_user_id,
    leave_application_number, leave_type_id, from_date, to_date,
    start_session, end_session, total_calendar_days, total_leave_days,
    reason, contact_during_leave, emergency_contact, address_during_leave,
    is_emergency, requires_document, status, current_step_order,
    policy_id, workflow_id, submitted_at
  ) values (
    v_fp.university_id, v_fp.college_id, v_department, v_fp.id, v_uid,
    v_number, (v_preview ->> 'leave_type_id')::uuid,
    (v_preview ->> 'from_date')::date, (v_preview ->> 'to_date')::date,
    v_preview ->> 'start_session', v_preview ->> 'end_session',
    (v_preview ->> 'total_calendar_days')::numeric, (v_preview ->> 'total_leave_units')::numeric,
    btrim(p_payload ->> 'reason'),
    left(coalesce(p_payload ->> 'contact_during_leave', ''), 300),
    left(coalesce(p_payload ->> 'emergency_contact', ''), 300),
    left(coalesce(p_payload ->> 'address_during_leave', ''), 1000),
    coalesce((v_preview ->> 'is_emergency')::boolean, false),
    coalesce((v_preview ->> 'requires_document')::boolean, false),
    case when v_requires_approval then 'pending' else 'approved' end,
    case when v_requires_approval then 1 else null end,
    (v_preview ->> 'policy_id')::uuid, (v_preview ->> 'workflow_id')::uuid,
    now()
  )
  returning id into v_app_id;

  insert into public.leave_application_days (
    leave_application_id, leave_date, session_type, is_holiday, is_weekly_off,
    is_counted_as_leave, leave_units, calculation_reason
  )
  select
    v_app_id,
    (d ->> 'leave_date')::date,
    d ->> 'session_type',
    coalesce((d ->> 'is_holiday')::boolean, false),
    coalesce((d ->> 'is_weekly_off')::boolean, false),
    coalesce((d ->> 'is_counted_as_leave')::boolean, false),
    coalesce((d ->> 'leave_units')::numeric, 0),
    coalesce(d ->> 'calculation_reason', '')
  from jsonb_array_elements(coalesce(v_preview -> 'days', '[]'::jsonb)) d;

  if v_requires_approval then
    insert into public.leave_approval_steps (leave_application_id, step_order, approver_role)
    select v_app_id, e.idx::integer, e.role
    from jsonb_array_elements_text(coalesce(v_preview -> 'workflow_steps', '[]'::jsonb))
      with ordinality as e(role, idx);
  end if;

  perform public.log_leave_event(v_fp.university_id, v_app_id, 'Application Created',
    null, case when v_requires_approval then 'pending' else 'approved' end,
    null, jsonb_build_object('leave_application_number', v_number, 'warnings', v_preview -> 'warnings'));
  if v_requires_approval then
    perform public.log_leave_event(v_fp.university_id, v_app_id, 'Application Submitted',
      null, 'pending', null, jsonb_build_object('leave_application_number', v_number));
  end if;
  if not coalesce((v_preview ->> 'has_policy')::boolean, false) then
    perform public.log_leave_event(v_fp.university_id, v_app_id, 'Configuration Warning',
      null, null, 'No leave policy configured for this faculty/leave type; no balance reservation or debit applies.',
      jsonb_build_object('leave_type_id', v_preview ->> 'leave_type_id'));
  end if;

  -- Balance account (creates + initial credit when a policy applies).
  v_account := public.ensure_leave_balance_account(
    v_fp.id, (v_preview ->> 'leave_type_id')::uuid, (v_preview ->> 'from_date')::date);

  if not v_requires_approval then
    -- Auto-approved type: debit exactly once now.
    if v_account is not null then
      v_debited := public.add_leave_balance_transaction(
        v_account, 'Leave Approved', (v_preview ->> 'total_leave_units')::numeric,
        'leave_application', v_app_id, 'Auto-approved leave ' || v_number);
      if v_debited then
        perform public.log_leave_event(v_fp.university_id, v_app_id, 'Leave Balance Debited',
          null, 'approved', 'Leave debited on auto-approval', jsonb_build_object('units', v_preview ->> 'total_leave_units'));
      end if;
    end if;
    perform public.log_leave_event(v_fp.university_id, v_app_id, 'Approved',
      null, 'approved', 'Leave type does not require approval; auto-approved', '{}'::jsonb);
  else
    select s.approver_role into v_first_role
    from public.leave_approval_steps s
    where s.leave_application_id = v_app_id and s.step_order = 1;
    perform public.notify_leave_users(
      public.leave_step_approver_ids(v_app_id, v_first_role),
      case when coalesce((v_preview ->> 'is_emergency')::boolean, false)
           then 'Emergency leave application pending approval'
           else 'Leave application pending approval' end,
      'Leave application ' || v_number || ' (' || (v_preview ->> 'total_leave_units') || ' day(s), ' || (v_preview ->> 'from_date') || ' to ' || (v_preview ->> 'to_date') || ') awaits your approval.',
      v_department
    );
  end if;

  perform public.refresh_leave_pending(v_fp.id, (v_preview ->> 'leave_type_id')::uuid);
  return v_app_id;
end
$$;

-- ---------------------------------------------------------------------------
-- 11. Approval actions: approve / reject / return-for-clarification
-- ---------------------------------------------------------------------------

create or replace function public.act_leave_approval(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_app public.leave_applications%rowtype;
  v_step public.leave_approval_steps%rowtype;
  v_next public.leave_approval_steps%rowtype;
  v_decision text := lower(coalesce(nullif(p_payload ->> 'decision', ''), ''));
  v_remarks text := nullif(btrim(coalesce(p_payload ->> 'remarks', '')), '');
  v_approvers uuid[];
  v_delegated_from uuid;
  v_account uuid;
  v_debited boolean;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if v_decision not in ('approved', 'rejected', 'clarification') then
    raise exception 'Unknown approval decision' using errcode = '23514';
  end if;
  if v_decision <> 'approved' and v_remarks is null then
    raise exception 'Remarks are mandatory when rejecting or returning leave for clarification' using errcode = '23514';
  end if;

  select * into v_app
  from public.leave_applications a
  where a.id = nullif(p_payload ->> 'application_id', '')::uuid
  for update;
  if not found then
    raise exception 'Leave application not found' using errcode = 'P0002';
  end if;
  if v_app.applicant_user_id = v_uid then
    raise exception 'You cannot approve your own leave application' using errcode = '42501';
  end if;
  if v_app.status <> 'pending' then
    raise exception 'This application is not pending approval (status: %s). A duplicate or out-of-order action was blocked.', v_app.status using errcode = '23514';
  end if;

  select * into v_step
  from public.leave_approval_steps s
  where s.leave_application_id = v_app.id and s.approval_status = 'Pending'
  order by s.step_order
  limit 1
  for update;
  if not found then
    raise exception 'No pending approval step exists for this application' using errcode = '23514';
  end if;

  v_approvers := public.leave_step_approver_ids(v_app.id, v_step.approver_role);
  select d.original_approver_id into v_delegated_from
  from public.leave_delegations d
  where d.is_active
    and d.delegated_approver_id = v_uid
    and d.university_id = v_app.university_id
    and current_date between d.valid_from and d.valid_to
    and d.original_approver_id = any (v_approvers)
  limit 1;

  if coalesce(v_step.approver_user_id, '00000000-0000-0000-0000-000000000000'::uuid) <> v_uid
     and not (v_uid = any (v_approvers)) then
    raise exception 'You are not the authorized approver for the current step (%s) in this scope', v_step.approver_role using errcode = '42501';
  end if;

  update public.leave_approval_steps s
  set approval_status = case v_decision
        when 'approved' then 'Approved'
        when 'rejected' then 'Rejected'
        else 'Returned for Clarification' end,
      remarks = v_remarks,
      acted_by = v_uid,
      action_at = now(),
      delegated_from_user_id = v_delegated_from
  where s.id = v_step.id;

  if v_decision = 'approved' then
    select * into v_next
    from public.leave_approval_steps s
    where s.leave_application_id = v_app.id
      and s.approval_status = 'Pending' and s.step_order > v_step.step_order
    order by s.step_order
    limit 1;

    if found then
      update public.leave_applications a
      set current_step_order = v_next.step_order
      where a.id = v_app.id;
      perform public.log_leave_event(v_app.university_id, v_app.id, 'Approval Completed',
        'pending', 'pending', v_remarks,
        jsonb_build_object('step_order', v_step.step_order, 'approver_role', v_step.approver_role, 'next_step_order', v_next.step_order));
      perform public.notify_leave_users(
        public.leave_step_approver_ids(v_app.id, v_next.approver_role),
        'Leave application pending your approval',
        'Leave application ' || v_app.leave_application_number || ' was approved at step ' || v_step.step_order || ' and now awaits your approval.',
        v_app.department_id
      );
    else
      update public.leave_applications a
      set status = 'approved', current_step_order = null
      where a.id = v_app.id;
      perform public.log_leave_event(v_app.university_id, v_app.id, 'Approval Completed',
        'pending', 'approved', v_remarks,
        jsonb_build_object('step_order', v_step.step_order, 'approver_role', v_step.approver_role, 'final', true));
      v_account := public.ensure_leave_balance_account(v_app.faculty_id, v_app.leave_type_id, v_app.from_date);
      if v_account is not null then
        v_debited := public.add_leave_balance_transaction(
          v_account, 'Leave Approved', v_app.total_leave_days,
          'leave_application', v_app.id, 'Approved leave ' || v_app.leave_application_number);
        if v_debited then
          perform public.log_leave_event(v_app.university_id, v_app.id, 'Leave Balance Debited',
            'pending', 'approved', 'Leave debited once on final approval',
            jsonb_build_object('units', v_app.total_leave_days));
        end if;
      else
        perform public.log_leave_event(v_app.university_id, v_app.id, 'Configuration Warning',
          'pending', 'approved', 'Leave approved without a configured policy; no balance debit was posted.',
          jsonb_build_object('leave_type_id', v_app.leave_type_id));
      end if;
      perform public.log_leave_event(v_app.university_id, v_app.id, 'Approved',
        'pending', 'approved', v_remarks, '{}'::jsonb);
      perform public.refresh_leave_pending(v_app.faculty_id, v_app.leave_type_id);
      perform public.notify_leave_users(
        array[v_app.applicant_user_id],
        'Leave application approved',
        'Your leave application ' || v_app.leave_application_number || ' has been approved.',
        v_app.department_id
      );
    end if;

  elsif v_decision = 'rejected' then
    update public.leave_approval_steps s
    set approval_status = 'Skipped'
    where s.leave_application_id = v_app.id
      and s.approval_status = 'Pending' and s.step_order > v_step.step_order;
    update public.leave_applications a
    set status = 'rejected', current_step_order = null
    where a.id = v_app.id;
    perform public.log_leave_event(v_app.university_id, v_app.id, 'Rejected',
      'pending', 'rejected', v_remarks,
      jsonb_build_object('step_order', v_step.step_order, 'approver_role', v_step.approver_role));
    perform public.refresh_leave_pending(v_app.faculty_id, v_app.leave_type_id);
    perform public.notify_leave_users(
      array[v_app.applicant_user_id],
      'Leave application rejected',
      'Your leave application ' || v_app.leave_application_number || ' was rejected. Remarks: ' || coalesce(v_remarks, ''),
      v_app.department_id
    );

  else -- clarification
    update public.leave_applications a
    set status = 'clarification_requested'
    where a.id = v_app.id;
    perform public.log_leave_event(v_app.university_id, v_app.id, 'Returned for Clarification',
      'pending', 'clarification_requested', v_remarks,
      jsonb_build_object('step_order', v_step.step_order, 'approver_role', v_step.approver_role));
    perform public.notify_leave_users(
      array[v_app.applicant_user_id],
      'Leave clarification requested',
      'Clarification was requested on leave application ' || v_app.leave_application_number || ': ' || coalesce(v_remarks, ''),
      v_app.department_id
    );
  end if;

  return v_app.id;
end
$$;

create or replace function public.resubmit_leave_clarification(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_app public.leave_applications%rowtype;
  v_step public.leave_approval_steps%rowtype;
  v_text text := nullif(btrim(coalesce(p_payload ->> 'clarification_text', '')), '');
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if v_text is null or length(v_text) < 5 then
    raise exception 'Clarification response is required (at least 5 characters)' using errcode = '23514';
  end if;

  select * into v_app
  from public.leave_applications a
  where a.id = nullif(p_payload ->> 'application_id', '')::uuid
  for update;
  if not found then
    raise exception 'Leave application not found' using errcode = 'P0002';
  end if;
  if v_app.applicant_user_id <> v_uid then
    raise exception 'Only the applicant can respond to a clarification request' using errcode = '42501';
  end if;
  if v_app.status <> 'clarification_requested' then
    raise exception 'This application is not awaiting clarification (status: %s)', v_app.status using errcode = '23514';
  end if;

  select * into v_step
  from public.leave_approval_steps s
  where s.leave_application_id = v_app.id and s.step_order = v_app.current_step_order
  for update;
  if not found then
    raise exception 'Clarification step not found' using errcode = 'P0002';
  end if;

  perform public.log_leave_event(v_app.university_id, v_app.id, 'Clarification Submitted',
    'clarification_requested', 'pending', v_text,
    jsonb_build_object('prior_step_remarks', v_step.remarks, 'step_order', v_step.step_order));

  update public.leave_approval_steps s
  set approval_status = 'Pending', acted_by = null, action_at = null, delegated_from_user_id = null
  where s.id = v_step.id;
  update public.leave_applications a
  set status = 'pending'
  where a.id = v_app.id;

  perform public.refresh_leave_pending(v_app.faculty_id, v_app.leave_type_id);
  perform public.notify_leave_users(
    public.leave_step_approver_ids(v_app.id, v_step.approver_role),
    'Leave clarification submitted',
    'Clarification was submitted for leave application ' || v_app.leave_application_number || ' and awaits your decision.',
    v_app.department_id
  );
  return v_app.id;
end
$$;

-- ---------------------------------------------------------------------------
-- 12. Cancellation flows + pending-date amendment
-- ---------------------------------------------------------------------------

-- Finalizes an approved-leave cancellation: status + balance reversal
-- ledger entry (original debit is preserved). Caller must have validated
-- authorization; the application row lock is taken here.
create or replace function public.finalize_leave_cancellation(
  p_application_id uuid, p_reason text, p_event_type text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app public.leave_applications%rowtype;
  v_account uuid;
  v_reversed boolean := false;
begin
  select * into v_app
  from public.leave_applications a
  where a.id = p_application_id
  for update;
  if not found then
    raise exception 'Leave application not found' using errcode = 'P0002';
  end if;

  update public.leave_applications a
  set status = 'cancelled',
      current_step_order = null,
      cancelled_at = now(),
      cancelled_by = (select auth.uid()),
      cancellation_reason = coalesce(nullif(btrim(coalesce(p_reason, '')), ''), a.cancellation_reason)
  where a.id = v_app.id;

  v_account := public.ensure_leave_balance_account(v_app.faculty_id, v_app.leave_type_id, v_app.from_date);
  if v_account is not null and v_app.total_leave_days > 0 then
    v_reversed := public.add_leave_balance_transaction(
      v_account, 'Leave Cancelled', v_app.total_leave_days,
      'leave_application', v_app.id,
      'Reversal of approved leave ' || v_app.leave_application_number);
  end if;

  perform public.log_leave_event(v_app.university_id, v_app.id, p_event_type,
    v_app.status, 'cancelled', p_reason,
    jsonb_build_object('leave_application_number', v_app.leave_application_number));
  if v_reversed then
    perform public.log_leave_event(v_app.university_id, v_app.id, 'Leave Balance Credited',
      v_app.status, 'cancelled', 'Leave balance reversed through a new ledger entry; original debit preserved.',
      jsonb_build_object('units', v_app.total_leave_days));
  end if;
  perform public.refresh_leave_pending(v_app.faculty_id, v_app.leave_type_id);
end
$$;

create or replace function public.cancel_leave_application(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role text := public.current_user_role()::text;
  v_app public.leave_applications%rowtype;
  v_reason text := nullif(btrim(coalesce(p_payload ->> 'reason', '')), '');
  v_settings record;
  v_roles text[];
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_app
  from public.leave_applications a
  where a.id = nullif(p_payload ->> 'application_id', '')::uuid
  for update;
  if not found then
    raise exception 'Leave application not found' using errcode = 'P0002';
  end if;

  if v_app.applicant_user_id = v_uid then
    -- Applicant: pending can be cancelled directly; approved needs the
    -- authorization workflow (request_cancellation) unless settings waive it.
    if v_app.status in ('pending', 'clarification_requested') then
      null; -- handled below
    elsif v_app.status = 'approved' then
      select * into v_settings from public.effective_leave_settings(v_app.university_id, v_app.college_id);
      if v_settings.cancellation_requires_approval then
        raise exception 'Approved leave cancellation requires approver authorization. Use "Request cancellation" on the application page.' using errcode = '42501';
      end if;
    else
      raise exception 'This application (status: %) can no longer be cancelled', v_app.status using errcode = '23514';
    end if;
  elsif v_role = 'university_admin' and v_app.university_id = public.current_university_id() then
    if v_app.status not in ('pending', 'clarification_requested', 'approved') then
      raise exception 'This application (status: %) can no longer be cancelled', v_app.status using errcode = '23514';
    end if;
  else
    raise exception 'Only the applicant or a University Admin can cancel this application directly' using errcode = '42501';
  end if;

  if v_app.status = 'approved' then
    perform public.finalize_leave_cancellation(
      v_app.id, coalesce(v_reason, 'Approved leave cancelled'), 'Cancelled');
  else
    update public.leave_approval_steps s
    set approval_status = 'Cancelled'
    where s.leave_application_id = v_app.id
      and s.approval_status in ('Pending', 'Returned for Clarification');
    update public.leave_applications a
    set status = 'cancelled', current_step_order = null,
        cancelled_at = now(), cancelled_by = v_uid,
        cancellation_reason = coalesce(v_reason, a.cancellation_reason)
    where a.id = v_app.id;
    perform public.log_leave_event(v_app.university_id, v_app.id, 'Cancelled',
      v_app.status, 'cancelled', v_reason,
      jsonb_build_object('leave_application_number', v_app.leave_application_number));
    perform public.refresh_leave_pending(v_app.faculty_id, v_app.leave_type_id);
  end if;

  if v_app.applicant_user_id <> v_uid then
    perform public.notify_leave_users(
      array[v_app.applicant_user_id], 'Leave application cancelled',
      'Leave application ' || v_app.leave_application_number || ' was cancelled by an administrator.',
      v_app.department_id);
  else
    select array_agg(distinct s.approver_role) into v_roles
    from public.leave_approval_steps s
    where s.leave_application_id = v_app.id;
    if v_roles is not null then
      foreach v_role in array v_roles loop
        perform public.notify_leave_users(
          public.leave_step_approver_ids(v_app.id, v_role),
          'Leave application cancelled',
          'Leave application ' || v_app.leave_application_number || ' was cancelled by the applicant.',
          v_app.department_id);
      end loop;
    end if;
  end if;

  return v_app.id;
end
$$;

create or replace function public.request_leave_cancellation(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_app public.leave_applications%rowtype;
  v_reason text := nullif(btrim(coalesce(p_payload ->> 'reason', '')), '');
  v_roles text[];
  v_role text;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception 'A cancellation reason is required' using errcode = '23514';
  end if;

  select * into v_app
  from public.leave_applications a
  where a.id = nullif(p_payload ->> 'application_id', '')::uuid
  for update;
  if not found then
    raise exception 'Leave application not found' using errcode = 'P0002';
  end if;
  if v_app.applicant_user_id <> v_uid then
    raise exception 'Only the applicant can request cancellation of their leave' using errcode = '42501';
  end if;
  if v_app.status <> 'approved' then
    raise exception 'Only approved leave needs a cancellation request (current status: %s). Pending applications can be cancelled directly.', v_app.status using errcode = '23514';
  end if;

  update public.leave_applications a
  set status = 'cancellation_requested',
      cancellation_reason = v_reason,
      cancellation_requested_at = now(),
      cancellation_requested_by = v_uid
  where a.id = v_app.id;

  perform public.log_leave_event(v_app.university_id, v_app.id, 'Cancellation Requested',
    'approved', 'cancellation_requested', v_reason, '{}'::jsonb);

  select array_agg(distinct s.approver_role) into v_roles
  from public.leave_approval_steps s
  where s.leave_application_id = v_app.id;
  if v_roles is not null then
    foreach v_role in array v_roles loop
      perform public.notify_leave_users(
        public.leave_step_approver_ids(v_app.id, v_role),
        'Leave cancellation requested',
        'Cancellation was requested for approved leave ' || v_app.leave_application_number || '. Reason: ' || v_reason,
        v_app.department_id);
    end loop;
  end if;

  return v_app.id;
end
$$;

create or replace function public.decide_leave_cancellation(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role text := public.current_user_role()::text;
  v_app public.leave_applications%rowtype;
  v_decision text := lower(coalesce(nullif(p_payload ->> 'decision', ''), ''));
  v_remarks text := nullif(btrim(coalesce(p_payload ->> 'remarks', '')), '');
  v_in_scope boolean := false;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if v_decision not in ('approve', 'reject') then
    raise exception 'Unknown cancellation decision' using errcode = '23514';
  end if;
  if v_decision = 'reject' and v_remarks is null then
    raise exception 'Remarks are mandatory when rejecting a cancellation request' using errcode = '23514';
  end if;

  select * into v_app
  from public.leave_applications a
  where a.id = nullif(p_payload ->> 'application_id', '')::uuid
  for update;
  if not found then
    raise exception 'Leave application not found' using errcode = 'P0002';
  end if;
  if v_app.applicant_user_id = v_uid then
    raise exception 'You cannot decide cancellation of your own leave' using errcode = '42501';
  end if;
  if v_app.status <> 'cancellation_requested' then
    raise exception 'No cancellation request is awaiting a decision (status: %s)', v_app.status using errcode = '23514';
  end if;

  v_in_scope := case v_role
    when 'university_admin' then v_app.university_id = public.current_university_id()
    when 'principal' then v_app.university_id = public.current_university_id()
      and v_app.college_id = public.current_college_id()
    when 'hod' then v_app.university_id = public.current_university_id()
      and v_app.department_id is not null
      and v_app.department_id = public.current_department_id()
    else false end;
  if not v_in_scope then
    raise exception 'You do not hold an approver role in this application''s scope' using errcode = '42501';
  end if;

  if v_decision = 'approve' then
    perform public.finalize_leave_cancellation(
      v_app.id, coalesce(v_remarks, v_app.cancellation_reason), 'Cancellation Approved');
    perform public.notify_leave_users(
      array[v_app.applicant_user_id], 'Leave cancellation approved',
      'Cancellation of approved leave ' || v_app.leave_application_number || ' was approved. Balance has been credited back.',
      v_app.department_id);
  else
    update public.leave_applications a
    set status = 'approved'
    where a.id = v_app.id;
    perform public.log_leave_event(v_app.university_id, v_app.id, 'Cancellation Rejected',
      'cancellation_requested', 'approved', v_remarks, '{}'::jsonb);
    perform public.notify_leave_users(
      array[v_app.applicant_user_id], 'Leave cancellation rejected',
      'Cancellation of leave ' || v_app.leave_application_number || ' was rejected. Remarks: ' || coalesce(v_remarks, ''),
      v_app.department_id);
  end if;

  return v_app.id;
end
$$;

-- Amend dates/sessions of a still-pending application (no step approved yet).
-- Approved leave is never overwritten: cancel + reapply instead.
create or replace function public.amend_pending_leave(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_app public.leave_applications%rowtype;
  v_preview jsonb;
  v_from date := nullif(p_payload ->> 'from_date', '')::date;
  v_to date := nullif(p_payload ->> 'to_date', '')::date;
  v_start text := coalesce(nullif(p_payload ->> 'start_session', ''), '');
  v_end text := coalesce(nullif(p_payload ->> 'end_session', ''), '');
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_app
  from public.leave_applications a
  where a.id = nullif(p_payload ->> 'application_id', '')::uuid
  for update;
  if not found then
    raise exception 'Leave application not found' using errcode = 'P0002';
  end if;
  if v_app.applicant_user_id <> v_uid then
    raise exception 'Only the applicant can modify this application' using errcode = '42501';
  end if;
  if v_app.status <> 'pending' then
    raise exception 'Only pending applications can be modified directly (status: %s). Approved leave changes go through authorized cancellation and reapplication.', v_app.status using errcode = '23514';
  end if;
  if exists (
    select 1 from public.leave_approval_steps s
    where s.leave_application_id = v_app.id and s.approval_status = 'Approved'
  ) then
    raise exception 'This application already has an approved step and cannot be modified directly' using errcode = '42501';
  end if;

  v_preview := public.leave_request_preview(
    v_app.faculty_id, v_app.leave_type_id,
    coalesce(v_from, v_app.from_date), coalesce(v_to, v_app.to_date),
    case when v_start = '' then v_app.start_session else v_start end,
    case when v_end = '' then v_app.end_session else v_end end,
    v_app.is_emergency, v_app.id
  );

  update public.leave_applications a
  set from_date = (v_preview ->> 'from_date')::date,
      to_date = (v_preview ->> 'to_date')::date,
      start_session = v_preview ->> 'start_session',
      end_session = v_preview ->> 'end_session',
      total_calendar_days = (v_preview ->> 'total_calendar_days')::numeric,
      total_leave_days = (v_preview ->> 'total_leave_units')::numeric,
      requires_document = coalesce((v_preview ->> 'requires_document')::boolean, false),
      policy_id = (v_preview ->> 'policy_id')::uuid,
      reason = coalesce(nullif(btrim(coalesce(p_payload ->> 'reason', '')), ''), a.reason)
  where a.id = v_app.id;

  delete from public.leave_application_days where leave_application_id = v_app.id;
  insert into public.leave_application_days (
    leave_application_id, leave_date, session_type, is_holiday, is_weekly_off,
    is_counted_as_leave, leave_units, calculation_reason
  )
  select
    v_app.id,
    (d ->> 'leave_date')::date, d ->> 'session_type',
    coalesce((d ->> 'is_holiday')::boolean, false),
    coalesce((d ->> 'is_weekly_off')::boolean, false),
    coalesce((d ->> 'is_counted_as_leave')::boolean, false),
    coalesce((d ->> 'leave_units')::numeric, 0),
    coalesce(d ->> 'calculation_reason', '')
  from jsonb_array_elements(coalesce(v_preview -> 'days', '[]'::jsonb)) d;

  perform public.log_leave_event(v_app.university_id, v_app.id, 'Date Modification Requested',
    'pending', 'pending',
    'Dates/sessions modified by applicant before any approval: ' || v_app.from_date || ' to ' || v_app.to_date,
    jsonb_build_object('warnings', v_preview -> 'warnings'));
  perform public.refresh_leave_pending(v_app.faculty_id, v_app.leave_type_id);
  return v_app.id;
end
$$;

-- ---------------------------------------------------------------------------
-- 13. Manual balance adjustments (request -> authorized decision -> ledger)
-- ---------------------------------------------------------------------------

create or replace function public.request_leave_adjustment(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role text := public.current_user_role()::text;
  v_fp public.faculty_profiles%rowtype;
  v_type public.leave_types%rowtype;
  v_units numeric := nullif(p_payload ->> 'units', '')::numeric;
  v_adj_type text := lower(coalesce(nullif(p_payload ->> 'adjustment_type', ''), ''));
  v_reason text := nullif(btrim(coalesce(p_payload ->> 'reason', '')), '');
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if v_role not in ('university_admin', 'principal') then
    raise exception 'Only University Admin or Principal can request a balance adjustment' using errcode = '42501';
  end if;
  if v_adj_type not in ('credit', 'debit', 'encashment') then
    raise exception 'Unknown adjustment type' using errcode = '23514';
  end if;
  if v_units is null or v_units <= 0 then
    raise exception 'Adjustment units must be greater than zero' using errcode = '23514';
  end if;
  if v_reason is null then
    raise exception 'A reason is required for a manual balance adjustment' using errcode = '23514';
  end if;

  select * into v_fp from public.faculty_profiles fp
  where fp.id = nullif(p_payload ->> 'faculty_id', '')::uuid;
  if not found then
    raise exception 'Faculty not found' using errcode = 'P0002';
  end if;
  if v_fp.university_id <> public.current_university_id()
     or (v_role = 'principal' and v_fp.college_id <> public.current_college_id()) then
    raise exception 'Faculty is outside your scope' using errcode = '42501';
  end if;

  select * into v_type from public.leave_types t
  where t.id = nullif(p_payload ->> 'leave_type_id', '')::uuid
    and t.university_id = v_fp.university_id and t.is_active;
  if not found then
    raise exception 'Active leave type not found in this university' using errcode = 'P0002';
  end if;
  if v_adj_type = 'encashment' and not v_type.encashment_allowed then
    raise exception 'Encashment is not enabled for this leave type' using errcode = '42501';
  end if;

  insert into public.leave_balance_adjustments (
    university_id, college_id, faculty_id, leave_type_id,
    adjustment_type, units, reason, requested_by, status
  ) values (
    v_fp.university_id, v_fp.college_id, v_fp.id, v_type.id,
    v_adj_type, v_units, v_reason, v_uid, 'pending'
  )
  returning id into v_id;

  perform public.log_leave_event(v_fp.university_id, null, 'Leave Adjusted',
    null, null, 'Adjustment requested (' || v_adj_type || ' ' || v_units || '): ' || v_reason,
    jsonb_build_object('adjustment_id', v_id, 'faculty_id', v_fp.id, 'leave_type_id', v_type.id));
  return v_id;
end
$$;

create or replace function public.decide_leave_adjustment(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role text := public.current_user_role()::text;
  v_adj public.leave_balance_adjustments%rowtype;
  v_decision text := lower(coalesce(nullif(p_payload ->> 'decision', ''), ''));
  v_remarks text := nullif(btrim(coalesce(p_payload ->> 'remarks', '')), '');
  v_account uuid;
  v_fp public.faculty_profiles%rowtype;
  v_settings record;
  v_period record;
  v_posted boolean := false;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if v_decision not in ('approve', 'reject') then
    raise exception 'Unknown adjustment decision' using errcode = '23514';
  end if;

  select * into v_adj
  from public.leave_balance_adjustments a
  where a.id = nullif(p_payload ->> 'adjustment_id', '')::uuid
  for update;
  if not found then
    raise exception 'Balance adjustment not found' using errcode = 'P0002';
  end if;
  if v_adj.status <> 'pending' then
    raise exception 'This adjustment was already decided (status: %s); duplicate decisions are blocked', v_adj.status using errcode = '23514';
  end if;
  if v_adj.requested_by = v_uid then
    raise exception 'The requester cannot approve their own balance adjustment; another authorized administrator must decide' using errcode = '42501';
  end if;
  if not ((v_role = 'university_admin' and v_adj.university_id = public.current_university_id())
          or (v_role = 'principal' and v_adj.university_id = public.current_university_id()
              and v_adj.college_id = public.current_college_id())) then
    raise exception 'You are not authorized to decide adjustments in this scope' using errcode = '42501';
  end if;

  if v_decision = 'reject' then
    update public.leave_balance_adjustments a
    set status = 'rejected', approved_by = v_uid, approved_at = now(), decision_remarks = v_remarks
    where a.id = v_adj.id;
    perform public.log_leave_event(v_adj.university_id, null, 'Leave Adjusted',
      'pending', 'rejected', coalesce(v_remarks, 'Adjustment rejected'),
      jsonb_build_object('adjustment_id', v_adj.id));
    return v_adj.id;
  end if;

  -- Approve: find/create account for the current period and post the ledger.
  v_account := public.ensure_leave_balance_account(v_adj.faculty_id, v_adj.leave_type_id, current_date);
  if v_account is null then
    select * into v_fp from public.faculty_profiles fp where fp.id = v_adj.faculty_id;
    select * into v_settings from public.effective_leave_settings(v_fp.university_id, v_fp.college_id);
    select * into v_period from public.leave_period_for_date(
      v_settings.leave_year_type, v_settings.leave_year_start_month, current_date);
    insert into public.leave_balance_accounts (
      university_id, college_id, faculty_id, leave_type_id, policy_id, period_start, period_end
    ) values (
      v_fp.university_id, v_fp.college_id, v_fp.id, v_adj.leave_type_id, null,
      v_period.period_start, v_period.period_end
    )
    on conflict (faculty_id, leave_type_id, period_start, period_end)
    do nothing
    returning id into v_account;
    if v_account is null then
      select a.id into v_account
      from public.leave_balance_accounts a
      where a.faculty_id = v_adj.faculty_id and a.leave_type_id = v_adj.leave_type_id
        and a.period_start = v_period.period_start and a.period_end = v_period.period_end;
    end if;
  end if;

  v_posted := public.add_leave_balance_transaction(
    v_account,
    case v_adj.adjustment_type
      when 'credit' then 'Manual Credit'
      when 'debit' then 'Manual Debit'
      else 'Encashment' end,
    v_adj.units, 'leave_adjustment', v_adj.id,
    'Manual adjustment: ' || v_adj.reason);

  update public.leave_balance_adjustments a
  set status = 'approved', approved_by = v_uid, approved_at = now(), decision_remarks = v_remarks
  where a.id = v_adj.id;

  perform public.log_leave_event(v_adj.university_id, null, 'Leave Adjusted',
    'pending', 'approved',
    'Adjustment approved and posted to ledger (' || v_adj.units || '): ' || v_adj.reason,
    jsonb_build_object('adjustment_id', v_adj.id, 'posted', v_posted));
  perform public.refresh_leave_pending(v_adj.faculty_id, v_adj.leave_type_id);
  return v_adj.id;
end
$$;

-- ---------------------------------------------------------------------------
-- 14. Delegations + dynamic master upserts (admin / principal scoped)
-- ---------------------------------------------------------------------------

create or replace function public.upsert_leave_delegation(p_row jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role text := public.current_user_role()::text;
  v_university uuid := public.current_university_id();
  v_college uuid := public.current_college_id();
  v_original uuid := nullif(p_row ->> 'original_approver_id', '')::uuid;
  v_delegated uuid := nullif(p_row ->> 'delegated_approver_id', '')::uuid;
  v_from date := nullif(p_row ->> 'valid_from', '')::date;
  v_to date := nullif(p_row ->> 'valid_to', '')::date;
  v_id uuid := nullif(p_row ->> 'id', '')::uuid;
  v_existing public.leave_delegations%rowtype;
begin
  if v_uid is null or v_university is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if v_role not in ('university_admin', 'principal', 'hod') then
    raise exception 'Only an approver, Principal or University Admin can create a delegation' using errcode = '42501';
  end if;
  if v_original is null or v_delegated is null or v_from is null or v_to is null or v_to < v_from then
    raise exception 'Delegation needs original approver, delegated approver and a valid date window' using errcode = '23514';
  end if;
  if v_original = v_delegated then
    raise exception 'Self-delegation is not permitted' using errcode = '23514';
  end if;
  -- A non-admin may only delegate their own approvals.
  if v_role <> 'university_admin' and v_original <> v_uid then
    raise exception 'You can only delegate your own approvals' using errcode = '42501';
  end if;
  if v_role = 'principal' then
    v_college := public.current_college_id();
    if not exists (select 1 from public.user_roles ur
                   where ur.user_id = v_original and ur.is_active
                     and ur.university_id = v_university and ur.college_id = v_college)
       and v_original <> v_uid then
      raise exception 'Original approver is outside your college' using errcode = '42501';
    end if;
  end if;
  if not exists (
    select 1 from public.user_roles ur
    where ur.user_id = v_delegated and ur.is_active and ur.university_id = v_university
  ) then
    raise exception 'Delegated approver has no active role in this university' using errcode = '23514';
  end if;
  if v_role = 'hod' then
    v_college := coalesce(v_college, (select ur.college_id from public.user_roles ur
      where ur.user_id = v_uid and ur.is_active and ur.university_id = v_university
      order by ur.created_at limit 1));
  end if;
  if v_role = 'university_admin' then
    v_college := coalesce(nullif(p_row ->> 'college_id', '')::uuid, v_college,
      (select ur.college_id from public.user_roles ur
       where ur.user_id = v_original and ur.is_active and ur.university_id = v_university
       order by ur.created_at limit 1));
  end if;
  if v_college is null then
    raise exception 'Delegation college could not be resolved from the approver''s role' using errcode = '23514';
  end if;

  if v_id is not null then
    select * into v_existing from public.leave_delegations d where d.id = v_id for update;
    if not found then
      raise exception 'Delegation not found' using errcode = 'P0002';
    end if;
    if v_existing.original_approver_id <> v_original
       and v_role <> 'university_admin' and v_existing.original_approver_id <> v_uid then
      raise exception 'You cannot modify another approver''s delegation' using errcode = '42501';
    end if;
    update public.leave_delegations d
    set original_approver_id = v_original, delegated_approver_id = v_delegated,
        valid_from = v_from, valid_to = v_to,
        reason = left(coalesce(p_row ->> 'reason', ''), 1000),
        is_active = coalesce((p_row ->> 'is_active')::boolean, true)
    where d.id = v_id;
    return v_id;
  end if;

  insert into public.leave_delegations (
    university_id, college_id, original_approver_id, delegated_approver_id,
    valid_from, valid_to, reason, approved_by, is_active
  ) values (
    v_university, v_college, v_original, v_delegated, v_from, v_to,
    left(coalesce(p_row ->> 'reason', ''), 1000), v_uid,
    coalesce((p_row ->> 'is_active')::boolean, true)
  )
  returning id into v_id;
  return v_id;
end
$$;

create or replace function public.leave_master_scope(p_college_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text := public.current_user_role()::text;
  v_university uuid := public.current_university_id();
begin
  if v_role = 'university_admin' then
    if p_college_id is not null and not exists (
      select 1 from public.colleges c where c.id = p_college_id and c.university_id = v_university
    ) then
      raise exception 'Selected college is outside your university' using errcode = '42501';
    end if;
    return p_college_id;
  elsif v_role = 'principal' then
    return public.current_college_id();
  else
    raise exception 'Only University Admin or Principal can manage leave masters' using errcode = '42501';
  end if;
end
$$;

create or replace function public.upsert_leave_type(p_row jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_university uuid := public.current_university_id();
  v_college uuid := public.leave_master_scope(nullif(p_row ->> 'college_id', '')::uuid);
  v_id uuid := nullif(p_row ->> 'id', '')::uuid;
  v_existing public.leave_types%rowtype;
  v_emp jsonb := case when jsonb_typeof(p_row -> 'applicable_employment_types') = 'array'
                      then p_row -> 'applicable_employment_types' else '[]'::jsonb end;
  v_des jsonb := case when jsonb_typeof(p_row -> 'applicable_designations') = 'array'
                      then p_row -> 'applicable_designations' else '[]'::jsonb end;
begin
  if length(btrim(coalesce(p_row ->> 'leave_code', ''))) = 0
     or length(btrim(coalesce(p_row ->> 'leave_name', ''))) = 0 then
    raise exception 'Leave code and name are required' using errcode = '23514';
  end if;

  if v_id is not null then
    select * into v_existing from public.leave_types t where t.id = v_id for update;
    if not found or v_existing.university_id <> v_university then
      raise exception 'Leave type not found in this university' using errcode = 'P0002';
    end if;
    if public.current_user_role()::text = 'principal' and v_existing.college_id is distinct from v_college then
      raise exception 'Principals can only edit leave types of their own college' using errcode = '42501';
    end if;
    update public.leave_types t set
      college_id = v_college,
      leave_code = upper(btrim(p_row ->> 'leave_code')),
      leave_name = btrim(p_row ->> 'leave_name'),
      description = coalesce(p_row ->> 'description', ''),
      is_paid = coalesce((p_row ->> 'is_paid')::boolean, true),
      requires_approval = coalesce((p_row ->> 'requires_approval')::boolean, true),
      requires_document = coalesce((p_row ->> 'requires_document')::boolean, false),
      document_required_after_days = coalesce((p_row ->> 'document_required_after_days')::numeric, 0),
      maximum_consecutive_days = coalesce((p_row ->> 'maximum_consecutive_days')::integer, 0),
      minimum_notice_days = coalesce((p_row ->> 'minimum_notice_days')::integer, 0),
      maximum_days_per_application = coalesce((p_row ->> 'maximum_days_per_application')::numeric, 0),
      allow_half_day = coalesce((p_row ->> 'allow_half_day')::boolean, true),
      allow_past_date_application = coalesce((p_row ->> 'allow_past_date_application')::boolean, false),
      allow_negative_balance = coalesce((p_row ->> 'allow_negative_balance')::boolean, false),
      carry_forward_allowed = coalesce((p_row ->> 'carry_forward_allowed')::boolean, false),
      maximum_carry_forward_days = coalesce((p_row ->> 'maximum_carry_forward_days')::numeric, 0),
      encashment_allowed = coalesce((p_row ->> 'encashment_allowed')::boolean, false),
      gender_restriction = nullif(lower(coalesce(p_row ->> 'gender_restriction', '')), ''),
      applicable_employment_types = v_emp,
      applicable_designations = v_des,
      is_active = coalesce((p_row ->> 'is_active')::boolean, true),
      display_order = coalesce((p_row ->> 'display_order')::integer, 0)
    where t.id = v_id;
    return v_id;
  end if;

  insert into public.leave_types (
    university_id, college_id, leave_code, leave_name, description, is_paid,
    requires_approval, requires_document, document_required_after_days,
    maximum_consecutive_days, minimum_notice_days, maximum_days_per_application,
    allow_half_day, allow_past_date_application, allow_negative_balance,
    carry_forward_allowed, maximum_carry_forward_days, encashment_allowed,
    gender_restriction, applicable_employment_types, applicable_designations,
    is_active, display_order, created_by
  ) values (
    v_university, v_college, upper(btrim(p_row ->> 'leave_code')), btrim(p_row ->> 'leave_name'),
    coalesce(p_row ->> 'description', ''), coalesce((p_row ->> 'is_paid')::boolean, true),
    coalesce((p_row ->> 'requires_approval')::boolean, true),
    coalesce((p_row ->> 'requires_document')::boolean, false),
    coalesce((p_row ->> 'document_required_after_days')::numeric, 0),
    coalesce((p_row ->> 'maximum_consecutive_days')::integer, 0),
    coalesce((p_row ->> 'minimum_notice_days')::integer, 0),
    coalesce((p_row ->> 'maximum_days_per_application')::numeric, 0),
    coalesce((p_row ->> 'allow_half_day')::boolean, true),
    coalesce((p_row ->> 'allow_past_date_application')::boolean, false),
    coalesce((p_row ->> 'allow_negative_balance')::boolean, false),
    coalesce((p_row ->> 'carry_forward_allowed')::boolean, false),
    coalesce((p_row ->> 'maximum_carry_forward_days')::numeric, 0),
    coalesce((p_row ->> 'encashment_allowed')::boolean, false),
    nullif(lower(coalesce(p_row ->> 'gender_restriction', '')), ''),
    v_emp, v_des,
    coalesce((p_row ->> 'is_active')::boolean, true),
    coalesce((p_row ->> 'display_order')::integer, 0),
    (select auth.uid())
  )
  returning id into v_id;
  return v_id;
end
$$;

create or replace function public.upsert_leave_policy(p_row jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_university uuid := public.current_university_id();
  v_college uuid := public.leave_master_scope(nullif(p_row ->> 'college_id', '')::uuid);
  v_id uuid := nullif(p_row ->> 'id', '')::uuid;
  v_type_id uuid := nullif(p_row ->> 'leave_type_id', '')::uuid;
  v_emp uuid := nullif(p_row ->> 'employment_type_id', '')::uuid;
  v_des uuid := nullif(p_row ->> 'designation_id', '')::uuid;
  v_existing public.leave_policies%rowtype;
begin
  if length(btrim(coalesce(p_row ->> 'policy_name', ''))) = 0
     or nullif(p_row ->> 'effective_from', '') is null or v_type_id is null then
    raise exception 'Policy name, effective-from date and leave type are required' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.leave_types t
    where t.id = v_type_id and t.university_id = v_university
      and (t.college_id is null or t.college_id = v_college or v_college is null)
  ) then
    raise exception 'Leave type is not available in this scope' using errcode = '23514';
  end if;
  if v_emp is not null and not exists (
    select 1 from public.employment_types et where et.id = v_emp and et.university_id = v_university
  ) then
    raise exception 'Employment type is outside this university' using errcode = '23514';
  end if;
  if v_des is not null and not exists (
    select 1 from public.faculty_designations d where d.id = v_des and d.university_id = v_university
  ) then
    raise exception 'Designation is outside this university' using errcode = '23514';
  end if;

  if v_id is not null then
    select * into v_existing from public.leave_policies p where p.id = v_id for update;
    if not found or v_existing.university_id <> v_university then
      raise exception 'Leave policy not found in this university' using errcode = 'P0002';
    end if;
    if public.current_user_role()::text = 'principal' and v_existing.college_id is distinct from v_college then
      raise exception 'Principals can only edit policies of their own college' using errcode = '42501';
    end if;
    update public.leave_policies p set
      college_id = v_college,
      policy_name = btrim(p_row ->> 'policy_name'),
      effective_from = (p_row ->> 'effective_from')::date,
      effective_to = nullif(p_row ->> 'effective_to', '')::date,
      employment_type_id = v_emp, designation_id = v_des, leave_type_id = v_type_id,
      annual_entitlement = coalesce((p_row ->> 'annual_entitlement')::numeric, 0),
      monthly_accrual = coalesce((p_row ->> 'monthly_accrual')::numeric, 0),
      accrual_method = coalesce(nullif(p_row ->> 'accrual_method', ''), 'annual_credit'),
      carry_forward_allowed = coalesce((p_row ->> 'carry_forward_allowed')::boolean, false),
      maximum_carry_forward = coalesce((p_row ->> 'maximum_carry_forward')::numeric, 0),
      allow_negative_balance = coalesce((p_row ->> 'allow_negative_balance')::boolean, false),
      maximum_negative_balance = coalesce((p_row ->> 'maximum_negative_balance')::numeric, 0),
      minimum_service_days = coalesce((p_row ->> 'minimum_service_days')::integer, 0),
      probation_applicable = coalesce((p_row ->> 'probation_applicable')::boolean, false),
      encashment_allowed = coalesce((p_row ->> 'encashment_allowed')::boolean, false),
      is_active = coalesce((p_row ->> 'is_active')::boolean, true)
    where p.id = v_id;
    return v_id;
  end if;

  insert into public.leave_policies (
    university_id, college_id, policy_name, effective_from, effective_to,
    employment_type_id, designation_id, leave_type_id, annual_entitlement,
    monthly_accrual, accrual_method, carry_forward_allowed, maximum_carry_forward,
    allow_negative_balance, maximum_negative_balance, minimum_service_days,
    probation_applicable, encashment_allowed, is_active, created_by
  ) values (
    v_university, v_college, btrim(p_row ->> 'policy_name'),
    (p_row ->> 'effective_from')::date, nullif(p_row ->> 'effective_to', '')::date,
    v_emp, v_des, v_type_id,
    coalesce((p_row ->> 'annual_entitlement')::numeric, 0),
    coalesce((p_row ->> 'monthly_accrual')::numeric, 0),
    coalesce(nullif(p_row ->> 'accrual_method', ''), 'annual_credit'),
    coalesce((p_row ->> 'carry_forward_allowed')::boolean, false),
    coalesce((p_row ->> 'maximum_carry_forward')::numeric, 0),
    coalesce((p_row ->> 'allow_negative_balance')::boolean, false),
    coalesce((p_row ->> 'maximum_negative_balance')::numeric, 0),
    coalesce((p_row ->> 'minimum_service_days')::integer, 0),
    coalesce((p_row ->> 'probation_applicable')::boolean, false),
    coalesce((p_row ->> 'encashment_allowed')::boolean, false),
    coalesce((p_row ->> 'is_active')::boolean, true),
    (select auth.uid())
  )
  returning id into v_id;
  return v_id;
end
$$;

create or replace function public.upsert_leave_holiday(p_row jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_university uuid := public.current_university_id();
  v_college uuid := public.leave_master_scope(nullif(p_row ->> 'college_id', '')::uuid);
  v_id uuid := nullif(p_row ->> 'id', '')::uuid;
  v_existing public.leave_holidays%rowtype;
begin
  if length(btrim(coalesce(p_row ->> 'holiday_name', ''))) = 0
     or nullif(p_row ->> 'holiday_date', '') is null then
    raise exception 'Holiday name and date are required' using errcode = '23514';
  end if;

  if v_id is not null then
    select * into v_existing from public.leave_holidays h where h.id = v_id for update;
    if not found or v_existing.university_id <> v_university then
      raise exception 'Holiday not found in this university' using errcode = 'P0002';
    end if;
    if public.current_user_role()::text = 'principal' and v_existing.college_id is distinct from v_college then
      raise exception 'Principals can only edit holidays of their own college' using errcode = '42501';
    end if;
    update public.leave_holidays h set
      college_id = v_college,
      holiday_name = btrim(p_row ->> 'holiday_name'),
      holiday_date = (p_row ->> 'holiday_date')::date,
      holiday_type = coalesce(nullif(p_row ->> 'holiday_type', ''), 'public'),
      applicable_departments = case when jsonb_typeof(p_row -> 'applicable_departments') = 'array'
                                    then p_row -> 'applicable_departments' else null end,
      applicable_employment_types = case when jsonb_typeof(p_row -> 'applicable_employment_types') = 'array'
                                         then p_row -> 'applicable_employment_types' else null end,
      is_active = coalesce((p_row ->> 'is_active')::boolean, true)
    where h.id = v_id;
    return v_id;
  end if;

  insert into public.leave_holidays (
    university_id, college_id, holiday_name, holiday_date, holiday_type,
    applicable_departments, applicable_employment_types, is_active, created_by
  ) values (
    v_university, v_college, btrim(p_row ->> 'holiday_name'), (p_row ->> 'holiday_date')::date,
    coalesce(nullif(p_row ->> 'holiday_type', ''), 'public'),
    case when jsonb_typeof(p_row -> 'applicable_departments') = 'array'
         then p_row -> 'applicable_departments' else null end,
    case when jsonb_typeof(p_row -> 'applicable_employment_types') = 'array'
         then p_row -> 'applicable_employment_types' else null end,
    coalesce((p_row ->> 'is_active')::boolean, true), (select auth.uid())
  )
  returning id into v_id;
  return v_id;
end
$$;

create or replace function public.upsert_leave_weekly_off(p_row jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_university uuid := public.current_university_id();
  v_college uuid := public.leave_master_scope(nullif(p_row ->> 'college_id', '')::uuid);
  v_department uuid := nullif(p_row ->> 'department_id', '')::uuid;
  v_id uuid := nullif(p_row ->> 'id', '')::uuid;
  v_existing public.leave_weekly_off_rules%rowtype;
begin
  if v_college is null then
    raise exception 'College is required for a weekly-off rule' using errcode = '23514';
  end if;
  if v_department is not null and not exists (
    select 1 from public.departments d
    where d.id = v_department and d.university_id = v_university and d.college_id = v_college
  ) then
    raise exception 'Department is outside the selected college' using errcode = '23514';
  end if;

  if v_id is not null then
    select * into v_existing from public.leave_weekly_off_rules r where r.id = v_id for update;
    if not found or v_existing.university_id <> v_university then
      raise exception 'Weekly-off rule not found in this university' using errcode = 'P0002';
    end if;
    if public.current_user_role()::text = 'principal' and v_existing.college_id <> v_college then
      raise exception 'Principals can only edit weekly-off rules of their own college' using errcode = '42501';
    end if;
    update public.leave_weekly_off_rules r set
      college_id = v_college, department_id = v_department,
      weekday = coalesce((p_row ->> 'weekday')::integer, r.weekday),
      is_weekly_off = coalesce((p_row ->> 'is_weekly_off')::boolean, true),
      effective_from = coalesce(nullif(p_row ->> 'effective_from', '')::date, r.effective_from),
      effective_to = nullif(p_row ->> 'effective_to', '')::date
    where r.id = v_id;
    return v_id;
  end if;

  insert into public.leave_weekly_off_rules (
    university_id, college_id, department_id, weekday, is_weekly_off, effective_from, effective_to
  ) values (
    v_university, v_college, v_department,
    coalesce((p_row ->> 'weekday')::integer, 0),
    coalesce((p_row ->> 'is_weekly_off')::boolean, true),
    coalesce(nullif(p_row ->> 'effective_from', '')::date, current_date),
    nullif(p_row ->> 'effective_to', '')::date
  )
  returning id into v_id;
  return v_id;
end
$$;

create or replace function public.upsert_leave_workflow(p_row jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_university uuid := public.current_university_id();
  v_college uuid := public.leave_master_scope(nullif(p_row ->> 'college_id', '')::uuid);
  v_department uuid := nullif(p_row ->> 'department_id', '')::uuid;
  v_id uuid := nullif(p_row ->> 'id', '')::uuid;
  v_existing public.leave_approval_workflows%rowtype;
  v_steps jsonb := case when jsonb_typeof(p_row -> 'steps') = 'array'
                        then p_row -> 'steps' else '[]'::jsonb end;
  v_step jsonb;
begin
  if length(btrim(coalesce(p_row ->> 'workflow_name', ''))) = 0
     or length(btrim(coalesce(p_row ->> 'workflow_code', ''))) = 0 then
    raise exception 'Workflow name and code are required' using errcode = '23514';
  end if;
  if jsonb_array_length(v_steps) = 0 then
    raise exception 'A workflow needs at least one approval step' using errcode = '23514';
  end if;
  if v_department is not null and not exists (
    select 1 from public.departments d
    where d.id = v_department and d.university_id = v_university
      and (v_college is null or d.college_id = v_college)
  ) then
    raise exception 'Department is outside this scope' using errcode = '23514';
  end if;
  for v_step in select value from jsonb_array_elements(v_steps) loop
    if coalesce(nullif(v_step ->> 'approver_role', ''), '') not in ('hod', 'principal', 'university_admin') then
      raise exception 'Each step needs a valid approver role (hod / principal / university_admin)' using errcode = '23514';
    end if;
  end loop;

  if v_id is not null then
    select * into v_existing from public.leave_approval_workflows w where w.id = v_id for update;
    if not found or v_existing.university_id <> v_university then
      raise exception 'Workflow not found in this university' using errcode = 'P0002';
    end if;
    if public.current_user_role()::text = 'principal' and v_existing.college_id is distinct from v_college then
      raise exception 'Principals can only edit workflows of their own college' using errcode = '42501';
    end if;
    update public.leave_approval_workflows w set
      college_id = v_college, department_id = v_department,
      leave_type_id = nullif(p_row ->> 'leave_type_id', '')::uuid,
      employment_type_id = nullif(p_row ->> 'employment_type_id', '')::uuid,
      designation_id = nullif(p_row ->> 'designation_id', '')::uuid,
      workflow_name = btrim(p_row ->> 'workflow_name'),
      workflow_code = upper(btrim(p_row ->> 'workflow_code')),
      min_leave_days = nullif(p_row ->> 'min_leave_days', '')::numeric,
      max_leave_days = nullif(p_row ->> 'max_leave_days', '')::numeric,
      effective_from = nullif(p_row ->> 'effective_from', '')::date,
      effective_to = nullif(p_row ->> 'effective_to', '')::date,
      is_active = coalesce((p_row ->> 'is_active')::boolean, true)
    where w.id = v_id;
  else
    insert into public.leave_approval_workflows (
      university_id, college_id, department_id, leave_type_id, employment_type_id,
      designation_id, workflow_name, workflow_code, min_leave_days, max_leave_days,
      effective_from, effective_to, is_active, created_by
    ) values (
      v_university, v_college, v_department,
      nullif(p_row ->> 'leave_type_id', '')::uuid,
      nullif(p_row ->> 'employment_type_id', '')::uuid,
      nullif(p_row ->> 'designation_id', '')::uuid,
      btrim(p_row ->> 'workflow_name'), upper(btrim(p_row ->> 'workflow_code')),
      nullif(p_row ->> 'min_leave_days', '')::numeric,
      nullif(p_row ->> 'max_leave_days', '')::numeric,
      nullif(p_row ->> 'effective_from', '')::date,
      nullif(p_row ->> 'effective_to', '')::date,
      coalesce((p_row ->> 'is_active')::boolean, true), (select auth.uid())
    )
    returning id into v_id;
  end if;

  delete from public.leave_approval_workflow_steps where workflow_id = v_id;
  insert into public.leave_approval_workflow_steps (workflow_id, step_order, approver_role)
  select v_id,
         coalesce(nullif(s ->> 'step_order', '')::integer, e.idx::integer),
         s ->> 'approver_role'
  from jsonb_array_elements(v_steps) with ordinality as e(s, idx);

  return v_id;
end
$$;

create or replace function public.upsert_leave_settings(p_row jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := public.current_user_role()::text;
  v_university uuid := public.current_university_id();
  v_college uuid := nullif(p_row ->> 'college_id', '')::uuid;
begin
  if v_role = 'university_admin' then
    if v_college is not null and not exists (
      select 1 from public.colleges c where c.id = v_college and c.university_id = v_university
    ) then
      raise exception 'Selected college is outside your university' using errcode = '42501';
    end if;
  elsif v_role = 'principal' then
    v_college := public.current_college_id();
  else
    raise exception 'Only University Admin or Principal can change leave settings' using errcode = '42501';
  end if;

  if v_college is null then
    delete from public.leave_settings
    where university_id = v_university and college_id is null;
  else
    delete from public.leave_settings
    where university_id = v_university and college_id = v_college;
  end if;

  insert into public.leave_settings (
    university_id, college_id, numbering_format, leave_year_type, leave_year_start_month,
    first_half_name, second_half_name, allow_half_day, count_holidays_as_leave,
    count_weekly_off_as_leave, allow_overlap_pending, pending_reservation_enabled,
    cancellation_requires_approval, max_file_size_bytes, updated_by
  ) values (
    v_university, v_college,
    coalesce(nullif(p_row ->> 'numbering_format', ''), 'LV-{YYYY}-{SEQ5}'),
    coalesce(nullif(p_row ->> 'leave_year_type', ''), 'calendar'),
    coalesce((p_row ->> 'leave_year_start_month')::integer, 1),
    coalesce(nullif(p_row ->> 'first_half_name', ''), 'First Half'),
    coalesce(nullif(p_row ->> 'second_half_name', ''), 'Second Half'),
    coalesce((p_row ->> 'allow_half_day')::boolean, true),
    coalesce((p_row ->> 'count_holidays_as_leave')::boolean, false),
    coalesce((p_row ->> 'count_weekly_off_as_leave')::boolean, false),
    coalesce((p_row ->> 'allow_overlap_pending')::boolean, false),
    coalesce((p_row ->> 'pending_reservation_enabled')::boolean, true),
    coalesce((p_row ->> 'cancellation_requires_approval')::boolean, true),
    coalesce((p_row ->> 'max_file_size_bytes')::bigint, 10485760),
    (select auth.uid())
  );
end
$$;

-- ---------------------------------------------------------------------------
-- 15. Timetable impact (Phase 7, read-only; Phase 13 proxy seam)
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
    coalesce(nullif(s.subject_name, ''), nullif(s.name, ''), 'Subject'),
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
      or (d.session_type = 'first_half' and coalesce(ts.start_time, e.start_time) < time '12:00')
      or (d.session_type = 'second_half' and coalesce(ts.start_time, e.start_time) >= time '12:00')
    )
  order by d.leave_date, e.start_time;
end
$$;

-- ---------------------------------------------------------------------------
-- 16. Revokes / grants on functions
-- ---------------------------------------------------------------------------

revoke all on function public.effective_leave_settings(uuid, uuid) from public;
revoke all on function public.next_leave_number(uuid, uuid, text) from public;
revoke all on function public.log_leave_event(uuid, uuid, text, text, text, text, jsonb) from public;
revoke all on function public.notify_leave_users(uuid[], text, text, uuid) from public;
revoke all on function public.leave_period_for_date(text, integer, date) from public;
revoke all on function public.resolve_leave_policy(uuid, uuid, date) from public;
revoke all on function public.leave_policy_credit(public.leave_policies, date, date, date) from public;
revoke all on function public.is_leave_holiday(uuid, uuid, uuid, uuid, date) from public;
revoke all on function public.is_leave_weekly_off(uuid, uuid, uuid, date) from public;
revoke all on function public.calculate_leave_days(uuid, uuid, uuid, uuid, date, date, text, text, boolean, boolean) from public;
revoke all on function public.resolve_leave_workflow(uuid, uuid, date, numeric) from public;
revoke all on function public.leave_step_approver_ids(uuid, text) from public;
revoke all on function public.recompute_leave_account(uuid) from public;
revoke all on function public.add_leave_balance_transaction(uuid, text, numeric, text, uuid, text) from public;
revoke all on function public.ensure_leave_balance_account(uuid, uuid, date) from public;
revoke all on function public.refresh_leave_pending(uuid, uuid) from public;
revoke all on function public.leave_request_preview(uuid, uuid, date, date, text, text, boolean, uuid) from public;
revoke all on function public.leave_actor_faculty() from public;
revoke all on function public.leave_master_scope(uuid) from public;
revoke all on function public.finalize_leave_cancellation(uuid, text, text) from public;
revoke all on function public.prevent_leave_history_mutation() from public;

grant execute on function public.preview_leave(jsonb) to authenticated;
grant execute on function public.submit_leave_application(jsonb) to authenticated;
grant execute on function public.act_leave_approval(jsonb) to authenticated;
grant execute on function public.resubmit_leave_clarification(jsonb) to authenticated;
grant execute on function public.cancel_leave_application(jsonb) to authenticated;
grant execute on function public.request_leave_cancellation(jsonb) to authenticated;
grant execute on function public.decide_leave_cancellation(jsonb) to authenticated;
grant execute on function public.amend_pending_leave(jsonb) to authenticated;
grant execute on function public.request_leave_adjustment(jsonb) to authenticated;
grant execute on function public.decide_leave_adjustment(jsonb) to authenticated;
grant execute on function public.upsert_leave_delegation(jsonb) to authenticated;
grant execute on function public.upsert_leave_type(jsonb) to authenticated;
grant execute on function public.upsert_leave_policy(jsonb) to authenticated;
grant execute on function public.upsert_leave_holiday(jsonb) to authenticated;
grant execute on function public.upsert_leave_weekly_off(jsonb) to authenticated;
grant execute on function public.upsert_leave_workflow(jsonb) to authenticated;
grant execute on function public.upsert_leave_settings(jsonb) to authenticated;
grant execute on function public.get_leave_timetable_impact(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 17. RLS (deny-by-default) + table grants
-- ---------------------------------------------------------------------------

alter table public.leave_settings enable row level security;
alter table public.leave_types enable row level security;
alter table public.leave_policies enable row level security;
alter table public.leave_holidays enable row level security;
alter table public.leave_weekly_off_rules enable row level security;
alter table public.leave_approval_workflows enable row level security;
alter table public.leave_approval_workflow_steps enable row level security;
alter table public.leave_applications enable row level security;
alter table public.leave_application_days enable row level security;
alter table public.leave_documents enable row level security;
alter table public.leave_approval_steps enable row level security;
alter table public.leave_balance_accounts enable row level security;
alter table public.leave_balance_transactions enable row level security;
alter table public.leave_balance_adjustments enable row level security;
alter table public.leave_delegations enable row level security;
alter table public.leave_events enable row level security;

drop policy if exists leave_settings_read on public.leave_settings;
create policy leave_settings_read on public.leave_settings
  for select to authenticated
  using (public.leave_master_can_read(university_id, college_id));
drop policy if exists leave_settings_write on public.leave_settings;
create policy leave_settings_write on public.leave_settings
  for all to authenticated
  using (
    university_id = public.current_university_id()
    and (public.current_user_role()::text = 'university_admin'
         or college_id = public.current_college_id())
  )
  with check (
    university_id = public.current_university_id()
    and (public.current_user_role()::text = 'university_admin'
         or college_id = public.current_college_id())
  );

drop policy if exists leave_types_read on public.leave_types;
create policy leave_types_read on public.leave_types
  for select to authenticated
  using (public.leave_master_can_read(university_id, college_id));
drop policy if exists leave_types_write on public.leave_types;
create policy leave_types_write on public.leave_types
  for all to authenticated
  using (
    university_id = public.current_university_id()
    and (public.current_user_role()::text = 'university_admin'
         or college_id = public.current_college_id())
  )
  with check (
    university_id = public.current_university_id()
    and (public.current_user_role()::text = 'university_admin'
         or college_id = public.current_college_id())
  );

drop policy if exists leave_policies_read on public.leave_policies;
create policy leave_policies_read on public.leave_policies
  for select to authenticated
  using (public.leave_master_can_read(university_id, college_id));
drop policy if exists leave_policies_write on public.leave_policies;
create policy leave_policies_write on public.leave_policies
  for all to authenticated
  using (
    university_id = public.current_university_id()
    and (public.current_user_role()::text = 'university_admin'
         or college_id = public.current_college_id())
  )
  with check (
    university_id = public.current_university_id()
    and (public.current_user_role()::text = 'university_admin'
         or college_id = public.current_college_id())
  );

drop policy if exists leave_holidays_read on public.leave_holidays;
create policy leave_holidays_read on public.leave_holidays
  for select to authenticated
  using (public.leave_master_can_read(university_id, college_id));
drop policy if exists leave_holidays_write on public.leave_holidays;
create policy leave_holidays_write on public.leave_holidays
  for all to authenticated
  using (
    university_id = public.current_university_id()
    and (public.current_user_role()::text = 'university_admin'
         or college_id = public.current_college_id())
  )
  with check (
    university_id = public.current_university_id()
    and (public.current_user_role()::text = 'university_admin'
         or college_id = public.current_college_id())
  );

drop policy if exists leave_weekly_off_read on public.leave_weekly_off_rules;
create policy leave_weekly_off_read on public.leave_weekly_off_rules
  for select to authenticated
  using (public.leave_master_can_read(university_id, college_id));
drop policy if exists leave_weekly_off_write on public.leave_weekly_off_rules;
create policy leave_weekly_off_write on public.leave_weekly_off_rules
  for all to authenticated
  using (
    university_id = public.current_university_id()
    and (public.current_user_role()::text = 'university_admin'
         or college_id = public.current_college_id())
  )
  with check (
    university_id = public.current_university_id()
    and (public.current_user_role()::text = 'university_admin'
         or college_id = public.current_college_id())
  );

drop policy if exists leave_workflows_read on public.leave_approval_workflows;
create policy leave_workflows_read on public.leave_approval_workflows
  for select to authenticated
  using (public.leave_master_can_read(university_id, college_id));
drop policy if exists leave_workflows_write on public.leave_approval_workflows;
create policy leave_workflows_write on public.leave_approval_workflows
  for all to authenticated
  using (
    university_id = public.current_university_id()
    and (public.current_user_role()::text = 'university_admin'
         or college_id = public.current_college_id())
  )
  with check (
    university_id = public.current_university_id()
    and (public.current_user_role()::text = 'university_admin'
         or college_id = public.current_college_id())
  );

drop policy if exists leave_workflow_steps_read on public.leave_approval_workflow_steps;
create policy leave_workflow_steps_read on public.leave_approval_workflow_steps
  for select to authenticated
  using (exists (
    select 1 from public.leave_approval_workflows w
    where w.id = workflow_id
      and public.leave_master_can_read(w.university_id, w.college_id)
  ));

drop policy if exists leave_applications_read on public.leave_applications;
create policy leave_applications_read on public.leave_applications
  for select to authenticated
  using (public.leave_application_can_read(id));

drop policy if exists leave_app_days_read on public.leave_application_days;
create policy leave_app_days_read on public.leave_application_days
  for select to authenticated
  using (public.leave_application_can_read(leave_application_id));

drop policy if exists leave_documents_read on public.leave_documents;
create policy leave_documents_read on public.leave_documents
  for select to authenticated
  using (public.leave_application_can_read(leave_application_id));
-- Applicant uploads supporting documents while the application is still
-- actionable; storage-object policies enforce the same window server-side.
drop policy if exists leave_documents_insert on public.leave_documents;
create policy leave_documents_insert on public.leave_documents
  for insert to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and exists (
      select 1 from public.leave_applications a
      where a.id = leave_application_id
        and a.applicant_user_id = (select auth.uid())
        and a.status in ('pending', 'clarification_requested')
    )
  );

drop policy if exists leave_steps_read on public.leave_approval_steps;
create policy leave_steps_read on public.leave_approval_steps
  for select to authenticated
  using (public.leave_application_can_read(leave_application_id));

drop policy if exists leave_events_read on public.leave_events;
create policy leave_events_read on public.leave_events
  for select to authenticated
  using (
    (leave_application_id is not null and public.leave_application_can_read(leave_application_id))
    or (leave_application_id is null
        and public.current_user_role()::text = 'university_admin'
        and university_id = public.current_university_id())
  );

drop policy if exists leave_accounts_read on public.leave_balance_accounts;
create policy leave_accounts_read on public.leave_balance_accounts
  for select to authenticated
  using (public.leave_faculty_can_read(faculty_id));

drop policy if exists leave_txn_read on public.leave_balance_transactions;
create policy leave_txn_read on public.leave_balance_transactions
  for select to authenticated
  using (public.leave_faculty_can_read(faculty_id));

drop policy if exists leave_adjustments_read on public.leave_balance_adjustments;
create policy leave_adjustments_read on public.leave_balance_adjustments
  for select to authenticated
  using (
    public.leave_faculty_can_read(faculty_id)
    or requested_by = (select auth.uid())
    or approved_by = (select auth.uid())
    or (public.current_user_role()::text = 'university_admin'
        and university_id = public.current_university_id())
    or (public.current_user_role()::text = 'principal'
        and university_id = public.current_university_id()
        and college_id = public.current_college_id())
  );

drop policy if exists leave_delegations_read on public.leave_delegations;
create policy leave_delegations_read on public.leave_delegations
  for select to authenticated
  using (
    original_approver_id = (select auth.uid())
    or delegated_approver_id = (select auth.uid())
    or (public.current_user_role()::text = 'university_admin'
        and university_id = public.current_university_id())
    or (public.current_user_role()::text = 'principal'
        and university_id = public.current_university_id()
        and college_id = public.current_college_id())
  );

revoke all on public.leave_settings from anon;
revoke all on public.leave_types from anon;
revoke all on public.leave_policies from anon;
revoke all on public.leave_holidays from anon;
revoke all on public.leave_weekly_off_rules from anon;
revoke all on public.leave_approval_workflows from anon;
revoke all on public.leave_approval_workflow_steps from anon;
revoke all on public.leave_applications from anon;
revoke all on public.leave_application_days from anon;
revoke all on public.leave_documents from anon;
revoke all on public.leave_approval_steps from anon;
revoke all on public.leave_balance_accounts from anon;
revoke all on public.leave_balance_transactions from anon;
revoke all on public.leave_balance_adjustments from anon;
revoke all on public.leave_delegations from anon;
revoke all on public.leave_events from anon;
revoke all on public.leave_sequences from anon;

grant select on public.leave_settings to authenticated;
grant select, insert, update, delete on public.leave_settings to authenticated;
grant select on public.leave_types to authenticated;
grant select, insert, update, delete on public.leave_types to authenticated;
grant select on public.leave_policies to authenticated;
grant select, insert, update, delete on public.leave_policies to authenticated;
grant select on public.leave_holidays to authenticated;
grant select, insert, update, delete on public.leave_holidays to authenticated;
grant select on public.leave_weekly_off_rules to authenticated;
grant select, insert, update, delete on public.leave_weekly_off_rules to authenticated;
grant select on public.leave_approval_workflows to authenticated;
grant select, insert, update, delete on public.leave_approval_workflows to authenticated;
grant select on public.leave_approval_workflow_steps to authenticated;
grant select on public.leave_applications to authenticated;
grant select on public.leave_application_days to authenticated;
grant select on public.leave_documents to authenticated;
grant select, insert on public.leave_documents to authenticated;
grant select on public.leave_approval_steps to authenticated;
grant select on public.leave_balance_accounts to authenticated;
grant select on public.leave_balance_transactions to authenticated;
grant select on public.leave_balance_adjustments to authenticated;
grant select on public.leave_delegations to authenticated;
grant select on public.leave_events to authenticated;

-- ---------------------------------------------------------------------------
-- 18. Private storage bucket + objects policies
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'faculty-leave-documents', 'faculty-leave-documents', false, 10485760,
  array[
    'application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/jpeg', 'image/png', 'text/plain', 'application/zip'
  ]
)
on conflict (id) do update set public = false;

drop policy if exists leave_documents_read on storage.objects;
create policy leave_documents_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'faculty-leave-documents'
    and public.leave_document_can_read(name)
  );

drop policy if exists leave_documents_insert on storage.objects;
create policy leave_documents_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'faculty-leave-documents'
    and public.leave_document_can_upload(name)
  );

drop policy if exists leave_documents_delete on storage.objects;
create policy leave_documents_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'faculty-leave-documents'
    and split_part(name, '/', 2) = (select auth.uid())::text
    and public.leave_document_can_read(name)
  );

-- ---------------------------------------------------------------------------
-- 19. Seed dynamic masters (existing universities + trigger for new ones)
-- Suggested default leave TYPES only. No entitlement/policy is seeded:
-- annual/monthly entitlement must be configured per institutional rules.
-- ---------------------------------------------------------------------------

create or replace function public.seed_leave_masters(p_university_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workflow_id uuid;
begin
  insert into public.leave_types (
    university_id, college_id, leave_code, leave_name, description, is_paid,
    requires_approval, requires_document, document_required_after_days,
    maximum_consecutive_days, minimum_notice_days, maximum_days_per_application,
    allow_half_day, allow_past_date_application, allow_negative_balance,
    carry_forward_allowed, maximum_carry_forward_days, encashment_allowed,
    gender_restriction, display_order, is_active
  )
  select p_university_id, null, seed.code, seed.name, seed.description, seed.is_paid,
         seed.requires_approval, seed.requires_document, seed.doc_after,
         seed.max_consecutive, seed.min_notice, 0, seed.half, seed.past, seed.negative,
         false, 0, false, seed.gender, seed.sort_order, true
  from (values
    ('CL', 'Casual Leave', 'Regular short leave (configure entitlement via policy)', true, true, false, 3, 0, 1, true, false, false, null, 10),
    ('SL', 'Sick Leave', 'Leave on medical grounds (configure entitlement via policy)', true, true, true, 2, 0, 0, true, true, false, null, 20),
    ('EL', 'Earned Leave', 'Leave earned through service (configure entitlement via policy)', true, true, true, 5, 0, 5, true, false, false, null, 30),
    ('PL', 'Privilege Leave', 'Planned privilege leave (configure entitlement via policy)', true, true, true, 5, 0, 5, true, false, false, null, 40),
    ('ML', 'Medical Leave', 'Certified medical leave (configure entitlement via policy)', true, true, true, 1, 0, 0, true, true, false, null, 50),
    ('OD', 'Duty Leave', 'On-duty / official duty away from station', true, true, false, 3, 0, 0, true, true, false, null, 60),
    ('MAT', 'Maternity Leave', 'Statutory maternity leave (configure days via policy)', true, true, true, 1, 200, 0, true, true, false, 'female', 70),
    ('PAT', 'Paternity Leave', 'Statutory paternity leave (configure days via policy)', true, true, true, 1, 0, 0, true, false, false, 'male', 80),
    ('CO', 'Compensatory Off', 'Compensatory off for work on holidays', true, true, false, 0, 0, 0, true, true, false, null, 90),
    ('SPL', 'Special Leave', 'Special leave granted under institutional rules', true, true, false, 0, 0, 1, true, false, false, null, 100),
    ('LWP', 'Loss of Pay', 'Leave without pay', false, true, false, 0, 0, 0, true, true, true, null, 110),
    ('OTH', 'Other', 'Other leave as configured by the institution', true, true, false, 0, 0, 0, true, false, false, null, 120)
  ) as seed(code, name, description, is_paid, requires_approval, requires_document, doc_after,
            max_consecutive, min_notice, half, past, negative, gender, sort_order)
  on conflict do nothing;

  insert into public.leave_settings (university_id, college_id)
  select p_university_id, null
  on conflict do nothing;

  insert into public.leave_approval_workflows (
    university_id, college_id, workflow_name, workflow_code, is_active
  )
  select p_university_id, null, 'Default: HOD to Principal', 'DEFAULT_HOD_PRINCIPAL', true
  where not exists (
    select 1 from public.leave_approval_workflows w
    where w.university_id = p_university_id and w.college_id is null
      and upper(btrim(w.workflow_code)) = 'DEFAULT_HOD_PRINCIPAL'
  );

  select w.id into v_workflow_id
  from public.leave_approval_workflows w
  where w.university_id = p_university_id and w.college_id is null
    and upper(btrim(w.workflow_code)) = 'DEFAULT_HOD_PRINCIPAL'
  limit 1;

  if v_workflow_id is not null and not exists (
    select 1 from public.leave_approval_workflow_steps s where s.workflow_id = v_workflow_id
  ) then
    insert into public.leave_approval_workflow_steps (workflow_id, step_order, approver_role)
    values (v_workflow_id, 1, 'hod'), (v_workflow_id, 2, 'principal');
  end if;
end
$$;

create or replace function public.seed_leave_masters_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_leave_masters(new.id);
  return new;
end
$$;

drop trigger if exists universities_seed_leave_masters on public.universities;
create trigger universities_seed_leave_masters
  after insert on public.universities
  for each row execute function public.seed_leave_masters_trigger();

-- Seed existing universities. Per-university exception handling: one bad
-- university row must not abort the whole migration. The exact failure is
-- surfaced as a WARNING with SQLSTATE/message instead of a bare SELECT
-- whose void result looks like an error in the SQL Editor Result panel.
do $$
declare
  v_university record;
  v_seeded integer := 0;
  v_failed integer := 0;
begin
  for v_university in select u.id from public.universities u loop
    begin
      perform public.seed_leave_masters(v_university.id);
      v_seeded := v_seeded + 1;
    exception when others then
      v_failed := v_failed + 1;
      raise warning 'seed_leave_masters skipped for university %: % (%)',
        v_university.id, sqlerrm, sqlstate;
    end;
  end loop;
  raise notice 'seed_leave_masters: seeded % university record(s), failed %.', v_seeded, v_failed;
end $$;

revoke all on function public.seed_leave_masters(uuid) from public;
revoke all on function public.seed_leave_masters_trigger() from public;
grant execute on function public.seed_leave_masters(uuid) to service_role;

comment on table public.leave_applications is 'Phase 12 faculty leave application. Mutations only via leave RPCs.';
comment on table public.leave_balance_transactions is 'Phase 12 append-only balance ledger. Never update/delete rows.';
comment on table public.leave_events is 'Phase 12 append-only leave audit history.';
comment on function public.get_leave_timetable_impact(uuid) is 'Phase 13 proxy seam: affected published-timetable lectures for approved leave. Phase 12 never allocates proxy.';








