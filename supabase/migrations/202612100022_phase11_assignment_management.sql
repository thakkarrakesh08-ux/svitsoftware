-- Phase 11: Complete Assignment Management & Faculty Work Monitoring System
-- ---------------------------------------------------------------------------
-- Incremental migration: reuses universities/colleges/departments/profiles/
-- user_roles/academic_years, Phase 6 faculty_profiles, Phase 5 notifications
-- (notifications/notification_receipts) and Phase 10 warning_suggestions.
-- The legacy class `assignments` table (migration 006) is untouched.
--
-- Design:
--   * Dynamic masters: categories, priorities, statuses (with permitted
--     transitions), assignment types and settings (university + college).
--   * faculty_assignments is the main record; assignment_recipients holds one
--     independently tracked row per assigned faculty member.
--   * All mutations go through SECURITY DEFINER RPCs (search_path = '',
--     fully qualified, PUBLIC/anon revoked). Browser-supplied college /
--     department ids are never trusted: scope is derived from
--     current_university_id()/current_college_id()/current_department_id().
--   * Publishing is atomic: recipient resolution/validation happens inside
--     publish_faculty_assignment before any row is written; any failure
--     rolls the whole transaction back.
--   * assignment_events is append-only (trigger + no write grants).
--   * Private storage bucket `assignment-documents`; signed URLs only.
-- ---------------------------------------------------------------------------

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Dynamic masters
-- ---------------------------------------------------------------------------

