-- Phase 15: Complete Academic Calendar & Reminders Management System.
-- Incremental migration extending Phases 3 (academic structure), 4 (RBAC),
-- 7 (timetable), 8/9 (attendance), 11 (assignments), 12 (leave), 13 (proxy),
-- 14 (lesson plans). Requires migrations 001-025 applied first.
-- Run the whole file in the Supabase SQL Editor. It is idempotent.
--
-- Design notes:
-- * One row per official event. University-wide events have college_id NULL;
--   multi-college events additionally map colleges in
--   academic_calendar_event_colleges instead of duplicating the event.
-- * Recurring events are stored once with a JSONB recurrence_rule and are
--   expanded by the application within a bounded window. Editing a single
--   occurrence creates an exception row (parent_event_id + occurrence_date);
--   "this and following" truncates the parent series and starts a new one.
-- * Writes go through security-definer RPCs that re-check the caller's role
--   and scope. Table RLS is deny-by-default and governs reads.
-- * Reminders are materialised rows with a dedupe_key unique partial index,
--   so scheduling/processing is idempotent. A reminder is only marked
--   'sent' after successful delivery; external channels stay 'failed' with
--   "provider not configured" until Phase 16 / a provider is configured.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Categories (dynamic masters)
-- ---------------------------------------------------------------------------

