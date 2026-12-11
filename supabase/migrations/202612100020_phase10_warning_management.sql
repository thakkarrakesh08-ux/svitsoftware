-- Phase 10 (full): Student & Faculty Warning Management System
-- ---------------------------------------------------------------------------
-- This migration supersedes the primitive `warnings` table introduced in
-- 202612100019 by EXTENDING it (never recreating it) and adds the complete
-- dynamic warning platform:
--   * dynamic categories, severity levels, templates and settings
--   * one warning with many independently tracked recipients
--   * replies + reply documents, append-only events, escalations, suggestions
--   * transaction-safe issuance / acknowledgement / reply / escalation RPCs
--   * scope-aware RLS for University Admin, Principal, HOD, Faculty, Student
--   * private `warning-documents` storage bucket
--   * default categories / severities / English + Gujarati templates
--
-- Leave and proxy tables from migration 019 are deliberately untouched.
-- ---------------------------------------------------------------------------

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Extend the existing warnings table
-- ---------------------------------------------------------------------------

alter table public.warnings
  add column if not exists warning_number text,
  add column if not exists recipient_type text,
  add column if not exists category_id uuid,
  add column if not exists severity_id uuid,
  add column if not exists department_id uuid,
  add column if not exists template_id uuid,
  add column if not exists language text not null default 'en',
  add column if not exists letter_subject text,
  add column if not exists letter_body text,
  add column if not exists is_group boolean not null default false,
  add column if not exists issuer_name text,
  add column if not exists issuer_designation text,
  add column if not exists archived_at timestamptz,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancel_reason text,
  add column if not exists escalation_level integer not null default 0,
  add column if not exists last_escalated_at timestamptz,
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists updated_by uuid references auth.users(id) on delete set null;

-- Relax the legacy fixed-value checks so dynamic masters can drive severity
-- and the richer workflow statuses can be used. Legacy values stay valid.
alter table public.warnings drop constraint if exists warnings_status_check;
alter table public.warnings drop constraint if exists warnings_severity_check;
alter table public.warnings drop constraint if exists warnings_subject_type_check;

do $$
begin
  alter table public.warnings
    add constraint warnings_status_check check (
      status in (
        'draft', 'issued', 'viewed', 'acknowledged', 'responded', 'replied',
        'escalated', 'resolved', 'cancelled', 'archived', 'expired'
      )
    ),
    add constraint warnings_subject_type_check check (
      subject_type in ('student', 'faculty', 'user')
    ),
    add constraint warnings_recipient_type_check check (
      recipient_type is null or recipient_type in ('student', 'faculty')
    ),
    add constraint warnings_language_check check (language in ('en', 'gu')),
    add constraint warnings_escalation_level_check check (escalation_level >= 0);
exception when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Dynamic masters
-- ---------------------------------------------------------------------------

create table if not exists public.warning_severity_levels (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  code text not null check (length(btrim(code)) between 1 and 60),
  weight integer not null default 0,
  color text not null default '#b7791f',
  description text not null default '',
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (university_id, code)
);
create index if not exists warning_severity_university_idx
  on public.warning_severity_levels(university_id, is_active, sort_order);