create table if not exists public.assignment_categories (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  code text not null check (length(btrim(code)) between 1 and 60),
  kind text not null default 'other' check (kind in ('academic', 'administrative', 'other')),
  description text not null default '',
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists assignment_categories_scope_code_key
  on public.assignment_categories(university_id, coalesce(college_id, '00000000-0000-0000-0000-000000000000'::uuid), code);
create index if not exists assignment_categories_university_idx
  on public.assignment_categories(university_id, college_id, is_active, sort_order);

create table if not exists public.assignment_priorities (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  code text not null check (length(btrim(code)) between 1 and 60),
  color text not null default '#64748b',
  display_order integer not null default 0,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists assignment_priorities_scope_code_key
  on public.assignment_priorities(university_id, coalesce(college_id, '00000000-0000-0000-0000-000000000000'::uuid), code);
create index if not exists assignment_priorities_university_idx
  on public.assignment_priorities(university_id, college_id, is_active, display_order);

create table if not exists public.assignment_statuses (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  code text not null check (length(btrim(code)) between 1 and 60),
  color text not null default '#64748b',
  display_order integer not null default 0,
  is_terminal boolean not null default false,
  allowed_next_codes text[] not null default '{}',
  is_system boolean not null default true,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists assignment_statuses_scope_code_key
  on public.assignment_statuses(university_id, coalesce(college_id, '00000000-0000-0000-0000-000000000000'::uuid), code);
create index if not exists assignment_statuses_university_idx
  on public.assignment_statuses(university_id, college_id, is_active, display_order);

create table if not exists public.assignment_types (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  code text not null check (length(btrim(code)) between 1 and 60),
  description text not null default '',
  allowed_roles text[] not null default '{}',
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists assignment_types_scope_code_key
  on public.assignment_types(university_id, coalesce(college_id, '00000000-0000-0000-0000-000000000000'::uuid), code);
create index if not exists assignment_types_university_idx
  on public.assignment_types(university_id, college_id, is_active, sort_order);

create table if not exists public.assignment_settings (
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  numbering_format text not null default 'ASG-{YYYY}-{SEQ5}',
  default_priority_code text not null default 'normal',
  reminder_days_before integer[] not null default array[3, 1, 0],
  overdue_repeat_days integer not null default 1 check (overdue_repeat_days between 0 and 365),
  allow_late_submission boolean not null default true,
  max_file_size_bytes bigint not null default 10485760 check (max_file_size_bytes between 1024 and 52428800),
  allowed_file_extensions text[] not null default array['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'jpg', 'jpeg', 'png', 'txt', 'zip'],
  max_submission_versions integer not null default 10 check (max_submission_versions between 1 and 100),
  revision_allowed boolean not null default true,
  max_revision_count integer not null default 3 check (max_revision_count between 0 and 50),
  hod_review_required boolean not null default true,
  principal_review_required boolean not null default false,
  marks_enabled boolean not null default false,
  completion_rule text not null default 'approved_over_eligible',
  retention_days integer not null default 0 check (retention_days between 0 and 3650),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
-- At most one university-level row and one row per college (college_id is
-- nullable for the university-level row, so uniqueness is via partial indexes).
create unique index if not exists assignment_settings_university_level_key
  on public.assignment_settings(university_id) where college_id is null;
create unique index if not exists assignment_settings_college_level_key
  on public.assignment_settings(university_id, college_id) where college_id is not null;

create table if not exists public.assignment_sequences (
  university_id uuid not null references public.universities(id) on delete cascade,
  college_scope uuid not null default '00000000-0000-0000-0000-000000000000'::uuid,
  year integer not null,
  last_value bigint not null default 0,
  primary key (university_id, college_scope, year)
);
alter table public.assignment_sequences enable row level security;

-- ---------------------------------------------------------------------------
-- 2. Main assignment record + per-recipient tracking
-- ---------------------------------------------------------------------------

create table if not exists public.faculty_assignments (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  department_id uuid references public.departments(id) on delete set null,
  assignment_number text not null,
  title text not null check (length(btrim(title)) between 1 and 300),
  description text not null default '',
  instructions text not null default '',
  category_id uuid references public.assignment_categories(id) on delete set null,
  priority_id uuid references public.assignment_priorities(id) on delete set null,
  assignment_type text not null default 'individual',
  created_by uuid not null references auth.users(id) on delete restrict,
  assigned_by_role text not null default '',
  start_at timestamptz not null,
  due_at timestamptz not null,
  timezone text not null default 'Asia/Kolkata',
  requires_acknowledgement boolean not null default true,
  requires_document boolean not null default false,
  allow_multiple_submissions boolean not null default true,
  maximum_file_size bigint not null default 10485760 check (maximum_file_size between 1024 and 52428800),
  allowed_file_types jsonb not null default '["pdf","doc","docx","jpg","jpeg","png","txt"]'::jsonb,
  status text not null default 'draft'
    check (status in ('draft', 'published', 'cancelled', 'archived')),
  parent_assignment_id uuid references public.faculty_assignments(id) on delete set null,
  academic_year_id uuid references public.academic_years(id) on delete set null,
  -- submission / review configuration (copied from effective settings at save)
  submission_text_required boolean not null default false,
  work_summary_required boolean not null default false,
  progress_updates_required boolean not null default false,
  document_required boolean not null default false,
  allow_late_submission boolean not null default true,
  late_policy text not null default 'allow',
  hod_review_required boolean not null default true,
  principal_review_required boolean not null default false,
  marks_enabled boolean not null default false,
  revision_allowed boolean not null default true,
  max_revision_count integer not null default 3 check (max_revision_count between 0 and 50),
  max_submission_versions integer not null default 10 check (max_submission_versions between 1 and 100),
  approval_remarks_required boolean not null default false,
  reminder_days_before integer[] not null default array[3, 1, 0],
  draft_recipients jsonb not null default '{}'::jsonb,
  published_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users(id) on delete set null,
  cancel_reason text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (due_at > start_at)
);
create unique index if not exists faculty_assignments_number_key
  on public.faculty_assignments(university_id, assignment_number);
create index if not exists faculty_assignments_scope_idx
  on public.faculty_assignments(university_id, college_id, department_id, status, due_at desc);
create index if not exists faculty_assignments_creator_idx
  on public.faculty_assignments(created_by, created_at desc);
create index if not exists faculty_assignments_category_idx
  on public.faculty_assignments(category_id, status);
create index if not exists faculty_assignments_priority_idx
  on public.faculty_assignments(priority_id, status);

create table if not exists public.assignment_recipients (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  department_id uuid references public.departments(id) on delete set null,
  assignment_id uuid not null references public.faculty_assignments(id) on delete restrict,
  faculty_id uuid references public.faculty_profiles(id) on delete set null,
  recipient_user_id uuid not null references public.profiles(id) on delete restrict,
  recipient_role text not null default 'faculty',
  recipient_status text not null default 'assigned',
  current_due_at timestamptz not null,
  assigned_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  started_at timestamptz,
  first_submitted_at timestamptz,
  last_submitted_at timestamptz,
  approved_at timestamptz,
  completed_at timestamptz,
  progress_percentage integer not null default 0 check (progress_percentage between 0 and 100),
  work_summary text not null default '',
  is_overdue boolean not null default false,
  overdue_since timestamptz,
  revision_due_at timestamptz,
  revision_count integer not null default 0 check (revision_count >= 0),
  submission_count integer not null default 0 check (submission_count >= 0),
  last_reminder_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (assignment_id, recipient_user_id)
);
create index if not exists assignment_recipients_user_idx
  on public.assignment_recipients(recipient_user_id, recipient_status, current_due_at);
create index if not exists assignment_recipients_assignment_idx
  on public.assignment_recipients(assignment_id, recipient_status);
create index if not exists assignment_recipients_scope_idx
  on public.assignment_recipients(university_id, college_id, department_id, recipient_status, current_due_at);
create index if not exists assignment_recipients_overdue_idx
  on public.assignment_recipients(current_due_at, recipient_status) where is_overdue;

create table if not exists public.assignment_submissions (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  assignment_id uuid not null references public.faculty_assignments(id) on delete restrict,
  assignment_recipient_id uuid not null references public.assignment_recipients(id) on delete restrict,
  submitted_by uuid not null references auth.users(id) on delete restrict,
  submission_version integer not null check (submission_version >= 1),
  submission_text text not null default '',
  work_summary text not null default '',
  submitted_at timestamptz,
  is_late boolean not null default false,
  is_late_exception boolean not null default false,
  late_exception_reason text,
  late_exception_approved_by uuid references auth.users(id) on delete set null,
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'under_review', 'approved', 'rejected', 'returned_for_revision')),
  created_at timestamptz not null default now(),
  unique (assignment_recipient_id, submission_version)
);
create index if not exists assignment_submissions_recipient_idx
  on public.assignment_submissions(assignment_recipient_id, submission_version desc);

create table if not exists public.assignment_submission_documents (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  assignment_id uuid not null references public.faculty_assignments(id) on delete restrict,
  assignment_recipient_id uuid not null references public.assignment_recipients(id) on delete restrict,
  submission_id uuid not null references public.assignment_submissions(id) on delete restrict,
  storage_path text not null unique,
  original_file_name text not null,
  mime_type text not null default '',
  file_size bigint not null default 0 check (file_size >= 0),
  file_extension text not null default '',
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists assignment_submission_documents_submission_idx
  on public.assignment_submission_documents(submission_id);

create table if not exists public.assignment_reviews (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  assignment_id uuid not null references public.faculty_assignments(id) on delete restrict,
  assignment_recipient_id uuid not null references public.assignment_recipients(id) on delete restrict,
  submission_id uuid references public.assignment_submissions(id) on delete set null,
  reviewed_by uuid not null references auth.users(id) on delete restrict,
  reviewer_role text not null default '',
  review_stage text not null default 'hod',
  review_status text not null
    check (review_status in ('approved', 'rejected', 'returned_for_revision', 'more_information_required')),
  remarks text not null default '',
  marks_or_score numeric(8,2) check (marks_or_score is null or marks_or_score >= 0),
  revision_due_at timestamptz,
  reviewed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists assignment_reviews_recipient_idx
  on public.assignment_reviews(assignment_recipient_id, reviewed_at desc);

create table if not exists public.assignment_events (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  assignment_id uuid not null references public.faculty_assignments(id) on delete restrict,
  assignment_recipient_id uuid references public.assignment_recipients(id) on delete set null,
  event_type text not null,
  old_status text,
  new_status text,
  remarks text,
  performed_by uuid references auth.users(id) on delete set null,
  performed_by_role text,
  event_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists assignment_events_assignment_idx
  on public.assignment_events(assignment_id, created_at desc);
create index if not exists assignment_events_recipient_idx
  on public.assignment_events(assignment_recipient_id, created_at desc);
create index if not exists assignment_events_university_idx
  on public.assignment_events(university_id, event_type, created_at desc);

create table if not exists public.assignment_comments (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  assignment_id uuid not null references public.faculty_assignments(id) on delete restrict,
  assignment_recipient_id uuid not null references public.assignment_recipients(id) on delete restrict,
  author_user_id uuid not null references auth.users(id) on delete restrict,
  author_role text not null default '',
  comment_text text not null check (length(btrim(comment_text)) between 1 and 4000),
  visibility text not null default 'shared' check (visibility in ('shared', 'reviewer_only')),
  created_at timestamptz not null default now()
);
create index if not exists assignment_comments_recipient_idx
  on public.assignment_comments(assignment_recipient_id, created_at desc);

create table if not exists public.assignment_reminders (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  assignment_id uuid not null references public.faculty_assignments(id) on delete restrict,
  assignment_recipient_id uuid not null references public.assignment_recipients(id) on delete restrict,
  reminder_type text not null
    check (reminder_type in ('before_due', 'due_today', 'overdue', 'manual')),
  scheduled_at timestamptz,
  sent_at timestamptz,
  sent_by uuid references auth.users(id) on delete set null,
  status text not null default 'scheduled' check (status in ('scheduled', 'sent', 'failed', 'skipped')),
  message text not null default '',
  error_message text,
  created_at timestamptz not null default now()
);
-- A scheduled reminder for a given recipient/type/time fires at most once.
create unique index if not exists assignment_reminders_dedupe_key
  on public.assignment_reminders(assignment_recipient_id, reminder_type, scheduled_at)
  where scheduled_at is not null;
create index if not exists assignment_reminders_pending_idx
  on public.assignment_reminders(scheduled_at, status) where status = 'scheduled';
create index if not exists assignment_reminders_recipient_idx
  on public.assignment_reminders(assignment_recipient_id, created_at desc);

create table if not exists public.assignment_escalations (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  assignment_id uuid not null references public.faculty_assignments(id) on delete restrict,
  assignment_recipient_id uuid not null references public.assignment_recipients(id) on delete restrict,
  escalated_by uuid not null references auth.users(id) on delete restrict,
  escalated_to uuid references auth.users(id) on delete set null,
  escalated_to_role text not null default 'principal',
  reason text not null check (length(btrim(reason)) between 1 and 2000),
  escalation_level integer not null default 1 check (escalation_level >= 1),
  status text not null default 'open' check (status in ('open', 'resolved', 'cancelled')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  resolution_note text
);
create unique index if not exists assignment_escalations_open_key
  on public.assignment_escalations(assignment_recipient_id) where status = 'open';
create index if not exists assignment_escalations_scope_idx
  on public.assignment_escalations(university_id, status, created_at desc);

create table if not exists public.assignment_due_extensions (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  assignment_id uuid not null references public.faculty_assignments(id) on delete restrict,
  assignment_recipient_id uuid references public.assignment_recipients(id) on delete set null,
  old_due_at timestamptz not null,
  new_due_at timestamptz not null,
  reason text not null check (length(btrim(reason)) between 1 and 2000),
  approved_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (new_due_at > old_due_at)
);
create index if not exists assignment_due_extensions_assignment_idx
  on public.assignment_due_extensions(assignment_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 3. Touch triggers + append-only protection
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
  tables text[] := array[
    'assignment_categories', 'assignment_priorities', 'assignment_statuses',
    'assignment_types', 'faculty_assignments', 'assignment_recipients',
    'assignment_settings'
  ];
begin
  foreach t in array tables loop
    execute format('drop trigger if exists %I on public.%I;', t || '_touch', t);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.touch_updated_at();',
      t || '_touch', t);
  end loop;
end $$;

create or replace function public.prevent_assignment_event_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'assignment_events is append-only and cannot be edited or deleted'
    using errcode = '42501';
end
$$;

drop trigger if exists assignment_events_no_update on public.assignment_events;
create trigger assignment_events_no_update
  before update or delete on public.assignment_events
  for each row execute function public.prevent_assignment_event_mutation();

create or replace function public.prevent_assignment_history_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'Assignment submission/review history cannot be physically deleted'
    using errcode = '42501';
end
$$;

do $$
declare
  t text;
  tables text[] := array[
    'assignment_submissions', 'assignment_reviews',
    'assignment_submission_documents', 'assignment_due_extensions'
  ];
begin
  foreach t in array tables loop
    execute format('drop trigger if exists %I on public.%I;', t || '_no_delete', t);
    execute format(
      'create trigger %I before delete on public.%I for each row execute function public.prevent_assignment_history_delete();',
      t || '_no_delete', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Scope helpers (SECURITY DEFINER, empty search_path, fully qualified)
-- ---------------------------------------------------------------------------

create or replace function public.assignment_is_manager(p_assignment_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((
    select case public.current_user_role()
      when 'university_admin' then
        a.university_id = public.current_university_id()
      when 'principal' then
        a.university_id = public.current_university_id()
        and a.college_id = public.current_college_id()
      when 'hod' then
        a.university_id = public.current_university_id()
        and a.college_id = public.current_college_id()
        and a.department_id = public.current_department_id()
      else false
    end
    from public.faculty_assignments a
    where a.id = p_assignment_id
  ), false)
$$;

create or replace function public.assignment_can_read(p_assignment_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce(
    public.assignment_is_manager(p_assignment_id)
    or exists (
      select 1 from public.faculty_assignments a
      where a.id = p_assignment_id and a.created_by = (select auth.uid())
    )
    or exists (
      select 1 from public.assignment_recipients r
      where r.assignment_id = p_assignment_id
        and r.recipient_user_id = (select auth.uid())
    ),
    false
  )
$$;

create or replace function public.assignment_recipient_can_read(p_recipient_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((
    select public.assignment_is_manager(r.assignment_id)
      or r.recipient_user_id = (select auth.uid())
    from public.assignment_recipients r
    where r.id = p_recipient_id
  ), false)
$$;

create or replace function public.assignment_recipient_is_manager(p_recipient_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((
    select public.assignment_is_manager(r.assignment_id)
    from public.assignment_recipients r
    where r.id = p_recipient_id
  ), false)
$$;

create or replace function public.assignment_master_can_read(
  p_university_id uuid, p_college_id uuid
)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce(
    p_university_id = public.current_university_id()
    and (p_college_id is null
         or public.current_user_role() = 'university_admin'
         or p_college_id = public.current_college_id()),
    false
  )
$$;

create or replace function public.assignment_document_can_read(p_object_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select case
    when split_part(p_object_name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.assignment_recipient_can_read(split_part(p_object_name, '/', 2)::uuid)
    else false
  end
$$;

create or replace function public.assignment_document_can_upload(p_object_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select case
    when split_part(p_object_name, '/', 3) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then exists (
        select 1
        from public.assignment_recipients r
        where r.id = split_part(p_object_name, '/', 2)::uuid
          and r.recipient_user_id = split_part(p_object_name, '/', 3)::uuid
          and r.recipient_user_id = (select auth.uid())
          and r.recipient_status not in ('approved', 'rejected', 'cancelled')
      )
    else false
  end
$$;

revoke all on function public.assignment_is_manager(uuid) from public;
revoke all on function public.assignment_can_read(uuid) from public;
revoke all on function public.assignment_recipient_can_read(uuid) from public;
revoke all on function public.assignment_recipient_is_manager(uuid) from public;
revoke all on function public.assignment_master_can_read(uuid, uuid) from public;
revoke all on function public.assignment_document_can_read(text) from public;
revoke all on function public.assignment_document_can_upload(text) from public;
grant execute on function public.assignment_is_manager(uuid) to authenticated;
grant execute on function public.assignment_can_read(uuid) to authenticated;
grant execute on function public.assignment_recipient_can_read(uuid) to authenticated;
grant execute on function public.assignment_recipient_is_manager(uuid) to authenticated;
grant execute on function public.assignment_master_can_read(uuid, uuid) to authenticated;
grant execute on function public.assignment_document_can_read(text) to authenticated;
grant execute on function public.assignment_document_can_upload(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Internal helpers: settings, numbering, events, notifications
-- ---------------------------------------------------------------------------

create or replace function public.effective_assignment_settings(
  p_university_id uuid, p_college_id uuid
)
returns table (
  numbering_format text,
  default_priority_code text,
  reminder_days_before integer[],
  overdue_repeat_days integer,
  allow_late_submission boolean,
  max_file_size_bytes bigint,
  allowed_file_extensions text[],
  max_submission_versions integer,
  revision_allowed boolean,
  max_revision_count integer,
  hod_review_required boolean,
  principal_review_required boolean,
  marks_enabled boolean,
  completion_rule text,
  retention_days integer
)
language sql stable security definer
set search_path = ''
as $$
  select
    coalesce(c.numbering_format, u.numbering_format, 'ASG-{YYYY}-{SEQ5}'),
    coalesce(c.default_priority_code, u.default_priority_code, 'normal'),
    coalesce(c.reminder_days_before, u.reminder_days_before, array[3, 1, 0]),
    coalesce(c.overdue_repeat_days, u.overdue_repeat_days, 1),
    coalesce(c.allow_late_submission, u.allow_late_submission, true),
    coalesce(c.max_file_size_bytes, u.max_file_size_bytes, 10485760),
    coalesce(c.allowed_file_extensions, u.allowed_file_extensions,
      array['pdf','doc','docx','xls','xlsx','ppt','pptx','jpg','jpeg','png','txt','zip']),
    coalesce(c.max_submission_versions, u.max_submission_versions, 10),
    coalesce(c.revision_allowed, u.revision_allowed, true),
    coalesce(c.max_revision_count, u.max_revision_count, 3),
    coalesce(c.hod_review_required, u.hod_review_required, true),
    coalesce(c.principal_review_required, u.principal_review_required, false),
    coalesce(c.marks_enabled, u.marks_enabled, false),
    coalesce(c.completion_rule, u.completion_rule, 'approved_over_eligible'),
    coalesce(c.retention_days, u.retention_days, 0)
  from (
    select * from public.assignment_settings
    where university_id = p_university_id and college_id is null
    limit 1
  ) u
  full join (
    select * from public.assignment_settings
    where university_id = p_university_id and college_id = p_college_id
    limit 1
  ) c on true;
$$;

create or replace function public.next_assignment_number(
  p_university_id uuid, p_college_id uuid, p_format text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year integer := extract(year from current_date)::integer;
  v_scope uuid := coalesce(p_college_id, '00000000-0000-0000-0000-000000000000'::uuid);
  v_next bigint;
  v_college_code text := '';
  v_fmt text := coalesce(nullif(btrim(p_format), ''), 'ASG-{YYYY}-{SEQ5}');
begin
  if p_college_id is not null then
    select upper(coalesce(c.college_code, '')) into v_college_code
    from public.colleges c where c.id = p_college_id;
  end if;

  insert into public.assignment_sequences(university_id, college_scope, year, last_value)
  values (p_university_id, v_scope, v_year, 1)
  on conflict (university_id, college_scope, year)
  do update set last_value = public.assignment_sequences.last_value + 1
  returning last_value into v_next;

  return replace(
    replace(
      replace(v_fmt, '{YYYY}', v_year::text),
      '{SEQ5}', lpad(v_next::text, 5, '0')),
    '{COLLEGE}', coalesce(nullif(v_college_code, ''), 'UNIV'));
end
$$;

create or replace function public.log_assignment_event(
  p_university_id uuid,
  p_assignment_id uuid,
  p_recipient_id uuid,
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
  insert into public.assignment_events (
    university_id, assignment_id, assignment_recipient_id, event_type,
    old_status, new_status, remarks, performed_by, performed_by_role, event_data
  ) values (
    p_university_id, p_assignment_id, p_recipient_id, p_event_type,
    p_old_status, p_new_status, p_remarks, (select auth.uid()),
    public.current_user_role()::text, coalesce(p_event_data, '{}'::jsonb)
  )
  returning id into v_id;
  return v_id;
end
$$;

-- In-app notification through the existing Phase 5 architecture.
create or replace function public.notify_assignment_users(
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

  for v_user in select distinct u from unnest(p_user_ids) as u loop
    select ur.department_id into v_department
    from public.user_roles ur
    where ur.user_id = v_user and ur.is_active and ur.department_id is not null
    order by ur.created_at
    limit 1;
    v_department := coalesce(v_department, p_fallback_department_id);
    if v_department is null then
      -- notifications.department_id is NOT NULL; use any department in scope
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
      -- System context (pg_cron refresh): attribute to a university admin of
      -- the notification department's university, else any active member.
      select ur.user_id into v_sender
      from public.departments d
      join public.user_roles ur
        on ur.university_id = d.university_id and ur.is_active
      where d.id = v_department
      order by case when ur.role = 'university_admin' then 0 else 1 end, ur.created_at
      limit 1;
    end if;
    if v_sender is null then
      continue;
    end if;

    insert into public.notifications (sender_id, department_id, recipient_id, title, message)
    values (
      v_sender, v_department, v_user,
      left(p_title, 160), left(p_message, 4000)
    )
    returning id into v_notification_id;

    insert into public.notification_receipts (notification_id, user_id)
    values (v_notification_id, v_user)
    on conflict do nothing;
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$$;

revoke all on function public.effective_assignment_settings(uuid, uuid) from public;
revoke all on function public.next_assignment_number(uuid, uuid, text) from public;
revoke all on function public.log_assignment_event(uuid, uuid, uuid, text, text, text, text, jsonb) from public;
revoke all on function public.notify_assignment_users(uuid[], text, text, uuid) from public;
grant execute on function public.effective_assignment_settings(uuid, uuid) to authenticated;
grant execute on function public.next_assignment_number(uuid, uuid, text) to authenticated;
-- log/notify helpers stay owner-only (called from other definer RPCs).

-- ---------------------------------------------------------------------------
-- 6. Workflow RPCs
-- ---------------------------------------------------------------------------

create or replace function public.assignment_int_array(p_value jsonb)
returns integer[]
language sql immutable security definer
set search_path = ''
as $$
  select case when pg_catalog.jsonb_typeof(p_value) = 'array'
    then (select pg_catalog.array_agg((x)::integer) from pg_catalog.jsonb_array_elements_text(p_value) x)
    else null end
$$;
revoke all on function public.assignment_int_array(jsonb) from public;

-- Resolve the actor's permitted (college, department, type) scope.
create or replace function public.resolve_assignment_scope(p_payload jsonb)
returns table (college_id uuid, department_id uuid, assignment_type text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := public.current_user_role()::text;
  v_university uuid := public.current_university_id();
  v_college uuid := nullif(p_payload ->> 'college_id', '')::uuid;
  v_department uuid := nullif(p_payload ->> 'department_id', '')::uuid;
  v_type text := coalesce(nullif(p_payload ->> 'assignment_type', ''), 'individual');
begin
  if v_role is null or v_university is null then
    raise exception 'No active role assignment for assignments' using errcode = '42501';
  end if;
  if v_type not in ('individual', 'group', 'department_wide', 'college_wide', 'university_wide') then
    raise exception 'Unknown assignment type' using errcode = '23514';
  end if;

  if v_role = 'hod' then
    if v_type not in ('individual', 'group', 'department_wide') then
      raise exception 'HODs can only create individual, group or department-wide assignments' using errcode = '42501';
    end if;
    return query select public.current_college_id(), public.current_department_id(), v_type;
  elsif v_role = 'principal' then
    if v_type = 'university_wide' then
      raise exception 'Principals cannot create university-wide assignments' using errcode = '42501';
    end if;
    v_college := public.current_college_id();
    if v_department is not null and not exists (
      select 1 from public.departments d
      where d.id = v_department and d.college_id = v_college and d.university_id = v_university
    ) then
      raise exception 'Selected department is outside your college' using errcode = '42501';
    end if;
    if v_type = 'college_wide' then
      v_department := null;
    elsif v_department is null and v_type <> 'individual' then
      raise exception 'Select a department for this assignment type' using errcode = '23514';
    end if;
    return query select v_college, v_department, v_type;
  elsif v_role = 'university_admin' then
    if v_college is not null and not exists (
      select 1 from public.colleges c
      where c.id = v_college and c.university_id = v_university
    ) then
      raise exception 'Selected college is outside your university' using errcode = '42501';
    end if;
    if v_department is not null and not exists (
      select 1 from public.departments d
      where d.id = v_department
        and d.university_id = v_university
        and (v_college is null or d.college_id = v_college)
    ) then
      raise exception 'Selected department is outside your university/college' using errcode = '42501';
    end if;
    if v_type <> 'university_wide' and v_college is null then
      raise exception 'Select a college for this assignment type' using errcode = '23514';
    end if;
    return query select v_college, v_department, v_type;
  else
    raise exception 'Only University Admin, Principal or HOD can create assignments' using errcode = '42501';
  end if;
end
$$;
revoke all on function public.resolve_assignment_scope(jsonb) from public;

-- Create/update a DRAFT. Publishing is a separate atomic step.
create or replace function public.upsert_assignment_draft(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_university uuid := public.current_university_id();
  v_role text := public.current_user_role()::text;
  v_scope record;
  v_settings record;
  v_existing public.faculty_assignments%rowtype;
  v_assignment_id uuid := nullif(p_payload ->> 'id', '')::uuid;
  v_number text;
  v_category uuid := nullif(p_payload ->> 'category_id', '')::uuid;
  v_priority uuid := nullif(p_payload ->> 'priority_id', '')::uuid;
  v_start timestamptz := nullif(p_payload ->> 'start_at', '')::timestamptz;
  v_due timestamptz := nullif(p_payload ->> 'due_at', '')::timestamptz;
  v_title text := nullif(btrim(coalesce(p_payload ->> 'title', '')), '');
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if v_title is null then
    raise exception 'Assignment title is required' using errcode = '23514';
  end if;
  if v_start is null or v_due is null or v_due <= v_start then
    raise exception 'Due date/time must be after start date/time' using errcode = '23514';
  end if;

  select * into v_scope from public.resolve_assignment_scope(p_payload);

  if not exists (
    select 1 from public.assignment_categories c
    where c.id = v_category and c.university_id = v_university and c.is_active
      and (c.college_id is null or c.college_id = v_scope.college_id)
  ) then
    raise exception 'Choose an active assignment category in your scope' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.assignment_priorities p
    where p.id = v_priority and p.university_id = v_university and p.is_active
      and (p.college_id is null or p.college_id = v_scope.college_id)
  ) then
    raise exception 'Choose an active assignment priority' using errcode = '23514';
  end if;
  if exists (select 1 from public.assignment_types t
             where t.university_id = v_university and t.code = v_scope.assignment_type
               and t.is_active
               and (t.college_id is null or t.college_id = v_scope.college_id)) = false then
    raise exception 'Assignment type is not active in your scope' using errcode = '23514';
  end if;

  select * into v_settings
  from public.effective_assignment_settings(v_university, v_scope.college_id);

  if v_assignment_id is not null then
    select * into v_existing from public.faculty_assignments where id = v_assignment_id;
    if not found then
      raise exception 'Assignment draft not found' using errcode = 'P0002';
    end if;
    if v_existing.status <> 'draft' then
      raise exception 'Only draft assignments can be edited. Published assignments change only through authorized actions (cancel, extend, instructions update).' using errcode = '42501';
    end if;
    if v_existing.created_by <> v_uid and v_role <> 'university_admin' then
      raise exception 'Only the creator (or University Admin) can edit this draft' using errcode = '42501';
    end if;

    update public.faculty_assignments set
      college_id = v_scope.college_id,
      department_id = v_scope.department_id,
      title = v_title,
      description = coalesce(p_payload ->> 'description', ''),
      instructions = coalesce(p_payload ->> 'instructions', ''),
      category_id = v_category,
      priority_id = v_priority,
      assignment_type = v_scope.assignment_type,
      start_at = v_start,
      due_at = v_due,
      timezone = coalesce(nullif(p_payload ->> 'timezone', ''), 'Asia/Kolkata'),
      requires_acknowledgement = coalesce((p_payload ->> 'requires_acknowledgement')::boolean, true),
      requires_document = coalesce((p_payload ->> 'requires_document')::boolean, false),
      document_required = coalesce((p_payload ->> 'document_required')::boolean, false),
      submission_text_required = coalesce((p_payload ->> 'submission_text_required')::boolean, false),
      work_summary_required = coalesce((p_payload ->> 'work_summary_required')::boolean, false),
      progress_updates_required = coalesce((p_payload ->> 'progress_updates_required')::boolean, false),
      allow_multiple_submissions = coalesce((p_payload ->> 'allow_multiple_submissions')::boolean, true),
      maximum_file_size = coalesce(nullif(p_payload ->> 'maximum_file_size', '')::bigint, v_settings.max_file_size_bytes),
      allowed_file_types = coalesce(p_payload -> 'allowed_file_types', '["pdf","doc","docx","jpg","jpeg","png","txt"]'::jsonb),
      allow_late_submission = coalesce((p_payload ->> 'allow_late_submission')::boolean, v_settings.allow_late_submission),
      late_policy = coalesce(nullif(p_payload ->> 'late_policy', ''), case when coalesce((p_payload ->> 'allow_late_submission')::boolean, v_settings.allow_late_submission) then 'allow' else 'block' end),
      hod_review_required = coalesce((p_payload ->> 'hod_review_required')::boolean, v_settings.hod_review_required),
      principal_review_required = coalesce((p_payload ->> 'principal_review_required')::boolean, v_settings.principal_review_required),
      marks_enabled = coalesce((p_payload ->> 'marks_enabled')::boolean, v_settings.marks_enabled),
      revision_allowed = coalesce((p_payload ->> 'revision_allowed')::boolean, v_settings.revision_allowed),
      max_revision_count = coalesce(nullif(p_payload ->> 'max_revision_count', '')::integer, v_settings.max_revision_count),
      max_submission_versions = coalesce(nullif(p_payload ->> 'max_submission_versions', '')::integer, v_settings.max_submission_versions),
      approval_remarks_required = coalesce((p_payload ->> 'approval_remarks_required')::boolean, false),
      reminder_days_before = coalesce(
        public.assignment_int_array(p_payload -> 'reminder_days_before'),
        v_settings.reminder_days_before),
      academic_year_id = nullif(p_payload ->> 'academic_year_id', '')::uuid,
      draft_recipients = coalesce(p_payload -> 'recipients', '{}'::jsonb),
      assigned_by_role = v_role
    where id = v_assignment_id;
    return v_assignment_id;
  end if;

  -- Cross-check academic year belongs to the college/university.
  if nullif(p_payload ->> 'academic_year_id', '')::uuid is not null and not exists (
    select 1 from public.academic_years y
    where y.id = nullif(p_payload ->> 'academic_year_id', '')::uuid
      and y.university_id = v_university
      and (v_scope.college_id is null or y.college_id = v_scope.college_id)
  ) then
    raise exception 'Selected academic year is outside your scope' using errcode = '42501';
  end if;

  v_number := public.next_assignment_number(
    v_university, v_scope.college_id, v_settings.numbering_format);

  insert into public.faculty_assignments (
    university_id, college_id, department_id, assignment_number, title,
    description, instructions, category_id, priority_id, assignment_type,
    created_by, assigned_by_role, start_at, due_at, timezone,
    requires_acknowledgement, requires_document, document_required,
    submission_text_required, work_summary_required, progress_updates_required,
    allow_multiple_submissions, maximum_file_size, allowed_file_types,
    allow_late_submission, late_policy, hod_review_required,
    principal_review_required, marks_enabled, revision_allowed,
    max_revision_count, max_submission_versions, approval_remarks_required,
    reminder_days_before, academic_year_id, draft_recipients, status
  ) values (
    v_university, v_scope.college_id, v_scope.department_id, v_number, v_title,
    coalesce(p_payload ->> 'description', ''),
    coalesce(p_payload ->> 'instructions', ''),
    v_category, v_priority, v_scope.assignment_type,
    v_uid, v_role, v_start, v_due,
    coalesce(nullif(p_payload ->> 'timezone', ''), 'Asia/Kolkata'),
    coalesce((p_payload ->> 'requires_acknowledgement')::boolean, true),
    coalesce((p_payload ->> 'requires_document')::boolean, false),
    coalesce((p_payload ->> 'document_required')::boolean, false),
    coalesce((p_payload ->> 'submission_text_required')::boolean, false),
    coalesce((p_payload ->> 'work_summary_required')::boolean, false),
    coalesce((p_payload ->> 'progress_updates_required')::boolean, false),
    coalesce((p_payload ->> 'allow_multiple_submissions')::boolean, true),
    coalesce(nullif(p_payload ->> 'maximum_file_size', '')::bigint, v_settings.max_file_size_bytes),
    coalesce(p_payload -> 'allowed_file_types', '["pdf","doc","docx","jpg","jpeg","png","txt"]'::jsonb),
    coalesce((p_payload ->> 'allow_late_submission')::boolean, v_settings.allow_late_submission),
    coalesce(nullif(p_payload ->> 'late_policy', ''), case when coalesce((p_payload ->> 'allow_late_submission')::boolean, v_settings.allow_late_submission) then 'allow' else 'block' end),
    coalesce((p_payload ->> 'hod_review_required')::boolean, v_settings.hod_review_required),
    coalesce((p_payload ->> 'principal_review_required')::boolean, v_settings.principal_review_required),
    coalesce((p_payload ->> 'marks_enabled')::boolean, v_settings.marks_enabled),
    coalesce((p_payload ->> 'revision_allowed')::boolean, v_settings.revision_allowed),
    coalesce(nullif(p_payload ->> 'max_revision_count', '')::integer, v_settings.max_revision_count),
    coalesce(nullif(p_payload ->> 'max_submission_versions', '')::integer, v_settings.max_submission_versions),
    coalesce((p_payload ->> 'approval_remarks_required')::boolean, false),
    coalesce(
      public.assignment_int_array(p_payload -> 'reminder_days_before'),
      v_settings.reminder_days_before),
    nullif(p_payload ->> 'academic_year_id', '')::uuid,
    coalesce(p_payload -> 'recipients', '{}'::jsonb),
    'draft'
  )
  returning id into v_assignment_id;

  perform public.log_assignment_event(
    v_university, v_assignment_id, null, 'created', null, 'draft',
    null, jsonb_build_object('assignment_number', v_number));
  return v_assignment_id;
end
$$;

-- Atomically publish a draft: validates every recipient, then creates all
-- recipient rows, events, notifications and scheduled reminders, or nothing.
create or replace function public.publish_assignment(p_assignment_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role text := public.current_user_role()::text;
  v_a public.faculty_assignments%rowtype;
  v_recipients jsonb;
  v_mode text;
  v_ids uuid[] := '{}';
  v_id uuid;
  v_user record;
  v_faculty_profile uuid;
  v_count integer := 0;
  v_initial_status text;
  v_days integer;
  v_scheduled timestamptz;
  v_reminder_type text;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  select * into v_a from public.faculty_assignments where id = p_assignment_id for update;
  if not found then
    raise exception 'Assignment not found' using errcode = 'P0002';
  end if;
  if v_a.status <> 'draft' then
    raise exception 'Only a draft assignment can be published' using errcode = '23514';
  end if;
  if v_a.created_by <> v_uid and v_role <> 'university_admin' then
    raise exception 'Only the creator (or University Admin) can publish this assignment' using errcode = '42501';
  end if;
  -- Re-check manager scope for the assignment's college/department.
  if not public.assignment_is_manager(p_assignment_id) then
    raise exception 'Assignment is outside your management scope' using errcode = '42501';
  end if;

  v_recipients := coalesce(v_a.draft_recipients, '{}'::jsonb);
  v_mode := coalesce(nullif(v_recipients ->> 'mode', ''), 'selected');

  -- Selected mode: validate every supplied recipient BEFORE writing anything.
  if v_mode = 'selected' then
    if jsonb_typeof(coalesce(v_recipients -> 'user_ids', 'null'::jsonb)) <> 'array'
       or jsonb_array_length(v_recipients -> 'user_ids') = 0 then
      raise exception 'Select at least one recipient before publishing' using errcode = '23514';
    end if;
    for v_id in select distinct (x)::uuid from jsonb_array_elements_text(v_recipients -> 'user_ids') x loop
      if v_id = v_a.created_by then
        continue; -- creator is silently excluded from their own assignment
      end if;
      if not exists (
        select 1
        from public.user_roles ur
        join public.profiles p on p.id = ur.user_id and p.is_active
        join public.departments d on d.id = ur.department_id
        where ur.user_id = v_id
          and ur.is_active
          and ur.university_id = v_a.university_id
          and ur.role in ('faculty', 'hod', 'principal')
          and (v_a.college_id is null or ur.college_id = v_a.college_id)
          and (
            (v_role = 'hod' and ur.department_id = v_a.department_id)
            or (v_role in ('principal', 'university_admin')
                and (v_a.department_id is null or ur.department_id = v_a.department_id or ur.role = 'principal'))
          )
      ) then
        raise exception 'A selected recipient is inactive or outside the authorized scope; nothing was published' using errcode = '42501';
      end if;
      v_ids := v_ids || v_id;
    end loop;
  elsif v_mode = 'all_department' then
    if v_a.department_id is null then
      raise exception 'Department-wide publishing requires a department' using errcode = '23514';
    end if;
    select array_agg(distinct ur.user_id) into v_ids
    from public.user_roles ur
    join public.profiles p on p.id = ur.user_id and p.is_active
    where ur.is_active and ur.university_id = v_a.university_id
      and ur.college_id = v_a.college_id and ur.department_id = v_a.department_id
      and ur.role in ('faculty', 'hod')
      and ur.user_id <> v_a.created_by;
  elsif v_mode = 'all_college' then
    if v_role = 'hod' then
      raise exception 'HODs cannot publish college-wide assignments' using errcode = '42501';
    end if;
    select array_agg(distinct ur.user_id) into v_ids
    from public.user_roles ur
    join public.profiles p on p.id = ur.user_id and p.is_active
    where ur.is_active and ur.university_id = v_a.university_id
      and ur.college_id = v_a.college_id
      and ur.role in ('faculty', 'hod')
      and (v_a.department_id is null or ur.department_id = v_a.department_id)
      and ur.user_id <> v_a.created_by;
  elsif v_mode = 'all_university' then
    if v_role <> 'university_admin' then
      raise exception 'Only University Admin can publish university-wide assignments' using errcode = '42501';
    end if;
    select array_agg(distinct ur.user_id) into v_ids
    from public.user_roles ur
    join public.profiles p on p.id = ur.user_id and p.is_active
    where ur.is_active and ur.university_id = v_a.university_id
      and ur.role in ('faculty', 'hod', 'principal')
      and (v_a.college_id is null or ur.college_id = v_a.college_id)
      and ur.user_id <> v_a.created_by;
  else
    raise exception 'Unknown recipient selection mode' using errcode = '23514';
  end if;

  if v_ids is null or array_length(v_ids, 1) is null then
    raise exception 'No eligible recipients found; nothing was published' using errcode = '23514';
  end if;

  update public.faculty_assignments
  set status = 'published', published_at = now()
  where id = p_assignment_id;

  perform public.log_assignment_event(
    v_a.university_id, p_assignment_id, null, 'published', 'draft', 'published',
    null, jsonb_build_object('recipient_count', array_length(v_ids, 1)));

  v_initial_status := case when v_a.start_at > now() then 'scheduled' else 'assigned' end;

  for v_user in
    select distinct on (ur.user_id)
      ur.user_id,
      ur.role::text as role,
      ur.college_id,
      ur.department_id
    from public.user_roles ur
    where ur.user_id = any (v_ids)
      and ur.is_active
      and ur.university_id = v_a.university_id
      and ur.role in ('faculty', 'hod', 'principal')
    order by ur.user_id,
      case when ur.is_active then 0 else 1 end,
      case ur.role when 'faculty' then 0 when 'hod' then 1 else 2 end
  loop
    select fp.id into v_faculty_profile
    from public.faculty_profiles fp
    where fp.profile_id = v_user.user_id
      and (v_a.college_id is null or fp.college_id = v_a.college_id)
    order by fp.created_at
    limit 1;

    insert into public.assignment_recipients (
      university_id, college_id, department_id, assignment_id, faculty_id,
      recipient_user_id, recipient_role, recipient_status, current_due_at
    ) values (
      v_a.university_id,
      coalesce(v_user.college_id, v_a.college_id),
      coalesce(v_user.department_id, v_a.department_id),
      p_assignment_id, v_faculty_profile,
      v_user.user_id, v_user.role, v_initial_status, v_a.due_at
    )
    on conflict (assignment_id, recipient_user_id) do nothing
    returning id into v_id;

    if v_id is null then
      continue;
    end if;
    v_count := v_count + 1;

    perform public.log_assignment_event(
      v_a.university_id, p_assignment_id, v_id, 'assigned', null, v_initial_status,
      null, jsonb_build_object('recipient_user_id', v_user.user_id));

    -- Scheduled reminders (de-duplicated by the unique index).
    if coalesce(array_length(v_a.reminder_days_before, 1), 0) > 0 then
      foreach v_days in array v_a.reminder_days_before loop
        v_scheduled := v_a.due_at - make_interval(days => v_days);
        if v_scheduled <= now() then
          continue;
        end if;
        v_reminder_type := case when v_days = 0 then 'due_today' else 'before_due' end;
        insert into public.assignment_reminders (
          university_id, assignment_id, assignment_recipient_id, reminder_type,
          scheduled_at, status, message
        ) values (
          v_a.university_id, p_assignment_id, v_id, v_reminder_type,
          v_scheduled, 'scheduled',
          'Reminder: assignment "' || v_a.title || '" is due on ' || to_char(v_a.due_at at time zone v_a.timezone, 'DD Mon YYYY HH24:MI')
        )
        on conflict do nothing;
      end loop;
    end if;
  end loop;

  if v_count = 0 then
    raise exception 'No eligible recipients found; nothing was published' using errcode = '23514';
  end if;

  perform public.notify_assignment_users(
    v_ids,
    'New assignment: ' || left(v_a.title, 120),
    'You have been assigned "' || v_a.title || '" (' || v_a.assignment_number || '). Due ' || to_char(v_a.due_at at time zone v_a.timezone, 'DD Mon YYYY HH24:MI') || '.',
    v_a.department_id);

  return p_assignment_id;
end
$$;

-- Faculty: acknowledge (also used for "Pending" recipients).
create or replace function public.acknowledge_assignment(p_recipient_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r public.assignment_recipients%rowtype;
begin
  select * into v_r from public.assignment_recipients
  where id = p_recipient_id and recipient_user_id = (select auth.uid())
  for update;
  if not found then
    raise exception 'Assignment recipient not found for this user' using errcode = 'P0002';
  end if;
  if v_r.recipient_status not in ('assigned', 'pending', 'not_submitted', 'scheduled') then
    raise exception 'This assignment cannot be acknowledged from its current status' using errcode = '23514';
  end if;
  update public.assignment_recipients set
    recipient_status = 'acknowledged',
    acknowledged_at = now(),
    started_at = coalesce(started_at, now())
  where id = p_recipient_id;
  perform public.log_assignment_event(
    v_r.university_id, v_r.assignment_id, p_recipient_id, 'acknowledged',
    v_r.recipient_status, 'acknowledged', null, '{}'::jsonb);
end
$$;

create or replace function public.start_assignment_work(p_recipient_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r public.assignment_recipients%rowtype;
begin
  select * into v_r from public.assignment_recipients
  where id = p_recipient_id and recipient_user_id = (select auth.uid())
  for update;
  if not found then
    raise exception 'Assignment recipient not found for this user' using errcode = 'P0002';
  end if;
  if v_r.recipient_status in ('approved', 'rejected', 'cancelled', 'submitted', 'late_submitted', 'under_review', 'resubmitted') then
    raise exception 'Work cannot be started from its current status' using errcode = '23514';
  end if;
  update public.assignment_recipients set
    recipient_status = 'in_progress',
    started_at = coalesce(started_at, now()),
    acknowledged_at = coalesce(acknowledged_at, now())
  where id = p_recipient_id;
  perform public.log_assignment_event(
    v_r.university_id, v_r.assignment_id, p_recipient_id, 'work_started',
    v_r.recipient_status, 'in_progress', null, '{}'::jsonb);
end
$$;

create or replace function public.update_assignment_progress(
  p_recipient_id uuid, p_percentage integer, p_work_summary text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r public.assignment_recipients%rowtype;
begin
  if p_percentage is null or p_percentage < 0 or p_percentage > 100 then
    raise exception 'Progress must be between 0 and 100' using errcode = '23514';
  end if;
  select * into v_r from public.assignment_recipients
  where id = p_recipient_id and recipient_user_id = (select auth.uid())
  for update;
  if not found then
    raise exception 'Assignment recipient not found for this user' using errcode = 'P0002';
  end if;
  if v_r.recipient_status in ('approved', 'rejected', 'cancelled', 'submitted', 'late_submitted', 'under_review', 'resubmitted') then
    raise exception 'Progress cannot be updated after submission' using errcode = '23514';
  end if;
  update public.assignment_recipients set
    progress_percentage = p_percentage,
    work_summary = coalesce(nullif(btrim(coalesce(p_work_summary, '')), ''), work_summary),
    recipient_status = case
      when recipient_status in ('assigned', 'pending', 'not_submitted', 'scheduled', 'acknowledged')
        and p_percentage > 0 then 'in_progress'
      else recipient_status end,
    started_at = coalesce(started_at, case when p_percentage > 0 then now() else null end)
  where id = p_recipient_id;
  perform public.log_assignment_event(
    v_r.university_id, v_r.assignment_id, p_recipient_id, 'progress_updated',
    v_r.recipient_status, v_r.recipient_status, p_work_summary,
    jsonb_build_object('progress_percentage', p_percentage));
end
$$;

-- Validate document metadata against the assignment's configured rules.
create or replace function public.validate_assignment_documents(
  p_assignment_id uuid, p_documents jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.faculty_assignments%rowtype;
  v_doc jsonb;
  v_ext text;
  v_name text;
  v_allowed text[];
begin
  select * into v_a from public.faculty_assignments where id = p_assignment_id;
  select array_agg(lower(btrim(x))) into v_allowed
  from jsonb_array_elements_text(coalesce(v_a.allowed_file_types, '[]'::jsonb)) x;
  v_allowed := coalesce(v_allowed, '{}');

  if coalesce(jsonb_typeof(p_documents), 'null') <> 'array' then
    return;
  end if;
  for v_doc in select * from jsonb_array_elements(p_documents) loop
    v_name := coalesce(v_doc ->> 'original_file_name', '');
    v_ext := lower(nullif(btrim(coalesce(v_doc ->> 'file_extension', '')), ''));
    if v_ext is null and position('.' in v_name) > 0 then
      v_ext := lower(split_part(v_name, '.', greatest(array_length(string_to_array(v_name, '.'), 1), 1)));
    end if;
    v_ext := coalesce(v_ext, '');
    if coalesce((v_doc ->> 'file_size')::bigint, 0) > v_a.maximum_file_size then
      raise exception 'A file exceeds the maximum allowed size for this assignment' using errcode = '23514';
    end if;
    if array_length(v_allowed, 1) is not null and v_ext not in (select unnest(v_allowed)) then
      raise exception 'File type ".%" is not allowed for this assignment (%s)', v_ext, coalesce(v_doc ->> 'original_file_name', '') using errcode = '23514';
    end if;
    if coalesce(v_doc ->> 'storage_path', '') = '' then
      raise exception 'Document storage path is required' using errcode = '23514';
    end if;
  end loop;
end
$$;

-- Save (draft) or submit work. Drafts update the latest draft version;
-- submissions create/convert a version transactionally with a row lock.
create or replace function public.save_assignment_submission(
  p_recipient_id uuid,
  p_submit boolean,
  p_submission_text text default '',
  p_work_summary text default '',
  p_documents jsonb default '[]'::jsonb,
  p_late_exception_reason text default null,
  p_late_exception_approved_by uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.assignment_recipients%rowtype;
  v_a public.faculty_assignments%rowtype;
  v_doc jsonb;
  v_existing public.assignment_submissions%rowtype;
  v_version integer;
  v_submission_id uuid;
  v_is_late boolean := false;
  v_was_returned boolean := false;
  v_new_status text;
  v_old_status text;
begin
  select * into v_r from public.assignment_recipients
  where id = p_recipient_id and recipient_user_id = v_uid
  for update;
  if not found then
    raise exception 'Assignment recipient not found for this user' using errcode = 'P0002';
  end if;
  select * into v_a from public.faculty_assignments where id = v_r.assignment_id;
  if v_a.status <> 'published' then
    raise exception 'This assignment is not open for submission' using errcode = '23514';
  end if;
  if v_r.recipient_status in ('approved', 'rejected', 'cancelled') then
    raise exception 'This assignment is closed for submission' using errcode = '23514';
  end if;
  if v_r.recipient_status in ('submitted', 'late_submitted', 'under_review', 'resubmitted')
     and exists (select 1 from public.assignment_submissions s
                 where s.assignment_recipient_id = p_recipient_id and s.status = 'submitted') then
    raise exception 'Work is already submitted and awaiting review' using errcode = '23514';
  end if;

  v_old_status := v_r.recipient_status;
  v_was_returned := v_r.recipient_status in ('returned_for_revision', 'more_information_required');

  if p_submit then
    if v_was_returned then
      if not v_a.revision_allowed then
        raise exception 'Revision is not allowed for this assignment' using errcode = '23514';
      end if;
      if v_r.revision_count >= v_a.max_revision_count then
        raise exception 'Maximum revision count reached for this assignment' using errcode = '23514';
      end if;
    end if;
    if v_a.submission_text_required and coalesce(btrim(p_submission_text), '') = '' then
      raise exception 'Submission text is required for this assignment' using errcode = '23514';
    end if;
    if v_a.work_summary_required and coalesce(btrim(p_work_summary), '') = '' then
      raise exception 'Work summary is required for this assignment' using errcode = '23514';
    end if;
    if (v_a.document_required or v_a.requires_document)
       and coalesce(jsonb_array_length(coalesce(p_documents, '[]'::jsonb)), 0) = 0
       and not exists (select 1 from public.assignment_submission_documents d
                       join public.assignment_submissions s on s.id = d.submission_id
                       where s.assignment_recipient_id = p_recipient_id and s.status = 'draft') then
      raise exception 'At least one supporting document is required' using errcode = '23514';
    end if;
    if v_r.submission_count >= v_a.max_submission_versions then
      raise exception 'Maximum submission versions reached' using errcode = '23514';
    end if;

    v_is_late := now() > v_r.current_due_at;
    if v_is_late and not v_a.allow_late_submission then
      if coalesce(btrim(p_late_exception_reason), '') = '' or p_late_exception_approved_by is null then
        raise exception 'Late submission is not permitted for this assignment' using errcode = '23514';
      end if;
      if p_late_exception_approved_by = v_uid then
        raise exception 'A late-submission exception cannot be approved by the submitter' using errcode = '42501';
      end if;
      if not exists (
        select 1 from public.user_roles ur
        where ur.user_id = p_late_exception_approved_by and ur.is_active
          and ur.university_id = v_a.university_id
          and (
            ur.role = 'university_admin'
            or (ur.role = 'principal' and ur.college_id = v_a.college_id)
            or (ur.role = 'hod' and ur.department_id = v_a.department_id)
          )
      ) then
        raise exception 'Late-submission exception approver is outside the authorized scope' using errcode = '42501';
      end if;
    end if;
  end if;

  perform public.validate_assignment_documents(v_a.id, coalesce(p_documents, '[]'::jsonb));

  -- Reuse the latest draft version if present, else allocate the next version.
  select * into v_existing from public.assignment_submissions
  where assignment_recipient_id = p_recipient_id and status = 'draft'
  order by submission_version desc
  limit 1;

  if found then
    v_submission_id := v_existing.id;
    v_version := v_existing.submission_version;
    update public.assignment_submissions set
      submission_text = coalesce(p_submission_text, submission_text),
      work_summary = coalesce(nullif(btrim(coalesce(p_work_summary, '')), ''), work_summary),
      submitted_at = case when p_submit then now() else submitted_at end,
      is_late = case when p_submit then v_is_late else is_late end,
      is_late_exception = case when p_submit and v_is_late and not v_a.allow_late_submission then true else is_late_exception end,
      late_exception_reason = case when p_submit and v_is_late and not v_a.allow_late_submission then p_late_exception_reason else late_exception_reason end,
      late_exception_approved_by = case when p_submit and v_is_late and not v_a.allow_late_submission then p_late_exception_approved_by else late_exception_approved_by end,
      status = case when p_submit then 'submitted' else 'draft' end
    where id = v_submission_id;
  else
    select coalesce(max(submission_version), 0) + 1 into v_version
    from public.assignment_submissions
    where assignment_recipient_id = p_recipient_id;
    insert into public.assignment_submissions (
      university_id, assignment_id, assignment_recipient_id, submitted_by,
      submission_version, submission_text, work_summary, submitted_at,
      is_late, is_late_exception, late_exception_reason, late_exception_approved_by, status
    ) values (
      v_r.university_id, v_a.id, p_recipient_id, v_uid, v_version,
      coalesce(p_submission_text, ''), coalesce(p_work_summary, ''),
      case when p_submit then now() else null end, v_is_late,
      v_is_late and not v_a.allow_late_submission and p_submit,
      case when v_is_late and not v_a.allow_late_submission then p_late_exception_reason end,
      case when v_is_late and not v_a.allow_late_submission then p_late_exception_approved_by end,
      case when p_submit then 'submitted' else 'draft' end
    )
    returning id into v_submission_id;
  end if;

  if coalesce(jsonb_typeof(p_documents), 'null') = 'array' then
    for v_doc in select * from jsonb_array_elements(p_documents) loop
      insert into public.assignment_submission_documents (
        university_id, assignment_id, assignment_recipient_id, submission_id,
        storage_path, original_file_name, mime_type, file_size, file_extension, uploaded_by
      ) values (
        v_r.university_id, v_a.id, p_recipient_id, v_submission_id,
        v_doc ->> 'storage_path', coalesce(v_doc ->> 'original_file_name', 'document'),
        coalesce(v_doc ->> 'mime_type', ''), coalesce((v_doc ->> 'file_size')::bigint, 0),
        lower(coalesce(v_doc ->> 'file_extension', '')), v_uid
      )
      on conflict (storage_path) do nothing;
      perform public.log_assignment_event(
        v_r.university_id, v_a.id, p_recipient_id, 'document_uploaded',
        v_old_status, v_old_status, coalesce(v_doc ->> 'original_file_name', ''),
        jsonb_build_object('storage_path', v_doc ->> 'storage_path'));
    end loop;
  end if;

  if p_submit then
    v_new_status := case
      when v_is_late then 'late_submitted'
      when v_was_returned then 'resubmitted'
      else 'submitted'
    end;
    update public.assignment_recipients set
      recipient_status = v_new_status,
      first_submitted_at = coalesce(first_submitted_at, now()),
      last_submitted_at = now(),
      submission_count = case when v_existing.id is null then submission_count + 1 else submission_count end,
      revision_count = case when v_was_returned then revision_count + 1 else revision_count end,
      progress_percentage = 100,
      work_summary = coalesce(nullif(btrim(coalesce(p_work_summary, '')), ''), work_summary),
      is_overdue = false,
      overdue_since = null,
      acknowledged_at = coalesce(acknowledged_at, now()),
      started_at = coalesce(started_at, now())
    where id = p_recipient_id;
    perform public.log_assignment_event(
      v_r.university_id, v_a.id, p_recipient_id,
      case when v_is_late then 'late_submission' when v_was_returned then 'resubmitted' else 'submission_submitted' end,
      v_old_status, v_new_status, null,
      jsonb_build_object('submission_id', v_submission_id, 'version', v_version,
        'is_late', v_is_late, 'late_exception', v_is_late and not v_a.allow_late_submission));
    perform public.notify_assignment_users(
      array(select distinct created_by from public.faculty_assignments where id = v_a.id),
      'Assignment submitted: ' || left(v_a.title, 110),
      'A faculty member submitted work for "' || v_a.title || '" (version ' || v_version || ').',
      v_a.department_id);
  else
    perform public.log_assignment_event(
      v_r.university_id, v_a.id, p_recipient_id, 'submission_saved',
      v_old_status, v_old_status, null,
      jsonb_build_object('submission_id', v_submission_id, 'version', v_version));
  end if;

  return v_submission_id;
end
$$;

-- Reviewer decision. Updates only this recipient's status.
create or replace function public.review_assignment_submission(
  p_recipient_id uuid,
  p_submission_id uuid,
  p_review_status text,
  p_remarks text default '',
  p_marks_or_score numeric default null,
  p_revision_due_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role text := public.current_user_role()::text;
  v_r public.assignment_recipients%rowtype;
  v_a public.faculty_assignments%rowtype;
  v_s public.assignment_submissions%rowtype;
  v_review_id uuid;
  v_stage text;
  v_new_status text;
  v_final boolean := false;
begin
  if p_review_status not in ('approved', 'rejected', 'returned_for_revision', 'more_information_required') then
    raise exception 'Invalid review status' using errcode = '23514';
  end if;
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_r from public.assignment_recipients where id = p_recipient_id for update;
  if not found then
    raise exception 'Assignment recipient not found' using errcode = 'P0002';
  end if;
  select * into v_a from public.faculty_assignments where id = v_r.assignment_id;
  select * into v_s from public.assignment_submissions where id = p_submission_id;
  if not found or v_s.assignment_recipient_id <> p_recipient_id then
    raise exception 'Submission not found for this recipient' using errcode = 'P0002';
  end if;

  if v_r.recipient_user_id = v_uid or v_s.submitted_by = v_uid then
    raise exception 'You cannot review your own assignment submission' using errcode = '42501';
  end if;
  if not public.assignment_is_manager(v_a.id) then
    raise exception 'Submission is outside your management scope' using errcode = '42501';
  end if;

  if p_marks_or_score is not null and not v_a.marks_enabled then
    raise exception 'Marks/score are not enabled for this assignment' using errcode = '23514';
  end if;
  if p_review_status = 'approved' and v_a.approval_remarks_required
     and coalesce(btrim(p_remarks), '') = '' then
    raise exception 'Approval remarks are required for this assignment' using errcode = '23514';
  end if;
  if p_review_status in ('rejected', 'returned_for_revision')
     and coalesce(btrim(p_remarks), '') = '' then
    raise exception 'Remarks are required when rejecting or returning work' using errcode = '23514';
  end if;

  -- Stage routing: HOD first when HOD review is required; Principal approval
  -- is final when principal_review_required. Otherwise the manager's
  -- decision is final.
  v_final := true;
  v_stage := v_role;
  if v_a.principal_review_required and v_role = 'hod' and p_review_status = 'approved' then
    v_final := false;
    v_stage := 'hod';
  elsif v_role = 'principal' then
    v_stage := 'principal';
  elsif v_role = 'hod' then
    v_stage := 'hod';
  elsif v_role = 'university_admin' then
    v_stage := 'university_admin';
  end if;

  insert into public.assignment_reviews (
    university_id, assignment_id, assignment_recipient_id, submission_id,
    reviewed_by, reviewer_role, review_stage, review_status, remarks,
    marks_or_score, revision_due_at
  ) values (
    v_r.university_id, v_a.id, p_recipient_id, p_submission_id,
    v_uid, v_role, v_stage, p_review_status, coalesce(p_remarks, ''),
    case when v_a.marks_enabled then p_marks_or_score end,
    case when p_review_status = 'returned_for_revision' then coalesce(p_revision_due_at, v_r.current_due_at) end
  )
  returning id into v_review_id;

  if not v_final then
    v_new_status := 'under_review';
    update public.assignment_submissions set status = 'under_review' where id = p_submission_id;
  else
    v_new_status := case p_review_status
      when 'approved' then 'approved'
      when 'rejected' then 'rejected'
      when 'returned_for_revision' then 'returned_for_revision'
      else 'more_information_required'
    end;
    update public.assignment_submissions set status = case p_review_status
      when 'approved' then 'approved'
      when 'rejected' then 'rejected'
      else 'returned_for_revision' end
    where id = p_submission_id;
  end if;

  update public.assignment_recipients set
    recipient_status = v_new_status,
    reviewed_by = v_uid,
    approved_at = case when v_final and p_review_status = 'approved' then now() else approved_at end,
    completed_at = case when v_final and p_review_status = 'approved' then now() else completed_at end,
    revision_due_at = case
      when p_review_status = 'returned_for_revision' then coalesce(p_revision_due_at, v_r.current_due_at)
      else revision_due_at end,
    is_overdue = case when v_final and p_review_status = 'returned_for_revision' then false else is_overdue end
  where id = p_recipient_id;

  perform public.log_assignment_event(
    v_r.university_id, v_a.id, p_recipient_id, 'review_completed',
    v_r.recipient_status, v_new_status, p_remarks,
    jsonb_build_object('review_id', v_review_id, 'review_status', p_review_status,
      'stage', v_stage, 'final', v_final));

  perform public.notify_assignment_users(
    array[v_r.recipient_user_id],
    'Review ' || p_review_status || ': ' || left(v_a.title, 100),
    'Your assignment "' || v_a.title || '" was reviewed (' || p_review_status || '). ' || coalesce(p_remarks, ''),
    v_a.department_id);

  return v_review_id;
end
$$;

create or replace function public.extend_assignment_due_date(
  p_assignment_id uuid,
  p_recipient_id uuid,
  p_new_due_at timestamptz,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.faculty_assignments%rowtype;
  v_r public.assignment_recipients%rowtype;
  v_old timestamptz;
  v_new_status text;
begin
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'An extension reason is required' using errcode = '23514';
  end if;
  select * into v_a from public.faculty_assignments where id = p_assignment_id for update;
  if not found then
    raise exception 'Assignment not found' using errcode = 'P0002';
  end if;
  if not public.assignment_is_manager(p_assignment_id) then
    raise exception 'Assignment is outside your management scope' using errcode = '42501';
  end if;
  if v_a.status <> 'published' then
    raise exception 'Only published assignments can be extended' using errcode = '23514';
  end if;

  if p_recipient_id is not null then
    select * into v_r from public.assignment_recipients
    where id = p_recipient_id and assignment_id = p_assignment_id
    for update;
    if not found then
      raise exception 'Recipient not found for this assignment' using errcode = 'P0002';
    end if;
    if v_r.recipient_status in ('approved', 'rejected', 'cancelled', 'submitted', 'late_submitted', 'under_review', 'resubmitted') then
      raise exception 'This recipient is not open for extension' using errcode = '23514';
    end if;
    if p_new_due_at <= v_r.current_due_at then
      raise exception 'New due date must be after the current due date' using errcode = '23514';
    end if;
    insert into public.assignment_due_extensions (
      university_id, assignment_id, assignment_recipient_id, old_due_at, new_due_at, reason, approved_by
    ) values (v_a.university_id, p_assignment_id, p_recipient_id, v_r.current_due_at, p_new_due_at, p_reason, (select auth.uid()));
    v_new_status := case
      when v_r.recipient_status = 'overdue' then
        case when v_r.revision_due_at is not null and v_r.revision_count < v_a.max_revision_count
             and exists (select 1 from public.assignment_reviews rv where rv.assignment_recipient_id = v_r.id and rv.review_status = 'returned_for_revision')
          then 'returned_for_revision'
          when v_r.started_at is not null then 'in_progress'
          when v_r.acknowledged_at is not null then 'acknowledged'
          else 'assigned' end
      else v_r.recipient_status end;
    update public.assignment_recipients set
      current_due_at = p_new_due_at,
      is_overdue = false,
      overdue_since = null,
      recipient_status = v_new_status
    where id = p_recipient_id;
    perform public.log_assignment_event(
      v_a.university_id, p_assignment_id, p_recipient_id, 'due_date_extended',
      v_r.recipient_status, v_new_status, p_reason,
      jsonb_build_object('old_due_at', v_r.current_due_at, 'new_due_at', p_new_due_at));
  else
    -- Assignment-wide: the recorded extension uses the assignment due date;
    -- each open recipient keeps its own (possibly already extended) due date
    -- shifted by the same delta relative to the assignment due date when it
    -- still equals it, otherwise extended to the new assignment due date.
    if p_new_due_at <= v_a.due_at then
      raise exception 'New due date must be after the assignment due date' using errcode = '23514';
    end if;
    v_old := v_a.due_at;
    insert into public.assignment_due_extensions (
      university_id, assignment_id, assignment_recipient_id, old_due_at, new_due_at, reason, approved_by
    ) values (v_a.university_id, p_assignment_id, null, v_old, p_new_due_at, p_reason, (select auth.uid()));
    update public.faculty_assignments set due_at = p_new_due_at where id = p_assignment_id;
    for v_r in
      select * from public.assignment_recipients
      where assignment_id = p_assignment_id
        and recipient_status not in ('approved', 'rejected', 'cancelled', 'submitted', 'late_submitted', 'under_review', 'resubmitted')
      for update
    loop
      update public.assignment_recipients set
        current_due_at = case when v_r.current_due_at = v_old then p_new_due_at else v_r.current_due_at end,
        is_overdue = case when v_r.current_due_at = v_old then false else is_overdue end,
        recipient_status = case when v_r.current_due_at = v_old and v_r.recipient_status = 'overdue'
          then case when v_r.revision_due_at is not null then 'returned_for_revision'
                    when v_r.started_at is not null then 'in_progress'
                    when v_r.acknowledged_at is not null then 'acknowledged'
                    else 'assigned' end
          else recipient_status end
      where id = v_r.id;
      perform public.log_assignment_event(
        v_a.university_id, p_assignment_id, v_r.id, 'due_date_extended',
        v_r.recipient_status, v_r.recipient_status, p_reason,
        jsonb_build_object('old_due_at', v_r.current_due_at, 'new_due_at', p_new_due_at, 'scope', 'assignment'));
    end loop;
  end if;
end
$$;

create or replace function public.cancel_assignment(
  p_assignment_id uuid, p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.faculty_assignments%rowtype;
  v_r record;
begin
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'A cancellation reason is required' using errcode = '23514';
  end if;
  select * into v_a from public.faculty_assignments where id = p_assignment_id for update;
  if not found then
    raise exception 'Assignment not found' using errcode = 'P0002';
  end if;
  if not public.assignment_is_manager(p_assignment_id)
     and v_a.created_by <> (select auth.uid()) then
    raise exception 'Assignment is outside your management scope' using errcode = '42501';
  end if;
  if v_a.status in ('cancelled', 'archived') then
    raise exception 'Assignment is already closed' using errcode = '23514';
  end if;

  update public.faculty_assignments set
    status = 'cancelled', cancelled_at = now(),
    cancelled_by = (select auth.uid()), cancel_reason = p_reason
  where id = p_assignment_id;

  for v_r in select * from public.assignment_recipients
             where assignment_id = p_assignment_id
               and recipient_status not in ('approved', 'rejected', 'cancelled')
             for update loop
    update public.assignment_recipients set
      recipient_status = 'cancelled', is_overdue = false, overdue_since = null
    where id = v_r.id;
    perform public.log_assignment_event(
      v_a.university_id, p_assignment_id, v_r.id, 'cancelled',
      v_r.recipient_status, 'cancelled', p_reason,
      jsonb_build_object('scope', 'assignment'));
  end loop;

  perform public.log_assignment_event(
    v_a.university_id, p_assignment_id, null, 'cancelled', v_a.status, 'cancelled', p_reason, '{}'::jsonb);

  perform public.notify_assignment_users(
    (select array_agg(recipient_user_id) from public.assignment_recipients where assignment_id = p_assignment_id),
    'Assignment cancelled: ' || left(v_a.title, 100),
    'The assignment "' || v_a.title || '" was cancelled. Reason: ' || p_reason,
    v_a.department_id);
end
$$;

create or replace function public.reopen_assignment_recipient(
  p_recipient_id uuid, p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r public.assignment_recipients%rowtype;
begin
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'A reopening reason is required' using errcode = '23514';
  end if;
  select * into v_r from public.assignment_recipients where id = p_recipient_id for update;
  if not found then
    raise exception 'Recipient not found' using errcode = 'P0002';
  end if;
  if not public.assignment_recipient_is_manager(p_recipient_id) then
    raise exception 'Recipient is outside your management scope' using errcode = '42501';
  end if;
  if v_r.recipient_status not in ('rejected', 'cancelled') then
    raise exception 'Only rejected or cancelled recipients can be reopened' using errcode = '23514';
  end if;
  update public.assignment_recipients set
    recipient_status = case when current_due_at > now() then 'assigned' else 'assigned' end,
    approved_at = null, completed_at = null
  where id = p_recipient_id;
  perform public.log_assignment_event(
    v_r.university_id, v_r.assignment_id, p_recipient_id, 'reopened',
    v_r.recipient_status, 'assigned', p_reason, '{}'::jsonb);
end
$$;

-- Authorized post-publication instructions change (event + notification).
create or replace function public.update_assignment_instructions(
  p_assignment_id uuid, p_instructions text, p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.faculty_assignments%rowtype;
begin
  select * into v_a from public.faculty_assignments where id = p_assignment_id for update;
  if not found then
    raise exception 'Assignment not found' using errcode = 'P0002';
  end if;
  if not public.assignment_is_manager(p_assignment_id) then
    raise exception 'Assignment is outside your management scope' using errcode = '42501';
  end if;
  if v_a.status <> 'published' then
    raise exception 'Instructions can only be updated on published assignments here; edit the draft instead' using errcode = '23514';
  end if;
  update public.faculty_assignments set instructions = coalesce(p_instructions, '')
  where id = p_assignment_id;
  perform public.log_assignment_event(
    v_a.university_id, p_assignment_id, null, 'instructions_updated',
    'published', 'published', p_reason, '{}'::jsonb);
  perform public.notify_assignment_users(
    (select array_agg(recipient_user_id) from public.assignment_recipients where assignment_id = p_assignment_id),
    'Assignment updated: ' || left(v_a.title, 100),
    'Instructions for "' || v_a.title || '" were updated. Please re-read the assignment.',
    v_a.department_id);
end
$$;

create or replace function public.add_assignment_comment(
  p_recipient_id uuid, p_text text, p_visibility text default 'shared'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.assignment_recipients%rowtype;
  v_id uuid;
  v_is_recipient boolean;
  v_is_manager boolean;
begin
  if coalesce(btrim(p_text), '') = '' then
    raise exception 'Comment text is required' using errcode = '23514';
  end if;
  if p_visibility not in ('shared', 'reviewer_only') then
    raise exception 'Invalid comment visibility' using errcode = '23514';
  end if;
  select * into v_r from public.assignment_recipients where id = p_recipient_id;
  if not found then
    raise exception 'Recipient not found' using errcode = 'P0002';
  end if;
  v_is_recipient := v_r.recipient_user_id = v_uid;
  v_is_manager := public.assignment_recipient_is_manager(p_recipient_id);
  if not (v_is_recipient or v_is_manager) then
    raise exception 'You cannot comment on this assignment' using errcode = '42501';
  end if;
  if v_is_recipient and p_visibility = 'reviewer_only' and not v_is_manager then
    -- recipient-authored reviewer-only notes are allowed (private to reviewers)
    null;
  end if;

  insert into public.assignment_comments (
    university_id, assignment_id, assignment_recipient_id, author_user_id,
    author_role, comment_text, visibility
  ) values (
    v_r.university_id, v_r.assignment_id, p_recipient_id, v_uid,
    public.current_user_role()::text, btrim(p_text), p_visibility
  )
  returning id into v_id;
  return v_id;
end
$$;

-- Manual + scheduled-on-demand reminders (recipient-specific, de-duplicated).
create or replace function public.send_assignment_reminder(
  p_recipient_id uuid, p_reminder_type text default 'manual', p_message text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.assignment_recipients%rowtype;
  v_a public.faculty_assignments%rowtype;
  v_id uuid;
  v_msg text;
  v_scheduled timestamptz;
begin
  if p_reminder_type not in ('before_due', 'due_today', 'overdue', 'manual') then
    raise exception 'Invalid reminder type' using errcode = '23514';
  end if;
  select * into v_r from public.assignment_recipients where id = p_recipient_id for update;
  if not found then
    raise exception 'Recipient not found' using errcode = 'P0002';
  end if;
  select * into v_a from public.faculty_assignments where id = v_r.assignment_id;

  if p_reminder_type = 'manual' then
    if not public.assignment_recipient_is_manager(p_recipient_id) then
      raise exception 'Only assignment managers can send manual reminders' using errcode = '42501';
    end if;
    -- Prevent accidental duplicate manual reminders within 15 minutes.
    if v_r.last_reminder_at is not null and v_r.last_reminder_at > now() - interval '15 minutes' then
      raise exception 'A reminder was sent recently; duplicate reminders are prevented' using errcode = '23505';
    end if;
    v_scheduled := date_trunc('minute', now());
  else
    -- Scheduled types are only created/sent by the processor/manager flow.
    v_scheduled := case p_reminder_type
      when 'before_due' then v_r.current_due_at - interval '3 days'
      when 'due_today' then v_r.current_due_at
      when 'overdue' then date_trunc('day', now())
      else date_trunc('minute', now()) end;
    if v_scheduled is null then
      v_scheduled := now();
    end if;
    select id into v_id from public.assignment_reminders
    where assignment_recipient_id = p_recipient_id
      and reminder_type = p_reminder_type
      and scheduled_at = v_scheduled
    limit 1;
    if found then
      return v_id; -- already recorded; duplicate prevented
    end if;
  end if;

  if v_r.recipient_status in ('approved', 'rejected', 'cancelled') then
    raise exception 'Recipient assignment is closed; no reminder is needed' using errcode = '23514';
  end if;

  v_msg := coalesce(nullif(btrim(p_message), ''),
    'Reminder: "' || v_a.title || '" is due on ' ||
    to_char(v_r.current_due_at at time zone v_a.timezone, 'DD Mon YYYY HH24:MI') || '.');

  insert into public.assignment_reminders (
    university_id, assignment_id, assignment_recipient_id, reminder_type,
    scheduled_at, sent_at, sent_by, status, message
  ) values (
    v_r.university_id, v_a.id, p_recipient_id, p_reminder_type,
    v_scheduled, now(), v_uid, 'sent', v_msg
  )
  on conflict (assignment_recipient_id, reminder_type, scheduled_at) where scheduled_at is not null
  do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id from public.assignment_reminders
    where assignment_recipient_id = p_recipient_id
      and reminder_type = p_reminder_type
      and scheduled_at = v_scheduled
    limit 1;
    return v_id;
  end if;

  update public.assignment_recipients set last_reminder_at = now() where id = p_recipient_id;
  perform public.log_assignment_event(
    v_r.university_id, v_a.id, p_recipient_id, 'reminder_sent',
    v_r.recipient_status, v_r.recipient_status, v_msg,
    jsonb_build_object('reminder_id', v_id, 'reminder_type', p_reminder_type));
  perform public.notify_assignment_users(
    array[v_r.recipient_user_id],
    'Assignment reminder: ' || left(v_a.title, 100),
    v_msg, v_a.department_id);

  return v_id;
end
$$;

create or replace function public.escalate_assignment(
  p_recipient_id uuid, p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := public.current_user_role()::text;
  v_r public.assignment_recipients%rowtype;
  v_a public.faculty_assignments%rowtype;
  v_to uuid;
  v_to_role text;
  v_id uuid;
begin
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'An escalation reason is required' using errcode = '23514';
  end if;
  select * into v_r from public.assignment_recipients where id = p_recipient_id for update;
  if not found then
    raise exception 'Recipient not found' using errcode = 'P0002';
  end if;
  select * into v_a from public.faculty_assignments where id = v_r.assignment_id;
  if not public.assignment_recipient_is_manager(p_recipient_id) then
    raise exception 'Recipient is outside your management scope' using errcode = '42501';
  end if;

  if v_role = 'hod' then
    v_to_role := 'principal';
    select ur.user_id into v_to from public.user_roles ur
    where ur.is_active and ur.role = 'principal' and ur.college_id = v_a.college_id
    order by ur.created_at limit 1;
  elsif v_role = 'principal' then
    v_to_role := 'university_admin';
    select ur.user_id into v_to from public.user_roles ur
    where ur.is_active and ur.role = 'university_admin' and ur.university_id = v_a.university_id
    order by ur.created_at limit 1;
  else
    raise exception 'This role cannot escalate assignments' using errcode = '42501';
  end if;

  if exists (select 1 from public.assignment_escalations
             where assignment_recipient_id = p_recipient_id and status = 'open') then
    raise exception 'An open escalation already exists for this recipient' using errcode = '23505';
  end if;

  insert into public.assignment_escalations (
    university_id, assignment_id, assignment_recipient_id, escalated_by,
    escalated_to, escalated_to_role, reason, escalation_level, status
  ) values (
    v_r.university_id, v_a.id, p_recipient_id, (select auth.uid()),
    v_to, v_to_role, p_reason,
    coalesce((select max(escalation_level) from public.assignment_escalations
              where assignment_recipient_id = p_recipient_id), 0) + 1,
    'open'
  )
  returning id into v_id;

  perform public.log_assignment_event(
    v_r.university_id, v_a.id, p_recipient_id, 'escalated',
    v_r.recipient_status, v_r.recipient_status, p_reason,
    jsonb_build_object('escalation_id', v_id, 'escalated_to_role', v_to_role, 'escalated_to', v_to));

  if v_to is not null then
    perform public.notify_assignment_users(
      array[v_to],
      'Assignment escalated: ' || left(v_a.title, 100),
      'An assignment was escalated to you. Reason: ' || p_reason,
      v_a.department_id);
  end if;
  return v_id;
end
$$;

create or replace function public.resolve_assignment_escalation(
  p_escalation_id uuid, p_resolution_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_e public.assignment_escalations%rowtype;
begin
  select * into v_e from public.assignment_escalations where id = p_escalation_id for update;
  if not found then
    raise exception 'Escalation not found' using errcode = 'P0002';
  end if;
  if not (
    public.assignment_recipient_is_manager(v_e.assignment_recipient_id)
    or v_e.escalated_to = (select auth.uid())
  ) then
    raise exception 'Escalation is outside your scope' using errcode = '42501';
  end if;
  if v_e.status <> 'open' then
    raise exception 'Escalation is already closed' using errcode = '23514';
  end if;
  update public.assignment_escalations set
    status = 'resolved', resolved_at = now(),
    resolved_by = (select auth.uid()), resolution_note = p_resolution_note
  where id = p_escalation_id;
  perform public.log_assignment_event(
    v_e.university_id, v_e.assignment_id, v_e.assignment_recipient_id, 'escalation_resolved',
    null, null, p_resolution_note, jsonb_build_object('escalation_id', p_escalation_id));
end
$$;

-- ---------------------------------------------------------------------------
-- 7. Server-side overdue processing + scheduled reminder dispatch
-- ---------------------------------------------------------------------------

create or replace function public.refresh_assignment_overdue(
  p_university_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_university uuid := coalesce(p_university_id, public.current_university_id());
  v_r record;
  v_count integer := 0;
  v_new_status text;
  v_is_revision_overdue boolean;
begin
  -- Authenticated app calls are scoped to their own university. The direct
  -- postgres session (pg_cron) has no auth.uid() and may refresh any
  -- university; PostgREST sessions always carry auth.uid(), so they cannot
  -- use this path.
  if (select auth.uid()) is null then
    if session_user not in ('postgres', 'supabase_admin') then
      raise exception 'Authentication required' using errcode = '42501';
    end if;
  elsif v_university is null or v_university <> public.current_university_id() then
    raise exception 'Overdue processing is restricted to your university' using errcode = '42501';
  end if;

  -- Scheduled -> assigned once the start time passes (faculty sees loaders call this).
  update public.assignment_recipients r set
    recipient_status = 'assigned'
  from public.faculty_assignments a
  where a.id = r.assignment_id
    and a.university_id = v_university
    and a.status = 'published'
    and r.recipient_status = 'scheduled'
    and a.start_at <= now();

  for v_r in
    select r.* from public.assignment_recipients r
    join public.faculty_assignments a on a.id = r.assignment_id
    where r.university_id = v_university
      and a.status = 'published'
      and r.recipient_status in ('assigned', 'pending', 'not_submitted', 'acknowledged', 'in_progress', 'returned_for_revision', 'more_information_required')
      and (
        (r.recipient_status in ('returned_for_revision', 'more_information_required')
         and r.revision_due_at is not null and r.revision_due_at < now())
        or (r.recipient_status not in ('returned_for_revision', 'more_information_required')
            and r.current_due_at < now())
      )
    for update of r
  loop
    v_is_revision_overdue := v_r.recipient_status in ('returned_for_revision', 'more_information_required')
      and v_r.revision_due_at is not null and v_r.revision_due_at < now();
    v_new_status := 'overdue';

    update public.assignment_recipients set
      recipient_status = v_new_status,
      is_overdue = true,
      overdue_since = coalesce(overdue_since, now())
    where id = v_r.id;

    perform public.log_assignment_event(
      v_r.university_id, v_r.assignment_id, v_r.id, 'overdue',
      v_r.recipient_status, v_new_status, null,
      jsonb_build_object('revision_overdue', v_is_revision_overdue,
        'due_at', case when v_is_revision_overdue then v_r.revision_due_at else v_r.current_due_at end));

    -- One overdue reminder per recipient per day (de-duplicated by unique index).
    insert into public.assignment_reminders (
      university_id, assignment_id, assignment_recipient_id, reminder_type,
      scheduled_at, sent_at, sent_by, status, message
    ) values (
      v_r.university_id, v_r.assignment_id, v_r.id, 'overdue',
      date_trunc('day', now()), now(), null, 'sent',
      'Overdue: the assignment due date has passed with no valid submission.'
    )
    on conflict (assignment_recipient_id, reminder_type, scheduled_at) where scheduled_at is not null
    do nothing;
    v_count := v_count + 1;
  end loop;

  -- Dispatch scheduled reminders whose time has come.
  for v_r in
    select rem.id as reminder_id, rem.assignment_recipient_id, rem.assignment_id,
           rem.university_id, rem.message, rem.reminder_type,
           r.recipient_user_id, r.recipient_status, a.department_id, a.title
    from public.assignment_reminders rem
    join public.assignment_recipients r on r.id = rem.assignment_recipient_id
    join public.faculty_assignments a on a.id = rem.assignment_id
    where rem.university_id = v_university
      and rem.status = 'scheduled'
      and rem.scheduled_at <= now()
      and a.status = 'published'
      and r.recipient_status not in ('approved', 'rejected', 'cancelled', 'submitted', 'late_submitted', 'under_review', 'resubmitted')
    for update of rem
  loop
    update public.assignment_reminders set status = 'sent', sent_at = now(), sent_by = (select auth.uid())
    where id = v_r.reminder_id;
    update public.assignment_recipients set last_reminder_at = now() where id = v_r.assignment_recipient_id;
    perform public.log_assignment_event(
      v_r.university_id, v_r.assignment_id, v_r.assignment_recipient_id, 'reminder_sent',
      v_r.recipient_status, v_r.recipient_status, v_r.message,
      jsonb_build_object('reminder_id', v_r.reminder_id, 'reminder_type', v_r.reminder_type, 'scheduled', true));
    perform public.notify_assignment_users(
      array[v_r.recipient_user_id],
      'Assignment reminder: ' || left(v_r.title, 100),
      v_r.message, v_r.department_id);
  end loop;

  return v_count;
end
$$;

-- ---------------------------------------------------------------------------
-- 8. Phase 10 warning-suggestion integration (suggestions only, never issues)
-- ---------------------------------------------------------------------------

create or replace function public.generate_assignment_warning_suggestions(p_payload jsonb default '{}'::jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := public.current_user_role()::text;
  v_university uuid := public.current_university_id();
  v_min_count integer := greatest(coalesce((p_payload ->> 'min_count')::integer, 2), 1);
  v_min_overdue_days integer := greatest(coalesce((p_payload ->> 'min_overdue_days')::integer, 0), 0);
  v_row record;
  v_created integer := 0;
  v_suggestion_type text;
  v_titles jsonb;
begin
  if v_role not in ('university_admin', 'principal', 'hod') then
    raise exception 'Only assignment managers can generate warning suggestions' using errcode = '42501';
  end if;

  for v_row in
    select
      r.recipient_user_id,
      (array_agg(r.faculty_id))[1] as faculty_id,
      (array_agg(r.college_id))[1] as college_id,
      (array_agg(r.department_id) filter (where r.department_id is not null))[1] as department_id,
      count(*) filter (where r.recipient_status = 'overdue') as overdue_count,
      count(*) filter (where r.recipient_status = 'late_submitted') as late_count,
      array_agg(a.id) as assignment_ids,
      array_agg(r.id) as recipient_ids,
      max(p.full_name) as recipient_name
    from public.assignment_recipients r
    join public.faculty_assignments a on a.id = r.assignment_id
    join public.profiles p on p.id = r.recipient_user_id
    where r.university_id = v_university
      and a.status = 'published'
      and (
        (v_role = 'university_admin')
        or (v_role = 'principal' and r.college_id = public.current_college_id())
        or (v_role = 'hod' and r.department_id = public.current_department_id())
      )
      and r.recipient_status in ('overdue', 'late_submitted')
      and (r.recipient_status <> 'overdue'
           or r.current_due_at <= now() - make_interval(days => v_min_overdue_days))
    group by r.recipient_user_id
    having count(*) >= v_min_count
  loop
    -- Never duplicate a pending suggestion for the same faculty/source.
    if exists (
      select 1 from public.warning_suggestions s
      where s.university_id = v_university
        and s.status = 'pending'
        and s.recipient_profile_id = v_row.recipient_user_id
        and s.source = 'assignment'
        and s.source_data ->> 'recipient_user_id' = v_row.recipient_user_id::text
    ) then
      continue;
    end if;

    v_suggestion_type := case
      when v_row.overdue_count > 0 and v_row.late_count > 0 then 'assignment_non_submission_and_late'
      when v_row.overdue_count > 0 then 'assignment_non_submission'
      else 'assignment_late_submission' end;

    insert into public.warning_suggestions (
      university_id, college_id, department_id, recipient_type,
      faculty_id, recipient_profile_id, recipient_name,
      suggestion_type, title, details, source, source_data, status
    ) values (
      v_university, v_row.college_id, v_row.department_id, 'faculty',
      v_row.faculty_id, v_row.recipient_user_id,
      coalesce(v_row.recipient_name, 'Faculty'),
      v_suggestion_type,
      'Assignment warning suggestion: ' || coalesce(v_row.recipient_name, 'Faculty'),
      'Verified assignment records show ' || (v_row.overdue_count + v_row.late_count)
        || ' overdue/late assignment(s) (' || v_row.overdue_count || ' overdue, '
        || v_row.late_count || ' late). Review before issuing any warning.',
      'assignment',
      jsonb_build_object(
        'recipient_user_id', v_row.recipient_user_id,
        'assignment_ids', to_jsonb(v_row.assignment_ids),
        'recipient_ids', to_jsonb(v_row.recipient_ids),
        'overdue_count', v_row.overdue_count,
        'late_count', v_row.late_count),
      'pending'
    );
    v_created := v_created + 1;
  end loop;
  return v_created;
end
$$;

revoke all on function public.upsert_assignment_draft(jsonb) from public;
revoke all on function public.publish_assignment(uuid) from public;
revoke all on function public.acknowledge_assignment(uuid) from public;
revoke all on function public.start_assignment_work(uuid) from public;
revoke all on function public.update_assignment_progress(uuid, integer, text) from public;
revoke all on function public.validate_assignment_documents(uuid, jsonb) from public;
revoke all on function public.save_assignment_submission(uuid, boolean, text, text, jsonb, text, uuid) from public;
revoke all on function public.review_assignment_submission(uuid, uuid, text, text, numeric, timestamptz) from public;
revoke all on function public.extend_assignment_due_date(uuid, uuid, timestamptz, text) from public;
revoke all on function public.cancel_assignment(uuid, text) from public;
revoke all on function public.reopen_assignment_recipient(uuid, text) from public;
revoke all on function public.update_assignment_instructions(uuid, text, text) from public;
revoke all on function public.add_assignment_comment(uuid, text, text) from public;
revoke all on function public.send_assignment_reminder(uuid, text, text) from public;
revoke all on function public.escalate_assignment(uuid, text) from public;
revoke all on function public.resolve_assignment_escalation(uuid, text) from public;
revoke all on function public.refresh_assignment_overdue(uuid) from public;
revoke all on function public.generate_assignment_warning_suggestions(jsonb) from public;
grant execute on function public.upsert_assignment_draft(jsonb) to authenticated;
grant execute on function public.publish_assignment(uuid) to authenticated;
grant execute on function public.acknowledge_assignment(uuid) to authenticated;
grant execute on function public.start_assignment_work(uuid) to authenticated;
grant execute on function public.update_assignment_progress(uuid, integer, text) to authenticated;
grant execute on function public.save_assignment_submission(uuid, boolean, text, text, jsonb, text, uuid) to authenticated;
grant execute on function public.review_assignment_submission(uuid, uuid, text, text, numeric, timestamptz) to authenticated;
grant execute on function public.extend_assignment_due_date(uuid, uuid, timestamptz, text) to authenticated;
grant execute on function public.cancel_assignment(uuid, text) to authenticated;
grant execute on function public.reopen_assignment_recipient(uuid, text) to authenticated;
grant execute on function public.update_assignment_instructions(uuid, text, text) to authenticated;
grant execute on function public.add_assignment_comment(uuid, text, text) to authenticated;
grant execute on function public.send_assignment_reminder(uuid, text, text) to authenticated;
grant execute on function public.escalate_assignment(uuid, text) to authenticated;
grant execute on function public.resolve_assignment_escalation(uuid, text) to authenticated;
grant execute on function public.refresh_assignment_overdue(uuid) to authenticated;
grant execute on function public.generate_assignment_warning_suggestions(jsonb) to authenticated;
-- validate_assignment_documents is an internal helper called by definer RPCs.

-- Settings are administered through this RPC (partial uniqueness indexes mean
-- a plain upsert has no conflict target). Scope: admin = university/any
-- college row; principal = own college row only.
create or replace function public.upsert_assignment_settings(p_row jsonb)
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
    raise exception 'Only University Admin or Principal can change assignment settings' using errcode = '42501';
  end if;

  if v_college is null then
    delete from public.assignment_settings
    where university_id = v_university and college_id is null;
  else
    delete from public.assignment_settings
    where university_id = v_university and college_id = v_college;
  end if;

  insert into public.assignment_settings (
    university_id, college_id, numbering_format, default_priority_code,
    reminder_days_before, overdue_repeat_days, allow_late_submission,
    max_file_size_bytes, allowed_file_extensions, max_submission_versions,
    revision_allowed, max_revision_count, hod_review_required,
    principal_review_required, marks_enabled, completion_rule, retention_days,
    updated_by
  ) values (
    v_university, v_college,
    coalesce(nullif(p_row ->> 'numbering_format', ''), 'ASG-{YYYY}-{SEQ5}'),
    coalesce(nullif(p_row ->> 'default_priority_code', ''), 'normal'),
    coalesce(public.assignment_int_array(p_row -> 'reminder_days_before'), array[3, 1, 0]),
    coalesce((p_row ->> 'overdue_repeat_days')::integer, 1),
    coalesce((p_row ->> 'allow_late_submission')::boolean, true),
    coalesce((p_row ->> 'max_file_size_bytes')::bigint, 10485760),
    coalesce(
      (select array_agg(lower(btrim(x))) from jsonb_array_elements_text(
        case when jsonb_typeof(p_row -> 'allowed_file_extensions') = 'array'
          then p_row -> 'allowed_file_extensions' else '[]'::jsonb end) x),
      array['pdf','doc','docx','xls','xlsx','ppt','pptx','jpg','jpeg','png','txt','zip']),
    coalesce((p_row ->> 'max_submission_versions')::integer, 10),
    coalesce((p_row ->> 'revision_allowed')::boolean, true),
    coalesce((p_row ->> 'max_revision_count')::integer, 3),
    coalesce((p_row ->> 'hod_review_required')::boolean, true),
    coalesce((p_row ->> 'principal_review_required')::boolean, false),
    coalesce((p_row ->> 'marks_enabled')::boolean, false),
    coalesce(nullif(p_row ->> 'completion_rule', ''), 'approved_over_eligible'),
    coalesce((p_row ->> 'retention_days')::integer, 0),
    (select auth.uid())
  );
end
$$;
revoke all on function public.upsert_assignment_settings(jsonb) from public;
grant execute on function public.upsert_assignment_settings(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. RLS enable + deny-by-default policies
-- ---------------------------------------------------------------------------

alter table public.assignment_categories enable row level security;
alter table public.assignment_priorities enable row level security;
alter table public.assignment_statuses enable row level security;
alter table public.assignment_types enable row level security;
alter table public.assignment_settings enable row level security;
alter table public.faculty_assignments enable row level security;
alter table public.assignment_recipients enable row level security;
alter table public.assignment_submissions enable row level security;
alter table public.assignment_submission_documents enable row level security;
alter table public.assignment_reviews enable row level security;
alter table public.assignment_events enable row level security;
alter table public.assignment_comments enable row level security;
alter table public.assignment_reminders enable row level security;
alter table public.assignment_escalations enable row level security;
alter table public.assignment_due_extensions enable row level security;

drop policy if exists assignment_categories_read on public.assignment_categories;
create policy assignment_categories_read on public.assignment_categories
  for select to authenticated using (public.assignment_master_can_read(university_id, college_id));
drop policy if exists assignment_categories_write on public.assignment_categories;
create policy assignment_categories_write on public.assignment_categories
  for all to authenticated
  using (public.current_user_role() = 'university_admin' and university_id = public.current_university_id())
  with check (public.current_user_role() = 'university_admin' and university_id = public.current_university_id());

drop policy if exists assignment_priorities_read on public.assignment_priorities;
create policy assignment_priorities_read on public.assignment_priorities
  for select to authenticated using (public.assignment_master_can_read(university_id, college_id));
drop policy if exists assignment_priorities_write on public.assignment_priorities;
create policy assignment_priorities_write on public.assignment_priorities
  for all to authenticated
  using (public.current_user_role() = 'university_admin' and university_id = public.current_university_id())
  with check (public.current_user_role() = 'university_admin' and university_id = public.current_university_id());

drop policy if exists assignment_statuses_read on public.assignment_statuses;
create policy assignment_statuses_read on public.assignment_statuses
  for select to authenticated using (public.assignment_master_can_read(university_id, college_id));
drop policy if exists assignment_statuses_write on public.assignment_statuses;
create policy assignment_statuses_write on public.assignment_statuses
  for all to authenticated
  using (public.current_user_role() = 'university_admin' and university_id = public.current_university_id())
  with check (public.current_user_role() = 'university_admin' and university_id = public.current_university_id());

drop policy if exists assignment_types_read on public.assignment_types;
create policy assignment_types_read on public.assignment_types
  for select to authenticated using (public.assignment_master_can_read(university_id, college_id));
drop policy if exists assignment_types_write on public.assignment_types;
create policy assignment_types_write on public.assignment_types
  for all to authenticated
  using (public.current_user_role() = 'university_admin' and university_id = public.current_university_id())
  with check (public.current_user_role() = 'university_admin' and university_id = public.current_university_id());

drop policy if exists assignment_settings_read on public.assignment_settings;
create policy assignment_settings_read on public.assignment_settings
  for select to authenticated using (public.assignment_master_can_read(university_id, college_id));
drop policy if exists assignment_settings_write on public.assignment_settings;
create policy assignment_settings_write on public.assignment_settings
  for insert to authenticated with check (
    (public.current_user_role() = 'university_admin' and university_id = public.current_university_id())
    or (public.current_user_role() = 'principal' and college_id = public.current_college_id())
  );
drop policy if exists assignment_settings_update on public.assignment_settings;
create policy assignment_settings_update on public.assignment_settings
  for update to authenticated
  using (
    (public.current_user_role() = 'university_admin' and university_id = public.current_university_id())
    or (public.current_user_role() = 'principal' and college_id = public.current_college_id())
  )
  with check (
    (public.current_user_role() = 'university_admin' and university_id = public.current_university_id())
    or (public.current_user_role() = 'principal' and college_id = public.current_college_id())
  );

drop policy if exists assignment_sequences_read on public.assignment_sequences;
create policy assignment_sequences_read on public.assignment_sequences
  for select to authenticated using (false);

drop policy if exists faculty_assignments_read on public.faculty_assignments;
create policy faculty_assignments_read on public.faculty_assignments
  for select to authenticated using (public.assignment_can_read(id));

drop policy if exists assignment_recipients_read on public.assignment_recipients;
create policy assignment_recipients_read on public.assignment_recipients
  for select to authenticated using (public.assignment_recipient_can_read(id));

drop policy if exists assignment_submissions_read on public.assignment_submissions;
create policy assignment_submissions_read on public.assignment_submissions
  for select to authenticated using (public.assignment_recipient_can_read(assignment_recipient_id));

drop policy if exists assignment_submission_documents_read on public.assignment_submission_documents;
create policy assignment_submission_documents_read on public.assignment_submission_documents
  for select to authenticated using (public.assignment_recipient_can_read(assignment_recipient_id));

drop policy if exists assignment_reviews_read on public.assignment_reviews;
create policy assignment_reviews_read on public.assignment_reviews
  for select to authenticated using (public.assignment_recipient_can_read(assignment_recipient_id));

drop policy if exists assignment_events_read on public.assignment_events;
create policy assignment_events_read on public.assignment_events
  for select to authenticated using (
    (assignment_recipient_id is not null and public.assignment_recipient_can_read(assignment_recipient_id))
    or (assignment_recipient_id is null and public.assignment_can_read(assignment_id))
  );

drop policy if exists assignment_comments_read on public.assignment_comments;
create policy assignment_comments_read on public.assignment_comments
  for select to authenticated using (
    author_user_id = (select auth.uid())
    or (
      public.assignment_recipient_can_read(assignment_recipient_id)
      and (visibility = 'shared' or public.assignment_recipient_is_manager(assignment_recipient_id))
    )
  );

drop policy if exists assignment_reminders_read on public.assignment_reminders;
create policy assignment_reminders_read on public.assignment_reminders
  for select to authenticated using (public.assignment_recipient_can_read(assignment_recipient_id));

drop policy if exists assignment_escalations_read on public.assignment_escalations;
create policy assignment_escalations_read on public.assignment_escalations
  for select to authenticated using (
    public.assignment_recipient_can_read(assignment_recipient_id)
    or escalated_to = (select auth.uid())
    or escalated_by = (select auth.uid())
  );

drop policy if exists assignment_due_extensions_read on public.assignment_due_extensions;
create policy assignment_due_extensions_read on public.assignment_due_extensions
  for select to authenticated using (
    public.assignment_can_read(assignment_id)
    or (assignment_recipient_id is not null and public.assignment_recipient_can_read(assignment_recipient_id))
  );

revoke all on public.assignment_categories from anon;
revoke all on public.assignment_priorities from anon;
revoke all on public.assignment_statuses from anon;
revoke all on public.assignment_types from anon;
revoke all on public.assignment_settings from anon;
revoke all on public.faculty_assignments from anon;
revoke all on public.assignment_recipients from anon;
revoke all on public.assignment_submissions from anon;
revoke all on public.assignment_submission_documents from anon;
revoke all on public.assignment_reviews from anon;
revoke all on public.assignment_events from anon;
revoke all on public.assignment_comments from anon;
revoke all on public.assignment_reminders from anon;
revoke all on public.assignment_escalations from anon;
revoke all on public.assignment_due_extensions from anon;
revoke all on public.assignment_sequences from anon;

grant select on public.assignment_categories to authenticated;
grant select, insert, update, delete on public.assignment_categories to authenticated;
grant select on public.assignment_priorities to authenticated;
grant select, insert, update, delete on public.assignment_priorities to authenticated;
grant select on public.assignment_statuses to authenticated;
grant select, insert, update, delete on public.assignment_statuses to authenticated;
grant select on public.assignment_types to authenticated;
grant select, insert, update, delete on public.assignment_types to authenticated;
grant select, insert, update on public.assignment_settings to authenticated;
grant select on public.faculty_assignments to authenticated;
grant select on public.assignment_recipients to authenticated;
grant select on public.assignment_submissions to authenticated;
grant select on public.assignment_submission_documents to authenticated;
grant select on public.assignment_reviews to authenticated;
grant select on public.assignment_events to authenticated;
grant select on public.assignment_comments to authenticated;
grant select on public.assignment_reminders to authenticated;
grant select on public.assignment_escalations to authenticated;
grant select on public.assignment_due_extensions to authenticated;
-- Sequences/events/submissions/etc. have no direct write grants: RPCs only.

-- ---------------------------------------------------------------------------
-- 10. Private storage bucket: assignment-documents
-- Path convention: {assignment_id}/{recipient_id}/{user_id}/{file}
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'assignment-documents', 'assignment-documents', false, 52428800,
  array['application/pdf', 'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-powerpoint',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'image/jpeg', 'image/png', 'image/webp', 'text/plain', 'application/zip']
)
on conflict (id) do update set public = false;

drop policy if exists assignment_documents_read on storage.objects;
create policy assignment_documents_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'assignment-documents'
    and public.assignment_document_can_read(name)
  );

drop policy if exists assignment_documents_insert on storage.objects;
create policy assignment_documents_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'assignment-documents'
    and public.assignment_document_can_upload(name)
  );

drop policy if exists assignment_documents_delete on storage.objects;
create policy assignment_documents_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'assignment-documents'
    and split_part(name, '/', 3) = (select auth.uid())::text
  );

-- ---------------------------------------------------------------------------
-- 11. Seed dynamic masters (existing universities + trigger for new ones)
-- ---------------------------------------------------------------------------

create or replace function public.seed_assignment_masters(p_university_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
insert into public.assignment_categories (university_id, name, code, kind, description, sort_order)
select p_university_id, seed.name, seed.code, seed.kind, seed.description, seed.sort_order
from (values
  ('Lesson Plan Preparation', 'lesson_plan_preparation', 'academic', 'Academic', 10),
  ('Question Paper Preparation', 'question_paper_preparation', 'academic', 'Academic', 20),
  ('Assignment Evaluation', 'assignment_evaluation', 'academic', 'Academic', 30),
  ('Practical File Verification', 'practical_file_verification', 'academic', 'Academic', 40),
  ('Student Project Evaluation', 'student_project_evaluation', 'academic', 'Academic', 50),
  ('Examination Duty', 'examination_duty', 'academic', 'Academic', 60),
  ('Academic Documentation', 'academic_documentation', 'academic', 'Academic', 70),
  ('Result Analysis', 'result_analysis', 'academic', 'Academic', 80),
  ('Accreditation Work', 'accreditation_work', 'academic', 'Academic', 90),
  ('Research Work', 'research_work', 'academic', 'Academic', 100),
  ('Admission Work', 'admission_work', 'administrative', 'Administrative', 110),
  ('University Work', 'university_work', 'administrative', 'Administrative', 120),
  ('Department Meeting', 'department_meeting', 'administrative', 'Administrative', 130),
  ('Event Management', 'event_management', 'administrative', 'Administrative', 140),
  ('Student Activity', 'student_activity', 'administrative', 'Administrative', 150),
  ('Committee Work', 'committee_work', 'administrative', 'Administrative', 160),
  ('Report Preparation', 'report_preparation', 'administrative', 'Administrative', 170),
  ('Documentation', 'documentation', 'administrative', 'Administrative', 180),
  ('Other', 'other', 'other', 'Other', 190)
) as seed(name, code, kind, description, sort_order)
on conflict do nothing;

insert into public.assignment_priorities (university_id, name, code, color, display_order)
select p_university_id, seed.name, seed.code, seed.color, seed.sort_order
from (values
  ('Low', 'low', '#64748b', 10),
  ('Normal', 'normal', '#2563eb', 20),
  ('High', 'high', '#d97706', 30),
  ('Urgent', 'urgent', '#dc2626', 40),
  ('Critical', 'critical', '#7f1d1d', 50)
) as seed(name, code, color, sort_order)
on conflict do nothing;

insert into public.assignment_statuses (
  university_id, name, code, color, display_order, is_terminal, allowed_next_codes, is_system
)
select p_university_id, seed.name, seed.code, seed.color, seed.sort_order, seed.terminal, seed.next_codes, true
from (values
  ('Draft', 'draft', '#94a3b8', 10, false, array['assigned']),
  ('Scheduled', 'scheduled', '#64748b', 20, false, array['assigned','acknowledged','in_progress','cancelled','overdue']),
  ('Assigned', 'assigned', '#2563eb', 30, false, array['acknowledged','in_progress','submitted','late_submitted','pending','not_submitted','cancelled','overdue']),
  ('Acknowledged', 'acknowledged', '#0891b2', 40, false, array['in_progress','submitted','late_submitted','cancelled','overdue']),
  ('In Progress', 'in_progress', '#7c3aed', 50, false, array['submitted','late_submitted','cancelled','overdue']),
  ('Pending', 'pending', '#d97706', 60, false, array['acknowledged','in_progress','submitted','late_submitted','cancelled','overdue']),
  ('Not Submitted', 'not_submitted', '#b45309', 70, false, array['acknowledged','in_progress','submitted','late_submitted','cancelled','overdue']),
  ('Submitted', 'submitted', '#059669', 80, false, array['under_review','approved','rejected','returned_for_revision','more_information_required']),
  ('Late Submitted', 'late_submitted', '#ea580c', 90, false, array['under_review','approved','rejected','returned_for_revision','more_information_required']),
  ('Under Review', 'under_review', '#4f46e5', 100, false, array['approved','rejected','returned_for_revision','more_information_required']),
  ('Returned for Revision', 'returned_for_revision', '#db2777', 110, false, array['resubmitted','late_submitted','overdue','cancelled']),
  ('Resubmitted', 'resubmitted', '#059669', 120, false, array['under_review','approved','rejected','returned_for_revision','more_information_required']),
  ('More Information Required', 'more_information_required', '#9333ea', 125, false, array['resubmitted','submitted','late_submitted','overdue']),
  ('Approved', 'approved', '#15803d', 130, true, array['assigned']),
  ('Rejected', 'rejected', '#b91c1c', 140, true, array['assigned']),
  ('Overdue', 'overdue', '#dc2626', 150, false, array['late_submitted','resubmitted','acknowledged','in_progress','returned_for_revision','cancelled']),
  ('Cancelled', 'cancelled', '#475569', 160, true, array[]::text[])
) as seed(name, code, color, sort_order, terminal, next_codes)
on conflict do nothing;

insert into public.assignment_types (university_id, name, code, description, allowed_roles, sort_order)
select p_university_id, seed.name, seed.code, seed.description, seed.roles, seed.sort_order
from (values
  ('Individual', 'individual', 'One faculty member', array['university_admin','principal','hod'], 10),
  ('Group', 'group', 'Selected multiple faculty members', array['university_admin','principal','hod'], 20),
  ('Department-wide', 'department_wide', 'All eligible faculty in a department', array['university_admin','principal','hod'], 30),
  ('College-wide', 'college_wide', 'Faculty across a college', array['university_admin','principal'], 40),
  ('University-wide', 'university_wide', 'Faculty across the university', array['university_admin'], 50)
) as seed(name, code, description, roles, sort_order)
on conflict do nothing;

insert into public.assignment_settings (university_id, college_id)
select p_university_id, null
on conflict do nothing;

end
$$;

create or replace function public.seed_assignment_masters_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_assignment_masters(new.id);
  return new;
end
$$;

drop trigger if exists universities_seed_assignment_masters on public.universities;
create trigger universities_seed_assignment_masters
  after insert on public.universities
  for each row execute function public.seed_assignment_masters_trigger();

-- Seed existing universities. Per-university exception handling: one bad
-- university row must not abort the whole migration (previously a bare
-- SELECT ... seed_assignment_masters(...) aborted the script and left the
-- SQL-editor Result showing only the failing function). The exact failure
-- is now surfaced as a WARNING with SQLSTATE/message instead.
do $$
declare
  v_university record;
  v_seeded integer := 0;
  v_failed integer := 0;
begin
  for v_university in select u.id from public.universities u loop
    begin
      perform public.seed_assignment_masters(v_university.id);
      v_seeded := v_seeded + 1;
    exception when others then
      v_failed := v_failed + 1;
      raise warning 'seed_assignment_masters skipped for university %: % (%)',
        v_university.id, sqlerrm, sqlstate;
    end;
  end loop;
  raise notice 'seed_assignment_masters: seeded % university record(s), failed %.', v_seeded, v_failed;
end $$;

revoke all on function public.seed_assignment_masters(uuid) from public;
revoke all on function public.seed_assignment_masters_trigger() from public;
-- Backend/service role may re-run seeding manually (e.g. backfill) without
-- reopening the function to PUBLIC/authenticated. The trigger path does not
-- need EXECUTE privilege, so seed_assignment_masters_trigger() stays revoked.
grant execute on function public.seed_assignment_masters(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 12. Optional pg_cron scheduling (enabled automatically when available;
--     loaders also refresh lazily so overdue is correct without cron)
-- ---------------------------------------------------------------------------

do $$
begin
  create extension if not exists pg_cron;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'refresh-assignment-overdue',
      '*/15 * * * *',
      $cron$select public.refresh_assignment_overdue(u.id) from public.universities u$cron$);
  end if;
exception when others then
  raise notice 'pg_cron not available; assignment overdue refresh runs lazily from app loaders and via direct SQL calls to public.refresh_assignment_overdue().';
end $$;

comment on table public.faculty_assignments is 'Phase 11 main assignment record. Mutations only via assignment RPCs.';
comment on table public.assignment_recipients is 'Phase 11 per-faculty independent tracking rows.';
comment on table public.assignment_events is 'Phase 11 append-only assignment audit history.';