create table if not exists public.academic_calendar_categories (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  category_name text not null check (length(btrim(category_name)) between 1 and 120),
  category_code text not null check (category_code ~ '^[A-Z][A-Z0-9_]*$'),
  description text,
  category_type text not null default 'academic'
    check (category_type in ('academic', 'administrative', 'general')),
  color_code text not null default '#2563eb' check (color_code ~ '^#[0-9A-Fa-f]{6}$'),
  icon text,
  is_system_default boolean not null default false,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists academic_calendar_categories_scope_key
  on public.academic_calendar_categories(
    university_id,
    coalesce(college_id, '00000000-0000-0000-0000-000000000000'::uuid),
    category_code
  );
create index if not exists academic_calendar_categories_university_idx
  on public.academic_calendar_categories(university_id, is_active, category_type);

-- ---------------------------------------------------------------------------
-- 2. Events (+ multi-college scope mapping)
-- ---------------------------------------------------------------------------

create table if not exists public.academic_calendar_events (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  department_id uuid references public.departments(id) on delete cascade,
  programme_id uuid references public.programmes(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete cascade,
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  semester_id uuid references public.semesters(id) on delete cascade,
  division_id uuid references public.divisions(id) on delete cascade,
  category_id uuid not null references public.academic_calendar_categories(id) on delete restrict,
  parent_event_id uuid references public.academic_calendar_events(id) on delete cascade,
  occurrence_date date,
  event_title text not null check (length(btrim(event_title)) between 1 and 200),
  event_description text,
  event_location text,
  start_date date not null,
  end_date date not null,
  start_time time,
  end_time time,
  is_all_day boolean not null default false,
  timezone text not null default 'Asia/Kolkata',
  is_recurring boolean not null default false,
  recurrence_rule jsonb not null default '{}'::jsonb,
  recurrence_end_date date,
  event_priority text not null default 'normal',
  event_status text not null default 'draft'
    check (event_status in ('draft', 'published', 'cancelled', 'completed')),
  visibility text not null default 'college'
    check (visibility in ('university', 'college', 'department', 'staff', 'students', 'public', 'personal')),
  approval_status text not null default 'not_required'
    check (approval_status in ('not_required', 'pending', 'approved', 'rejected', 'changes_requested')),
  created_by uuid not null references auth.users(id) on delete restrict,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date),
  check (start_time is null or end_time is null or end_date > start_date or end_time > start_time),
  check (not is_recurring or recurrence_end_date is not null or coalesce(recurrence_rule ->> 'count', '') <> ''),
  check (parent_event_id is null or occurrence_date is not null)
);
create index if not exists academic_calendar_events_university_range_idx
  on public.academic_calendar_events(university_id, start_date, end_date);
create index if not exists academic_calendar_events_college_range_idx
  on public.academic_calendar_events(college_id, start_date, end_date);
create index if not exists academic_calendar_events_scope_idx
  on public.academic_calendar_events(university_id, college_id, department_id, branch_id, semester_id, division_id);
create index if not exists academic_calendar_events_parent_idx
  on public.academic_calendar_events(parent_event_id, occurrence_date);
create index if not exists academic_calendar_events_approval_idx
  on public.academic_calendar_events(university_id, approval_status, event_status);

create table if not exists public.academic_calendar_event_colleges (
  event_id uuid not null references public.academic_calendar_events(id) on delete cascade,
  college_id uuid not null references public.colleges(id) on delete cascade,
  primary key (event_id, college_id)
);
create index if not exists academic_calendar_event_colleges_college_idx
  on public.academic_calendar_event_colleges(college_id);

-- ---------------------------------------------------------------------------
-- 3. Recipients, attachments, approvals, revisions, audit log
-- ---------------------------------------------------------------------------

create table if not exists public.academic_calendar_event_recipients (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.academic_calendar_events(id) on delete cascade,
  recipient_type text not null check (recipient_type in ('individual', 'role', 'department', 'college', 'group')),
  recipient_id uuid,
  recipient_label text,
  recipient_role text,
  delivery_status text not null default 'pending'
    check (delivery_status in ('pending', 'delivered', 'viewed', 'acknowledged')),
  viewed_at timestamptz,
  acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  check (
    (recipient_type = 'individual' and recipient_id is not null)
    or (recipient_type = 'role' and recipient_role is not null)
    or (recipient_type in ('department', 'college') and recipient_id is not null)
    or (recipient_type = 'group' and recipient_label is not null)
  )
);
create index if not exists academic_calendar_recipients_event_idx
  on public.academic_calendar_event_recipients(event_id);
create index if not exists academic_calendar_recipients_user_idx
  on public.academic_calendar_event_recipients(recipient_id, delivery_status);

create table if not exists public.academic_calendar_event_attachments (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.academic_calendar_events(id) on delete cascade,
  file_name text not null check (length(btrim(file_name)) between 1 and 255),
  storage_path text not null unique,
  mime_type text,
  file_size bigint check (file_size is null or file_size >= 0),
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.academic_calendar_event_approvals (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.academic_calendar_events(id) on delete cascade,
  reviewer_id uuid references auth.users(id) on delete set null,
  reviewer_role text,
  approval_status text not null default 'pending'
    check (approval_status in ('pending', 'approved', 'rejected', 'changes_requested')),
  remarks text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists academic_calendar_approvals_event_idx
  on public.academic_calendar_event_approvals(event_id, created_at desc);

create table if not exists public.academic_calendar_event_revisions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.academic_calendar_events(id) on delete cascade,
  version_number integer not null check (version_number > 0),
  previous_data jsonb,
  revised_data jsonb not null,
  revision_reason text,
  revised_by uuid references auth.users(id) on delete set null,
  revised_at timestamptz not null default now(),
  unique (event_id, version_number)
);

create table if not exists public.academic_calendar_events_log (
  id uuid primary key default gen_random_uuid(),
  event_id uuid references public.academic_calendar_events(id) on delete cascade,
  action_type text not null,
  old_value jsonb,
  new_value jsonb,
  remarks text,
  performed_by uuid references auth.users(id) on delete set null,
  performed_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
);
create index if not exists academic_calendar_events_log_event_idx
  on public.academic_calendar_events_log(event_id, performed_at desc);

-- ---------------------------------------------------------------------------
-- 4. Holidays, working days
-- ---------------------------------------------------------------------------

create table if not exists public.academic_calendar_holidays (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  department_id uuid references public.departments(id) on delete cascade,
  holiday_name text not null check (length(btrim(holiday_name)) between 1 and 160),
  holiday_type text not null default 'public'
    check (holiday_type in ('university', 'college', 'government', 'public', 'festival', 'optional', 'vacation', 'special_working_day', 'other')),
  start_date date not null,
  end_date date not null,
  description text,
  is_optional boolean not null default false,
  is_working_day_override boolean not null default false,
  is_published boolean not null default true,
  approval_status text not null default 'approved'
    check (approval_status in ('not_required', 'pending', 'approved', 'rejected')),
  created_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists academic_calendar_holidays_scope_idx
  on public.academic_calendar_holidays(university_id, college_id, start_date, end_date);

create table if not exists public.academic_calendar_working_days (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  academic_year_id uuid references public.academic_years(id) on delete cascade,
  day_of_week smallint not null check (day_of_week between 0 and 6),
  is_working_day boolean not null default true,
  working_hours_start time,
  working_hours_end time,
  effective_from date,
  effective_to date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (effective_to is null or effective_from is null or effective_to >= effective_from),
  check (working_hours_start is null or working_hours_end is null or working_hours_end > working_hours_start)
);
create unique index if not exists academic_calendar_working_days_scope_key
  on public.academic_calendar_working_days(
    university_id,
    coalesce(college_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(academic_year_id, '00000000-0000-0000-0000-000000000000'::uuid),
    day_of_week,
    coalesce(effective_from, date '1970-01-01')
  );

-- ---------------------------------------------------------------------------
-- 5. Reminder rules, reminders, delivery attempts
-- ---------------------------------------------------------------------------

create table if not exists public.academic_calendar_reminder_rules (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  category_id uuid references public.academic_calendar_categories(id) on delete cascade,
  reminder_name text not null check (length(btrim(reminder_name)) between 1 and 160),
  trigger_type text not null
    check (trigger_type in ('on_create', 'days_before', 'hours_before', 'on_day', 'specified_time', 'after_deadline', 'overdue_repeat')),
  days_before integer check (days_before is null or days_before >= 0),
  hours_before integer check (hours_before is null or hours_before >= 0),
  trigger_config jsonb not null default '{}'::jsonb,
  reminder_channel text not null default 'in_app'
    check (reminder_channel in ('in_app', 'email', 'sms', 'push')),
  target_roles text[] not null default '{}',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists academic_calendar_reminder_rules_scope_idx
  on public.academic_calendar_reminder_rules(university_id, college_id, category_id, is_active);

create table if not exists public.academic_calendar_reminders (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  event_id uuid references public.academic_calendar_events(id) on delete cascade,
  reminder_rule_id uuid references public.academic_calendar_reminder_rules(id) on delete set null,
  source_type text not null default 'event'
    check (source_type in ('event', 'assignment', 'lesson_plan', 'lesson_plan_session', 'leave', 'proxy', 'attendance', 'personal', 'custom')),
  source_id uuid,
  dedupe_key text not null,
  reminder_title text not null,
  reminder_message text,
  scheduled_at timestamptz not null,
  recipient_type text not null default 'user' check (recipient_type in ('user', 'role')),
  recipient_id uuid references auth.users(id) on delete cascade,
  channel text not null default 'in_app' check (channel in ('in_app', 'email', 'sms', 'push')),
  reminder_status text not null default 'scheduled'
    check (reminder_status in ('scheduled', 'processing', 'sent', 'failed', 'pending_retry', 'cancelled', 'read', 'acknowledged')),
  sent_at timestamptz,
  failure_reason text,
  retry_count integer not null default 0 check (retry_count >= 0),
  max_retries integer not null default 3 check (max_retries >= 0),
  read_at timestamptz,
  acknowledged_at timestamptz,
  snoozed_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists academic_calendar_reminders_dedupe_live_key
  on public.academic_calendar_reminders(dedupe_key)
  where reminder_status <> 'cancelled';
create index if not exists academic_calendar_reminders_due_idx
  on public.academic_calendar_reminders(scheduled_at, reminder_status)
  where reminder_status in ('scheduled', 'pending_retry');
create index if not exists academic_calendar_reminders_recipient_idx
  on public.academic_calendar_reminders(recipient_id, scheduled_at desc);
create index if not exists academic_calendar_reminders_event_idx
  on public.academic_calendar_reminders(event_id, scheduled_at);

create table if not exists public.academic_calendar_reminder_deliveries (
  id uuid primary key default gen_random_uuid(),
  reminder_id uuid not null references public.academic_calendar_reminders(id) on delete cascade,
  attempt_number integer not null check (attempt_number > 0),
  channel text not null,
  provider text,
  status text not null check (status in ('sent', 'failed')),
  response_message text,
  attempted_at timestamptz not null default now()
);
create index if not exists academic_calendar_deliveries_reminder_idx
  on public.academic_calendar_reminder_deliveries(reminder_id, attempt_number);

-- ---------------------------------------------------------------------------
-- 6. Settings (dynamic configuration)
-- ---------------------------------------------------------------------------

create table if not exists public.academic_calendar_settings (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  setting_key text not null check (length(btrim(setting_key)) between 1 and 80),
  setting_value jsonb not null default 'null'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists academic_calendar_settings_scope_key
  on public.academic_calendar_settings(
    university_id,
    coalesce(college_id, '00000000-0000-0000-0000-000000000000'::uuid),
    setting_key
  );

-- ---------------------------------------------------------------------------
-- 7. updated_at touch triggers + append-only guards
-- ---------------------------------------------------------------------------

create or replace function public.cal_touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'academic_calendar_categories','academic_calendar_events','academic_calendar_holidays',
    'academic_calendar_working_days','academic_calendar_reminder_rules','academic_calendar_reminders',
    'academic_calendar_settings']
  loop
    execute format('drop trigger if exists %I_touch on public.%I;', t, t);
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.cal_touch_updated_at();', t, t);
  end loop;
end $$;

create or replace function public.cal_prevent_append_only_mutation()
returns trigger language plpgsql as $$
begin raise exception '% is append-only', tg_table_name using errcode = '42501'; end $$;

drop trigger if exists academic_calendar_events_log_no_mutation on public.academic_calendar_events_log;
create trigger academic_calendar_events_log_no_mutation
  before update or delete on public.academic_calendar_events_log
  for each row execute function public.cal_prevent_append_only_mutation();
drop trigger if exists academic_calendar_revisions_no_mutation on public.academic_calendar_event_revisions;
create trigger academic_calendar_revisions_no_mutation
  before update or delete on public.academic_calendar_event_revisions
  for each row execute function public.cal_prevent_append_only_mutation();
drop trigger if exists academic_calendar_deliveries_no_mutation on public.academic_calendar_reminder_deliveries;
create trigger academic_calendar_deliveries_no_mutation
  before update or delete on public.academic_calendar_reminder_deliveries
  for each row execute function public.cal_prevent_append_only_mutation();

-- ---------------------------------------------------------------------------
-- 8. Authorization helpers (security definer; used by RLS + RPCs)
-- ---------------------------------------------------------------------------

create or replace function public.cal_actor_roles(p_university_id uuid)
returns table (role text, college_id uuid, department_id uuid)
language sql stable security definer set search_path = ''
as $$
  select ur.role::text, ur.college_id, ur.department_id
  from public.user_roles ur
  where ur.user_id = (select auth.uid())
    and ur.is_active
    and ur.university_id = p_university_id
    and (ur.expires_at is null or ur.expires_at > now());
$$;

create or replace function public.cal_is_university_admin(p_university_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.cal_actor_roles(p_university_id) r where r.role = 'university_admin'); $$;

create or replace function public.cal_setting(
  p_university_id uuid, p_college_id uuid, p_key text, p_default jsonb default 'null'::jsonb)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select s.setting_value from public.academic_calendar_settings s
      where s.university_id = p_university_id and s.is_active
        and s.setting_key = p_key
        and (s.college_id is not distinct from p_college_id or s.college_id is null)
      order by (s.college_id is not null) desc limit 1),
    p_default);
$$;

-- Student scope from the Phase 5 students row linked to the auth user.
create or replace function public.cal_student_scope()
returns table (college_id uuid, branch_id uuid, semester_id uuid, division_id uuid, department_id uuid)
language sql stable security definer set search_path = ''
as $$
  select s.college_id, s.branch_id, s.current_semester_id, s.current_division_id, s.department_id
  from public.students s
  where s.profile_id = (select auth.uid()) and s.is_active
  limit 1;
$$;

-- Does the actor hold a role covering this (college, department) scope?
create or replace function public.cal_has_scope(
  p_university_id uuid, p_college_id uuid, p_department_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.cal_actor_roles(p_university_id) r
    where r.role = 'university_admin'
       or (r.role = 'principal' and (p_college_id is null or r.college_id = p_college_id))
       or (r.role in ('hod', 'faculty')
           and (p_college_id is null or r.college_id = p_college_id)
           and (p_department_id is null or r.department_id = p_department_id))
       or (r.role = 'student' and (p_college_id is null or r.college_id = p_college_id))
  );
$$;

-- Colleges an event applies to: explicit mapping, else its college_id (null = university-wide).
create or replace function public.cal_event_college_ids(p_event_id uuid)
returns uuid[] language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select array_agg(c.college_id) from public.academic_calendar_event_colleges c where c.event_id = p_event_id),
    (select case when e.college_id is null then '{}'::uuid[] else array[e.college_id] end
       from public.academic_calendar_events e where e.id = p_event_id),
    '{}'::uuid[]);
$$;

create or replace function public.cal_event_visible(p_event_id uuid)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare
  e public.academic_calendar_events%rowtype;
  v_roles text[];
  v_colleges uuid[];
  s record;
  is_staff boolean;
  is_student boolean;
begin
  select * into e from public.academic_calendar_events where id = p_event_id;
  if not found then return false; end if;
  if e.created_by = (select auth.uid()) then return true; end if;
  if public.cal_is_university_admin(e.university_id) then return true; end if;
  -- Scope managers always see their own-scope events (incl. pending approvals).
  if exists (
    select 1 from public.cal_actor_roles(e.university_id) r
    where (r.role = 'principal'
           and (e.college_id = r.college_id or e.college_id is null
                or r.college_id = any (public.cal_event_college_ids(e.id))))
       or (r.role = 'hod' and r.college_id = coalesce(e.college_id, r.college_id)
           and (e.department_id is null or e.department_id = r.department_id))
  ) then return true; end if;

  -- Everyone else: only published events.
  if e.event_status <> 'published' then return false; end if;
  if e.approval_status not in ('approved', 'not_required') then return false; end if;
  if e.visibility = 'personal' then return false; end if;

  select array_agg(distinct r.role) into v_roles from public.cal_actor_roles(e.university_id) r;
  if v_roles is null then return false; end if;
  is_staff := v_roles && array['principal', 'hod', 'faculty'];
  is_student := 'student' = any (v_roles);
  v_colleges := public.cal_event_college_ids(e.id);

  if is_student and not is_staff then
    if e.visibility in ('staff', 'department') then return false; end if;
    select * into s from public.cal_student_scope() limit 1;
    if e.college_id is not null
       and not (e.college_id = any (v_colleges))
       and coalesce(s.college_id, '00000000-0000-0000-0000-000000000000'::uuid) <> e.college_id
       and not (cardinality(v_colleges) > 0 and coalesce(s.college_id, '00000000-0000-0000-0000-000000000000'::uuid) = any (v_colleges))
    then return false; end if;
    if e.branch_id is not null and s.branch_id is distinct from e.branch_id then return false; end if;
    if e.semester_id is not null and s.semester_id is distinct from e.semester_id then return false; end if;
    if e.division_id is not null and s.division_id is distinct from e.division_id then return false; end if;
    return true;
  end if;

  if is_staff then
    -- Staff must belong to a targeted college (or the event is university-wide).
    if cardinality(v_colleges) > 0 then
      return exists (
        select 1 from public.cal_actor_roles(e.university_id) r
        where r.role in ('principal', 'hod', 'faculty') and r.college_id = any (v_colleges));
    end if;
    if e.college_id is not null then
      return exists (
        select 1 from public.cal_actor_roles(e.university_id) r
        where r.role in ('principal', 'hod', 'faculty') and r.college_id = e.college_id);
    end if;
    return true;
  end if;
  return false;
end $$;

create or replace function public.cal_can_manage_event(p_event_id uuid)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare e public.academic_calendar_events%rowtype;
begin
  select * into e from public.academic_calendar_events where id = p_event_id;
  if not found then return false; end if;
  if e.created_by = (select auth.uid()) then return true; end if;
  if public.cal_is_university_admin(e.university_id) then return true; end if;
  return exists (
    select 1 from public.cal_actor_roles(e.university_id) r
    where (r.role = 'principal' and (e.college_id = r.college_id or r.college_id = any (public.cal_event_college_ids(e.id))))
       or (r.role = 'hod' and e.college_id = coalesce(e.college_id, r.college_id)
           and (e.department_id is null or e.department_id = r.department_id)));
end $$;

create or replace function public.cal_can_approve_event(p_event_id uuid)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare
  e public.academic_calendar_events%rowtype;
  v_workflow jsonb;
  v_approver text;
begin
  select * into e from public.academic_calendar_events where id = p_event_id;
  if not found or e.approval_status <> 'pending' then return false; end if;
  v_workflow := public.cal_setting(e.university_id, e.college_id, 'approval_workflow',
    '{"principal":"university_admin","hod":"principal","faculty":"principal"}'::jsonb);
  select r.role::text into v_approver
  from public.user_roles r
  where r.user_id = e.created_by and r.university_id = e.university_id and r.is_active
  order by r.created_at desc limit 1;
  v_approver := coalesce(v_workflow ->> coalesce(v_approver, 'hod'), 'university_admin');
  return exists (
    select 1 from public.cal_actor_roles(e.university_id) r
    where r.role = v_approver
      and (r.role = 'university_admin'
           or r.college_id = coalesce(e.college_id, r.college_id)
           or r.college_id = any (public.cal_event_college_ids(e.id))));
end $$;

-- ---------------------------------------------------------------------------
-- 9. Seed dynamic masters per university (categories, rules, settings)
-- ---------------------------------------------------------------------------

create or replace function public.seed_academic_calendar_masters(p_university_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  cat record;
  v_cat_id uuid;
begin
  for cat in
    select * from (values
      ('Semester Start','SEMESTER_START','academic','#16a34a'),
      ('Semester End','SEMESTER_END','academic','#15803d'),
      ('Academic Session','ACADEMIC_SESSION','academic','#2563eb'),
      ('Internal Examination','INTERNAL_EXAMINATION','academic','#dc2626'),
      ('External Examination','EXTERNAL_EXAMINATION','academic','#b91c1c'),
      ('Practical Examination','PRACTICAL_EXAMINATION','academic','#991b1b'),
      ('Viva','VIVA','academic','#be123c'),
      ('Result Declaration','RESULT_DECLARATION','academic','#7c3aed'),
      ('Admission Schedule','ADMISSION_SCHEDULE','academic','#0891b2'),
      ('Registration Deadline','REGISTRATION_DEADLINE','academic','#0e7490'),
      ('Enrollment Deadline','ENROLLMENT_DEADLINE','academic','#155e75'),
      ('Assignment Deadline','ASSIGNMENT_DEADLINE','academic','#d97706'),
      ('Lesson Plan Submission','LESSON_PLAN_SUBMISSION','academic','#65a30d'),
      ('Attendance Submission','ATTENDANCE_SUBMISSION','academic','#059669'),
      ('Syllabus Completion Deadline','SYLLABUS_COMPLETION_DEADLINE','academic','#4d7c0f'),
      ('Faculty Meeting','FACULTY_MEETING','administrative','#475569'),
      ('HOD Meeting','HOD_MEETING','administrative','#334155'),
      ('Principal Meeting','PRINCIPAL_MEETING','administrative','#1e293b'),
      ('University Meeting','UNIVERSITY_MEETING','administrative','#0f172a'),
      ('Staff Development Programme','STAFF_DEVELOPMENT_PROGRAMME','administrative','#0369a1'),
      ('Workshop','WORKSHOP','administrative','#0284c7'),
      ('Seminar','SEMINAR','administrative','#38bdf8'),
      ('Training','TRAINING','administrative','#0ea5e9'),
      ('Accreditation Activity','ACCREDITATION_ACTIVITY','administrative','#6d28d9'),
      ('Committee Meeting','COMMITTEE_MEETING','administrative','#5b21b6'),
      ('Inspection','INSPECTION','administrative','#4c1d95'),
      ('Administrative Other','ADMINISTRATIVE_OTHER','administrative','#64748b'),
      ('Public Holiday','PUBLIC_HOLIDAY','general','#b45309'),
      ('College Holiday','COLLEGE_HOLIDAY','general','#92400e'),
      ('Vacation','VACATION','general','#a16207'),
      ('Festival','FESTIVAL','general','#c026d3'),
      ('Sports Day','SPORTS_DAY','general','#16a34a'),
      ('Annual Day','ANNUAL_DAY','general','#db2777'),
      ('Cultural Event','CULTURAL_EVENT','general','#e11d48'),
      ('Student Activity','STUDENT_ACTIVITY','general','#9333ea'),
      ('Parent Meeting','PARENT_MEETING','general','#7e22ce'),
      ('General Other','GENERAL_OTHER','general','#737373')
    ) as t(category_name, category_code, category_type, color_code)
  loop
    insert into public.academic_calendar_categories
      (university_id, category_name, category_code, category_type, color_code, is_system_default)
    values (p_university_id, cat.category_name, cat.category_code, cat.category_type, cat.color_code, true)
    on conflict do nothing;
  end loop;

  insert into public.academic_calendar_settings (university_id, setting_key, setting_value) values
    (p_university_id, 'timezone', '"Asia/Kolkata"'),
    (p_university_id, 'week_start_day', '1'),
    (p_university_id, 'weekly_off_days', '[0]'),
    (p_university_id, 'default_working_days', '[1,2,3,4,5,6]'),
    (p_university_id, 'approval_workflow', '{"principal":"university_admin","hod":"principal","faculty":"principal"}'),
    (p_university_id, 'personal_reminders_enabled', 'true'),
    (p_university_id, 'external_providers', '{"email":false,"sms":false,"push":false}'),
    (p_university_id, 'max_reminder_retries', '3'),
    (p_university_id, 'recurrence_max_occurrences', '500'),
    (p_university_id, 'recurrence_window_days', '366'),
    (p_university_id, 'reminder_scheduling_window_days', '366'),
    (p_university_id, 'event_priorities', '["low","normal","high","critical"]'),
    (p_university_id, 'reminder_channels', '["in_app","email","sms","push"]'),
    (p_university_id, 'calendar_formats', '["month","week","day","agenda","list","year"]')
  on conflict do nothing;

  -- Default reminder rules (admins can edit/deactivate or add custom ones).
  for cat in select id, category_code from public.academic_calendar_categories
             where university_id = p_university_id and college_id is null loop
    if cat.category_code in ('INTERNAL_EXAMINATION','EXTERNAL_EXAMINATION','PRACTICAL_EXAMINATION','VIVA') then
      insert into public.academic_calendar_reminder_rules (university_id, category_id, reminder_name, trigger_type, days_before, target_roles)
      values (p_university_id, cat.id, cat.category_code || '_7D_BEFORE', 'days_before', 7, array['hod','faculty','student']),
             (p_university_id, cat.id, cat.category_code || '_3D_BEFORE', 'days_before', 3, array['hod','faculty','student']),
             (p_university_id, cat.id, cat.category_code || '_1D_BEFORE', 'days_before', 1, array['hod','faculty','student']),
             (p_university_id, cat.id, cat.category_code || '_ON_DAY', 'on_day', null, array['hod','faculty','student'])
      on conflict do nothing;
    elsif cat.category_code in ('ASSIGNMENT_DEADLINE','LESSON_PLAN_SUBMISSION','SYLLABUS_COMPLETION_DEADLINE','REGISTRATION_DEADLINE','ENROLLMENT_DEADLINE') then
      insert into public.academic_calendar_reminder_rules (university_id, category_id, reminder_name, trigger_type, days_before, target_roles)
      values (p_university_id, cat.id, cat.category_code || '_3D_BEFORE', 'days_before', 3, array['hod','faculty']),
             (p_university_id, cat.id, cat.category_code || '_1D_BEFORE', 'days_before', 1, array['hod','faculty']),
             (p_university_id, cat.id, cat.category_code || '_ON_DAY', 'on_day', null, array['hod','faculty'])
      on conflict do nothing;
    elsif cat.category_code = 'ATTENDANCE_SUBMISSION' then
      insert into public.academic_calendar_reminder_rules (university_id, category_id, reminder_name, trigger_type, hours_before, target_roles)
      values (p_university_id, cat.id, 'ATTENDANCE_2H_BEFORE', 'hours_before', 2, array['faculty'])
      on conflict do nothing;
    end if;
  end loop;

  insert into public.academic_calendar_reminder_rules (university_id, reminder_name, trigger_type, days_before, target_roles)
  values (p_university_id, 'GENERIC_1D_BEFORE', 'days_before', 1, array['principal','hod','faculty']),
         (p_university_id, 'GENERIC_ON_DAY', 'on_day', null, array['principal','hod','faculty']),
         (p_university_id, 'ON_CREATE_ANNOUNCEMENT', 'on_create', null, array['principal','hod','faculty','student'])
  on conflict do nothing;
end $$;

do $$ begin
  perform public.seed_academic_calendar_masters(id) from public.universities;
exception when others then null; end $$;

create or replace function public.seed_academic_calendar_masters_trigger()
returns trigger language plpgsql security definer set search_path = ''
as $$ begin perform public.seed_academic_calendar_masters(new.id); return new; end $$;
drop trigger if exists universities_calendar_seed on public.universities;
create trigger universities_calendar_seed after insert on public.universities
  for each row execute function public.seed_academic_calendar_masters_trigger();

-- ---------------------------------------------------------------------------
-- 10. Audit log helper + reminder scheduling engine
-- ---------------------------------------------------------------------------

create or replace function public.cal_log_event(
  p_event_id uuid, p_action text, p_old jsonb default null, p_new jsonb default null,
  p_remarks text default null, p_metadata jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = ''
as $$ begin
  insert into public.academic_calendar_events_log (event_id, action_type, old_value, new_value, remarks, performed_by, metadata)
  values (p_event_id, p_action, p_old, p_new, p_remarks, (select auth.uid()), p_metadata);
end $$;

create or replace function public.cal_event_anchor(p_event_id uuid)
returns timestamptz language sql stable security definer set search_path = ''
as $$ select ((e.start_date + coalesce(e.start_time, time '08:00')) at time zone e.timezone)
     from public.academic_calendar_events e where e.id = p_event_id; $$;

-- Materialise reminders. actor must manage the event (or be service_role).
-- Existing unsent reminders for the event are cancelled first, then the
-- dedupe_key unique partial index makes re-runs idempotent.
create or replace function public.cal_schedule_event_reminders(p_event_id uuid)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  e public.academic_calendar_events%rowtype;
  rule record;
  v_anchor timestamptz;
  v_end_anchor timestamptz;
  v_when timestamptz;
  v_occurrence date;
  v_count integer := 0;
  v_occurrences int;
  v_recipient record;
  v_max_retries int;
  v_window_days int;
  v_limit_date date;
begin
  select * into e from public.academic_calendar_events where id = p_event_id;
  if not found then raise exception 'Event not found' using errcode = 'P0002'; end if;
  if (select auth.uid()) is not null and not public.cal_can_manage_event(p_event_id) then
    raise exception 'Not permitted to schedule reminders for this event' using errcode = '42501';
  end if;
  if e.event_status = 'cancelled' or e.approval_status in ('rejected', 'pending', 'changes_requested') then
    return 0;
  end if;

  update public.academic_calendar_reminders
     set reminder_status = 'cancelled', updated_at = now()
   where event_id = p_event_id
     and reminder_status in ('scheduled', 'pending_retry', 'processing');

  v_max_retries := coalesce((public.cal_setting(e.university_id, e.college_id, 'max_reminder_retries', '3')::text)::int, 3);
  v_window_days := coalesce((public.cal_setting(e.university_id, e.college_id, 'reminder_scheduling_window_days', '366')::text)::int, 366);
  v_limit_date := least(
    coalesce(e.recurrence_end_date, nullif(e.recurrence_rule ->> 'until', '')::date,
             (now() at time zone e.timezone)::date + v_window_days),
    (now() at time zone e.timezone)::date + v_window_days);

  for rule in
    select * from public.academic_calendar_reminder_rules r
    where r.university_id = e.university_id and r.is_active
      and (r.college_id is null or r.college_id = e.college_id
           or r.college_id = any (public.cal_event_college_ids(e.id)))
      and (r.category_id is null or r.category_id = e.category_id)
  loop
    v_occurrences := 0;
    v_occurrence := e.start_date;
    while v_occurrence <= v_limit_date and v_occurrences < 500
      and ((e.recurrence_rule ->> 'count') is null or v_occurrences < (e.recurrence_rule ->> 'count')::int) loop
      v_occurrences := v_occurrences + 1;
      -- Skip dates overridden by a "this occurrence only" exception.
      if exists (select 1 from public.academic_calendar_events x
                 where x.parent_event_id = e.id and x.occurrence_date = v_occurrence) then
        v_occurrence := public.cal_next_occurrence(e, v_occurrence);
        continue;
      end if;
      v_anchor := ((v_occurrence + coalesce(e.start_time, time '08:00')) at time zone e.timezone);
      v_end_anchor := ((v_occurrence + (e.end_date - e.start_date) + coalesce(e.end_time, time '17:00')) at time zone e.timezone);
      v_when := case rule.trigger_type
        when 'on_create' then now()
        when 'days_before' then v_anchor - make_interval(days => coalesce(rule.days_before, 0))
        when 'hours_before' then v_anchor - make_interval(hours => coalesce(rule.hours_before, 0))
        when 'on_day' then v_anchor
        when 'specified_time' then ((v_occurrence + coalesce((rule.trigger_config ->> 'time_of_day')::time, time '08:00')) at time zone e.timezone)
        when 'after_deadline' then v_end_anchor + make_interval(days => coalesce(rule.days_before, 0))
        when 'overdue_repeat' then v_end_anchor + make_interval(days => coalesce(rule.days_before, 0))
        else v_anchor end;
      if rule.trigger_type = 'overdue_repeat' then
        declare k int := 0; v_repeat int := coalesce((rule.trigger_config ->> 'repeat_every_days')::int, 1);
        begin
          while v_when <= now() + make_interval(days => 30) and k < 30 loop
            insert into public.academic_calendar_reminders
              (university_id, college_id, event_id, reminder_rule_id, source_type, source_id, dedupe_key,
               reminder_title, reminder_message, scheduled_at, recipient_type, recipient_id, channel, max_retries)
            select e.university_id, e.college_id, e.id, rule.id, 'event', e.id,
                   'evt:' || e.id || ':' || rule.id || ':' || u.user_id || ':' || rule.reminder_channel || ':' || to_char(v_when at time zone e.timezone, 'YYYYMMDDHH24MISS'),
                   e.event_title, 'Overdue: ' || e.event_title, greatest(v_when, now()), 'user', u.user_id, rule.reminder_channel, v_max_retries
            from public.cal_reminder_recipients(e.id, rule.id) u
            on conflict do nothing;
            v_when := v_when + make_interval(days => v_repeat); k := k + 1;
          end loop;
        end;
      elsif v_when <= v_anchor + make_interval(days => 7) then
        insert into public.academic_calendar_reminders
          (university_id, college_id, event_id, reminder_rule_id, source_type, source_id, dedupe_key,
           reminder_title, reminder_message, scheduled_at, recipient_type, recipient_id, channel, max_retries)
        select e.university_id, e.college_id, e.id, rule.id, 'event', e.id,
               'evt:' || e.id || ':' || rule.id || ':' || u.user_id || ':' || rule.reminder_channel || ':' || to_char(greatest(v_when, now()) at time zone e.timezone, 'YYYYMMDDHH24MISS'),
               e.event_title, e.event_title, greatest(v_when, now()), 'user', u.user_id, rule.reminder_channel, v_max_retries
        from public.cal_reminder_recipients(e.id, rule.id) u
        on conflict do nothing;
      end if;
      v_occurrence := public.cal_next_occurrence(e, v_occurrence);
    end loop;
  end loop;

  select count(*) into v_count from public.academic_calendar_reminders
   where event_id = p_event_id and reminder_status in ('scheduled', 'pending_retry');
  return v_count;
end $$;

create or replace function public.cal_next_occurrence(
  p_event public.academic_calendar_events, p_current date)
returns date language plpgsql immutable as $$
declare
  v_rule jsonb := p_event.recurrence_rule;
  v_freq text := coalesce(v_rule ->> 'freq', 'weekly');
  v_interval int := greatest(coalesce((v_rule ->> 'interval')::int, 1), 1);
  v_next date;
  v_byday int[];
  d int;
begin
  if not p_event.is_recurring then return p_event.end_date + 1; end if;
  case v_freq
    when 'daily' then v_next := p_current + v_interval;
    when 'weekly' then
      select array_agg(x::int) into v_byday from jsonb_array_elements_text(coalesce(v_rule -> 'byday', '[]'::jsonb)) x;
      if v_byday is null or coalesce(cardinality(v_byday), 0) = 0 then
        v_next := p_current + 7 * v_interval;
      else
        v_next := null;
        for d in 1..7 loop
          if (extract(dow from (p_current + d))::int) = any (v_byday) then v_next := p_current + d; exit; end if;
        end loop;
        if v_next is null then v_next := p_current + 7 * v_interval; end if;
      end if;
    when 'monthly' then
      -- Anchor on the series start day (Jan 31 -> Feb 28 -> Mar 31, no drift).
      v_next := (date_trunc('month', p_current) + (v_interval || ' month')::interval
                 + (extract(day from p_event.start_date)::int - 1) * interval '1 day')::date;
      v_next := least(v_next, (date_trunc('month', v_next) + interval '1 month - 1 day')::date);
    when 'yearly' then
      v_next := (p_current + (v_interval || ' year')::interval)::date;
      if extract(month from v_next)::int <> extract(month from p_current)::int then
        v_next := (date_trunc('year', v_next) + interval '1 year - 1 day')::date;
      end if;
    else v_next := p_current + 7 * v_interval;
  end case;
  if (v_rule ->> 'until') is not null and v_next > (v_rule ->> 'until')::date then
    return p_event.end_date + 1;
  end if;
  return v_next;
end $$;

create or replace function public.cal_reminder_recipients(p_event_id uuid, p_rule_id uuid)
returns table (user_id uuid)
language plpgsql stable security definer set search_path = ''
as $$
declare
  p_event public.academic_calendar_events%rowtype;
  p_rule public.academic_calendar_reminder_rules%rowtype;
  v_colleges uuid[];
  v_roles text[];
begin
  select * into p_event from public.academic_calendar_events where id = p_event_id;
  select * into p_rule from public.academic_calendar_reminder_rules where id = p_rule_id;
  v_colleges := public.cal_event_college_ids(p_event.id);
  v_roles := p_rule.target_roles;
  if p_event.visibility = 'personal' then
    return query select p_event.created_by;
    return;
  end if;
  -- Explicit individual recipients always receive reminders.
  return query
    select distinct r.recipient_id from public.academic_calendar_event_recipients r
    where r.event_id = p_event.id and r.recipient_type = 'individual' and r.recipient_id is not null;
  -- Role/department/college recipients expand to users in scope.
  return query
    select distinct ur.user_id from public.user_roles ur
    join public.academic_calendar_event_recipients r
      on r.event_id = p_event.id
     and ((r.recipient_type = 'role' and ur.role::text = r.recipient_role)
          or (r.recipient_type = 'department' and ur.department_id = r.recipient_id)
          or (r.recipient_type = 'college' and ur.college_id = r.recipient_id))
    where ur.university_id = p_event.university_id and ur.is_active
      and (ur.expires_at is null or ur.expires_at > now());
  if exists (select 1 from public.academic_calendar_event_recipients r where r.event_id = p_event.id) then
    return;
  end if;
  -- Default: rule target roles (or visibility-based defaults), scope-limited.
  if coalesce(cardinality(v_roles), 0) = 0 then
    v_roles := case when p_event.visibility = 'staff'
      then array['principal','hod','faculty']
      else array['principal','hod','faculty','student'] end;
  end if;
  if p_event.visibility = 'staff' then
    v_roles := array_remove(v_roles, 'student');
  end if;
  return query
    select distinct ur.user_id from public.user_roles ur
    where ur.university_id = p_event.university_id and ur.is_active
      and (ur.expires_at is null or ur.expires_at > now())
      and ur.role::text = any (v_roles)
      and (cardinality(v_colleges) = 0
           or ur.college_id is null or ur.college_id = any (v_colleges)
           or ur.college_id = p_event.college_id)
      and (p_event.department_id is null or ur.department_id is null or ur.department_id = p_event.department_id)
      and (p_event.branch_id is null or ur.role::text <> 'student' or exists (
            select 1 from public.students s where s.profile_id = ur.user_id and s.branch_id = p_event.branch_id))
    order by ur.user_id;
end $$;

-- ---------------------------------------------------------------------------
-- 11. Event RPCs: create / update / cancel / approve / recurrence edits
-- ---------------------------------------------------------------------------

create or replace function public.cal_assert_event_scope(
  p_university_id uuid, p_college_id uuid, p_department_id uuid,
  p_college_ids uuid[], p_visibility text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_actor record;
  v_roles text[];
begin
  select array_agg(distinct r.role) into v_roles from public.cal_actor_roles(p_university_id) r;
  if v_roles is null then raise exception 'No active role in this university' using errcode = '42501'; end if;

  if p_visibility = 'personal' then
    if 'university_admin' = any (v_roles) or 'principal' = any (v_roles)
       or 'hod' = any (v_roles) or 'faculty' = any (v_roles) then
      return coalesce(v_roles[1], 'faculty');
    end if;
    raise exception 'Students cannot create calendar events' using errcode = '42501';
  end if;

  if 'student' = any (v_roles) and not (v_roles && array['university_admin','principal','hod','faculty']) then
    raise exception 'Students cannot create official calendar events' using errcode = '42501';
  end if;

  if 'university_admin' = any (v_roles) then return 'university_admin'; end if;

  if 'principal' = any (v_roles) then
    select * into v_actor from public.cal_actor_roles(p_university_id) r
     where r.role = 'principal' order by r.college_id limit 1;
    if p_college_id is not null and p_college_id <> v_actor.college_id then
      raise exception 'Principals can only create events in their own college' using errcode = '42501';
    end if;
    if exists (select 1 from unnest(coalesce(p_college_ids, '{}'::uuid[])) c where c <> v_actor.college_id) then
      raise exception 'Principals can only create events in their own college' using errcode = '42501';
    end if;
    return 'principal';
  end if;

  if 'hod' = any (v_roles) then
    select * into v_actor from public.cal_actor_roles(p_university_id) r
     where r.role = 'hod' limit 1;
    if p_college_id is not null and p_college_id <> v_actor.college_id then
      raise exception 'HODs can only create events in their own college' using errcode = '42501';
    end if;
    if p_department_id is not null and p_department_id <> v_actor.department_id then
      raise exception 'HODs can only create events in their own department' using errcode = '42501';
    end if;
    if coalesce(cardinality(p_college_ids), 0) > 1 then
      raise exception 'HODs cannot create multi-college events' using errcode = '42501';
    end if;
    return 'hod';
  end if;

  raise exception 'Faculty can only create personal calendar events' using errcode = '42501';
end $$;

create or replace function public.create_academic_calendar_event(p_payload jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  e public.academic_calendar_events%rowtype;
  v_actor_role text;
  v_workflow jsonb;
  v_approver text;
  v_created jsonb;
  rec record;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  v_actor_role := public.cal_assert_event_scope(
    (p_payload ->> 'university_id')::uuid,
    nullif(p_payload ->> 'college_id', '')::uuid,
    nullif(p_payload ->> 'department_id', '')::uuid,
    case when jsonb_typeof(p_payload -> 'college_ids') = 'array'
      then array(select (x)::uuid from jsonb_array_elements_text(p_payload -> 'college_ids') x) else '{}'::uuid[] end,
    coalesce(p_payload ->> 'visibility', 'college'));

  -- Scope normalisation for non-admin actors.
  if v_actor_role in ('principal', 'hod', 'faculty') then
    select r.college_id, r.department_id into e.college_id, e.department_id
    from public.cal_actor_roles((p_payload ->> 'university_id')::uuid) r
    where r.role = v_actor_role limit 1;
    if v_actor_role = 'hod' and coalesce(p_payload ->> 'visibility', 'college') <> 'personal'
       and nullif(p_payload ->> 'department_id', '') is null then
      e.department_id := (select r.department_id from public.cal_actor_roles((p_payload ->> 'university_id')::uuid) r where r.role = 'hod' limit 1);
    end if;
  end if;

  v_workflow := public.cal_setting((p_payload ->> 'university_id')::uuid, e.college_id, 'approval_workflow',
    '{"principal":"university_admin","hod":"principal","faculty":"principal"}'::jsonb);
  v_approver := v_workflow ->> v_actor_role;

  insert into public.academic_calendar_events as ev (
    university_id, college_id, department_id, programme_id, branch_id, academic_year_id,
    semester_id, division_id, category_id, event_title, event_description, event_location,
    start_date, end_date, start_time, end_time, is_all_day, timezone, is_recurring,
    recurrence_rule, recurrence_end_date, event_priority, event_status, visibility,
    approval_status, created_by)
  values (
    (p_payload ->> 'university_id')::uuid,
    coalesce(e.college_id, nullif(p_payload ->> 'college_id', '')::uuid),
    coalesce(e.department_id, nullif(p_payload ->> 'department_id', '')::uuid),
    nullif(p_payload ->> 'programme_id', '')::uuid,
    nullif(p_payload ->> 'branch_id', '')::uuid,
    (p_payload ->> 'academic_year_id')::uuid,
    nullif(p_payload ->> 'semester_id', '')::uuid,
    nullif(p_payload ->> 'division_id', '')::uuid,
    (p_payload ->> 'category_id')::uuid,
    p_payload ->> 'event_title',
    nullif(p_payload ->> 'event_description', ''),
    nullif(p_payload ->> 'event_location', ''),
    (p_payload ->> 'start_date')::date,
    (p_payload ->> 'end_date')::date,
    nullif(p_payload ->> 'start_time', '')::time,
    nullif(p_payload ->> 'end_time', '')::time,
    coalesce((p_payload ->> 'is_all_day')::boolean, false),
    coalesce(nullif(p_payload ->> 'timezone', ''), public.cal_setting((p_payload ->> 'university_id')::uuid, e.college_id, 'timezone', '"Asia/Kolkata"') #>> '{}'),
    coalesce((p_payload ->> 'is_recurring')::boolean, false),
    coalesce(p_payload -> 'recurrence_rule', '{}'::jsonb),
    nullif(p_payload ->> 'recurrence_end_date', '')::date,
    coalesce(nullif(p_payload ->> 'event_priority', ''), 'normal'),
    case when coalesce(v_approver, '') = '' or v_actor_role = 'university_admin'
         or coalesce(p_payload ->> 'visibility', 'college') = 'personal'
         then 'published' else 'draft' end,
    coalesce(p_payload ->> 'visibility', 'college'),
    case when coalesce(v_approver, '') = '' or v_actor_role = 'university_admin'
         or coalesce(p_payload ->> 'visibility', 'college') = 'personal'
         then 'not_required' else 'pending' end,
    (select auth.uid()))
  returning * into e;

  if jsonb_typeof(p_payload -> 'college_ids') = 'array' then
    insert into public.academic_calendar_event_colleges (event_id, college_id)
    select e.id, (x)::uuid from jsonb_array_elements_text(p_payload -> 'college_ids') x
    on conflict do nothing;
  end if;
  if e.college_id is not null then
    insert into public.academic_calendar_event_colleges (event_id, college_id) values (e.id, e.college_id)
    on conflict do nothing;
  end if;

  if jsonb_typeof(p_payload -> 'recipients') = 'array' then
    for rec in select * from jsonb_to_recordset(p_payload -> 'recipients')
      as r(recipient_type text, recipient_id uuid, recipient_label text, recipient_role text) loop
      insert into public.academic_calendar_event_recipients (event_id, recipient_type, recipient_id, recipient_label, recipient_role)
      values (e.id, rec.recipient_type, rec.recipient_id, rec.recipient_label, rec.recipient_role);
    end loop;
  end if;

  if e.approval_status = 'pending' then
    insert into public.academic_calendar_event_approvals (event_id, reviewer_role, approval_status)
    values (e.id, v_approver, 'pending');
  end if;

  v_created := to_jsonb(e);
  insert into public.academic_calendar_event_revisions (event_id, version_number, revised_data, revised_by)
  values (e.id, 1, v_created, (select auth.uid()));
  perform public.cal_log_event(e.id, 'created', null, v_created);
  perform public.cal_schedule_event_reminders(e.id);
  return e.id;
end $$;
grant execute on function public.create_academic_calendar_event(jsonb) to authenticated;

create or replace function public.update_academic_calendar_event(p_payload jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  e public.academic_calendar_events%rowtype;
  v_old jsonb;
  v_new jsonb;
  v_version int;
  v_dates_changed boolean;
begin
  select * into e from public.academic_calendar_events where id = (p_payload ->> 'id')::uuid for update;
  if not found then raise exception 'Event not found' using errcode = 'P0002'; end if;
  if not public.cal_can_manage_event(e.id) then
    raise exception 'Not permitted to modify this event' using errcode = '42501';
  end if;
  if e.parent_event_id is not null then
    raise exception 'Edit occurrences through the recurrence edit flow' using errcode = '42501';
  end if;
  v_old := to_jsonb(e);

  update public.academic_calendar_events set
    department_id = coalesce(nullif(p_payload ->> 'department_id', '')::uuid, department_id),
    programme_id = coalesce(nullif(p_payload ->> 'programme_id', '')::uuid, programme_id),
    branch_id = coalesce(nullif(p_payload ->> 'branch_id', '')::uuid, branch_id),
    academic_year_id = coalesce((p_payload ->> 'academic_year_id')::uuid, academic_year_id),
    semester_id = coalesce(nullif(p_payload ->> 'semester_id', '')::uuid, semester_id),
    division_id = coalesce(nullif(p_payload ->> 'division_id', '')::uuid, division_id),
    category_id = coalesce((p_payload ->> 'category_id')::uuid, category_id),
    event_title = coalesce(nullif(p_payload ->> 'event_title', ''), event_title),
    event_description = nullif(p_payload ->> 'event_description', ''),
    event_location = nullif(p_payload ->> 'event_location', ''),
    start_date = coalesce((p_payload ->> 'start_date')::date, start_date),
    end_date = coalesce((p_payload ->> 'end_date')::date, end_date),
    start_time = nullif(p_payload ->> 'start_time', '')::time,
    end_time = nullif(p_payload ->> 'end_time', '')::time,
    is_all_day = coalesce((p_payload ->> 'is_all_day')::boolean, is_all_day),
    timezone = coalesce(nullif(p_payload ->> 'timezone', ''), timezone),
    is_recurring = coalesce((p_payload ->> 'is_recurring')::boolean, is_recurring),
    recurrence_rule = coalesce(p_payload -> 'recurrence_rule', recurrence_rule),
    recurrence_end_date = nullif(p_payload ->> 'recurrence_end_date', '')::date,
    event_priority = coalesce(nullif(p_payload ->> 'event_priority', ''), event_priority),
    visibility = coalesce(nullif(p_payload ->> 'visibility', ''), visibility)
  where id = e.id returning * into e;

  if jsonb_typeof(p_payload -> 'college_ids') = 'array' and public.cal_is_university_admin(e.university_id) then
    delete from public.academic_calendar_event_colleges where event_id = e.id;
    insert into public.academic_calendar_event_colleges (event_id, college_id)
    select e.id, (x)::uuid from jsonb_array_elements_text(p_payload -> 'college_ids') x on conflict do nothing;
  end if;

  v_new := to_jsonb(e);
  select coalesce(max(version_number), 0) + 1 into v_version
    from public.academic_calendar_event_revisions where event_id = e.id;
  insert into public.academic_calendar_event_revisions (event_id, version_number, previous_data, revised_data, revision_reason, revised_by)
  values (e.id, v_version, v_old, v_new, nullif(p_payload ->> 'revision_reason', ''), (select auth.uid()));
  perform public.cal_log_event(e.id, 'updated', v_old, v_new, nullif(p_payload ->> 'revision_reason', ''));

  v_dates_changed := (v_old ->> 'start_date') is distinct from (v_new ->> 'start_date')
    or (v_old ->> 'end_date') is distinct from (v_new ->> 'end_date')
    or (v_old ->> 'start_time') is distinct from (v_new ->> 'start_time')
    or (v_old ->> 'recurrence_rule') is distinct from (v_new ->> 'recurrence_rule');
  if v_dates_changed then perform public.cal_schedule_event_reminders(e.id); end if;
  return e.id;
end $$;
grant execute on function public.update_academic_calendar_event(jsonb) to authenticated;

create or replace function public.cancel_academic_calendar_event(p_event_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare e public.academic_calendar_events%rowtype;
begin
  select * into e from public.academic_calendar_events where id = p_event_id;
  if not found then raise exception 'Event not found' using errcode = 'P0002'; end if;
  if not public.cal_can_manage_event(p_event_id) then
    raise exception 'Not permitted to cancel this event' using errcode = '42501';
  end if;
  update public.academic_calendar_events set event_status = 'cancelled' where id = p_event_id;
  update public.academic_calendar_reminders set reminder_status = 'cancelled', updated_at = now()
   where event_id = p_event_id and reminder_status in ('scheduled', 'pending_retry', 'processing');
  perform public.cal_log_event(p_event_id, 'cancelled', to_jsonb(e), null, p_reason);
end $$;
grant execute on function public.cancel_academic_calendar_event(uuid, text) to authenticated;

create or replace function public.act_academic_calendar_approval(p_payload jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  e public.academic_calendar_events%rowtype;
  v_decision text := p_payload ->> 'decision';
begin
  select * into e from public.academic_calendar_events where id = (p_payload ->> 'event_id')::uuid for update;
  if not found then raise exception 'Event not found' using errcode = 'P0002'; end if;
  if e.approval_status <> 'pending' then raise exception 'Event is not pending approval' using errcode = '22023'; end if;
  if not public.cal_can_approve_event(e.id) then
    raise exception 'Not permitted to approve this event' using errcode = '42501';
  end if;
  if v_decision not in ('approved', 'rejected', 'changes_requested') then
    raise exception 'Invalid decision' using errcode = '22023';
  end if;
  update public.academic_calendar_event_approvals
     set approval_status = v_decision, reviewer_id = (select auth.uid()),
         reviewer_role = (select r.role::text from public.cal_actor_roles(e.university_id) r limit 1),
         remarks = nullif(p_payload ->> 'remarks', ''), reviewed_at = now()
   where event_id = e.id and approval_status = 'pending';
  update public.academic_calendar_events set
    approval_status = v_decision,
    event_status = case when v_decision = 'approved' then 'published' else event_status end,
    approved_by = case when v_decision = 'approved' then (select auth.uid()) else approved_by end,
    approved_at = case when v_decision = 'approved' then now() else approved_at end
  where id = e.id;
  perform public.cal_log_event(e.id, 'approval_' || v_decision, null, jsonb_build_object('decision', v_decision), nullif(p_payload ->> 'remarks', ''));
  if v_decision = 'approved' then perform public.cal_schedule_event_reminders(e.id); end if;
end $$;
grant execute on function public.act_academic_calendar_approval(jsonb) to authenticated;

-- Recurrence edits:
--  this_only   -> exception row overriding one occurrence
--  following   -> parent truncated the day before; new series from occurrence
--  entire      -> update the series row itself
create or replace function public.apply_academic_calendar_recurrence_edit(p_payload jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  e public.academic_calendar_events%rowtype;
  v_mode text := p_payload ->> 'mode';
  v_occurrence date := (p_payload ->> 'occurrence_date')::date;
  v_new public.academic_calendar_events%rowtype;
  v_version int;
begin
  select * into e from public.academic_calendar_events where id = (p_payload ->> 'event_id')::uuid for update;
  if not found or not e.is_recurring then raise exception 'Recurring event not found' using errcode = 'P0002'; end if;
  if not public.cal_can_manage_event(e.id) then
    raise exception 'Not permitted to modify this event' using errcode = '42501';
  end if;
  if v_mode not in ('this_only', 'following', 'entire') then
    raise exception 'Invalid recurrence edit mode' using errcode = '22023';
  end if;

  if v_mode = 'entire' then
    return public.update_academic_calendar_event(p_payload ||
      jsonb_build_object('id', e.id::text));
  end if;

  if v_mode = 'this_only' then
    insert into public.academic_calendar_events as ev (
      university_id, college_id, department_id, programme_id, branch_id, academic_year_id,
      semester_id, division_id, category_id, parent_event_id, occurrence_date, event_title,
      event_description, event_location, start_date, end_date, start_time, end_time,
      is_all_day, timezone, is_recurring, event_priority, event_status, visibility,
      approval_status, created_by)
    values (
      e.university_id, e.college_id, e.department_id, e.programme_id, e.branch_id, e.academic_year_id,
      e.semester_id, e.division_id, e.category_id, e.id, v_occurrence,
      coalesce(nullif(p_payload ->> 'event_title', ''), e.event_title),
      coalesce(nullif(p_payload ->> 'event_description', ''), e.event_description),
      coalesce(nullif(p_payload ->> 'event_location', ''), e.event_location),
      coalesce((p_payload ->> 'start_date')::date, v_occurrence),
      coalesce((p_payload ->> 'end_date')::date, v_occurrence + (e.end_date - e.start_date)),
      coalesce(nullif(p_payload ->> 'start_time', '')::time, e.start_time),
      coalesce(nullif(p_payload ->> 'end_time', '')::time, e.end_time),
      e.is_all_day, e.timezone, false,
      coalesce(nullif(p_payload ->> 'event_priority', ''), e.event_priority),
      e.event_status, e.visibility, e.approval_status, e.created_by)
    returning * into v_new;
    insert into public.academic_calendar_event_colleges (event_id, college_id)
    select v_new.id, c.college_id from public.academic_calendar_event_colleges c where c.event_id = e.id
    on conflict do nothing;
    insert into public.academic_calendar_event_revisions (event_id, version_number, previous_data, revised_data, revision_reason, revised_by)
    values (v_new.id, 1, to_jsonb(e), to_jsonb(v_new), 'recurrence_exception', (select auth.uid()));
    perform public.cal_log_event(v_new.id, 'occurrence_exception', to_jsonb(e), to_jsonb(v_new),
      jsonb_build_object('occurrence_date', v_occurrence)::text);
    perform public.cal_schedule_event_reminders(v_new.id);
    -- Parent reminders for the overridden occurrence are cancelled by the
    -- scheduler's next run; reschedule the parent to drop that occurrence.
    perform public.cal_schedule_event_reminders(e.id);
    return v_new.id;
  end if;

  -- following: truncate parent, start a new series at the occurrence.
  update public.academic_calendar_events
     set recurrence_end_date = v_occurrence - 1, updated_at = now()
   where id = e.id;
  insert into public.academic_calendar_events as ev (
    university_id, college_id, department_id, programme_id, branch_id, academic_year_id,
    semester_id, division_id, category_id, event_title, event_description, event_location,
    start_date, end_date, start_time, end_time, is_all_day, timezone, is_recurring,
    recurrence_rule, recurrence_end_date, event_priority, event_status, visibility,
    approval_status, created_by)
  values (
    e.university_id, e.college_id, e.department_id, e.programme_id, e.branch_id, e.academic_year_id,
    e.semester_id, e.division_id, e.category_id,
    coalesce(nullif(p_payload ->> 'event_title', ''), e.event_title),
    coalesce(nullif(p_payload ->> 'event_description', ''), e.event_description),
    coalesce(nullif(p_payload ->> 'event_location', ''), e.event_location),
    coalesce((p_payload ->> 'start_date')::date, v_occurrence),
    coalesce((p_payload ->> 'end_date')::date, v_occurrence + (e.end_date - e.start_date)),
    coalesce(nullif(p_payload ->> 'start_time', '')::time, e.start_time),
    coalesce(nullif(p_payload ->> 'end_time', '')::time, e.end_time),
    e.is_all_day, e.timezone, true,
    coalesce(p_payload -> 'recurrence_rule', e.recurrence_rule),
    coalesce((p_payload ->> 'recurrence_end_date')::date, e.recurrence_end_date),
    coalesce(nullif(p_payload ->> 'event_priority', ''), e.event_priority),
    e.event_status, e.visibility, e.approval_status, e.created_by)
  returning * into v_new;
  insert into public.academic_calendar_event_colleges (event_id, college_id)
  select v_new.id, c.college_id from public.academic_calendar_event_colleges c where c.event_id = e.id
  on conflict do nothing;
  insert into public.academic_calendar_event_revisions (event_id, version_number, previous_data, revised_data, revision_reason, revised_by)
  values (v_new.id, 1, to_jsonb(e), to_jsonb(v_new), 'recurrence_split', (select auth.uid()));
  select coalesce(max(version_number), 0) + 1 into v_version
    from public.academic_calendar_event_revisions where event_id = e.id;
  insert into public.academic_calendar_event_revisions (event_id, version_number, previous_data, revised_data, revision_reason, revised_by)
  values (e.id, v_version, to_jsonb(e), jsonb_build_object('recurrence_end_date', (v_occurrence - 1)::text), 'recurrence_split', (select auth.uid()));
  perform public.cal_log_event(e.id, 'series_truncated', to_jsonb(e), null,
    jsonb_build_object('new_event_id', v_new.id, 'from_date', v_occurrence)::text);
  perform public.cal_log_event(v_new.id, 'series_started', null, to_jsonb(v_new),
    jsonb_build_object('parent_event_id', e.id)::text);
  perform public.cal_schedule_event_reminders(e.id);
  perform public.cal_schedule_event_reminders(v_new.id);
  return v_new.id;
end $$;
grant execute on function public.apply_academic_calendar_recurrence_edit(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 12. Holidays, working days, conflicts
-- ---------------------------------------------------------------------------

create or replace function public.cal_is_working_day(
  p_university_id uuid, p_college_id uuid, p_date date)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare
  v_off jsonb;
  v_row public.academic_calendar_working_days%rowtype;
begin
  -- Approved special working day override wins.
  if exists (select 1 from public.academic_calendar_holidays h
    where h.university_id = p_university_id
      and h.approval_status = 'approved' and h.is_published
      and h.is_working_day_override
      and (h.college_id is null or h.college_id = p_college_id)
      and p_date between h.start_date and h.end_date) then
    return true;
  end if;
  if exists (select 1 from public.academic_calendar_holidays h
    where h.university_id = p_university_id
      and h.approval_status = 'approved' and h.is_published
      and not h.is_working_day_override
      and (h.college_id is null or h.college_id = p_college_id)
      and p_date between h.start_date and h.end_date) then
    return false;
  end if;
  select * into v_row from public.academic_calendar_working_days w
   where w.university_id = p_university_id
     and (w.college_id is null or w.college_id = p_college_id)
     and extract(dow from p_date)::int = w.day_of_week
     and (w.effective_from is null or p_date >= w.effective_from)
     and (w.effective_to is null or p_date <= w.effective_to)
   order by (w.college_id is not null) desc,
            (w.effective_from is not null) desc, w.effective_from desc nulls last
   limit 1;
  if found then return v_row.is_working_day; end if;
  v_off := public.cal_setting(p_university_id, p_college_id, 'weekly_off_days', '[0]');
  return not exists (select 1 from jsonb_array_elements_text(v_off) x
                      where x::int = extract(dow from p_date)::int);
end $$;

create or replace function public.upsert_academic_calendar_holiday(p_payload jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid := nullif(p_payload ->> 'id', '')::uuid;
  v_actor text;
  v_h public.academic_calendar_holidays%rowtype;
begin
  v_actor := public.cal_assert_event_scope(
    (p_payload ->> 'university_id')::uuid,
    nullif(p_payload ->> 'college_id', '')::uuid,
    nullif(p_payload ->> 'department_id', '')::uuid, '{}'::uuid[], 'college');
  if v_id is null then
    insert into public.academic_calendar_holidays (
      university_id, college_id, department_id, holiday_name, holiday_type,
      start_date, end_date, description, is_optional, is_working_day_override,
      is_published, approval_status, created_by)
    values (
      (p_payload ->> 'university_id')::uuid,
      case when v_actor = 'principal' then (select r.college_id from public.cal_actor_roles((p_payload ->> 'university_id')::uuid) r where r.role = 'principal' limit 1)
           else nullif(p_payload ->> 'college_id', '')::uuid end,
      nullif(p_payload ->> 'department_id', '')::uuid,
      p_payload ->> 'holiday_name', coalesce(nullif(p_payload ->> 'holiday_type', ''), 'public'),
      (p_payload ->> 'start_date')::date, (p_payload ->> 'end_date')::date,
      nullif(p_payload ->> 'description', ''),
      coalesce((p_payload ->> 'is_optional')::boolean, false),
      coalesce((p_payload ->> 'is_working_day_override')::boolean, false),
      coalesce((p_payload ->> 'is_published')::boolean, true),
      case when v_actor = 'university_admin' then 'approved' else 'pending' end,
      (select auth.uid()))
    returning * into v_h;
    return v_h.id;
  end if;
  select * into v_h from public.academic_calendar_holidays where id = v_id;
  if not found then raise exception 'Holiday not found' using errcode = 'P0002'; end if;
  if not (public.cal_is_university_admin(v_h.university_id)
    or (v_actor = 'principal'
        and exists (select 1 from public.cal_actor_roles(v_h.university_id) r
                     where r.role = 'principal' and r.college_id = v_h.college_id))) then
    raise exception 'Not permitted to modify this holiday' using errcode = '42501';
  end if;
  update public.academic_calendar_holidays set
    holiday_name = coalesce(nullif(p_payload ->> 'holiday_name', ''), holiday_name),
    holiday_type = coalesce(nullif(p_payload ->> 'holiday_type', ''), holiday_type),
    start_date = coalesce((p_payload ->> 'start_date')::date, start_date),
    end_date = coalesce((p_payload ->> 'end_date')::date, end_date),
    description = nullif(p_payload ->> 'description', ''),
    is_optional = coalesce((p_payload ->> 'is_optional')::boolean, is_optional),
    is_working_day_override = coalesce((p_payload ->> 'is_working_day_override')::boolean, is_working_day_override),
    is_published = coalesce((p_payload ->> 'is_published')::boolean, is_published)
  where id = v_id;
  return v_id;
end $$;
grant execute on function public.upsert_academic_calendar_holiday(jsonb) to authenticated;

create or replace function public.act_academic_calendar_holiday_approval(p_payload jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_h public.academic_calendar_holidays%rowtype;
begin
  select * into v_h from public.academic_calendar_holidays where id = (p_payload ->> 'holiday_id')::uuid for update;
  if not found then raise exception 'Holiday not found' using errcode = 'P0002'; end if;
  if v_h.approval_status <> 'pending' then raise exception 'Holiday is not pending approval' using errcode = '22023'; end if;
  if not public.cal_is_university_admin(v_h.university_id) then
    raise exception 'Only a university admin can approve holidays' using errcode = '42501';
  end if;
  update public.academic_calendar_holidays set
    approval_status = p_payload ->> 'decision',
    approved_by = (select auth.uid()), approved_at = now()
  where id = v_h.id;
end $$;
grant execute on function public.act_academic_calendar_holiday_approval(jsonb) to authenticated;

create or replace function public.upsert_academic_calendar_working_day(p_payload jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not public.cal_is_university_admin((p_payload ->> 'university_id')::uuid)
     and not exists (select 1 from public.cal_actor_roles((p_payload ->> 'university_id')::uuid) r
                      where r.role = 'principal' and r.college_id = nullif(p_payload ->> 'college_id', '')::uuid) then
    raise exception 'Not permitted to configure working days' using errcode = '42501';
  end if;
  insert into public.academic_calendar_working_days as w (
    university_id, college_id, academic_year_id, day_of_week, is_working_day,
    working_hours_start, working_hours_end, effective_from, effective_to)
  values (
    (p_payload ->> 'university_id')::uuid,
    nullif(p_payload ->> 'college_id', '')::uuid,
    nullif(p_payload ->> 'academic_year_id', '')::uuid,
    (p_payload ->> 'day_of_week')::smallint,
    coalesce((p_payload ->> 'is_working_day')::boolean, true),
    nullif(p_payload ->> 'working_hours_start', '')::time,
    nullif(p_payload ->> 'working_hours_end', '')::time,
    nullif(p_payload ->> 'effective_from', '')::date,
    nullif(p_payload ->> 'effective_to', '')::date)
  on conflict do nothing
  returning w.id into v_id;
  if v_id is null then
    update public.academic_calendar_working_days set
      is_working_day = coalesce((p_payload ->> 'is_working_day')::boolean, is_working_day),
      working_hours_start = nullif(p_payload ->> 'working_hours_start', '')::time,
      working_hours_end = nullif(p_payload ->> 'working_hours_end', '')::time,
      effective_to = nullif(p_payload ->> 'effective_to', '')::date
    where university_id = (p_payload ->> 'university_id')::uuid
      and college_id is not distinct from nullif(p_payload ->> 'college_id', '')::uuid
      and academic_year_id is not distinct from nullif(p_payload ->> 'academic_year_id', '')::uuid
      and day_of_week = (p_payload ->> 'day_of_week')::smallint
      and effective_from is not distinct from nullif(p_payload ->> 'effective_from', '')::date
    returning id into v_id;
  end if;
  return v_id;
end $$;
grant execute on function public.upsert_academic_calendar_working_day(jsonb) to authenticated;

-- Timetable entries overlapping an event (conflict/impact report; read-only).
create or replace function public.cal_event_timetable_conflicts(p_event_id uuid)
returns table (timetable_entry_id uuid, conflict_date date, division_id uuid, branch_id uuid,
               faculty_id uuid, start_time time, end_time time, subject_id uuid)
language plpgsql stable security definer set search_path = ''
as $$
declare e public.academic_calendar_events%rowtype;
begin
  select * into e from public.academic_calendar_events where id = p_event_id;
  if not found then return; end if;
  return query
  select te.id, d::date, te.division_id, te.branch_id, te.faculty_id, te.start_time, te.end_time, te.subject_id
  from public.timetable_entries te
  join public.working_days wd on wd.id = te.day_id
  cross join generate_series(e.start_date, e.end_date, interval '1 day') d
  where te.university_id = e.university_id
    and (te.college_id = e.college_id or e.college_id is null or te.college_id = any (public.cal_event_college_ids(e.id)))
    and (e.branch_id is null or te.branch_id is null or te.branch_id = e.branch_id)
    and (e.division_id is null or te.division_id is null or te.division_id = e.division_id)
    and (te.effective_from is null or d::date >= te.effective_from)
    and (te.effective_to is null or d::date <= te.effective_to)
    and wd.day_code is not null
    and (e.start_time is null or e.is_all_day or te.end_time > e.start_time)
    and (e.end_time is null or e.is_all_day or te.start_time < e.end_time)
    and extract(dow from d::date)::int = case upper(wd.day_code)
      when 'MON' then 1 when 'TUE' then 2 when 'WED' then 3 when 'THU' then 4
      when 'FRI' then 5 when 'SAT' then 6 when 'SUN' then 0
      when 'MONDAY' then 1 when 'TUESDAY' then 2 when 'WEDNESDAY' then 3
      when 'THURSDAY' then 4 when 'FRIDAY' then 5 when 'SATURDAY' then 6 when 'SUNDAY' then 0
      else -1 end;
end $$;
grant execute on function public.cal_event_timetable_conflicts(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 13. Dynamic masters RPCs: categories, settings, reminder rules
-- ---------------------------------------------------------------------------

create or replace function public.upsert_academic_calendar_category(p_payload jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_id uuid := nullif(p_payload ->> 'id', '')::uuid; v_new uuid;
begin
  if not public.cal_is_university_admin((p_payload ->> 'university_id')::uuid)
     and not (nullif(p_payload ->> 'college_id', '') is not null
       and exists (select 1 from public.cal_actor_roles((p_payload ->> 'university_id')::uuid) r
                    where r.role = 'principal' and r.college_id = nullif(p_payload ->> 'college_id', '')::uuid)) then
    raise exception 'Not permitted to manage calendar categories' using errcode = '42501';
  end if;
  if v_id is null then
    insert into public.academic_calendar_categories (
      university_id, college_id, category_name, category_code, description, category_type, color_code, icon, is_active, created_by)
    values ((p_payload ->> 'university_id')::uuid, nullif(p_payload ->> 'college_id', '')::uuid,
      p_payload ->> 'category_name', upper(p_payload ->> 'category_code'), nullif(p_payload ->> 'description', ''),
      coalesce(nullif(p_payload ->> 'category_type', ''), 'academic'),
      coalesce(nullif(p_payload ->> 'color_code', ''), '#2563eb'),
      nullif(p_payload ->> 'icon', ''), coalesce((p_payload ->> 'is_active')::boolean, true), (select auth.uid()))
    returning id into v_new;
    return v_new;
  end if;
  update public.academic_calendar_categories set
    category_name = coalesce(nullif(p_payload ->> 'category_name', ''), category_name),
    description = nullif(p_payload ->> 'description', ''),
    category_type = coalesce(nullif(p_payload ->> 'category_type', ''), category_type),
    color_code = coalesce(nullif(p_payload ->> 'color_code', ''), color_code),
    icon = nullif(p_payload ->> 'icon', ''),
    is_active = coalesce((p_payload ->> 'is_active')::boolean, is_active)
  where id = v_id;
  return v_id;
end $$;
grant execute on function public.upsert_academic_calendar_category(jsonb) to authenticated;

create or replace function public.upsert_academic_calendar_setting(p_payload jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not public.cal_is_university_admin((p_payload ->> 'university_id')::uuid)
     and not (nullif(p_payload ->> 'college_id', '') is not null
       and exists (select 1 from public.cal_actor_roles((p_payload ->> 'university_id')::uuid) r
                    where r.role = 'principal' and r.college_id = nullif(p_payload ->> 'college_id', '')::uuid)) then
    raise exception 'Not permitted to manage calendar settings' using errcode = '42501';
  end if;
  insert into public.academic_calendar_settings (university_id, college_id, setting_key, setting_value, is_active)
  values ((p_payload ->> 'university_id')::uuid, nullif(p_payload ->> 'college_id', '')::uuid,
    p_payload ->> 'setting_key', coalesce(p_payload -> 'setting_value', 'null'::jsonb),
    coalesce((p_payload ->> 'is_active')::boolean, true))
  on conflict do nothing returning id into v_id;
  if v_id is null then
    update public.academic_calendar_settings set
      setting_value = coalesce(p_payload -> 'setting_value', setting_value),
      is_active = coalesce((p_payload ->> 'is_active')::boolean, is_active)
    where university_id = (p_payload ->> 'university_id')::uuid
      and college_id is not distinct from nullif(p_payload ->> 'college_id', '')::uuid
      and setting_key = p_payload ->> 'setting_key'
    returning id into v_id;
  end if;
  return v_id;
end $$;
grant execute on function public.upsert_academic_calendar_setting(jsonb) to authenticated;

create or replace function public.upsert_academic_calendar_reminder_rule(p_payload jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_id uuid := nullif(p_payload ->> 'id', '')::uuid; v_new uuid;
begin
  if not public.cal_is_university_admin((p_payload ->> 'university_id')::uuid)
     and not (nullif(p_payload ->> 'college_id', '') is not null
       and exists (select 1 from public.cal_actor_roles((p_payload ->> 'university_id')::uuid) r
                    where r.role = 'principal' and r.college_id = nullif(p_payload ->> 'college_id', '')::uuid)) then
    raise exception 'Not permitted to manage reminder rules' using errcode = '42501';
  end if;
  if v_id is null then
    insert into public.academic_calendar_reminder_rules (
      university_id, college_id, category_id, reminder_name, trigger_type, days_before,
      hours_before, trigger_config, reminder_channel, target_roles, is_active)
    values ((p_payload ->> 'university_id')::uuid, nullif(p_payload ->> 'college_id', '')::uuid,
      nullif(p_payload ->> 'category_id', '')::uuid, p_payload ->> 'reminder_name',
      p_payload ->> 'trigger_type', nullif(p_payload ->> 'days_before', '')::int,
      nullif(p_payload ->> 'hours_before', '')::int,
      coalesce(p_payload -> 'trigger_config', '{}'::jsonb),
      coalesce(nullif(p_payload ->> 'reminder_channel', ''), 'in_app'),
      case when jsonb_typeof(p_payload -> 'target_roles') = 'array'
        then array(select x from jsonb_array_elements_text(p_payload -> 'target_roles') x) else '{}'::text[] end,
      coalesce((p_payload ->> 'is_active')::boolean, true))
    returning id into v_new;
    return v_new;
  end if;
  update public.academic_calendar_reminder_rules set
    reminder_name = coalesce(nullif(p_payload ->> 'reminder_name', ''), reminder_name),
    trigger_type = coalesce(nullif(p_payload ->> 'trigger_type', ''), trigger_type),
    days_before = nullif(p_payload ->> 'days_before', '')::int,
    hours_before = nullif(p_payload ->> 'hours_before', '')::int,
    trigger_config = coalesce(p_payload -> 'trigger_config', trigger_config),
    reminder_channel = coalesce(nullif(p_payload ->> 'reminder_channel', ''), reminder_channel),
    target_roles = case when jsonb_typeof(p_payload -> 'target_roles') = 'array'
        then array(select x from jsonb_array_elements_text(p_payload -> 'target_roles') x) else target_roles end,
    is_active = coalesce((p_payload ->> 'is_active')::boolean, is_active)
  where id = v_id;
  return v_id;
end $$;
grant execute on function public.upsert_academic_calendar_reminder_rule(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 14. Source-module reminder scheduling (Phase 8/11/12/13/14 deadlines)
-- Resolves the deadline + recipients from the source tables; never copies
-- source records. Idempotent via dedupe_key. Actor must manage scope or be
-- the recipient; called from the app after source changes and from the
-- reminder dashboard "reschedule" action.
-- ---------------------------------------------------------------------------

create or replace function public.cal_schedule_source_reminders(
  p_source_type text, p_source_id uuid, p_deadline timestamptz, p_title text,
  p_university_id uuid, p_college_id uuid, p_user_ids uuid[])
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_count int := 0;
  v_when timestamptz;
  v_days int;
  v_rule record;
  v_max_retries int;
begin
  if p_deadline is null or coalesce(cardinality(p_user_ids), 0) = 0 then return 0; end if;
  v_max_retries := coalesce((public.cal_setting(p_university_id, p_college_id, 'max_reminder_retries', '3')::text)::int, 3);
  update public.academic_calendar_reminders set reminder_status = 'cancelled', updated_at = now()
   where source_type = p_source_type and source_id = p_source_id
     and reminder_status in ('scheduled', 'pending_retry', 'processing');

  for v_days in select unnest(array[7, 3, 1, 0]) loop
    v_when := greatest(p_deadline - make_interval(days => v_days), now());
    insert into public.academic_calendar_reminders
      (university_id, college_id, source_type, source_id, dedupe_key, reminder_title,
       reminder_message, scheduled_at, recipient_type, recipient_id, channel, max_retries)
    select p_university_id, p_college_id, p_source_type, p_source_id,
           'src:' || p_source_type || ':' || p_source_id || ':' || u || ':in_app:' || v_days::text,
           p_title, p_title, v_when, 'user', u, 'in_app', v_max_retries
    from unnest(p_user_ids) u
    on conflict do nothing;
    get diagnostics v_count = row_count;
  end loop;
  return v_count;
end $$;

create or replace function public.schedule_calendar_source_reminders(p_payload jsonb)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_type text := p_payload ->> 'source_type';
  v_id uuid := (p_payload ->> 'source_id')::uuid;
  v_deadline timestamptz;
  v_title text;
  v_uni uuid; v_col uuid; v_users uuid[];
begin
  if v_type = 'assignment' then
    select a.university_id, a.college_id, a.due_at, a.title,
           coalesce(array_agg(distinct r.recipient_user_id) filter (where r.recipient_user_id is not null), '{}')
      into v_uni, v_col, v_deadline, v_title, v_users
    from public.faculty_assignments a
    left join public.assignment_recipients r on r.assignment_id = a.id
    where a.id = v_id group by a.id;
  elsif v_type = 'lesson_plan_session' then
    select s.university_id, s.college_id, (s.planned_date + coalesce(s.planned_start_time, time '08:00'))::timestamptz, lp.title,
           case when fp.profile_id is not null then array[fp.profile_id] else '{}'::uuid[] end
      into v_uni, v_col, v_deadline, v_title, v_users
    from public.lesson_plan_sessions s
    join public.lesson_plans lp on lp.id = s.lesson_plan_id
    left join public.faculty_profiles fp on fp.id = coalesce(s.assigned_faculty_id, s.original_faculty_id)
    where s.id = v_id;
  elsif v_type = 'leave' then
    select l.university_id, l.college_id, (l.from_date)::timestamptz, 'Leave starts: ' || coalesce(fp.full_name, 'Faculty'),
           coalesce(array_agg(distinct u.user_id) filter (where u.user_id is not null), '{}')
      into v_uni, v_col, v_deadline, v_title, v_users
    from public.leave_applications l
    left join public.faculty_profiles fp on fp.id = l.faculty_id
    left join public.user_roles u on u.university_id = l.university_id and u.is_active
      and (u.user_id = l.applicant_user_id or (u.role::text = 'hod' and u.department_id = l.department_id)
           or (u.role::text = 'principal' and u.college_id = l.college_id))
    where l.id = v_id and l.status = 'approved'
    group by l.id, fp.full_name;
  elsif v_type = 'proxy' then
    select p.university_id, p.college_id, (p.proxy_date + coalesce(p.start_time, time '08:00'))::timestamptz,
           'Proxy lecture on ' || p.proxy_date::text,
           coalesce(array_agg(distinct fp.profile_id) filter (where fp.profile_id is not null), '{}')
      into v_uni, v_col, v_deadline, v_title, v_users
    from public.proxy_requirements p
    left join public.proxy_allocations al on al.proxy_requirement_id = p.id and al.status in ('approved', 'confirmed', 'completed')
    left join public.faculty_profiles fp on fp.id = al.proxy_faculty_id
    where p.id = v_id group by p.id, p.proxy_date, p.start_time;
  else
    raise exception 'Unsupported source_type %', v_type using errcode = '22023';
  end if;
  if v_uni is null then return 0; end if;
  if (select auth.uid()) is not null
     and not ((select auth.uid()) = any (v_users)
              or public.cal_is_university_admin(v_uni)
              or public.cal_has_scope(v_uni, v_col, null)) then
    raise exception 'Not permitted to schedule reminders for this record' using errcode = '42501';
  end if;
  return public.cal_schedule_source_reminders(v_type, v_id, v_deadline, v_title, v_uni, v_col, v_users);
end $$;
grant execute on function public.schedule_calendar_source_reminders(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 15. Reminder processing (worker) + personal reminders + acknowledgement
-- ---------------------------------------------------------------------------

create or replace function public.process_due_academic_calendar_reminders(p_limit integer default 50)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  v_sent int := 0; v_failed int := 0; v_final int := 0;
  v_providers jsonb;
  v_configured boolean;
  v_attempt int;
begin
  -- Only the worker (service_role / postgres) or a university admin may process.
  if current_user not in ('service_role', 'postgres', 'supabase_admin')
     and not exists (select 1 from public.user_roles ur
       where ur.user_id = (select auth.uid()) and ur.is_active and ur.role::text = 'university_admin') then
    raise exception 'Not permitted to process reminders' using errcode = '42501';
  end if;

  for r in
    select * from public.academic_calendar_reminders
    where reminder_status in ('scheduled', 'pending_retry')
      and scheduled_at <= now()
      and retry_count < max_retries
    order by scheduled_at, id
    limit greatest(coalesce(p_limit, 50), 1)
    for update skip locked
  loop
    v_attempt := r.retry_count + 1;
    if r.channel = 'in_app' then
      update public.academic_calendar_reminders
         set reminder_status = 'sent', sent_at = now(), failure_reason = null, updated_at = now()
       where id = r.id;
      insert into public.academic_calendar_reminder_deliveries (reminder_id, attempt_number, channel, provider, status, response_message)
      values (r.id, v_attempt, 'in_app', 'in-app-dashboard', 'sent', 'Delivered to in-app reminder dashboard');
      v_sent := v_sent + 1;
    else
      v_providers := public.cal_setting(r.university_id, r.college_id, 'external_providers', '{}');
      v_configured := coalesce((v_providers ->> r.channel)::boolean, false);
      if v_configured then
        update public.academic_calendar_reminders
           set retry_count = v_attempt, failure_reason = 'Provider configured but delivery adapter not implemented (Phase 16)',
               reminder_status = case when v_attempt >= r.max_retries then 'failed' else 'pending_retry' end,
               updated_at = now()
         where id = r.id;
        insert into public.academic_calendar_reminder_deliveries (reminder_id, attempt_number, channel, provider, status, response_message)
        values (r.id, v_attempt, r.channel, null, 'failed', 'Delivery adapter not implemented (Phase 16)');
      else
        update public.academic_calendar_reminders
           set retry_count = v_attempt,
               failure_reason = r.channel || ' provider not configured',
               reminder_status = case when v_attempt >= r.max_retries then 'failed' else 'pending_retry' end,
               scheduled_at = now() + make_interval(hours => 1),
               updated_at = now()
         where id = r.id;
        insert into public.academic_calendar_reminder_deliveries (reminder_id, attempt_number, channel, provider, status, response_message)
        values (r.id, v_attempt, r.channel, null, 'failed', r.channel || ' provider not configured');
      end if;
      if v_attempt >= r.max_retries then v_final := v_final + 1; else v_failed := v_failed + 1; end if;
    end if;
  end loop;
  return jsonb_build_object('sent', v_sent, 'pending_retry', v_failed, 'failed_final', v_final);
end $$;
grant execute on function public.process_due_academic_calendar_reminders(integer) to service_role;

create or replace function public.create_personal_calendar_reminder(p_payload jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if coalesce((public.cal_setting((p_payload ->> 'university_id')::uuid, nullif(p_payload ->> 'college_id', '')::uuid,
      'personal_reminders_enabled', 'true')::text)::boolean, true) is false then
    raise exception 'Personal reminders are disabled by calendar settings' using errcode = '42501';
  end if;
  insert into public.academic_calendar_reminders
    (university_id, college_id, source_type, dedupe_key, reminder_title, reminder_message,
     scheduled_at, recipient_type, recipient_id, channel, max_retries)
  values ((p_payload ->> 'university_id')::uuid, nullif(p_payload ->> 'college_id', '')::uuid,
    'personal',
    'personal:' || (select auth.uid())::text || ':' || md5(now()::text || random()::text),
    p_payload ->> 'reminder_title', nullif(p_payload ->> 'reminder_message', ''),
    (p_payload ->> 'scheduled_at')::timestamptz, 'user', (select auth.uid()), 'in_app', 1)
  returning id into v_id;
  return v_id;
end $$;
grant execute on function public.create_personal_calendar_reminder(jsonb) to authenticated;

create or replace function public.act_academic_calendar_reminder(p_payload jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare r public.academic_calendar_reminders%rowtype;
begin
  select * into r from public.academic_calendar_reminders where id = (p_payload ->> 'reminder_id')::uuid;
  if not found then raise exception 'Reminder not found' using errcode = 'P0002'; end if;
  if r.recipient_id is distinct from (select auth.uid())
     and not public.cal_is_university_admin(r.university_id) then
    raise exception 'Not permitted to act on this reminder' using errcode = '42501';
  end if;
  case p_payload ->> 'action'
    when 'acknowledge' then
      update public.academic_calendar_reminders
         set reminder_status = 'acknowledged', acknowledged_at = now(), read_at = coalesce(read_at, now()), updated_at = now()
       where id = r.id;
      if r.event_id is not null then
        update public.academic_calendar_event_recipients
           set delivery_status = 'acknowledged', acknowledged_at = now(), viewed_at = coalesce(viewed_at, now())
         where event_id = r.event_id and recipient_id = (select auth.uid());
      end if;
    when 'read' then
      update public.academic_calendar_reminders
         set read_at = now(), reminder_status = case when reminder_status = 'sent' then 'read' else reminder_status end, updated_at = now()
       where id = r.id;
    when 'snooze' then
      update public.academic_calendar_reminders
         set snoozed_until = now() + make_interval(hours => coalesce((p_payload ->> 'hours')::int, 24)),
             scheduled_at = now() + make_interval(hours => coalesce((p_payload ->> 'hours')::int, 24)),
             reminder_status = 'scheduled', updated_at = now()
       where id = r.id and reminder_status in ('sent', 'read', 'scheduled', 'pending_retry');
    when 'cancel' then
      update public.academic_calendar_reminders set reminder_status = 'cancelled', updated_at = now()
       where id = r.id and recipient_id = (select auth.uid());
    else raise exception 'Invalid reminder action' using errcode = '22023';
  end case;
end $$;
grant execute on function public.act_academic_calendar_reminder(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 16. RLS (deny by default) + grants
-- Reads are policy-governed; writes go through the RPCs above except
-- attachment metadata (insert/delete by event managers) and personal
-- reminder cancellation is via RPC too.
-- ---------------------------------------------------------------------------

alter table public.academic_calendar_categories enable row level security;
alter table public.academic_calendar_events enable row level security;
alter table public.academic_calendar_event_colleges enable row level security;
alter table public.academic_calendar_event_recipients enable row level security;
alter table public.academic_calendar_event_attachments enable row level security;
alter table public.academic_calendar_event_approvals enable row level security;
alter table public.academic_calendar_event_revisions enable row level security;
alter table public.academic_calendar_events_log enable row level security;
alter table public.academic_calendar_holidays enable row level security;
alter table public.academic_calendar_working_days enable row level security;
alter table public.academic_calendar_reminder_rules enable row level security;
alter table public.academic_calendar_reminders enable row level security;
alter table public.academic_calendar_reminder_deliveries enable row level security;
alter table public.academic_calendar_settings enable row level security;

drop policy if exists calendar_categories_read on public.academic_calendar_categories;
create policy calendar_categories_read on public.academic_calendar_categories for select to authenticated
  using (exists (select 1 from public.cal_actor_roles(university_id) r));
drop policy if exists calendar_categories_manage on public.academic_calendar_categories;
create policy calendar_categories_manage on public.academic_calendar_categories for all to authenticated
  using (public.cal_is_university_admin(university_id)
         or exists (select 1 from public.cal_actor_roles(university_id) r
                     where r.role = 'principal' and r.college_id = college_id))
  with check (public.cal_is_university_admin(university_id)
         or exists (select 1 from public.cal_actor_roles(university_id) r
                     where r.role = 'principal' and r.college_id = college_id));

drop policy if exists calendar_events_read on public.academic_calendar_events;
create policy calendar_events_read on public.academic_calendar_events for select to authenticated
  using (public.cal_event_visible(id));
drop policy if exists calendar_events_insert on public.academic_calendar_events;
create policy calendar_events_insert on public.academic_calendar_events for insert to authenticated
  with check (false);
drop policy if exists calendar_events_update on public.academic_calendar_events;
create policy calendar_events_update on public.academic_calendar_events for update to authenticated
  using (false) with check (false);
drop policy if exists calendar_events_delete on public.academic_calendar_events;
create policy calendar_events_delete on public.academic_calendar_events for delete to authenticated
  using (false);

drop policy if exists calendar_event_colleges_read on public.academic_calendar_event_colleges;
create policy calendar_event_colleges_read on public.academic_calendar_event_colleges for select to authenticated
  using (public.cal_event_visible(event_id));
drop policy if exists calendar_recipients_read on public.academic_calendar_event_recipients;
create policy calendar_recipients_read on public.academic_calendar_event_recipients for select to authenticated
  using (public.cal_event_visible(event_id));
drop policy if exists calendar_attachments_read on public.academic_calendar_event_attachments;
create policy calendar_attachments_read on public.academic_calendar_event_attachments for select to authenticated
  using (public.cal_event_visible(event_id));
drop policy if exists calendar_attachments_insert on public.academic_calendar_event_attachments;
create policy calendar_attachments_insert on public.academic_calendar_event_attachments for insert to authenticated
  with check (public.cal_can_manage_event(event_id) and uploaded_by = (select auth.uid()));
drop policy if exists calendar_attachments_delete on public.academic_calendar_event_attachments;
create policy calendar_attachments_delete on public.academic_calendar_event_attachments for delete to authenticated
  using (public.cal_can_manage_event(event_id));
drop policy if exists calendar_approvals_read on public.academic_calendar_event_approvals;
create policy calendar_approvals_read on public.academic_calendar_event_approvals for select to authenticated
  using (public.cal_event_visible(event_id) or public.cal_can_approve_event(event_id)
         or exists (select 1 from public.academic_calendar_events e where e.id = event_id and e.created_by = (select auth.uid())));
drop policy if exists calendar_revisions_read on public.academic_calendar_event_revisions;
create policy calendar_revisions_read on public.academic_calendar_event_revisions for select to authenticated
  using (public.cal_can_manage_event(event_id));
drop policy if exists calendar_log_read on public.academic_calendar_events_log;
create policy calendar_log_read on public.academic_calendar_events_log for select to authenticated
  using (public.cal_can_manage_event(event_id));

drop policy if exists calendar_holidays_read on public.academic_calendar_holidays;
create policy calendar_holidays_read on public.academic_calendar_holidays for select to authenticated
  using (
    (approval_status = 'approved' and is_published
     and exists (select 1 from public.cal_actor_roles(university_id) r
                  where r.role = 'university_admin'
                     or college_id is null or r.college_id = college_id))
    or public.cal_is_university_admin(university_id)
    or exists (select 1 from public.cal_actor_roles(university_id) r
                where r.role = 'principal' and r.college_id = college_id)
  );
drop policy if exists calendar_working_days_read on public.academic_calendar_working_days;
create policy calendar_working_days_read on public.academic_calendar_working_days for select to authenticated
  using (exists (select 1 from public.cal_actor_roles(university_id) r
                  where r.role = 'university_admin' or college_id is null or r.college_id = college_id));
drop policy if exists calendar_rules_read on public.academic_calendar_reminder_rules;
create policy calendar_rules_read on public.academic_calendar_reminder_rules for select to authenticated
  using (public.cal_is_university_admin(university_id)
         or exists (select 1 from public.cal_actor_roles(university_id) r
                     where r.role = 'principal' and (college_id is null or r.college_id = college_id)));
drop policy if exists calendar_settings_read on public.academic_calendar_settings;
create policy calendar_settings_read on public.academic_calendar_settings for select to authenticated
  using (exists (select 1 from public.cal_actor_roles(university_id) r));

drop policy if exists calendar_reminders_read on public.academic_calendar_reminders;
create policy calendar_reminders_read on public.academic_calendar_reminders for select to authenticated
  using (recipient_id = (select auth.uid())
         or public.cal_is_university_admin(university_id)
         or exists (select 1 from public.cal_actor_roles(university_id) r
                     where r.role = 'principal' and r.college_id = college_id)
         or exists (select 1 from public.cal_actor_roles(university_id) r
                     where r.role = 'hod' and r.college_id = college_id));
drop policy if exists calendar_deliveries_read on public.academic_calendar_reminder_deliveries;
create policy calendar_deliveries_read on public.academic_calendar_reminder_deliveries for select to authenticated
  using (exists (select 1 from public.academic_calendar_reminders r
                  where r.id = reminder_id
                    and (r.recipient_id = (select auth.uid()) or public.cal_is_university_admin(r.university_id))));

grant select on public.academic_calendar_categories,
  public.academic_calendar_events, public.academic_calendar_event_colleges,
  public.academic_calendar_event_recipients, public.academic_calendar_event_attachments,
  public.academic_calendar_event_approvals, public.academic_calendar_event_revisions,
  public.academic_calendar_events_log, public.academic_calendar_holidays,
  public.academic_calendar_working_days, public.academic_calendar_reminder_rules,
  public.academic_calendar_reminders, public.academic_calendar_reminder_deliveries,
  public.academic_calendar_settings to authenticated;
grant insert, delete on public.academic_calendar_event_attachments to authenticated;
grant execute on function public.cal_is_working_day(uuid, uuid, date),
  public.cal_event_visible(uuid), public.cal_can_manage_event(uuid),
  public.cal_schedule_source_reminders(text, uuid, timestamptz, text, uuid, uuid, uuid[]),
  public.cal_schedule_event_reminders(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 17. Permissions seed (Phase 4 dynamic RBAC)
-- ---------------------------------------------------------------------------

do $$
declare
  v_perm record;
  v_role record;
begin
  for v_perm in select * from (values
    ('calendar.view', 'View academic calendar'),
    ('calendar.event.create', 'Create calendar events'),
    ('calendar.event.approve', 'Approve calendar events'),
    ('calendar.holiday.manage', 'Manage holidays and working days'),
    ('calendar.settings.manage', 'Manage calendar settings and categories'),
    ('calendar.reminder.manage', 'Manage reminder rules and delivery'),
    ('calendar.reports.view', 'View calendar reports')
  ) as t(permission_code, permission_name) loop
    insert into public.permissions (permission_code, permission_name, module_name, description)
    values (v_perm.permission_code, v_perm.permission_name, 'academic_calendar', v_perm.permission_name)
    on conflict (module_name, permission_code) do nothing;
  end loop;

  for v_role in select u.id as university_id, r.id as role_id, r.role_code
                  from public.universities u
                  join public.roles r on r.university_id = u.id and r.is_active loop
    insert into public.role_permissions (role_id, permission_id, is_allowed)
    select v_role.role_id, p.id, true
    from public.permissions p
    where p.module_name = 'academic_calendar'
      and case v_role.role_code
        when 'university_admin' then true
        when 'principal' then p.permission_code in (
          'calendar.view','calendar.event.create','calendar.event.approve','calendar.holiday.manage','calendar.reminder.manage','calendar.reports.view')
        when 'hod' then p.permission_code in (
          'calendar.view','calendar.event.create','calendar.reports.view')
        when 'faculty' then p.permission_code in ('calendar.view')
        when 'student' then p.permission_code in ('calendar.view')
        else false
      end
    on conflict (role_id, permission_id) do nothing;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 18. Private storage bucket for event attachments
-- Path convention: {university_id}/{uploader_user_id}/{event_id}/{uuid}-{filename}
-- Reads require a registered attachment row whose event is visible.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'academic-calendar-attachments', 'academic-calendar-attachments', false, 10485760,
  array[
    'application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/jpeg', 'image/png', 'text/plain', 'text/csv', 'application/zip'
  ]
)
on conflict (id) do update set public = false;

drop policy if exists calendar_attachments_bucket_read on storage.objects;
create policy calendar_attachments_bucket_read on storage.objects for select to authenticated
  using (
    bucket_id = 'academic-calendar-attachments'
    and exists (
      select 1 from public.academic_calendar_event_attachments a
      where a.storage_path = name and public.cal_event_visible(a.event_id))
  );
drop policy if exists calendar_attachments_bucket_insert on storage.objects;
create policy calendar_attachments_bucket_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'academic-calendar-attachments'
    and split_part(name, '/', 2) = (select auth.uid())::text
  );
drop policy if exists calendar_attachments_bucket_delete on storage.objects;
create policy calendar_attachments_bucket_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'academic-calendar-attachments'
    and split_part(name, '/', 2) = (select auth.uid())::text
    and exists (
      select 1 from public.academic_calendar_event_attachments a
      where a.storage_path = name and public.cal_can_manage_event(a.event_id))
  );

comment on table public.academic_calendar_events is 'Phase 15 calendar events. Writes via RPCs; reads via cal_event_visible RLS.';
comment on table public.academic_calendar_reminders is 'Phase 15 reminders. Sent only after successful delivery; external channels require a configured provider (Phase 16).';