create table if not exists public.warning_categories (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  code text not null check (length(btrim(code)) between 1 and 60),
  description text not null default '',
  default_severity_id uuid references public.warning_severity_levels(id) on delete set null,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists warning_categories_scope_code_key
  on public.warning_categories(university_id, coalesce(college_id, '00000000-0000-0000-0000-000000000000'::uuid), code);
create index if not exists warning_categories_university_idx
  on public.warning_categories(university_id, college_id, is_active, sort_order);

create table if not exists public.warning_templates (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  department_id uuid references public.departments(id) on delete cascade,
  category_id uuid references public.warning_categories(id) on delete set null,
  name text not null check (length(btrim(name)) between 1 and 160),
  code text not null check (length(btrim(code)) between 1 and 80),
  language text not null default 'en' check (language in ('en', 'gu')),
  subject_template text not null default '',
  body_template text not null,
  is_active boolean not null default true,
  version integer not null default 1,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists warning_templates_scope_code_lang_key
  on public.warning_templates(
    university_id,
    coalesce(college_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(department_id, '00000000-0000-0000-0000-000000000000'::uuid),
    code,
    language
  );
create index if not exists warning_templates_university_idx
  on public.warning_templates(university_id, college_id, department_id, is_active);

create table if not exists public.warning_settings (
  university_id uuid primary key references public.universities(id) on delete cascade,
  default_due_days integer not null default 7 check (default_due_days between 0 and 365),
  reminder_days integer[] not null default array[3, 1],
  allowed_mime_types text[] not null default array['application/pdf', 'image/jpeg', 'image/png'],
  max_file_size_bytes bigint not null default 10485760 check (max_file_size_bytes between 1024 and 52428800),
  allow_recipient_documents boolean not null default true,
  notifications_enabled boolean not null default true,
  escalation_enabled boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.warning_escalation_rules (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 160),
  trigger_type text not null default 'overdue'
    check (trigger_type in ('overdue', 'no_acknowledgement', 'repeated', 'severity', 'manual')),
  threshold_days integer not null default 0 check (threshold_days >= 0),
  threshold_count integer not null default 0 check (threshold_count >= 0),
  escalate_to_role text not null default 'principal'
    check (escalate_to_role in ('principal', 'hod', 'university_admin')),
  category_id uuid references public.warning_categories(id) on delete set null,
  severity_id uuid references public.warning_severity_levels(id) on delete set null,
  description text not null default '',
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists warning_escalation_rules_university_idx
  on public.warning_escalation_rules(university_id, college_id, is_active, sort_order);

-- ---------------------------------------------------------------------------
-- 3. Recipients, replies, documents, events, escalations, suggestions
-- ---------------------------------------------------------------------------

create table if not exists public.warning_recipients (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  warning_id uuid not null references public.warnings(id) on delete restrict,
  recipient_type text not null check (recipient_type in ('student', 'faculty')),
  student_id uuid references public.students(id) on delete set null,
  faculty_id uuid references public.faculty_profiles(id) on delete set null,
  recipient_profile_id uuid references public.profiles(id) on delete set null,
  recipient_name text not null check (length(btrim(recipient_name)) between 1 and 200),
  recipient_code text,
  recipient_email text,
  status text not null default 'pending'
    check (status in ('pending', 'viewed', 'acknowledged', 'replied', 'resolved')),
  viewed_at timestamptz,
  acknowledged_at timestamptz,
  acknowledged_by uuid references auth.users(id) on delete set null,
  acknowledgement_note text,
  replied_at timestamptz,
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  resolution_note text,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint warning_recipients_identity_check check (
    student_id is not null or faculty_id is not null or recipient_profile_id is not null
  )
);
create unique index if not exists warning_recipients_identity_key
  on public.warning_recipients(
    warning_id,
    coalesce(student_id, faculty_id, recipient_profile_id)
  );
create index if not exists warning_recipients_warning_idx
  on public.warning_recipients(warning_id, status);
create index if not exists warning_recipients_profile_idx
  on public.warning_recipients(recipient_profile_id, status, created_at desc);

create table if not exists public.warning_replies (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  warning_id uuid not null references public.warnings(id) on delete restrict,
  recipient_id uuid not null references public.warning_recipients(id) on delete restrict,
  author_user_id uuid references auth.users(id) on delete set null,
  author_role text,
  body text not null check (length(btrim(body)) between 1 and 8000),
  is_internal boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists warning_replies_warning_idx
  on public.warning_replies(warning_id, created_at desc);
create index if not exists warning_replies_recipient_idx
  on public.warning_replies(recipient_id, created_at desc);

create table if not exists public.warning_reply_documents (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  warning_id uuid not null references public.warnings(id) on delete restrict,
  recipient_id uuid not null references public.warning_recipients(id) on delete restrict,
  reply_id uuid references public.warning_replies(id) on delete restrict,
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null,
  file_size bigint not null default 0 check (file_size >= 0),
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists warning_reply_documents_reply_idx
  on public.warning_reply_documents(reply_id);

create table if not exists public.warning_events (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  warning_id uuid not null references public.warnings(id) on delete restrict,
  event_type text not null,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_role text,
  actor_name text,
  note text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists warning_events_warning_idx
  on public.warning_events(warning_id, created_at desc);
create index if not exists warning_events_university_idx
  on public.warning_events(university_id, event_type, created_at desc);

create table if not exists public.warning_escalations (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  warning_id uuid not null references public.warnings(id) on delete restrict,
  rule_id uuid references public.warning_escalation_rules(id) on delete set null,
  escalated_by uuid references auth.users(id) on delete set null,
  escalated_to_role text not null default 'principal',
  escalation_level integer not null default 1,
  previous_status text,
  new_status text not null default 'escalated',
  severity_snapshot text,
  reason text not null check (length(btrim(reason)) between 1 and 2000),
  remarks text,
  created_at timestamptz not null default now()
);
create index if not exists warning_escalations_warning_idx
  on public.warning_escalations(warning_id, created_at desc);
create index if not exists warning_escalations_university_idx
  on public.warning_escalations(university_id, created_at desc);

create table if not exists public.warning_suggestions (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  recipient_type text not null default 'student' check (recipient_type in ('student', 'faculty')),
  student_id uuid references public.students(id) on delete cascade,
  faculty_id uuid references public.faculty_profiles(id) on delete cascade,
  recipient_profile_id uuid references public.profiles(id) on delete set null,
  recipient_name text not null,
  recipient_code text,
  category_id uuid references public.warning_categories(id) on delete set null,
  severity_id uuid references public.warning_severity_levels(id) on delete set null,
  suggestion_type text not null default 'attendance',
  title text not null,
  details text not null default '',
  source text not null default 'attendance',
  source_data jsonb not null default '{}'::jsonb,
  attendance_percentage numeric(5,2),
  absence_count integer not null default 0,
  session_count integer not null default 0,
  window_from date,
  window_to date,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'dismissed', 'expired')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists warning_suggestions_university_idx
  on public.warning_suggestions(university_id, college_id, department_id, status, created_at desc);
create index if not exists warning_suggestions_student_idx
  on public.warning_suggestions(student_id, status);

-- ---------------------------------------------------------------------------
-- 4. Warning number sequence + foreign keys on the extended table
-- ---------------------------------------------------------------------------

create table if not exists public.warning_sequences (
  university_id uuid not null references public.universities(id) on delete cascade,
  year integer not null,
  last_value bigint not null default 0,
  primary key (university_id, year)
);
alter table public.warning_sequences enable row level security;

do $$
begin
  alter table public.warnings
    add constraint warnings_category_fk
      foreign key (category_id) references public.warning_categories(id) on delete set null,
    add constraint warnings_severity_fk
      foreign key (severity_id) references public.warning_severity_levels(id) on delete set null,
    add constraint warnings_template_fk
      foreign key (template_id) references public.warning_templates(id) on delete set null,
    add constraint warnings_department_fk
      foreign key (department_id) references public.departments(id) on delete set null;
exception when duplicate_object then null;
end $$;

create unique index if not exists warnings_university_number_key
  on public.warnings(university_id, warning_number)
  where warning_number is not null;
create index if not exists warnings_scope_status_idx
  on public.warnings(university_id, college_id, department_id, status, issued_at desc);
create index if not exists warnings_due_idx
  on public.warnings(respond_by, status)
  where respond_by is not null;
create index if not exists warnings_escalation_idx
  on public.warnings(university_id, escalation_level, status);

-- Backfill recipient type and warning numbers for legacy rows.
update public.warnings
set recipient_type = subject_type
where recipient_type is null and subject_type in ('student', 'faculty');

with numbered as (
  select id, row_number() over (partition by university_id order by issued_at, id) as rn
  from public.warnings
  where warning_number is null
)
update public.warnings w
set warning_number = 'W-' || to_char(w.issued_at, 'YYYY') || '-LEG' || lpad(n.rn::text, 5, '0')
from numbered n
where w.id = n.id;

-- ---------------------------------------------------------------------------
-- 5. Touch triggers
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
  tables text[] := array[
    'warning_categories', 'warning_severity_levels', 'warning_templates',
    'warning_escalation_rules', 'warning_recipients', 'warning_suggestions'
  ];
begin
  foreach t in array tables loop
    execute format('drop trigger if exists %I on public.%I;', t || '_touch', t);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.touch_updated_at();',
      t || '_touch', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Append-only / no physical deletion protection
-- ---------------------------------------------------------------------------

create or replace function public.prevent_warning_event_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'warning_events is append-only'
    using errcode = '42501';
end
$$;

drop trigger if exists warning_events_no_update on public.warning_events;
create trigger warning_events_no_update
  before update or delete on public.warning_events
  for each row execute function public.prevent_warning_event_mutation();

create or replace function public.prevent_warning_history_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'Issued warning history cannot be physically deleted'
    using errcode = '42501';
end
$$;

do $$
declare
  t text;
  tables text[] := array[
    'warnings', 'warning_recipients', 'warning_replies',
    'warning_reply_documents', 'warning_escalations'
  ];
begin
  foreach t in array tables loop
    execute format('drop trigger if exists %I on public.%I;', t || '_no_delete', t);
    execute format(
      'create trigger %I before delete on public.%I for each row execute function public.prevent_warning_history_delete();',
      t || '_no_delete', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Scope helpers (SECURITY DEFINER, empty search_path, fully qualified)
-- ---------------------------------------------------------------------------

create or replace function public.warning_is_manager(p_warning_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case public.current_user_role()
      when 'university_admin' then
        w.university_id = public.current_university_id()
      when 'principal' then
        w.university_id = public.current_university_id()
        and w.college_id = public.current_college_id()
      when 'hod' then
        w.university_id = public.current_university_id()
        and w.college_id = public.current_college_id()
        and (w.department_id is null or w.department_id = public.current_department_id())
      else false
    end
    from public.warnings w
    where w.id = p_warning_id
  ), false)
$$;

create or replace function public.warning_recipient_can_read(p_recipient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.warning_is_manager(r.warning_id)
      or r.recipient_profile_id = (select auth.uid())
    from public.warning_recipients r
    where r.id = p_recipient_id
  ), false)
$$;

create or replace function public.warning_can_read(p_warning_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    public.warning_is_manager(p_warning_id)
    or exists (
      select 1
      from public.warning_recipients r
      where r.warning_id = p_warning_id
        and r.recipient_profile_id = (select auth.uid())
    ),
    false
  )
$$;

create or replace function public.warning_event_can_read(
  p_warning_id uuid,
  p_event_type text,
  p_actor_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    public.warning_is_manager(p_warning_id)
    or (
      public.warning_can_read(p_warning_id)
      and (
        p_event_type = 'issued'
        or p_actor_user_id = (select auth.uid())
      )
    ),
    false
  )
$$;

create or replace function public.can_manage_warning_template(
  p_university_id uuid,
  p_college_id uuid,
  p_department_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    case public.current_user_role()
      when 'university_admin' then
        p_university_id = public.current_university_id()
      when 'principal' then
        p_university_id = public.current_university_id()
        and p_college_id = public.current_college_id()
      when 'hod' then
        p_university_id = public.current_university_id()
        and p_college_id = public.current_college_id()
        and (p_department_id is null or p_department_id = public.current_department_id())
      else false
    end,
    false
  )
$$;

create or replace function public.can_manage_warning_rule(
  p_university_id uuid,
  p_college_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    case public.current_user_role()
      when 'university_admin' then
        p_university_id = public.current_university_id()
      when 'principal' then
        p_university_id = public.current_university_id()
        and p_college_id = public.current_college_id()
      else false
    end,
    false
  )
$$;

create or replace function public.warning_scope_can_manage(
  p_university_id uuid,
  p_college_id uuid,
  p_department_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    case public.current_user_role()
      when 'university_admin' then
        p_university_id = public.current_university_id()
      when 'principal' then
        p_university_id = public.current_university_id()
        and p_college_id = public.current_college_id()
      when 'hod' then
        p_university_id = public.current_university_id()
        and p_college_id = public.current_college_id()
        and (p_department_id is null or p_department_id = public.current_department_id())
      else false
    end,
    false
  )
$$;

create or replace function public.warning_document_can_read(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when split_part(p_object_name, '/', 3) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.warning_recipient_can_read(split_part(p_object_name, '/', 3)::uuid)
    else false
  end
$$;

create or replace function public.warning_document_can_upload(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when split_part(p_object_name, '/', 3) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then exists (
        select 1
        from public.warning_recipients r
        where r.id = split_part(p_object_name, '/', 3)::uuid
          and (
            r.recipient_profile_id = (select auth.uid())
            or public.warning_is_manager(r.warning_id)
          )
      )
    else false
  end
$$;

revoke all on function public.warning_is_manager(uuid) from public;
revoke all on function public.warning_recipient_can_read(uuid) from public;
revoke all on function public.warning_can_read(uuid) from public;
revoke all on function public.warning_event_can_read(uuid, text, uuid) from public;
revoke all on function public.can_manage_warning_template(uuid, uuid, uuid) from public;
revoke all on function public.can_manage_warning_rule(uuid, uuid) from public;
revoke all on function public.warning_scope_can_manage(uuid, uuid, uuid) from public;
revoke all on function public.warning_document_can_read(text) from public;
revoke all on function public.warning_document_can_upload(text) from public;
grant execute on function public.warning_is_manager(uuid) to authenticated;
grant execute on function public.warning_recipient_can_read(uuid) to authenticated;
grant execute on function public.warning_can_read(uuid) to authenticated;
grant execute on function public.warning_event_can_read(uuid, text, uuid) to authenticated;
grant execute on function public.can_manage_warning_template(uuid, uuid, uuid) to authenticated;
grant execute on function public.can_manage_warning_rule(uuid, uuid) to authenticated;
grant execute on function public.warning_scope_can_manage(uuid, uuid, uuid) to authenticated;
grant execute on function public.warning_document_can_read(text) to authenticated;
grant execute on function public.warning_document_can_upload(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Transaction-safe workflow RPCs
-- ---------------------------------------------------------------------------

create or replace function public.next_warning_number(p_university_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year integer := extract(year from current_date)::integer;
  v_next bigint;
begin
  insert into public.warning_sequences(university_id, year, last_value)
  values (p_university_id, v_year, 1)
  on conflict (university_id, year)
  do update set last_value = public.warning_sequences.last_value + 1
  returning last_value into v_next;

  return 'W-' || v_year::text || '-' || lpad(v_next::text, 5, '0');
end
$$;

revoke all on function public.next_warning_number(uuid) from public;
grant execute on function public.next_warning_number(uuid) to authenticated;

create or replace function public.issue_warning(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := public.current_user_role()::text;
  v_uid uuid := (select auth.uid());
  v_university_id uuid := public.current_university_id();
  v_college_id uuid;
  v_department_id uuid;
  v_category public.warning_categories%rowtype;
  v_severity public.warning_severity_levels%rowtype;
  v_template public.warning_templates%rowtype;
  v_warning_id uuid;
  v_warning_number text;
  v_recipient jsonb;
  v_student public.students%rowtype;
  v_faculty public.faculty_profiles%rowtype;
  v_profile_id uuid;
  v_name text;
  v_code text;
  v_email text;
  v_type text;
  v_rec_id uuid;
  v_rec_college_id uuid;
  v_rec_department_id uuid;
  v_first_type text;
  v_first_name text;
  v_first_subject_id uuid;
  v_count integer := 0;
  v_due date;
  v_default_due integer := 7;
  v_setting public.warning_settings%rowtype;
  v_issuer_name text;
  v_issuer_designation text;
  v_title text := nullif(btrim(coalesce(p_payload ->> 'title', '')), '');
  v_reason text := nullif(btrim(coalesce(p_payload ->> 'reason', '')), '');
  v_template_id uuid := nullif(p_payload ->> 'template_id', '')::uuid;
  v_language text := coalesce(nullif(p_payload ->> 'language', ''), 'en');
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if v_role not in ('university_admin', 'principal', 'hod') then
    raise exception 'You are not allowed to issue warnings' using errcode = '42501';
  end if;
  if v_university_id is null then
    raise exception 'No active university role assignment' using errcode = '42501';
  end if;
  if v_title is null or v_reason is null then
    raise exception 'Warning title and reason are required' using errcode = '23514';
  end if;

  v_college_id := nullif(p_payload ->> 'college_id', '')::uuid;
  v_department_id := nullif(p_payload ->> 'department_id', '')::uuid;

  if v_role = 'principal' then
    v_college_id := public.current_college_id();
    v_department_id := null;
  elsif v_role = 'hod' then
    v_college_id := public.current_college_id();
    v_department_id := public.current_department_id();
  else
    if v_college_id is not null and not exists (
      select 1 from public.colleges c
      where c.id = v_college_id and c.university_id = v_university_id
    ) then
      raise exception 'Selected college is outside your university' using errcode = '42501';
    end if;
    if v_department_id is not null and not exists (
      select 1 from public.departments d
      where d.id = v_department_id
        and d.university_id = v_university_id
        and (v_college_id is null or d.college_id = v_college_id)
    ) then
      raise exception 'Selected department is outside your university/college' using errcode = '42501';
    end if;
  end if;

  select * into v_category
  from public.warning_categories c
  where c.id = nullif(p_payload ->> 'category_id', '')::uuid
    and c.university_id = v_university_id
    and c.is_active
    and (c.college_id is null or c.college_id = v_college_id);
  if not found then
    raise exception 'Choose an active warning category in your scope' using errcode = '23514';
  end if;

  select * into v_severity
  from public.warning_severity_levels s
  where s.id = nullif(p_payload ->> 'severity_id', '')::uuid
    and s.university_id = v_university_id
    and s.is_active;
  if not found then
    raise exception 'Choose an active warning severity' using errcode = '23514';
  end if;

  if v_template_id is not null then
    select * into v_template
    from public.warning_templates t
    where t.id = v_template_id
      and t.university_id = v_university_id
      and t.is_active
      and t.language = v_language
      and (t.college_id is null or t.college_id = v_college_id)
      and (t.department_id is null or t.department_id = v_department_id);
    if not found then
      raise exception 'Choose an active warning template in your scope and language' using errcode = '23514';
    end if;
  end if;

  if jsonb_typeof(coalesce(p_payload -> 'recipients', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_payload -> 'recipients', '[]'::jsonb)) = 0 then
    raise exception 'At least one recipient is required' using errcode = '23514';
  end if;

  select * into v_setting from public.warning_settings where university_id = v_university_id;
  if found then
    v_default_due := v_setting.default_due_days;
  end if;

  v_due := coalesce(nullif(p_payload ->> 'respond_by', '')::date, current_date + v_default_due);
  v_warning_number := public.next_warning_number(v_university_id);
  v_issuer_name := nullif(btrim(coalesce(p_payload ->> 'issuer_name', '')), '');
  v_issuer_designation := nullif(btrim(coalesce(p_payload ->> 'issuer_designation', '')), '');

  -- Validate every recipient against the issuer scope before writing anything.
  for v_recipient in select * from jsonb_array_elements(p_payload -> 'recipients')
  loop
    v_type := coalesce(nullif(v_recipient ->> 'recipient_type', ''), '');
    v_student := null;
    v_faculty := null;
    v_profile_id := null;
    v_name := null;
    v_code := null;
    v_email := null;
    v_rec_id := null;
    v_rec_college_id := null;
    v_rec_department_id := null;

    if v_type = 'student' or coalesce(v_recipient ->> 'student_id', '') <> '' then
      select * into v_student
      from public.students s
      where s.id = nullif(v_recipient ->> 'student_id', '')::uuid
        and s.university_id = v_university_id
        and (v_college_id is null or s.college_id = v_college_id)
        and (v_department_id is null or s.department_id = v_department_id);
      if not found then
        raise exception 'A selected student is outside your warning scope' using errcode = '42501';
      end if;
      v_type := 'student';
      v_rec_id := v_student.id;
      v_profile_id := v_student.profile_id;
      v_name := v_student.full_name;
      v_code := coalesce(v_student.student_code, v_student.roll_number);
      v_email := v_student.personal_email;
      v_rec_college_id := v_student.college_id;
      v_rec_department_id := v_student.department_id;
    elsif v_type = 'faculty' or coalesce(v_recipient ->> 'faculty_id', '') <> '' then
      select * into v_faculty
      from public.faculty_profiles f
      where f.id = nullif(v_recipient ->> 'faculty_id', '')::uuid
        and f.university_id = v_university_id
        and (v_college_id is null or f.college_id = v_college_id);
      if not found then
        raise exception 'A selected faculty member is outside your warning scope' using errcode = '42501';
      end if;
      if v_department_id is not null
         and v_faculty.primary_department_id is distinct from v_department_id
         and not exists (
           select 1 from public.faculty_department_assignments a
           where a.faculty_id = v_faculty.id and a.department_id = v_department_id and a.is_active
         ) then
        raise exception 'A selected faculty member is outside your department' using errcode = '42501';
      end if;
      v_type := 'faculty';
      v_rec_id := v_faculty.id;
      v_profile_id := v_faculty.profile_id;
      v_name := coalesce(v_faculty.full_name, btrim(coalesce(v_faculty.first_name, '') || ' ' || coalesce(v_faculty.last_name, '')));
      v_code := v_faculty.employee_code;
      v_email := v_faculty.official_email;
      v_rec_college_id := v_faculty.college_id;
      v_rec_department_id := v_faculty.primary_department_id;
    else
      raise exception 'Warning recipients must be students or faculty' using errcode = '23514';
    end if;

    if v_count = 0 then
      v_first_type := v_type;
      v_first_name := v_name;
      v_first_subject_id := v_rec_id;
    end if;
    v_count := v_count + 1;
  end loop;

  insert into public.warnings (
    university_id, college_id, department_id, subject_type, subject_id, subject_name,
    recipient_type, category, severity, category_id, severity_id, title, reason,
    status, issued_by, issued_at, respond_by, template_id, language,
    letter_subject, letter_body, response_deadline, action_deadline, is_group, issuer_name, issuer_designation,
    warning_number, created_by, updated_by
  )
  values (
    v_university_id, v_college_id, v_department_id,
    v_first_type, v_first_subject_id,
    case when v_count = 1 then v_first_name else 'Multiple recipients' end,
    v_first_type, v_category.name, v_severity.name, v_category.id, v_severity.id,
    v_title, v_reason, 'issued', v_uid, now(), v_due, v_template_id, v_language,
    nullif(btrim(coalesce(p_payload ->> 'letter_subject', '')), ''),
    nullif(btrim(coalesce(p_payload ->> 'letter_body', '')), ''),
    v_due,
    nullif(p_payload ->> 'action_deadline', '')::timestamptz,
    v_count > 1, v_issuer_name, v_issuer_designation,
    v_warning_number, v_uid, v_uid
  )
  returning id into v_warning_id;

  -- Insert each recipient independently; repeated recipients are ignored.
  for v_recipient in select * from jsonb_array_elements(p_payload -> 'recipients')
  loop
    v_type := coalesce(nullif(v_recipient ->> 'recipient_type', ''), '');
    v_profile_id := null;
    v_name := null;
    v_code := null;
    v_email := null;
    v_rec_college_id := null;
    v_rec_department_id := null;

    if v_type = 'student' or coalesce(v_recipient ->> 'student_id', '') <> '' then
      select * into v_student from public.students s where s.id = nullif(v_recipient ->> 'student_id', '')::uuid;
      v_type := 'student';
      v_profile_id := v_student.profile_id;
      v_name := v_student.full_name;
      v_code := coalesce(v_student.student_code, v_student.roll_number);
      v_email := v_student.personal_email;
      v_rec_college_id := v_student.college_id;
      v_rec_department_id := v_student.department_id;
      insert into public.warning_recipients (
        university_id, college_id, department_id, warning_id, recipient_type,
        student_id, faculty_id, recipient_profile_id, recipient_name,
        recipient_code, recipient_email, is_primary
      )
      values (
        v_university_id, v_rec_college_id, v_rec_department_id, v_warning_id, v_type,
        v_student.id, null, v_profile_id, v_name, v_code, v_email, v_count = 1
      )
      on conflict do nothing;
    else
      select * into v_faculty from public.faculty_profiles f where f.id = nullif(v_recipient ->> 'faculty_id', '')::uuid;
      v_type := 'faculty';
      v_profile_id := v_faculty.profile_id;
      v_name := coalesce(v_faculty.full_name, btrim(coalesce(v_faculty.first_name, '') || ' ' || coalesce(v_faculty.last_name, '')));
      v_code := v_faculty.employee_code;
      v_email := v_faculty.official_email;
      v_rec_college_id := v_faculty.college_id;
      v_rec_department_id := v_faculty.primary_department_id;
      insert into public.warning_recipients (
        university_id, college_id, department_id, warning_id, recipient_type,
        student_id, faculty_id, recipient_profile_id, recipient_name,
        recipient_code, recipient_email, is_primary
      )
      values (
        v_university_id, v_rec_college_id, v_rec_department_id, v_warning_id, v_type,
        null, v_faculty.id, v_profile_id, v_name, v_code, v_email, v_count = 1
      )
      on conflict do nothing;
    end if;

    -- Best-effort in-app notification through the existing notifications table.
    if v_profile_id is not null
       and v_rec_department_id is not null
       and exists (select 1 from public.profiles p where p.id = v_profile_id)
       and exists (select 1 from public.profiles sender where sender.id = v_uid)
       and (select coalesce(notifications_enabled, true) from public.warning_settings where university_id = v_university_id) then
      insert into public.notifications (sender_id, department_id, recipient_id, title, message)
      values (
        v_uid, v_rec_department_id, v_profile_id,
        'New warning: ' || v_title,
        'Warning ' || v_warning_number || ' has been issued to you. Please review it in the warning portal.'
      );
    end if;
  end loop;

  insert into public.warning_events (
    university_id, warning_id, event_type, actor_user_id, actor_role, actor_name, note, metadata
  )
  values (
    v_university_id, v_warning_id, 'issued', v_uid, v_role, v_issuer_name,
    'Warning issued to ' || v_count::text || ' recipient(s).',
    jsonb_build_object(
      'warning_number', v_warning_number,
      'category', v_category.name,
      'severity', v_severity.name,
      'recipient_count', v_count
    )
  );

  return v_warning_id;
end
$$;

revoke all on function public.issue_warning(jsonb) from public;
grant execute on function public.issue_warning(jsonb) to authenticated;

create or replace function public.mark_warning_viewed(p_recipient_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recipient public.warning_recipients%rowtype;
  v_warning public.warnings%rowtype;
begin
  select * into v_recipient from public.warning_recipients r where r.id = p_recipient_id;
  if not found then
    raise exception 'Recipient record not found' using errcode = 'P0002';
  end if;
  if v_recipient.recipient_profile_id is distinct from (select auth.uid()) then
    raise exception 'You can only view your own warning' using errcode = '42501';
  end if;

  select * into v_warning from public.warnings w where w.id = v_recipient.warning_id;

  if v_recipient.viewed_at is null then
    update public.warning_recipients
    set viewed_at = now(),
        status = case when status = 'pending' then 'viewed' else status end,
        updated_at = now()
    where id = p_recipient_id;

    if v_warning.status = 'issued' then
      update public.warnings set status = 'viewed', updated_at = now() where id = v_warning.id;
    end if;

    insert into public.warning_events (university_id, warning_id, event_type, actor_user_id, actor_role, note)
    values (v_warning.university_id, v_warning.id, 'viewed', (select auth.uid()), 'recipient', 'Recipient opened the warning.');
  end if;
end
$$;

revoke all on function public.mark_warning_viewed(uuid) from public;
grant execute on function public.mark_warning_viewed(uuid) to authenticated;

create or replace function public.acknowledge_warning(p_recipient_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recipient public.warning_recipients%rowtype;
  v_warning public.warnings%rowtype;
  v_pending integer;
begin
  select * into v_recipient from public.warning_recipients r where r.id = p_recipient_id;
  if not found then
    raise exception 'Recipient record not found' using errcode = 'P0002';
  end if;
  if v_recipient.recipient_profile_id is distinct from (select auth.uid()) then
    raise exception 'You can only acknowledge your own warning' using errcode = '42501';
  end if;

  select * into v_warning from public.warnings w where w.id = v_recipient.warning_id;
  if v_warning.status in ('cancelled', 'archived') then
    raise exception 'This warning is closed' using errcode = '23514';
  end if;

  update public.warning_recipients
  set acknowledged_at = coalesce(acknowledged_at, now()),
      acknowledged_by = coalesce(acknowledged_by, (select auth.uid())),
      status = case when status in ('pending', 'viewed') then 'acknowledged' else status end,
      acknowledgement_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), acknowledgement_note),
      updated_at = now()
  where id = p_recipient_id;

  select count(*) into v_pending
  from public.warning_recipients r
  where r.warning_id = v_warning.id and r.acknowledged_at is null;

  if v_pending = 0 then
    update public.warnings set status = 'acknowledged', updated_at = now() where id = v_warning.id;
  end if;

  insert into public.warning_events (university_id, warning_id, event_type, actor_user_id, actor_role, note)
  values (
    v_warning.university_id, v_warning.id, 'acknowledged', (select auth.uid()),
    'recipient', nullif(btrim(coalesce(p_note, '')), '')
  );
end
$$;

revoke all on function public.acknowledge_warning(uuid, text) from public;
grant execute on function public.acknowledge_warning(uuid, text) to authenticated;

create or replace function public.reply_to_warning(
  p_recipient_id uuid,
  p_body text,
  p_documents jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recipient public.warning_recipients%rowtype;
  v_warning public.warnings%rowtype;
  v_reply_id uuid;
  v_doc jsonb;
  v_body text := nullif(btrim(coalesce(p_body, '')), '');
begin
  if v_body is null then
    raise exception 'Reply message is required' using errcode = '23514';
  end if;

  select * into v_recipient from public.warning_recipients r where r.id = p_recipient_id;
  if not found then
    raise exception 'Recipient record not found' using errcode = 'P0002';
  end if;
  if v_recipient.recipient_profile_id is distinct from (select auth.uid()) then
    raise exception 'You can only reply to your own warning' using errcode = '42501';
  end if;

  select * into v_warning from public.warnings w where w.id = v_recipient.warning_id;
  if v_warning.status in ('cancelled', 'archived') then
    raise exception 'This warning is closed' using errcode = '23514';
  end if;

  insert into public.warning_replies (
    university_id, warning_id, recipient_id, author_user_id, author_role, body
  )
  values (
    v_warning.university_id, v_warning.id, v_recipient.id,
    (select auth.uid()), 'recipient', v_body
  )
  returning id into v_reply_id;

  if jsonb_typeof(coalesce(p_documents, '[]'::jsonb)) = 'array' then
    for v_doc in select * from jsonb_array_elements(p_documents)
    loop
      insert into public.warning_reply_documents (
        university_id, warning_id, recipient_id, reply_id,
        storage_path, file_name, mime_type, file_size, uploaded_by
      )
      values (
        v_warning.university_id, v_warning.id, v_recipient.id, v_reply_id,
        v_doc ->> 'storage_path', v_doc ->> 'file_name', v_doc ->> 'mime_type',
        coalesce((v_doc ->> 'file_size')::bigint, 0), (select auth.uid())
      );
    end loop;
  end if;

  update public.warning_recipients
  set status = 'replied', replied_at = now(), viewed_at = coalesce(viewed_at, now()), updated_at = now()
  where id = v_recipient.id;

  update public.warnings
  set status = case when status in ('draft', 'issued', 'viewed', 'acknowledged') then 'replied' else status end,
      response_text = v_body,
      responded_at = now(),
      updated_at = now()
  where id = v_warning.id;

  insert into public.warning_events (
    university_id, warning_id, event_type, actor_user_id, actor_role, note, metadata
  )
  values (
    v_warning.university_id, v_warning.id, 'replied', (select auth.uid()),
    'recipient', 'Recipient submitted a reply.',
    jsonb_build_object('reply_id', v_reply_id, 'document_count', jsonb_array_length(coalesce(p_documents, '[]'::jsonb)))
  );

  return v_reply_id;
end
$$;

revoke all on function public.reply_to_warning(uuid, text, jsonb) from public;
grant execute on function public.reply_to_warning(uuid, text, jsonb) to authenticated;

create or replace function public.escalate_warning(
  p_warning_id uuid,
  p_rule_id uuid default null,
  p_remarks text default null,
  p_escalate_to_role text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_warning public.warnings%rowtype;
  v_rule public.warning_escalation_rules%rowtype;
  v_escalation_id uuid;
  v_role text := public.current_user_role()::text;
  v_target text := p_escalate_to_role;
begin
  select * into v_warning from public.warnings w where w.id = p_warning_id;
  if not found then
    raise exception 'Warning not found' using errcode = 'P0002';
  end if;
  if not public.warning_is_manager(v_warning.id) then
    raise exception 'You cannot escalate this warning' using errcode = '42501';
  end if;
  if v_warning.status in ('resolved', 'cancelled', 'archived') then
    raise exception 'Closed warnings cannot be escalated' using errcode = '23514';
  end if;

  if p_rule_id is not null then
    select * into v_rule from public.warning_escalation_rules r where r.id = p_rule_id;
    if found and v_target is null then
      v_target := v_rule.escalate_to_role;
    end if;
  end if;
  if v_target is null then
    v_target := case v_role
      when 'hod' then 'principal'
      when 'principal' then 'university_admin'
      else 'principal'
    end;
  end if;
  if v_target not in ('principal', 'hod', 'university_admin') then
    raise exception 'Invalid escalation role' using errcode = '23514';
  end if;

  insert into public.warning_escalations (
    university_id, warning_id, rule_id, escalated_by, escalated_to_role,
    escalation_level, previous_status, new_status, severity_snapshot, reason, remarks
  )
  values (
    v_warning.university_id, v_warning.id, p_rule_id, (select auth.uid()), v_target,
    v_warning.escalation_level + 1, v_warning.status, 'escalated',
    v_warning.severity, coalesce(nullif(btrim(coalesce(p_remarks, '')), ''), 'Manual escalation'),
    nullif(btrim(coalesce(p_remarks, '')), '')
  )
  returning id into v_escalation_id;

  update public.warnings
  set status = 'escalated',
      escalation_level = escalation_level + 1,
      last_escalated_at = now(),
      updated_at = now()
  where id = v_warning.id;

  insert into public.warning_events (
    university_id, warning_id, event_type, actor_user_id, actor_role, note, metadata
  )
  values (
    v_warning.university_id, v_warning.id, 'escalated', (select auth.uid()), v_role,
    coalesce(nullif(btrim(coalesce(p_remarks, '')), ''), 'Manual escalation'),
    jsonb_build_object('escalation_id', v_escalation_id, 'escalate_to', v_target, 'severity_unchanged', v_warning.severity)
  );

  return v_escalation_id;
end
$$;

revoke all on function public.escalate_warning(uuid, uuid, text, text) from public;
grant execute on function public.escalate_warning(uuid, uuid, text, text) to authenticated;

create or replace function public.resolve_warning(p_warning_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_warning public.warnings%rowtype;
  v_role text := public.current_user_role()::text;
begin
  select * into v_warning from public.warnings w where w.id = p_warning_id;
  if not found then
    raise exception 'Warning not found' using errcode = 'P0002';
  end if;
  if not public.warning_is_manager(v_warning.id) then
    raise exception 'You cannot resolve this warning' using errcode = '42501';
  end if;

  update public.warnings
  set status = 'resolved', resolved_at = now(), resolved_by = (select auth.uid()),
      resolution_note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now()
  where id = p_warning_id;

  update public.warning_recipients
  set status = 'resolved', resolved_at = now(), resolved_by = (select auth.uid()),
      resolution_note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now()
  where warning_id = p_warning_id;

  insert into public.warning_events (university_id, warning_id, event_type, actor_user_id, actor_role, note)
  values (v_warning.university_id, p_warning_id, 'resolved', (select auth.uid()), v_role,
    nullif(btrim(coalesce(p_note, '')), ''));
end
$$;

revoke all on function public.resolve_warning(uuid, text) from public;
grant execute on function public.resolve_warning(uuid, text) to authenticated;

create or replace function public.cancel_warning(p_warning_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_warning public.warnings%rowtype;
  v_role text := public.current_user_role()::text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_warning from public.warnings w where w.id = p_warning_id;
  if not found then
    raise exception 'Warning not found' using errcode = 'P0002';
  end if;
  if not public.warning_is_manager(v_warning.id) then
    raise exception 'You cannot cancel this warning' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception 'A cancellation reason is required' using errcode = '23514';
  end if;
  if v_warning.status in ('cancelled', 'archived') then
    raise exception 'This warning is already closed' using errcode = '23514';
  end if;

  update public.warnings
  set status = 'cancelled', cancelled_at = now(), cancel_reason = v_reason, updated_at = now()
  where id = p_warning_id;

  insert into public.warning_events (university_id, warning_id, event_type, actor_user_id, actor_role, note)
  values (v_warning.university_id, p_warning_id, 'cancelled', (select auth.uid()), v_role, v_reason);
end
$$;

revoke all on function public.cancel_warning(uuid, text) from public;
grant execute on function public.cancel_warning(uuid, text) to authenticated;

create or replace function public.archive_warning(p_warning_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_warning public.warnings%rowtype;
  v_role text := public.current_user_role()::text;
begin
  select * into v_warning from public.warnings w where w.id = p_warning_id;
  if not found then
    raise exception 'Warning not found' using errcode = 'P0002';
  end if;
  if not public.warning_is_manager(v_warning.id) then
    raise exception 'You cannot archive this warning' using errcode = '42501';
  end if;

  update public.warnings
  set status = 'archived', archived_at = now(), updated_at = now()
  where id = p_warning_id;

  insert into public.warning_events (university_id, warning_id, event_type, actor_user_id, actor_role, note)
  values (v_warning.university_id, p_warning_id, 'archived', (select auth.uid()), v_role,
    nullif(btrim(coalesce(p_reason, '')), ''));
end
$$;

revoke all on function public.archive_warning(uuid, text) from public;
grant execute on function public.archive_warning(uuid, text) to authenticated;

create or replace function public.update_warning_details(p_warning_id uuid, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_warning public.warnings%rowtype;
  v_role text := public.current_user_role()::text;
  v_category public.warning_categories%rowtype;
  v_severity public.warning_severity_levels%rowtype;
begin
  select * into v_warning from public.warnings w where w.id = p_warning_id;
  if not found then
    raise exception 'Warning not found' using errcode = 'P0002';
  end if;
  if not public.warning_is_manager(v_warning.id) then
    raise exception 'You cannot edit this warning' using errcode = '42501';
  end if;
  if v_warning.status in ('resolved', 'cancelled', 'archived') then
    raise exception 'Closed warnings cannot be edited' using errcode = '23514';
  end if;

  select * into v_category
  from public.warning_categories c
  where c.id = coalesce(nullif(p_payload ->> 'category_id', '')::uuid, v_warning.category_id)
    and c.university_id = v_warning.university_id
    and c.is_active;
  select * into v_severity
  from public.warning_severity_levels s
  where s.id = coalesce(nullif(p_payload ->> 'severity_id', '')::uuid, v_warning.severity_id)
    and s.university_id = v_warning.university_id
    and s.is_active;

  -- The issued letter snapshot (letter_subject / letter_body) is intentionally
  -- NOT touched: template changes and later edits never rewrite an issued letter.
  update public.warnings
  set title = coalesce(nullif(btrim(coalesce(p_payload ->> 'title', '')), ''), title),
      reason = coalesce(nullif(btrim(coalesce(p_payload ->> 'reason', '')), ''), reason),
      category_id = coalesce(v_category.id, category_id),
      category = coalesce(v_category.name, category),
      severity_id = coalesce(v_severity.id, severity_id),
      severity = coalesce(v_severity.name, severity),
      respond_by = coalesce(nullif(p_payload ->> 'respond_by', '')::date, respond_by),
      response_deadline = coalesce(nullif(p_payload ->> 'respond_by', '')::timestamptz, response_deadline),
      updated_at = now(), updated_by = (select auth.uid())
  where id = p_warning_id;

  insert into public.warning_events (
    university_id, warning_id, event_type, actor_user_id, actor_role, note, metadata
  )
  values (
    v_warning.university_id, p_warning_id, 'amended', (select auth.uid()), v_role,
    'Warning details amended; the original issued letter remains preserved.',
    jsonb_build_object(
      'before', jsonb_build_object(
        'title', v_warning.title, 'reason', v_warning.reason,
        'category', v_warning.category, 'severity', v_warning.severity,
        'respond_by', v_warning.respond_by
      )
    )
  );
end
$$;

revoke all on function public.update_warning_details(uuid, jsonb) from public;
grant execute on function public.update_warning_details(uuid, jsonb) to authenticated;

create or replace function public.add_warning_recipients(p_warning_id uuid, p_recipients jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_warning public.warnings%rowtype;
  v_role text := public.current_user_role()::text;
  v_recipient jsonb;
  v_student public.students%rowtype;
  v_faculty public.faculty_profiles%rowtype;
  v_type text;
  v_profile_id uuid;
  v_name text;
  v_code text;
  v_email text;
  v_rec_college_id uuid;
  v_rec_department_id uuid;
  v_added integer := 0;
begin
  select * into v_warning from public.warnings w where w.id = p_warning_id;
  if not found then
    raise exception 'Warning not found' using errcode = 'P0002';
  end if;
  if not public.warning_is_manager(v_warning.id) then
    raise exception 'You cannot change recipients for this warning' using errcode = '42501';
  end if;
  if v_warning.status in ('resolved', 'cancelled', 'archived') then
    raise exception 'Closed warnings cannot receive new recipients' using errcode = '23514';
  end if;
  if jsonb_typeof(coalesce(p_recipients, '[]'::jsonb)) <> 'array' then
    raise exception 'Recipients payload must be an array' using errcode = '23514';
  end if;

  for v_recipient in select * from jsonb_array_elements(coalesce(p_recipients, '[]'::jsonb))
  loop
    v_type := coalesce(nullif(v_recipient ->> 'recipient_type', ''), '');
    v_profile_id := null;
    v_name := null;
    v_code := null;
    v_email := null;
    v_rec_college_id := null;
    v_rec_department_id := null;

    if v_type = 'student' or coalesce(v_recipient ->> 'student_id', '') <> '' then
      select * into v_student
      from public.students s
      where s.id = nullif(v_recipient ->> 'student_id', '')::uuid
        and s.university_id = v_warning.university_id
        and (v_warning.college_id is null or s.college_id = v_warning.college_id)
        and (v_warning.department_id is null or s.department_id = v_warning.department_id);
      if not found then
        raise exception 'A selected student is outside this warning scope' using errcode = '42501';
      end if;
      v_type := 'student';
      v_profile_id := v_student.profile_id;
      v_name := v_student.full_name;
      v_code := coalesce(v_student.student_code, v_student.roll_number);
      v_email := v_student.personal_email;
      v_rec_college_id := v_student.college_id;
      v_rec_department_id := v_student.department_id;
      insert into public.warning_recipients (
        university_id, college_id, department_id, warning_id, recipient_type,
        student_id, faculty_id, recipient_profile_id, recipient_name, recipient_code,
        recipient_email, is_primary
      )
      values (
        v_warning.university_id, v_rec_college_id, v_rec_department_id, v_warning.id, v_type,
        v_student.id, null, v_profile_id, v_name, v_code, v_email, false
      )
      on conflict do nothing;
    else
      select * into v_faculty
      from public.faculty_profiles f
      where f.id = nullif(v_recipient ->> 'faculty_id', '')::uuid
        and f.university_id = v_warning.university_id
        and (v_warning.college_id is null or f.college_id = v_warning.college_id);
      if not found then
        raise exception 'A selected faculty member is outside this warning scope' using errcode = '42501';
      end if;
      if v_warning.department_id is not null
         and v_faculty.primary_department_id is distinct from v_warning.department_id
         and not exists (
           select 1 from public.faculty_department_assignments a
           where a.faculty_id = v_faculty.id and a.department_id = v_warning.department_id and a.is_active
         ) then
        raise exception 'A selected faculty member is outside this warning department' using errcode = '42501';
      end if;
      v_type := 'faculty';
      v_profile_id := v_faculty.profile_id;
      v_name := coalesce(v_faculty.full_name, btrim(coalesce(v_faculty.first_name, '') || ' ' || coalesce(v_faculty.last_name, '')));
      v_code := v_faculty.employee_code;
      v_email := v_faculty.official_email;
      v_rec_college_id := v_faculty.college_id;
      v_rec_department_id := v_faculty.primary_department_id;
      insert into public.warning_recipients (
        university_id, college_id, department_id, warning_id, recipient_type,
        student_id, faculty_id, recipient_profile_id, recipient_name, recipient_code,
        recipient_email, is_primary
      )
      values (
        v_warning.university_id, v_rec_college_id, v_rec_department_id, v_warning.id, v_type,
        null, v_faculty.id, v_profile_id, v_name, v_code, v_email, false
      )
      on conflict do nothing;
    end if;

    v_added := v_added + 1;
  end loop;

  update public.warnings set is_group = true, updated_at = now() where id = v_warning.id;

  insert into public.warning_events (
    university_id, warning_id, event_type, actor_user_id, actor_role, note, metadata
  )
  values (
    v_warning.university_id, v_warning.id, 'recipients_added', (select auth.uid()), v_role,
    'Additional recipients added.', jsonb_build_object('added_count', v_added)
  );

  return v_added;
end
$$;

revoke all on function public.add_warning_recipients(uuid, jsonb) from public;
grant execute on function public.add_warning_recipients(uuid, jsonb) to authenticated;

create or replace function public.review_warning_suggestion(
  p_suggestion_id uuid,
  p_status text,
  p_remarks text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_suggestion public.warning_suggestions%rowtype;
begin
  select * into v_suggestion from public.warning_suggestions s where s.id = p_suggestion_id;
  if not found then
    raise exception 'Suggestion not found' using errcode = 'P0002';
  end if;
  if not public.warning_scope_can_manage(v_suggestion.university_id, v_suggestion.college_id, v_suggestion.department_id) then
    raise exception 'You cannot review this suggestion' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'accepted', 'dismissed', 'expired') then
    raise exception 'Invalid suggestion status' using errcode = '23514';
  end if;

  update public.warning_suggestions
  set status = p_status, reviewed_by = (select auth.uid()), reviewed_at = now(),
      review_remarks = nullif(btrim(coalesce(p_remarks, '')), ''), updated_at = now()
  where id = p_suggestion_id;
end
$$;

revoke all on function public.review_warning_suggestion(uuid, text, text) from public;
grant execute on function public.review_warning_suggestion(uuid, text, text) to authenticated;

create or replace function public.generate_attendance_warning_suggestions(p_payload jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := public.current_user_role()::text;
  v_university_id uuid := public.current_university_id();
  v_college_id uuid := nullif(p_payload ->> 'college_id', '')::uuid;
  v_department_id uuid := nullif(p_payload ->> 'department_id', '')::uuid;
  v_category_id uuid := nullif(p_payload ->> 'category_id', '')::uuid;
  v_severity_id uuid := nullif(p_payload ->> 'severity_id', '')::uuid;
  v_from date := coalesce(nullif(p_payload ->> 'window_from', '')::date, current_date - 30);
  v_to date := coalesce(nullif(p_payload ->> 'window_to', '')::date, current_date);
  v_threshold numeric := coalesce(nullif(p_payload ->> 'threshold_percent', '')::numeric, 75);
  v_min_sessions integer := coalesce(nullif(p_payload ->> 'min_sessions', '')::integer, 5);
  v_inserted integer := 0;
  r record;
begin
  if v_role not in ('university_admin', 'principal', 'hod') then
    raise exception 'You cannot generate warning suggestions' using errcode = '42501';
  end if;
  if v_role = 'principal' then
    v_college_id := public.current_college_id();
    v_department_id := null;
  elsif v_role = 'hod' then
    v_college_id := public.current_college_id();
    v_department_id := public.current_department_id();
  end if;

  -- Suggestions are built only from real Phase 8 attendance records.
  for r in
    select
      st.id as student_id,
      st.full_name,
      coalesce(st.student_code, st.roll_number) as student_code,
      st.profile_id,
      st.college_id,
      st.department_id,
      count(ar.id)::integer as session_count,
      count(ar.id) filter (where ar.attendance_status in ('absent', 'late'))::integer as absence_count,
      round(
        (count(ar.id) filter (where ar.attendance_status in ('absent', 'late')) * 100.0)
        / greatest(count(ar.id), 1),
        2
      ) as absence_percent
    from public.attendance_records ar
    join public.attendance_sessions ses on ses.id = ar.attendance_session_id
    join public.students st on st.id = ar.student_id
    where ses.university_id = v_university_id
      and ses.attendance_date between v_from and v_to
      and st.is_active
      and (v_college_id is null or st.college_id = v_college_id)
      and (v_department_id is null or st.department_id = v_department_id)
    group by st.id, st.full_name, st.student_code, st.roll_number, st.profile_id, st.college_id, st.department_id
    having count(ar.id) >= v_min_sessions
       and (
         (count(ar.id) filter (where ar.attendance_status in ('absent', 'late')) * 100.0)
         / greatest(count(ar.id), 1)
       ) >= v_threshold
  loop
    if not exists (
      select 1 from public.warning_suggestions s
      where s.student_id = r.student_id
        and s.status = 'pending'
        and s.window_from is not distinct from v_from
        and s.window_to is not distinct from v_to
    ) then
      insert into public.warning_suggestions (
        university_id, college_id, department_id, recipient_type, student_id,
        recipient_profile_id, recipient_name, recipient_code, category_id, severity_id,
        suggestion_type, title, details, source, source_data, attendance_percentage,
        absence_count, session_count, window_from, window_to
      )
      values (
        v_university_id, r.college_id, r.department_id, 'student', r.student_id,
        r.profile_id, r.full_name, r.student_code, v_category_id, v_severity_id,
        'attendance', 'Low attendance detected',
        format('Attendance from %s to %s: %s%% absence across %s sessions.',
          v_from, v_to, r.absence_percent, r.session_count),
        'attendance',
        jsonb_build_object('absence_count', r.absence_count, 'session_count', r.session_count, 'window_from', v_from, 'window_to', v_to),
        r.absence_percent, r.absence_count, r.session_count, v_from, v_to
      );
      v_inserted := v_inserted + 1;
    end if;
  end loop;

  return v_inserted;
end
$$;

revoke all on function public.generate_attendance_warning_suggestions(jsonb) from public;
grant execute on function public.generate_attendance_warning_suggestions(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Row level security
-- ---------------------------------------------------------------------------

alter table public.warning_severity_levels enable row level security;
alter table public.warning_categories enable row level security;
alter table public.warning_templates enable row level security;
alter table public.warning_settings enable row level security;
alter table public.warning_escalation_rules enable row level security;
alter table public.warning_recipients enable row level security;
alter table public.warning_replies enable row level security;
alter table public.warning_reply_documents enable row level security;
alter table public.warning_events enable row level security;
alter table public.warning_escalations enable row level security;
alter table public.warning_suggestions enable row level security;
alter table public.warnings enable row level security;

-- Severity levels: read any role in the university, manage University Admin.
drop policy if exists warning_severity_read on public.warning_severity_levels;
create policy warning_severity_read on public.warning_severity_levels
  for select to authenticated
  using (public.can_access_university(university_id));
drop policy if exists warning_severity_manage on public.warning_severity_levels;
create policy warning_severity_manage on public.warning_severity_levels
  for all to authenticated
  using (public.current_user_role() = 'university_admin' and university_id = public.current_university_id())
  with check (public.current_user_role() = 'university_admin' and university_id = public.current_university_id());

-- Categories: read any role in the university, manage University Admin.
drop policy if exists warning_categories_read on public.warning_categories;
create policy warning_categories_read on public.warning_categories
  for select to authenticated
  using (public.can_access_university(university_id));
drop policy if exists warning_categories_manage on public.warning_categories;
create policy warning_categories_manage on public.warning_categories
  for all to authenticated
  using (public.current_user_role() = 'university_admin' and university_id = public.current_university_id())
  with check (public.current_user_role() = 'university_admin' and university_id = public.current_university_id());

-- Templates: read any role in the university, manage admin/principal/hod in scope.
drop policy if exists warning_templates_read on public.warning_templates;
create policy warning_templates_read on public.warning_templates
  for select to authenticated
  using (public.can_access_university(university_id));
drop policy if exists warning_templates_manage on public.warning_templates;
create policy warning_templates_manage on public.warning_templates
  for all to authenticated
  using (public.can_manage_warning_template(university_id, college_id, department_id))
  with check (public.can_manage_warning_template(university_id, college_id, department_id));

-- Settings: read any role in university, manage University Admin.
drop policy if exists warning_settings_read on public.warning_settings;
create policy warning_settings_read on public.warning_settings
  for select to authenticated
  using (public.can_access_university(university_id));
drop policy if exists warning_settings_manage on public.warning_settings;
create policy warning_settings_manage on public.warning_settings
  for all to authenticated
  using (public.current_user_role() = 'university_admin' and university_id = public.current_university_id())
  with check (public.current_user_role() = 'university_admin' and university_id = public.current_university_id());

-- Escalation rules: read any role in university, manage admin/principal in scope.
drop policy if exists warning_escalation_rules_read on public.warning_escalation_rules;
create policy warning_escalation_rules_read on public.warning_escalation_rules
  for select to authenticated
  using (public.can_access_university(university_id));
drop policy if exists warning_escalation_rules_manage on public.warning_escalation_rules;
create policy warning_escalation_rules_manage on public.warning_escalation_rules
  for all to authenticated
  using (public.can_manage_warning_rule(university_id, college_id))
  with check (public.can_manage_warning_rule(university_id, college_id));

-- Warnings: read by manager scope or recipient only. All writes through RPCs.
drop policy if exists warnings_read_scope on public.warnings;
drop policy if exists warnings_manage_admin on public.warnings;
create policy warnings_read_scope on public.warnings
  for select to authenticated
  using (public.warning_can_read(id));

-- Recipients: a recipient sees only their own row; managers see their scope.
drop policy if exists warning_recipients_read on public.warning_recipients;
create policy warning_recipients_read on public.warning_recipients
  for select to authenticated
  using (public.warning_recipient_can_read(id));

-- Replies: no cross-recipient leakage.
drop policy if exists warning_replies_read on public.warning_replies;
create policy warning_replies_read on public.warning_replies
  for select to authenticated
  using (public.warning_recipient_can_read(recipient_id));

-- Documents: same recipient/manager visibility.
drop policy if exists warning_reply_documents_read on public.warning_reply_documents;
create policy warning_reply_documents_read on public.warning_reply_documents
  for select to authenticated
  using (public.warning_recipient_can_read(recipient_id));

-- Events: managers see all; recipients only their own actions and issuance.
drop policy if exists warning_events_read on public.warning_events;
create policy warning_events_read on public.warning_events
  for select to authenticated
  using (public.warning_event_can_read(warning_id, event_type, actor_user_id));

-- Escalations: visible to everyone who can read the warning.
drop policy if exists warning_escalations_read on public.warning_escalations;
create policy warning_escalations_read on public.warning_escalations
  for select to authenticated
  using (public.warning_can_read(warning_id));

-- Suggestions: manager scope only.
drop policy if exists warning_suggestions_read on public.warning_suggestions;
create policy warning_suggestions_read on public.warning_suggestions
  for select to authenticated
  using (public.warning_scope_can_manage(university_id, college_id, department_id));

-- ---------------------------------------------------------------------------
-- 10. Grants / revokes
-- ---------------------------------------------------------------------------

revoke all on public.warning_severity_levels from anon;
revoke all on public.warning_categories from anon;
revoke all on public.warning_templates from anon;
revoke all on public.warning_settings from anon;
revoke all on public.warning_escalation_rules from anon;
revoke all on public.warning_recipients from anon;
revoke all on public.warning_replies from anon;
revoke all on public.warning_reply_documents from anon;
revoke all on public.warning_events from anon;
revoke all on public.warning_escalations from anon;
revoke all on public.warning_suggestions from anon;
revoke all on public.warnings from anon;
revoke all on public.warning_sequences from anon;
revoke all on public.warning_sequences from authenticated;

grant select, insert, update, delete on public.warning_severity_levels to authenticated;
grant select, insert, update, delete on public.warning_categories to authenticated;
grant select, insert, update, delete on public.warning_templates to authenticated;
grant select, insert, update, delete on public.warning_settings to authenticated;
grant select, insert, update, delete on public.warning_escalation_rules to authenticated;

grant select on public.warnings to authenticated;
grant select on public.warning_recipients to authenticated;
grant select on public.warning_replies to authenticated;
grant select on public.warning_reply_documents to authenticated;
grant select on public.warning_events to authenticated;
grant select on public.warning_escalations to authenticated;
grant select on public.warning_suggestions to authenticated;

-- The primitive direct-write path is closed; writes flow through RPCs.
revoke insert, update, delete on public.warnings from authenticated;
revoke insert, update, delete on public.warning_recipients from authenticated;
revoke insert, update, delete on public.warning_replies from authenticated;
revoke insert, update, delete on public.warning_reply_documents from authenticated;
revoke insert, update, delete on public.warning_events from authenticated;
revoke insert, update, delete on public.warning_escalations from authenticated;
revoke insert, update, delete on public.warning_suggestions from authenticated;

-- ---------------------------------------------------------------------------
-- 11. Private storage bucket and policies
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'warning-documents', 'warning-documents', false, 10485760,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists warning_documents_read on storage.objects;
create policy warning_documents_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'warning-documents'
    and public.warning_document_can_read(name)
  );

drop policy if exists warning_documents_insert on storage.objects;
create policy warning_documents_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'warning-documents'
    and public.warning_document_can_upload(name)
  );

-- No delete policy: warning documents form part of the preserved warning record.

-- ---------------------------------------------------------------------------
-- 12. Seed dynamic masters for every university
-- ---------------------------------------------------------------------------

insert into public.warning_severity_levels (university_id, name, code, weight, color, description, sort_order)
select u.id, v.name, v.code, v.weight, v.color, v.description, v.sort_order
from public.universities u
cross join (values
  ('Advisory', 'advisory', 1, '#2f855a', 'Informal advisory recorded for awareness.', 1),
  ('Low', 'low', 2, '#3182ce', 'Minor concern requiring a written warning.', 2),
  ('Medium', 'medium', 3, '#b7791f', 'Repeated or moderate concern requiring a response.', 3),
  ('High', 'high', 4, '#c05621', 'Serious concern requiring escalation if unresolved.', 4),
  ('Critical', 'critical', 5, '#c53030', 'Critical concern requiring immediate management attention.', 5)
) as v(name, code, weight, color, description, sort_order)
where not exists (
  select 1 from public.warning_severity_levels s
  where s.university_id = u.id and s.code = v.code
);

insert into public.warning_categories (university_id, name, code, description, default_severity_id, sort_order)
select u.id, v.name, v.code, v.description,
  (select s.id from public.warning_severity_levels s where s.university_id = u.id and s.code = v.severity_code),
  v.sort_order
from public.universities u
cross join (values
  ('Attendance', 'attendance', 'Low attendance, repeated absence or late arrival.', 'medium', 1),
  ('Academic Performance', 'academic_performance', 'Unsatisfactory academic progress or results.', 'medium', 2),
  ('Discipline', 'discipline', 'Breach of institutional discipline expectations.', 'high', 3),
  ('Conduct', 'conduct', 'Inappropriate conduct within the institution.', 'high', 4),
  ('Assignment Submission', 'assignment_submission', 'Repeated missing or late assignments.', 'low', 5),
  ('Examination', 'examination', 'Examination-related irregularities or malpractice.', 'high', 6),
  ('Dress Code', 'dress_code', 'Non-compliance with the institution dress code.', 'low', 7),
  ('Misconduct', 'misconduct', 'Serious misconduct requiring formal action.', 'critical', 8)
) as v(name, code, description, severity_code, sort_order)
where not exists (
  select 1 from public.warning_categories c
  where c.university_id = u.id and c.code = v.code and c.college_id is null
);

insert into public.warning_templates (
  university_id, name, code, language, subject_template, body_template, is_active
)
select u.id, v.name, v.code, v.language, v.subject, v.body, true
from public.universities u
cross join (values
  (
    'Standard warning letter (English)', 'standard_en', 'en',
    'Warning: {{warning_title}}',
    E'Subject: {{warning_title}}\n\nDear {{recipient_name}},\n\nThis letter formally notifies you of a {{severity}} warning issued under the {{category}} category.\n\nWarning number: {{warning_number}}\nDate of issue: {{issued_date}}\nResponse due by: {{due_date}}\n\nDetails:\n{{warning_reason}}\n\nYou are requested to respond through the Svitsoftware University warning portal before the response deadline. Your response and any supporting documents will be recorded against this warning.\n\nThis warning was issued by {{issuer_name}}, {{issuer_designation}}.\n\nAuthorised Signatory\n{{college_name}}\n{{college_address}}'
  ),
  (
    'Standard warning letter (Gujarati)', 'standard_gu', 'gu',
    'ચેતવણી: {{warning_title}}',
    E'વિષય: {{warning_title}}\n\nપ્રિય {{recipient_name}},\n\nઆ પત્ર દ્વારા તમને {{category}} શ્રેણી હેઠળ {{severity}} ચેતવણી આપવામાં આવે છે.\n\nચેતવણી ક્રમાંક: {{warning_number}}\nજારી તારીખ: {{issued_date}}\nજવાબની અંતિમ તારીખ: {{due_date}}\n\nવિગત:\n{{warning_reason}}\n\nતમને વિનંતી છે કે જવાબની અંતિમ તારીખ પહેલાં ચેતવણી પોર્ટલ દ્વારા તમારો જવાબ અને સહાયક દસ્તાવેજો રજૂ કરો.\n\nઆ ચેતવણી {{issuer_name}}, {{issuer_designation}} દ્વારા જારી કરવામાં આવી છે.\n\nઅધિકૃત સહી\n{{college_name}}\n{{college_address}}'
  )
) as v(name, code, language, subject, body)
where not exists (
  select 1 from public.warning_templates t
  where t.university_id = u.id and t.code = v.code and t.language = v.language
    and t.college_id is null and t.department_id is null
);

insert into public.warning_settings (university_id)
select u.id from public.universities u
on conflict (university_id) do nothing;

insert into public.warning_escalation_rules (
  university_id, name, trigger_type, threshold_days, escalate_to_role, description, sort_order
)
select u.id, v.name, v.trigger_type, v.threshold_days, v.escalate_to_role, v.description, v.sort_order
from public.universities u
cross join (values
  ('Overdue response — escalate to Principal', 'overdue', 7, 'principal', 'Escalate when the response deadline has passed by 7 days.', 1),
  ('Unacknowledged warning — escalate to HOD', 'no_acknowledgement', 3, 'hod', 'Escalate when a warning is not acknowledged within 3 days.', 2),
  ('Repeated warnings — escalate to Principal', 'repeated', 0, 'principal', 'Escalate when the same recipient receives repeated warnings.', 3)
) as v(name, trigger_type, threshold_days, escalate_to_role, description, sort_order)
where not exists (
  select 1 from public.warning_escalation_rules r
  where r.university_id = u.id and r.name = v.name and r.college_id is null
);

-- Backfill legacy warnings to the seeded masters where names match.
update public.warnings w
set category_id = c.id
from public.warning_categories c
where w.category_id is null
  and c.university_id = w.university_id
  and c.college_id is null
  and c.code = lower(regexp_replace(coalesce(w.category, ''), '[^a-zA-Z0-9]+', '_', 'g'));

update public.warnings w
set severity_id = s.id
from public.warning_severity_levels s
where w.severity_id is null
  and s.university_id = w.university_id
  and s.code = lower(coalesce(w.severity, ''));
