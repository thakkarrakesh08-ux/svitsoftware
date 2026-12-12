-- Phase 16: Complete Notifications & Communication Management System.
-- Incremental migration extending Phases 1-15. Requires migrations 001-026.
-- Run the whole file in the Supabase SQL Editor. It is idempotent.
--
-- Design notes:
-- * The pre-existing `notifications` + `notification_receipts` tables (Phase 5,
--   used by Phase 11/12/13 fan-out) are EXTENDED, not replaced: new columns
--   (university/college/user/category/priority/action_url/read/ack/expiry...)
--   turn each row into the per-user inbox record of spec section 4E while
--   legacy rows keep working (recipient_id is mirrored into user_id).
-- * Every ERP module emits through ONE path: emit_notification_event()
--   (caller-scoped) -> notif_emit_internal() -> notification_events +
--   notification_recipients + notifications + notification_delivery_jobs.
--   Phase 8/9/10/14/15 source tables get AFTER triggers that call the same
--   internal emit; Phase 11/12/13 legacy inserts are bridged by an AFTER
--   trigger on notifications that creates delivery jobs. No module sends
--   email/SMS/push itself.
-- * Delivery is performed by an external worker (POST
--   /api/notifications/worker, NOTIFICATION_WORKER_SECRET + service-role key)
--   which claims jobs with FOR UPDATE SKIP LOCKED. A job is only marked
--   sent after a real provider accepts it; unconfigured providers fail
--   honestly with 'provider not configured' and retry to 'failed'.
-- * Writes go through SECURITY DEFINER RPCs that re-check role/scope from
--   user_roles (notif_actor_roles). Table RLS is deny-by-default.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Categories, templates, event registry, settings (dynamic masters)
-- ---------------------------------------------------------------------------

create table if not exists public.notification_categories (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  category_name text not null check (length(btrim(category_name)) between 1 and 120),
  category_code text not null check (category_code ~ '^[A-Z][A-Z0-9_]*$'),
  description text,
  icon text,
  color_code text not null default '#2563eb' check (color_code ~ '^#[0-9A-Fa-f]{6}$'),
  is_system_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists notification_categories_scope_key
  on public.notification_categories(
    university_id, category_code);
create index if not exists notification_categories_university_idx
  on public.notification_categories(university_id, is_active);

create table if not exists public.notification_templates (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  template_name text not null check (length(btrim(template_name)) between 1 and 160),
  template_code text not null check (template_code ~ '^[A-Z][A-Z0-9_]*$'),
  category_id uuid references public.notification_categories(id) on delete set null,
  event_code text not null check (length(btrim(event_code)) between 1 and 80),
  channel text not null default 'in_app' check (channel in ('in_app', 'email', 'sms', 'push')),
  language text not null default 'en' check (length(btrim(language)) between 1 and 16),
  subject_template text,
  message_template text not null check (length(btrim(message_template)) between 1 and 4000),
  variables_schema jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists notification_templates_scope_key
  on public.notification_templates(
    university_id,
    coalesce(college_id, '00000000-0000-0000-0000-000000000000'::uuid),
    template_code, channel, language);
create index if not exists notification_templates_event_idx
  on public.notification_templates(university_id, event_code, channel, language);

create table if not exists public.notification_event_types (
  id uuid primary key default gen_random_uuid(),
  university_id uuid references public.universities(id) on delete cascade,
  event_code text not null check (length(btrim(event_code)) between 1 and 80),
  source_module text not null check (length(btrim(source_module)) between 1 and 60),
  event_name text not null check (length(btrim(event_name)) between 1 and 160),
  default_category_code text,
  default_priority text not null default 'normal'
    check (default_priority in ('low', 'normal', 'high', 'critical')),
  default_requires_ack boolean not null default false,
  is_mandatory boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists notification_event_types_scope_key
  on public.notification_event_types(
    university_id,
    coalesce(university_id, '00000000-0000-0000-0000-000000000000'::uuid) ,
    event_code);
create unique index if not exists notification_event_types_system_key
  on public.notification_event_types(event_code) where university_id is null;

create table if not exists public.notification_settings (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  setting_key text not null check (length(btrim(setting_key)) between 1 and 80),
  setting_value jsonb not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists notification_settings_scope_key
  on public.notification_settings(
    university_id,
    coalesce(college_id, '00000000-0000-0000-0000-000000000000'::uuid),
    setting_key);

-- ---------------------------------------------------------------------------
-- 2. Events, recipients, inbox notifications (extended), delivery queue/logs
-- ---------------------------------------------------------------------------

create table if not exists public.notification_events (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  source_module text not null check (length(btrim(source_module)) between 1 and 60),
  source_event_code text not null check (length(btrim(source_event_code)) between 1 and 80),
  source_record_id uuid,
  event_payload jsonb not null default '{}'::jsonb,
  event_status text not null default 'pending'
    check (event_status in ('pending', 'processed', 'failed', 'cancelled')),
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists notification_events_scope_idx
  on public.notification_events(university_id, college_id, created_at desc);
create index if not exists notification_events_source_idx
  on public.notification_events(source_module, source_event_code, source_record_id);

create table if not exists public.notification_recipients (
  id uuid primary key default gen_random_uuid(),
  notification_event_id uuid not null references public.notification_events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  recipient_type text not null default 'individual',
  college_id uuid references public.colleges(id) on delete set null,
  delivery_preference jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (notification_event_id, user_id)
);
create index if not exists notification_recipients_user_idx
  on public.notification_recipients(user_id, created_at desc);

-- Extend the existing inbox table into the Phase 16 per-user record (4E).
alter table public.notifications
  alter column sender_id drop not null,
  alter column department_id drop not null;
alter table public.notifications
  add column if not exists university_id uuid references public.universities(id) on delete cascade,
  add column if not exists college_id uuid,
  add column if not exists user_id uuid references public.profiles(id) on delete cascade,
  add column if not exists notification_event_id uuid references public.notification_events(id) on delete set null,
  add column if not exists announcement_id uuid,
  add column if not exists category_id uuid references public.notification_categories(id) on delete set null,
  add column if not exists language text not null default 'en',
  add column if not exists priority text not null default 'normal'
    check (priority in ('low', 'normal', 'high', 'critical')),
  add column if not exists action_url text,
  add column if not exists source_module text,
  add column if not exists source_record_id uuid,
  add column if not exists event_code text,
  add column if not exists is_read boolean not null default false,
  add column if not exists read_at timestamptz,
  add column if not exists requires_acknowledgement boolean not null default false,
  add column if not exists acknowledged_at timestamptz,
  add column if not exists expires_at timestamptz,
  add column if not exists archived_at timestamptz,
  add column if not exists dedupe_key text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'notifications_college_university_fkey') then
    alter table public.notifications
      add constraint notifications_college_university_fkey
      foreign key (college_id, university_id) references public.colleges(id, university_id);
  end if;
exception when others then null;
end $$;

create unique index if not exists notifications_dedupe_key
  on public.notifications(dedupe_key) where dedupe_key is not null;
create index if not exists notifications_user_unread_idx
  on public.notifications(user_id, is_read, archived_at, created_at desc);
create index if not exists notifications_user_created_idx
  on public.notifications(user_id, created_at desc);
create index if not exists notifications_scope_idx
  on public.notifications(university_id, college_id, department_id, created_at desc);
create index if not exists notifications_event_idx
  on public.notifications(notification_event_id);

-- Backfill personal legacy rows into the Phase 16 inbox shape.
update public.notifications n
set user_id = n.recipient_id,
    is_read = exists (select 1 from public.notification_receipts r
                      where r.notification_id = n.id and r.user_id = n.recipient_id and r.read_at is not null),
    read_at = (select r.read_at from public.notification_receipts r
               where r.notification_id = n.id and r.user_id = n.recipient_id),
    requires_acknowledgement = false
where n.user_id is null and n.recipient_id is not null;

create table if not exists public.notification_delivery_jobs (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications(id) on delete cascade,
  channel text not null check (channel in ('in_app', 'email', 'sms', 'push')),
  provider text,
  scheduled_at timestamptz not null default now(),
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'sent', 'delivered', 'failed', 'cancelled', 'retry_scheduled')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  max_attempts integer not null default 3 check (max_attempts between 1 and 10),
  next_retry_at timestamptz,
  idempotency_key text not null unique,
  locked_at timestamptz,
  locked_by text,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notification_delivery_jobs_due_idx
  on public.notification_delivery_jobs(status, scheduled_at, next_retry_at);
create index if not exists notification_delivery_jobs_notification_idx
  on public.notification_delivery_jobs(notification_id, channel);

create table if not exists public.notification_delivery_logs (
  id uuid primary key default gen_random_uuid(),
  delivery_job_id uuid references public.notification_delivery_jobs(id) on delete set null,
  notification_id uuid references public.notifications(id) on delete set null,
  channel text not null,
  provider text,
  provider_message_id text,
  provider_response jsonb,
  delivery_status text not null,
  error_message text,
  attempt_number integer not null default 1,
  attempted_at timestamptz not null default now()
);
create index if not exists notification_delivery_logs_job_idx
  on public.notification_delivery_logs(delivery_job_id, attempted_at desc);
create index if not exists notification_delivery_logs_notification_idx
  on public.notification_delivery_logs(notification_id, attempted_at desc);

create table if not exists public.notification_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  category_id uuid references public.notification_categories(id) on delete cascade,
  in_app_enabled boolean not null default true,
  email_enabled boolean not null default true,
  sms_enabled boolean not null default false,
  push_enabled boolean not null default true,
  quiet_hours_enabled boolean not null default false,
  quiet_hours_start time,
  quiet_hours_end time,
  timezone text not null default 'Asia/Kolkata',
  language text not null default 'en',
  updated_at timestamptz not null default now(),
  check (not quiet_hours_enabled or (quiet_hours_start is not null and quiet_hours_end is not null))
);
create unique index if not exists notification_preferences_user_category_key
  on public.notification_preferences(
    user_id,
    coalesce(category_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- ---------------------------------------------------------------------------
-- 3. Announcements + recipients + attachments (4I/4J/4K)
-- ---------------------------------------------------------------------------

create table if not exists public.notification_announcements (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  department_id uuid references public.departments(id) on delete set null,
  announcement_title text not null check (length(btrim(announcement_title)) between 1 and 200),
  announcement_body text not null check (length(btrim(announcement_body)) between 1 and 8000),
  category_id uuid references public.notification_categories(id) on delete set null,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'critical')),
  visibility text not null default 'college'
    check (visibility in ('university', 'college', 'department', 'staff', 'students', 'custom')),
  target_roles text[] not null default '{}',
  target_groups jsonb not null default '{}'::jsonb,
  target_spec jsonb not null default '{}'::jsonb,
  publish_at timestamptz,
  expires_at timestamptz,
  requires_acknowledgement boolean not null default false,
  status text not null default 'draft'
    check (status in ('draft', 'pending_approval', 'approved', 'scheduled', 'published', 'cancelled')),
  created_by uuid not null references auth.users(id) on delete restrict,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expires_at is null or publish_at is null or expires_at > publish_at)
);
create index if not exists notification_announcements_scope_idx
  on public.notification_announcements(university_id, college_id, department_id, status, created_at desc);
create index if not exists notification_announcements_due_idx
  on public.notification_announcements(status, publish_at) where status = 'scheduled';

-- notifications.announcement_id FK now that announcements exist.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'notifications_announcement_fkey') then
    alter table public.notifications
      add constraint notifications_announcement_fkey
      foreign key (announcement_id) references public.notification_announcements(id) on delete set null;
  end if;
exception when others then null;
end $$;

create table if not exists public.notification_announcement_recipients (
  id uuid primary key default gen_random_uuid(),
  announcement_id uuid not null references public.notification_announcements(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  delivery_status text not null default 'pending'
    check (delivery_status in ('pending', 'delivered', 'viewed', 'acknowledged', 'failed')),
  viewed_at timestamptz,
  acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  unique (announcement_id, user_id)
);
create index if not exists notification_announcement_recipients_user_idx
  on public.notification_announcement_recipients(user_id, delivery_status);

create table if not exists public.notification_attachments (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid references public.notifications(id) on delete cascade,
  announcement_id uuid references public.notification_announcements(id) on delete cascade,
  file_name text not null check (length(btrim(file_name)) between 1 and 255),
  storage_path text not null unique,
  mime_type text,
  file_size bigint check (file_size is null or file_size >= 0),
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (notification_id is not null or announcement_id is not null)
);

-- ---------------------------------------------------------------------------
-- 4. Internal messaging (4L/4M/4N/4O) + push subscriptions + audit (4P)
-- ---------------------------------------------------------------------------

create table if not exists public.notification_conversations (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  conversation_type text not null default 'direct' check (conversation_type in ('direct', 'group')),
  conversation_title text check (conversation_title is null or length(btrim(conversation_title)) between 1 and 160),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notification_conversations_scope_idx
  on public.notification_conversations(university_id, college_id, created_at desc);

create table if not exists public.notification_conversation_members (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.notification_conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  member_role text not null default 'member' check (member_role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  last_read_at timestamptz,
  is_active boolean not null default true,
  unique (conversation_id, user_id)
);
create index if not exists notification_conversation_members_user_idx
  on public.notification_conversation_members(user_id, is_active);

create table if not exists public.notification_messages (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  conversation_id uuid not null references public.notification_conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete restrict,
  message_body text not null check (length(btrim(message_body)) between 1 and 4000),
  message_type text not null default 'text' check (message_type in ('text', 'attachment', 'system')),
  parent_message_id uuid references public.notification_messages(id) on delete set null,
  sent_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz
);
create index if not exists notification_messages_conversation_idx
  on public.notification_messages(conversation_id, sent_at desc);
create index if not exists notification_messages_sender_recent_idx
  on public.notification_messages(sender_id, sent_at desc);

create table if not exists public.notification_message_attachments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.notification_messages(id) on delete cascade,
  file_name text not null check (length(btrim(file_name)) between 1 and 255),
  storage_path text not null unique,
  mime_type text,
  file_size bigint check (file_size is null or file_size >= 0),
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.notification_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth_secret text not null,
  user_agent text,
  expires_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notification_push_subscriptions_user_idx
  on public.notification_push_subscriptions(user_id, is_active);

create table if not exists public.notification_audit_logs (
  id uuid primary key default gen_random_uuid(),
  university_id uuid references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  action_type text not null check (length(btrim(action_type)) between 1 and 80),
  source_record_id uuid,
  old_value jsonb,
  new_value jsonb,
  performed_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
);
create index if not exists notification_audit_logs_scope_idx
  on public.notification_audit_logs(university_id, college_id, performed_at desc);
create index if not exists notification_audit_logs_source_idx
  on public.notification_audit_logs(source_record_id, performed_at desc);

-- ---------------------------------------------------------------------------
-- 5. updated_at touch + append-only guards
-- ---------------------------------------------------------------------------

create or replace function public.notif_touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'notification_categories','notification_templates','notification_event_types',
    'notification_settings','notification_announcements','notification_conversations',
    'notification_delivery_jobs','notification_preferences','notification_push_subscriptions']
  loop
    execute format('drop trigger if exists %I_touch on public.%I;', t, t);
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.notif_touch_updated_at();', t, t);
  end loop;
end $$;

create or replace function public.notif_prevent_append_only_mutation()
returns trigger language plpgsql as $$
begin raise exception '% is append-only', tg_table_name using errcode = '42501'; end $$;

drop trigger if exists notification_audit_logs_no_mutation on public.notification_audit_logs;
create trigger notification_audit_logs_no_mutation
  before update or delete on public.notification_audit_logs
  for each row execute function public.notif_prevent_append_only_mutation();
drop trigger if exists notification_delivery_logs_no_mutation on public.notification_delivery_logs;
create trigger notification_delivery_logs_no_mutation
  before update or delete on public.notification_delivery_logs
  for each row execute function public.notif_prevent_append_only_mutation();

-- ---------------------------------------------------------------------------
-- 6. Authorization + settings + preference + template helpers
-- ---------------------------------------------------------------------------

create or replace function public.notif_actor_roles(p_university_id uuid)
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

create or replace function public.notif_is_admin(p_university_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.notif_actor_roles(p_university_id) r where r.role = 'university_admin'); $$;

create or replace function public.notif_setting(
  p_university_id uuid, p_college_id uuid, p_key text, p_default jsonb default 'null'::jsonb)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select s.setting_value from public.notification_settings s
      where s.university_id = p_university_id and s.is_active
        and s.setting_key = p_key
        and (s.college_id is not distinct from p_college_id or s.college_id is null)
      order by (s.college_id is not null) desc limit 1),
    p_default);
$$;

-- Actor memberships of an arbitrary user in a university (for scope checks).
create or replace function public.notif_user_roles(p_user_id uuid, p_university_id uuid)
returns table (role text, college_id uuid, department_id uuid)
language sql stable security definer set search_path = ''
as $$
  select ur.role::text, ur.college_id, ur.department_id
  from public.user_roles ur
  where ur.user_id = p_user_id and ur.is_active and ur.university_id = p_university_id
    and (ur.expires_at is null or ur.expires_at > now());
$$;

create or replace function public.notif_student_department(p_user_id uuid)
returns table (college_id uuid, department_id uuid, branch_id uuid, semester_id uuid, division_id uuid)
language sql stable security definer set search_path = ''
as $$
  select s.college_id,
    coalesce(s.department_id, c.department_id),
    s.branch_id, s.current_semester_id, s.current_division_id
  from public.students s
  left join public.classes c on c.id = s.class_id
  where s.profile_id = p_user_id and s.is_active
  limit 1;
$$;

-- Does the CURRENT actor's scope cover (college, department)? Admin: any in
-- university. Principal: own college. HOD/Faculty: own college+department.
-- Student actor: own college (department via linked student row, handled by
-- callers that pass the student's department).
create or replace function public.notif_scope_allows(
  p_university_id uuid, p_college_id uuid, p_department_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.notif_actor_roles(p_university_id) r
    where r.role = 'university_admin'
       or (r.role = 'principal' and (p_college_id is null or r.college_id = p_college_id))
       or (r.role in ('hod', 'faculty')
           and (p_college_id is null or r.college_id = p_college_id)
           and (p_department_id is null or r.department_id = p_department_id))
       or (r.role = 'student' and (p_college_id is null or r.college_id = p_college_id)
           and (p_department_id is null or exists (
             select 1 from public.notif_student_department((select auth.uid())) sd
             where sd.department_id = p_department_id)))
  );
$$;

-- Is a target user inside the current actor's communication scope?
create or replace function public.notif_user_in_actor_scope(p_user_id uuid, p_university_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select case
    when p_user_id = (select auth.uid()) then true
    when public.notif_is_admin(p_university_id) then
      exists (select 1 from public.notif_user_roles(p_user_id, p_university_id))
      or exists (select 1 from public.notif_student_department(p_user_id) sd
                 join public.students s on s.profile_id = p_user_id and s.university_id = p_university_id)
    else exists (
      select 1 from public.notif_user_roles(p_user_id, p_university_id) ur
      cross join public.notif_actor_roles(p_university_id) r
      where (r.role = 'principal' and r.college_id = ur.college_id)
         or (r.role in ('hod', 'faculty') and r.college_id = ur.college_id
             and r.department_id = ur.department_id)
    ) or exists (
      select 1 from public.notif_student_department(p_user_id) sd
      cross join public.notif_actor_roles(p_university_id) r
      where (r.role = 'principal' and r.college_id = sd.college_id)
         or (r.role in ('hod', 'faculty') and r.college_id = sd.college_id
             and r.department_id = sd.department_id)
    )
  end;
$$;

create or replace function public.notif_category_id(
  p_university_id uuid, p_category_code text)
returns uuid language sql stable security definer set search_path = ''
as $$
  select c.id from public.notification_categories c
  where c.university_id = p_university_id and c.is_active
    and c.category_code = upper(p_category_code)
  limit 1;
$$;

create or replace function public.notif_mandatory(
  p_university_id uuid, p_college_id uuid, p_event_code text,
  p_category_code text, p_priority text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce(p_priority = 'critical', false)
    or exists (select 1 from public.notification_event_types et
               where (et.university_id is null or et.university_id = p_university_id)
                 and et.event_code = p_event_code and (et.is_mandatory or et.default_priority = 'critical'))
    or coalesce(public.notif_setting(p_university_id, p_college_id, 'mandatory_event_codes', '[]'::jsonb) ? p_event_code, false)
    or coalesce(public.notif_setting(p_university_id, p_college_id, 'mandatory_category_codes', '[]'::jsonb) ? upper(coalesce(p_category_code, '')), false);
$$;

-- Effective preferences: category row overrides default (null category) row,
-- which overrides university settings defaults.
create or replace function public.notif_effective_prefs(
  p_user_id uuid, p_university_id uuid, p_college_id uuid, p_category_id uuid)
returns table (
  in_app_enabled boolean, email_enabled boolean, sms_enabled boolean, push_enabled boolean,
  quiet_hours_enabled boolean, quiet_hours_start time, quiet_hours_end time,
  timezone text, language text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  defs jsonb := public.notif_setting(p_university_id, p_college_id, 'default_preferences',
    '{"in_app":true,"email":true,"sms":false,"push":true}'::jsonb);
  base public.notification_preferences%rowtype;
  cat public.notification_preferences%rowtype;
  has_cat boolean := false;
begin
  select * into base from public.notification_preferences p
   where p.user_id = p_user_id and p.category_id is null;
  if p_category_id is not null then
    select * into cat from public.notification_preferences p
     where p.user_id = p_user_id and p.category_id = p_category_id;
    has_cat := found;
  end if;
  in_app_enabled := coalesce(case when has_cat then cat.in_app_enabled end,
    base.in_app_enabled, coalesce(defs ->> 'in_app' = 'true', true));
  email_enabled := coalesce(case when has_cat then cat.email_enabled end,
    base.email_enabled, coalesce(defs ->> 'email' = 'true', true));
  sms_enabled := coalesce(case when has_cat then cat.sms_enabled end,
    base.sms_enabled, coalesce(defs ->> 'sms' = 'true', false));
  push_enabled := coalesce(case when has_cat then cat.push_enabled end,
    base.push_enabled, coalesce(defs ->> 'push' = 'true', true));
  quiet_hours_enabled := coalesce(case when has_cat then cat.quiet_hours_enabled end,
    base.quiet_hours_enabled, false);
  quiet_hours_start := coalesce(case when has_cat then cat.quiet_hours_start end, base.quiet_hours_start);
  quiet_hours_end := coalesce(case when has_cat then cat.quiet_hours_end end, base.quiet_hours_end);
  timezone := coalesce(case when has_cat then cat.timezone end, base.timezone, 'Asia/Kolkata');
  language := coalesce(case when has_cat then cat.language end, base.language, 'en');
  return next;
end $$;

create or replace function public.notif_in_quiet_hours(
  p_tz text, p_start time, p_end time, p_at timestamptz default now())
returns boolean language sql stable security definer set search_path = ''
as $$
  select case when p_start is null or p_end is null then false
    when p_start < p_end then
      (p_at at time zone coalesce(nullif(p_tz, ''), 'Asia/Kolkata'))::time >= p_start
      and (p_at at time zone coalesce(nullif(p_tz, ''), 'Asia/Kolkata'))::time < p_end
    when p_start > p_end then
      (p_at at time zone coalesce(nullif(p_tz, ''), 'Asia/Kolkata'))::time >= p_start
      or (p_at at time zone coalesce(nullif(p_tz, ''), 'Asia/Kolkata'))::time < p_end
    else false end;
$$;

create or replace function public.notif_quiet_hours_end(
  p_tz text, p_end time, p_at timestamptz default now())
returns timestamptz language plpgsql stable security definer set search_path = ''
as $$
declare
  tz text := coalesce(nullif(p_tz, ''), 'Asia/Kolkata');
  local_now timestamptz := p_at at time zone tz;
  candidate date := (local_now::date);
  result timestamptz;
begin
  result := (candidate + p_end) at time zone tz;
  if result <= p_at then
    result := ((candidate + 1) + p_end) at time zone tz;
  end if;
  return result;
end $$;

-- Safe {{variable}} substitution: values are data only, never executed.
create or replace function public.notif_render_template(p_template text, p_vars jsonb)
returns text language plpgsql immutable security definer set search_path = ''
as $$
declare
  k text; v text; out text := coalesce(p_template, '');
begin
  if p_vars is null or pg_catalog.jsonb_typeof(p_vars) <> 'object' then
    return regexp_replace(out, '\{\{[a-zA-Z_][a-zA-Z0-9_]*\}\}', '', 'g');
  end if;
  for k, v in select key, coalesce(value_text, '') from pg_catalog.jsonb_each_text(p_vars) as e(key, value_text)
  loop
    if k ~ '^[a-zA-Z_][a-zA-Z0-9_]*$' then
      out := replace(out, '{{' || k || '}}', v);
    end if;
  end loop;
  return regexp_replace(out, '\{\{[a-zA-Z_][a-zA-Z0-9_]*\}\}', '', 'g');
end $$;

create or replace function public.notif_audit(
  p_university_id uuid, p_college_id uuid, p_user_id uuid, p_action text,
  p_source_record_id uuid, p_old jsonb default null, p_new jsonb default null,
  p_metadata jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = ''
as $$
  insert into public.notification_audit_logs
    (university_id, college_id, user_id, action_type, source_record_id, old_value, new_value, metadata)
  values (p_university_id, p_college_id, p_user_id, p_action, p_source_record_id, p_old, p_new, coalesce(p_metadata, '{}'::jsonb));
$$;

create or replace function public.notif_role_base(p_role text)
returns text language sql immutable security definer set search_path = ''
as $$
  select case p_role
    when 'university_admin' then '/admin'
    when 'principal' then '/principal'
    when 'hod' then '/hod'
    when 'faculty' then '/faculty'
    when 'student' then '/student'
    else '' end;
$$;


-- ---------------------------------------------------------------------------
-- 7. Recipient resolver + target-scope assertion
--    p_target keys (all optional arrays): college_ids, department_ids,
--    branch_ids, semester_ids, division_ids, roles[], user_ids[]
--    Filters present apply conjunctively; branch/semester/division only
--    match students, so staff are excluded when those filters are present.
-- ---------------------------------------------------------------------------

create or replace function public.notif_resolve_recipients(
  p_university_id uuid, p_target jsonb)
returns table (user_id uuid, role text, college_id uuid, department_id uuid)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_colleges uuid[] := coalesce((select array_agg((x)::uuid) from pg_catalog.jsonb_array_elements_text(
    case when pg_catalog.jsonb_typeof(p_target -> 'college_ids') = 'array' then p_target -> 'college_ids' else '[]'::jsonb end) x), '{}'::uuid[]);
  v_depts uuid[] := coalesce((select array_agg((x)::uuid) from pg_catalog.jsonb_array_elements_text(
    case when pg_catalog.jsonb_typeof(p_target -> 'department_ids') = 'array' then p_target -> 'department_ids' else '[]'::jsonb end) x), '{}'::uuid[]);
  v_branches uuid[] := coalesce((select array_agg((x)::uuid) from pg_catalog.jsonb_array_elements_text(
    case when pg_catalog.jsonb_typeof(p_target -> 'branch_ids') = 'array' then p_target -> 'branch_ids' else '[]'::jsonb end) x), '{}'::uuid[]);
  v_semesters uuid[] := coalesce((select array_agg((x)::uuid) from pg_catalog.jsonb_array_elements_text(
    case when pg_catalog.jsonb_typeof(p_target -> 'semester_ids') = 'array' then p_target -> 'semester_ids' else '[]'::jsonb end) x), '{}'::uuid[]);
  v_divisions uuid[] := coalesce((select array_agg((x)::uuid) from pg_catalog.jsonb_array_elements_text(
    case when pg_catalog.jsonb_typeof(p_target -> 'division_ids') = 'array' then p_target -> 'division_ids' else '[]'::jsonb end) x), '{}'::uuid[]);
  v_users uuid[] := coalesce((select array_agg((x)::uuid) from pg_catalog.jsonb_array_elements_text(
    case when pg_catalog.jsonb_typeof(p_target -> 'user_ids') = 'array' then p_target -> 'user_ids' else '[]'::jsonb end) x), '{}'::uuid[]);
  v_roles text[] := coalesce((select array_agg(x) from pg_catalog.jsonb_array_elements_text(
    case when pg_catalog.jsonb_typeof(p_target -> 'roles') = 'array' then p_target -> 'roles' else '[]'::jsonb end) x), '{}'::text[]);
begin
  return query
  with population as (
    select ur.user_id as uid, ur.role::text as role, ur.college_id as college_id,
      ur.department_id as department_id, null::uuid as branch_id,
      null::uuid as semester_id, null::uuid as division_id, 0 as role_rank
    from public.user_roles ur
    where ur.is_active and ur.university_id = p_university_id
      and (ur.expires_at is null or ur.expires_at > now())
    union all
    select s.profile_id, 'student', s.college_id,
      coalesce(s.department_id, c.department_id),
      s.branch_id, s.current_semester_id, s.current_division_id, 4
    from public.students s
    left join public.classes c on c.id = s.class_id
    where s.is_active and s.profile_id is not null and s.university_id = p_university_id
  ), ranked as (
    select p.*, row_number() over (
      partition by p.uid
      order by case p.role when 'university_admin' then 0 when 'principal' then 1
        when 'hod' then 2 when 'faculty' then 3 else 4 end) as rn
    from population p
  )
  select r.uid, r.role, r.college_id, r.department_id
  from ranked r
  where r.rn = 1
    and (cardinality(v_users) = 0 or r.uid = any (v_users))
    and (cardinality(v_roles) = 0 or r.role = any (v_roles))
    and (cardinality(v_colleges) = 0 or r.college_id = any (v_colleges)
         or (r.role = 'university_admin' and cardinality(v_depts) = 0
             and cardinality(v_branches) = 0 and cardinality(v_semesters) = 0
             and cardinality(v_divisions) = 0))
    and (cardinality(v_depts) = 0 or r.department_id = any (v_depts))
    and (cardinality(v_branches) = 0 or r.branch_id = any (v_branches))
    and (cardinality(v_semesters) = 0 or r.semester_id = any (v_semesters))
    and (cardinality(v_divisions) = 0 or r.division_id = any (v_divisions))
  order by r.uid;
end $$;
revoke all on function public.notif_resolve_recipients(uuid, jsonb) from public;

create or replace function public.notif_assert_target_scope(p_university_id uuid, p_target jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  cid uuid; did uuid; bid uuid; sid uuid; vid uuid; uid uuid;
  b_college uuid; b_dept uuid;
begin
  if not exists (select 1 from public.notif_actor_roles(p_university_id)) then
    raise exception 'Actor has no role in this university' using errcode = '42501';
  end if;
  for cid in select (x)::uuid from pg_catalog.jsonb_array_elements_text(
      case when pg_catalog.jsonb_typeof(p_target -> 'college_ids') = 'array' then p_target -> 'college_ids' else '[]'::jsonb end) x loop
    if not exists (select 1 from public.colleges c where c.id = cid and c.university_id = p_university_id)
       or not public.notif_scope_allows(p_university_id, cid, null) then
      raise exception 'College % is outside your authorized scope', cid using errcode = '42501';
    end if;
  end loop;
  for did in select (x)::uuid from pg_catalog.jsonb_array_elements_text(
      case when pg_catalog.jsonb_typeof(p_target -> 'department_ids') = 'array' then p_target -> 'department_ids' else '[]'::jsonb end) x loop
    if not exists (select 1 from public.departments d where d.id = did and d.university_id = p_university_id
       and public.notif_scope_allows(p_university_id, d.college_id, did)) then
      raise exception 'Department % is outside your authorized scope', did using errcode = '42501';
    end if;
  end loop;
  for bid in select (x)::uuid from pg_catalog.jsonb_array_elements_text(
      case when pg_catalog.jsonb_typeof(p_target -> 'branch_ids') = 'array' then p_target -> 'branch_ids' else '[]'::jsonb end) x loop
    select b.college_id, b.department_id into b_college, b_dept from public.branches b
     where b.id = bid and b.university_id = p_university_id;
    if b_college is null or not public.notif_scope_allows(p_university_id, b_college, b_dept) then
      raise exception 'Branch % is outside your authorized scope', bid using errcode = '42501';
    end if;
  end loop;
  for sid in select (x)::uuid from pg_catalog.jsonb_array_elements_text(
      case when pg_catalog.jsonb_typeof(p_target -> 'semester_ids') = 'array' then p_target -> 'semester_ids' else '[]'::jsonb end) x loop
    select b.college_id, b.department_id into b_college, b_dept
      from public.semesters sem join public.branches b on b.id = sem.branch_id
     where sem.id = sid and sem.university_id = p_university_id;
    if b_college is null or not public.notif_scope_allows(p_university_id, b_college, b_dept) then
      raise exception 'Semester % is outside your authorized scope', sid using errcode = '42501';
    end if;
  end loop;
  for vid in select (x)::uuid from pg_catalog.jsonb_array_elements_text(
      case when pg_catalog.jsonb_typeof(p_target -> 'division_ids') = 'array' then p_target -> 'division_ids' else '[]'::jsonb end) x loop
    select b.college_id, b.department_id into b_college, b_dept
      from public.divisions dv
      join public.semesters sem on sem.id = dv.semester_id
      join public.branches b on b.id = sem.branch_id
     where dv.id = vid and dv.university_id = p_university_id;
    if b_college is null or not public.notif_scope_allows(p_university_id, b_college, b_dept) then
      raise exception 'Division % is outside your authorized scope', vid using errcode = '42501';
    end if;
  end loop;
  for uid in select distinct (x)::uuid from pg_catalog.jsonb_array_elements_text(
      case when pg_catalog.jsonb_typeof(p_target -> 'user_ids') = 'array' then p_target -> 'user_ids' else '[]'::jsonb end) x loop
    if not public.notif_user_in_actor_scope(uid, p_university_id) then
      raise exception 'User % is outside your authorized scope', uid using errcode = '42501';
    end if;
  end loop;
end $$;

create or replace function public.estimate_announcement_recipients(
  p_university_id uuid, p_target jsonb)
returns integer language plpgsql stable security definer set search_path = ''
as $$
declare n integer;
begin
  perform public.notif_assert_target_scope(p_university_id, coalesce(p_target, '{}'::jsonb));
  select count(*) into n from public.notif_resolve_recipients(p_university_id, coalesce(p_target, '{}'::jsonb));
  return n;
end $$;
revoke all on function public.estimate_announcement_recipients(uuid, jsonb) from public;
grant execute on function public.estimate_announcement_recipients(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Central emit: event -> recipients -> inbox rows -> delivery jobs
-- ---------------------------------------------------------------------------

create or replace function public.notif_emit_internal(
  p_university_id uuid, p_college_id uuid, p_actor uuid,
  p_source_module text, p_event_code text, p_source_record_id uuid,
  p_recipients uuid[], p_title text, p_message text, p_category_code text,
  p_priority text, p_action_url text, p_requires_ack boolean,
  p_language text, p_payload jsonb, p_idempotency_base text,
  p_announcement_id uuid default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_event_id uuid;
  v_category_id uuid;
  v_event_type public.notification_event_types%rowtype;
  v_title text := p_title;
  v_message text := p_message;
  v_priority text := coalesce(nullif(p_priority, ''), 'normal');
  v_requires_ack boolean := coalesce(p_requires_ack, false);
  v_language text := coalesce(nullif(p_language, ''), 'en');
  v_vars jsonb := coalesce(p_payload -> 'variables', '{}'::jsonb);
  tpl public.notification_templates%rowtype;
  r record;
  pref record;
  v_mandatory boolean;
  v_max_attempts integer;
  v_sched timestamptz;
  v_dedupe text;
  v_notification_id uuid;
  chrec record;
  v_enabled boolean;
begin
  if coalesce(cardinality(p_recipients), 0) = 0 then
    return null;
  end if;
  select * into v_event_type from public.notification_event_types et
   where (et.university_id is null or et.university_id = p_university_id)
     and et.event_code = p_event_code and et.is_active
   order by (et.university_id is not null) desc limit 1;
  if v_event_type.event_code is null then
    raise exception 'Unknown or inactive notification event code: %', p_event_code using errcode = '22023';
  end if;
  if coalesce(p_category_code, '') = '' and v_event_type.default_category_code is not null then
    p_category_code := v_event_type.default_category_code;
  end if;
  if p_priority is null then v_priority := v_event_type.default_priority; end if;
  v_requires_ack := v_requires_ack or v_event_type.default_requires_ack;
  v_category_id := public.notif_category_id(p_university_id, coalesce(p_category_code, 'OTHER'));
  v_mandatory := public.notif_mandatory(p_university_id, p_college_id, p_event_code, p_category_code, v_priority);
  v_max_attempts := coalesce((public.notif_setting(p_university_id, p_college_id, 'max_delivery_attempts', '3'::jsonb))::integer, 3);

  -- Template rendering (safe substitution; payload variables are data).
  if pg_catalog.jsonb_typeof(v_vars) = 'object' then
    select * into tpl from public.notification_templates t
     where t.university_id = p_university_id and t.is_active
       and t.event_code = p_event_code and t.channel = 'in_app'
       and (t.college_id is null or t.college_id is not distinct from p_college_id)
       and t.language = v_language
     order by (t.college_id is not null) desc limit 1;
    if tpl.id is not null then
      if tpl.subject_template is not null and length(btrim(tpl.subject_template)) > 0 then
        v_title := public.notif_render_template(tpl.subject_template, v_vars);
      end if;
      v_message := public.notif_render_template(tpl.message_template, v_vars);
    end if;
  end if;
  v_title := left(coalesce(nullif(btrim(v_title), ''), left(v_message, 60), p_event_code), 160);
  v_message := left(coalesce(nullif(btrim(v_message), ''), v_title), 4000);

  insert into public.notification_events
    (university_id, college_id, source_module, source_event_code, source_record_id,
     event_payload, event_status, processed_at)
  values (p_university_id, p_college_id, p_source_module, p_event_code, p_source_record_id,
    coalesce(p_payload, '{}'::jsonb), 'processed', now())
  returning id into v_event_id;

  for r in select distinct x as user_id from unnest(p_recipients) x loop
    -- Recipient scope inside the university (defense in depth for bridges).
    if not exists (select 1 from public.notif_user_roles(r.user_id, p_university_id))
       and not exists (select 1 from public.notif_student_department(r.user_id)) then
      continue;
    end if;
    select * into pref from public.notif_effective_prefs(
      r.user_id, p_university_id, p_college_id, v_category_id);
    insert into public.notification_recipients
      (notification_event_id, user_id, recipient_type, college_id, delivery_preference)
    values (v_event_id, r.user_id, 'individual', p_college_id,
      pg_catalog.jsonb_build_object('in_app', pref.in_app_enabled, 'email', pref.email_enabled,
        'sms', pref.sms_enabled, 'push', pref.push_enabled, 'mandatory', v_mandatory))
    on conflict (notification_event_id, user_id) do nothing;

    if not pref.in_app_enabled and not v_mandatory then
      continue;  -- user opted out of in-app for this category (non-mandatory)
    end if;
    v_dedupe := p_idempotency_base || ':' || r.user_id::text;
    if exists (select 1 from public.notifications n where n.dedupe_key = v_dedupe) then
      continue;  -- idempotent replay: no duplicate inbox row
    end if;
    v_sched := now();
    if pref.quiet_hours_enabled and not v_mandatory
       and public.notif_in_quiet_hours(pref.timezone, pref.quiet_hours_start, pref.quiet_hours_end) then
      v_sched := public.notif_quiet_hours_end(pref.timezone, coalesce(pref.quiet_hours_end, time '07:00'));
    end if;
    insert into public.notifications
      (sender_id, department_id, recipient_id, title, message,
       university_id, college_id, user_id, notification_event_id, announcement_id,
       category_id, language, priority, action_url, source_module, source_record_id,
       event_code, requires_acknowledgement, expires_at, dedupe_key)
    select p_actor,
      (select coalesce(ur.department_id, sd.department_id)
         from public.notif_user_roles(r.user_id, p_university_id) ur
         full join public.notif_student_department(r.user_id) sd on true
        order by ur.department_id limit 1),
      r.user_id, v_title, v_message,
      p_university_id, coalesce(p_college_id, (select ur.college_id from public.notif_user_roles(r.user_id, p_university_id) ur limit 1)),
      r.user_id, v_event_id, p_announcement_id,
      v_category_id, coalesce(pref.language, v_language), v_priority,
      case when p_action_url like '%{base}%' then
        replace(p_action_url, '{base}', public.notif_role_base(
          (select ur.role from public.notif_user_roles(r.user_id, p_university_id) ur
            order by case ur.role when 'university_admin' then 0 when 'principal' then 1
              when 'hod' then 2 when 'faculty' then 3 else 4 end limit 1)))
        else p_action_url end,
      p_source_module, p_source_record_id, p_event_code,
      v_requires_ack,
      case when p_payload ->> 'expires_at' is not null then (p_payload ->> 'expires_at')::timestamptz else null end,
      v_dedupe
    returning id into v_notification_id;

    for chrec in select unnest(array['in_app', 'email', 'sms', 'push']) as channel loop
      v_enabled := case chrec.channel
        when 'in_app' then true
        when 'email' then pref.email_enabled or v_mandatory
        when 'push' then pref.push_enabled or v_mandatory
        when 'sms' then pref.sms_enabled
          or (v_mandatory and coalesce(
            public.notif_setting(p_university_id, p_college_id, 'mandatory_channels', '["in_app","email","push"]'::jsonb) ? 'sms', false))
        else false end;
      if not v_enabled then continue; end if;
      insert into public.notification_delivery_jobs
        (notification_id, channel, scheduled_at, status, max_attempts, idempotency_key)
      values (v_notification_id, chrec.channel, v_sched, 'pending', v_max_attempts,
        v_dedupe || ':' || chrec.channel)
      on conflict (idempotency_key) do nothing;
    end loop;
  end loop;
  if p_announcement_id is not null then
    update public.notification_announcement_recipients ar
       set delivery_status = case when ar.delivery_status = 'pending' then 'delivered' else ar.delivery_status end
     where ar.announcement_id = p_announcement_id;
  end if;
  return v_event_id;
end $$;
revoke all on function public.notif_emit_internal(uuid, uuid, uuid, text, text, uuid, uuid[], text, text, text, text, text, boolean, text, jsonb, text, uuid) from public;

-- Public, caller-scoped emit entry point. Payload keys: university_id,
-- college_id, source_module, event_code, source_record_id, recipient_user_ids,
-- category_code, priority, title, message, variables, language, action_url,
-- requires_acknowledgement, idempotency_base.
create or replace function public.emit_notification_event(p_payload jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_university uuid := (p_payload ->> 'university_id')::uuid;
  v_college uuid := nullif(p_payload ->> 'college_id', '')::uuid;
  v_module text := nullif(p_payload ->> 'source_module', '');
  v_code text := nullif(p_payload ->> 'event_code', '');
  v_recipients uuid[];
  v_actor uuid := (select auth.uid());
  v_base text;
  uid uuid;
begin
  if v_university is null or v_module is null or v_code is null then
    raise exception 'university_id, source_module and event_code are required' using errcode = '22023';
  end if;
  if v_actor is null then
    raise exception 'A signed-in actor is required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.notif_actor_roles(v_university)) then
    raise exception 'Actor has no role in this university' using errcode = '42501';
  end if;
  if v_college is not null and not public.notif_scope_allows(v_university, v_college, null) then
    raise exception 'College is outside your authorized scope' using errcode = '42501';
  end if;
  if exists (select 1 from public.notif_actor_roles(v_university) r where r.role = 'student') then
    raise exception 'Students cannot emit notifications' using errcode = '42501';
  end if;
  select coalesce(array_agg((x)::uuid), '{}'::uuid[]) into v_recipients
    from pg_catalog.jsonb_array_elements_text(
      case when pg_catalog.jsonb_typeof(p_payload -> 'recipient_user_ids') = 'array'
        then p_payload -> 'recipient_user_ids' else '[]'::jsonb end) x;
  if coalesce(cardinality(v_recipients), 0) = 0 then
    raise exception 'At least one recipient is required' using errcode = '22023';
  end if;
  -- Faculty may only notify themselves through the public RPC; module RPCs
  -- running as definer use notif_emit_internal for delegated notifications.
  if exists (select 1 from public.notif_actor_roles(v_university) r where r.role = 'faculty')
     and not exists (select 1 from public.notif_actor_roles(v_university) r where r.role in ('university_admin', 'principal', 'hod')) then
    if exists (select 1 from unnest(v_recipients) x where x <> v_actor) then
      raise exception 'Faculty can only emit notifications to themselves' using errcode = '42501';
    end if;
  end if;
  for uid in select x from unnest(v_recipients) x loop
    if not public.notif_user_in_actor_scope(uid, v_university) then
      raise exception 'Recipient % is outside your authorized scope', uid using errcode = '42501';
    end if;
  end loop;
  v_base := coalesce(nullif(p_payload ->> 'idempotency_base', ''),
    v_module || ':' || v_code || ':' || coalesce(nullif(p_payload ->> 'source_record_id', ''), 'manual') || ':' || v_actor::text);
  return public.notif_emit_internal(
    v_university, v_college, v_actor, v_module, v_code,
    nullif(p_payload ->> 'source_record_id', '')::uuid,
    v_recipients,
    nullif(p_payload ->> 'title', ''), nullif(p_payload ->> 'message', ''),
    nullif(p_payload ->> 'category_code', ''), nullif(p_payload ->> 'priority', ''),
    nullif(p_payload ->> 'action_url', ''),
    coalesce((p_payload ->> 'requires_acknowledgement')::boolean, false),
    nullif(p_payload ->> 'language', ''),
    coalesce(p_payload -> 'payload', '{}'::jsonb),
    v_base, nullif(p_payload ->> 'announcement_id', '')::uuid);
end $$;
revoke all on function public.emit_notification_event(jsonb) from public;
grant execute on function public.emit_notification_event(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Legacy bridge: Phase 11/12/13 inserts into notifications get delivery
--    jobs + an event row; receipt updates sync into the Phase 16 inbox flags.
-- ---------------------------------------------------------------------------

create or replace function public.notif_notifications_before()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.user_id is null and new.recipient_id is not null then
    new.user_id := new.recipient_id;
  end if;
  if new.is_read and new.read_at is null then new.read_at := now(); end if;
  return new;
end $$;
drop trigger if exists notifications_phase16_before on public.notifications;
create trigger notifications_phase16_before
  before insert on public.notifications
  for each row execute function public.notif_notifications_before();

create or replace function public.notif_notifications_after_legacy()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_university uuid;
  v_college uuid;
  v_event_id uuid;
  pref record;
  v_mandatory boolean;
  v_sched timestamptz;
  chrec record;
  v_enabled boolean;
  v_max integer;
begin
  -- Rows created by notif_emit_internal already carry jobs; bridge the rest.
  if new.notification_event_id is not null or new.user_id is null then
    return new;
  end if;
  begin
    select coalesce(ur.university_id, sd_university.university_id), coalesce(ur.college_id, sd_university.college_id)
      into v_university, v_college
    from (select (select auth.uid()) as uid) me
    left join public.user_roles ur on ur.user_id = new.user_id and ur.is_active
    left join (select s.profile_id, s.university_id, s.college_id from public.students s where s.profile_id = new.user_id) sd_university
      on sd_university.profile_id = new.user_id
    limit 1;
    if v_university is null then
      select d.university_id, d.college_id into v_university, v_college
        from public.departments d where d.id = new.department_id;
    end if;
    if v_university is null then return new; end if;
    if new.university_id is distinct from v_university or new.college_id is distinct from v_college then
      update public.notifications set university_id = v_university, college_id = v_college where id = new.id;
    end if;
    insert into public.notification_events
      (university_id, college_id, source_module, source_event_code, source_record_id,
       event_payload, event_status, processed_at)
    values (v_university, v_college, coalesce(new.source_module, 'LEGACY'),
      coalesce(new.event_code, 'LEGACY_NOTIFICATION'), new.source_record_id,
      pg_catalog.jsonb_build_object('legacy_notification_id', new.id), 'processed', now())
    returning id into v_event_id;
    update public.notifications set notification_event_id = v_event_id where id = new.id;

    select * into pref from public.notif_effective_prefs(new.user_id, v_university, v_college, new.category_id);
    v_mandatory := public.notif_mandatory(v_university, v_college, coalesce(new.event_code, 'LEGACY_NOTIFICATION'), null, new.priority);
    v_max := coalesce((public.notif_setting(v_university, v_college, 'max_delivery_attempts', '3'::jsonb))::integer, 3);
    v_sched := now();
    if pref.quiet_hours_enabled and not v_mandatory
       and public.notif_in_quiet_hours(pref.timezone, pref.quiet_hours_start, pref.quiet_hours_end) then
      v_sched := public.notif_quiet_hours_end(pref.timezone, coalesce(pref.quiet_hours_end, time '07:00'));
    end if;
    for chrec in select unnest(array['in_app', 'email', 'sms', 'push']) as channel loop
      v_enabled := case chrec.channel
        when 'in_app' then true
        when 'email' then pref.email_enabled or v_mandatory
        when 'push' then pref.push_enabled or v_mandatory
        when 'sms' then pref.sms_enabled
          or (v_mandatory and coalesce(
            public.notif_setting(v_university, v_college, 'mandatory_channels', '["in_app","email","push"]'::jsonb) ? 'sms', false))
        else false end;
      if not v_enabled then continue; end if;
      insert into public.notification_delivery_jobs
        (notification_id, channel, scheduled_at, status, max_attempts, idempotency_key)
      values (new.id, chrec.channel, v_sched, 'pending', v_max, 'legacy:' || new.id::text || ':' || chrec.channel)
      on conflict (idempotency_key) do nothing;
    end loop;
  exception when others then
    raise warning 'notification legacy bridge failed for notification %: %', new.id, sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists notifications_phase16_legacy_bridge on public.notifications;
create trigger notifications_phase16_legacy_bridge
  after insert on public.notifications
  for each row execute function public.notif_notifications_after_legacy();

create or replace function public.notif_receipts_sync()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update public.notifications n
     set is_read = (new.read_at is not null) or n.is_read,
         read_at = coalesce(new.read_at, n.read_at),
         acknowledged_at = coalesce(new.acknowledged_at, n.acknowledged_at)
   where n.id = new.notification_id and n.user_id = new.user_id;
  return new;
end $$;
drop trigger if exists notification_receipts_phase16_sync on public.notification_receipts;
create trigger notification_receipts_phase16_sync
  after update on public.notification_receipts
  for each row execute function public.notif_receipts_sync();

-- ---------------------------------------------------------------------------
-- 10. Inbox actions (read / acknowledge are separate), preferences, push
-- ---------------------------------------------------------------------------

create or replace function public.notif_mark_read(p_notification_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := (select auth.uid());
begin
  if v_user is null then raise exception 'Signed-in user required' using errcode = '42501'; end if;
  update public.notifications
     set is_read = true, read_at = coalesce(read_at, now())
   where id = p_notification_id and user_id = v_user;
  if not found then return false; end if;
  update public.notification_receipts
     set read_at = coalesce(read_at, now())
   where notification_id = p_notification_id and user_id = v_user;
  return true;
end $$;

create or replace function public.notif_mark_all_read()
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := (select auth.uid()); n integer;
begin
  if v_user is null then raise exception 'Signed-in user required' using errcode = '42501'; end if;
  update public.notifications
     set is_read = true, read_at = coalesce(read_at, now())
   where user_id = v_user and not is_read and archived_at is null;
  get diagnostics n = row_count;
  update public.notification_receipts r
     set read_at = coalesce(r.read_at, now())
   where r.user_id = v_user and r.read_at is null
     and exists (select 1 from public.notifications x where x.id = r.notification_id and x.user_id = v_user);
  return n;
end $$;

create or replace function public.notif_acknowledge(p_notification_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := (select auth.uid()); v_ann uuid;
begin
  if v_user is null then raise exception 'Signed-in user required' using errcode = '42501'; end if;
  update public.notifications
     set acknowledged_at = coalesce(acknowledged_at, now())
   where id = p_notification_id and user_id = v_user and requires_acknowledgement
   returning announcement_id into v_ann;
  if not found then return false; end if;
  -- Acknowledgement deliberately does NOT set is_read (separate actions).
  update public.notification_receipts
     set acknowledged_at = coalesce(acknowledged_at, now())
   where notification_id = p_notification_id and user_id = v_user;
  if v_ann is not null then
    update public.notification_announcement_recipients
       set acknowledged_at = coalesce(acknowledged_at, now()), delivery_status = 'acknowledged',
           viewed_at = coalesce(viewed_at, now())
     where announcement_id = v_ann and user_id = v_user;
  end if;
  return true;
end $$;

create or replace function public.notif_archive_notification(p_notification_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := (select auth.uid()); n integer;
begin
  if v_user is null then raise exception 'Signed-in user required' using errcode = '42501'; end if;
  update public.notifications set archived_at = coalesce(archived_at, now())
   where id = p_notification_id and user_id = v_user;
  get diagnostics n = row_count;
  return n > 0;
end $$;

create or replace function public.notif_clear_expired()
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := (select auth.uid()); n integer;
begin
  if v_user is null then raise exception 'Signed-in user required' using errcode = '42501'; end if;
  update public.notifications set archived_at = coalesce(archived_at, now())
   where user_id = v_user and archived_at is null and expires_at is not null and expires_at < now();
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.notif_upsert_preference(
  p_category_id uuid, p_in_app boolean, p_email boolean, p_sms boolean, p_push boolean,
  p_quiet boolean, p_quiet_start time, p_quiet_end time, p_timezone text, p_language text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := (select auth.uid()); v_id uuid;
begin
  if v_user is null then raise exception 'Signed-in user required' using errcode = '42501'; end if;
  if p_category_id is not null and not exists (
      select 1 from public.notification_categories c
      join public.user_roles ur on ur.user_id = v_user and ur.university_id = c.university_id and ur.is_active
      where c.id = p_category_id and c.is_active) then
    raise exception 'Category is not available for this user' using errcode = '42501';
  end if;
  if coalesce(p_quiet, false) and (p_quiet_start is null or p_quiet_end is null) then
    raise exception 'Quiet hours require both start and end times' using errcode = '22023';
  end if;
  insert into public.notification_preferences
    (user_id, category_id, in_app_enabled, email_enabled, sms_enabled, push_enabled,
     quiet_hours_enabled, quiet_hours_start, quiet_hours_end, timezone, language)
  values (v_user, p_category_id, coalesce(p_in_app, true), coalesce(p_email, true),
    coalesce(p_sms, false), coalesce(p_push, true), coalesce(p_quiet, false),
    p_quiet_start, p_quiet_end, coalesce(nullif(p_timezone, ''), 'Asia/Kolkata'),
    coalesce(nullif(p_language, ''), 'en'))
  on conflict (user_id, coalesce(category_id, '00000000-0000-0000-0000-000000000000'::uuid))
    do update set in_app_enabled = excluded.in_app_enabled, email_enabled = excluded.email_enabled,
      sms_enabled = excluded.sms_enabled, push_enabled = excluded.push_enabled,
      quiet_hours_enabled = excluded.quiet_hours_enabled, quiet_hours_start = excluded.quiet_hours_start,
      quiet_hours_end = excluded.quiet_hours_end, timezone = excluded.timezone,
      language = excluded.language, updated_at = now()
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.notif_register_push_subscription(
  p_endpoint text, p_keys jsonb, p_user_agent text default null, p_expires_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := (select auth.uid()); v_id uuid;
begin
  if v_user is null then raise exception 'Signed-in user required' using errcode = '42501'; end if;
  if coalesce(length(btrim(coalesce(p_endpoint, ''))), 0) < 10
     or coalesce(length(coalesce(p_keys ->> 'p256dh', '')), 0) < 10
     or coalesce(length(coalesce(p_keys ->> 'auth', '')), 0) < 5 then
    raise exception 'Invalid push subscription' using errcode = '22023';
  end if;
  insert into public.notification_push_subscriptions (user_id, endpoint, p256dh, auth_secret, user_agent, expires_at, is_active)
  values (v_user, p_endpoint, p_keys ->> 'p256dh', p_keys ->> 'auth', p_user_agent, p_expires_at, true)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth_secret = excluded.auth_secret,
        user_agent = excluded.user_agent, expires_at = excluded.expires_at, is_active = true, updated_at = now()
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.notif_revoke_push_subscription(p_endpoint text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := (select auth.uid()); n integer;
begin
  if v_user is null then raise exception 'Signed-in user required' using errcode = '42501'; end if;
  update public.notification_push_subscriptions set is_active = false, updated_at = now()
   where endpoint = p_endpoint and user_id = v_user;
  get diagnostics n = row_count;
  return n > 0;
end $$;

revoke all on function public.notif_mark_read(uuid), public.notif_mark_all_read(),
  public.notif_acknowledge(uuid), public.notif_archive_notification(uuid),
  public.notif_clear_expired(), public.notif_upsert_preference(uuid, boolean, boolean, boolean, boolean, boolean, time, time, text, text),
  public.notif_register_push_subscription(text, jsonb, text, timestamptz),
  public.notif_revoke_push_subscription(text) from public;
grant execute on function public.notif_mark_read(uuid), public.notif_mark_all_read(),
  public.notif_acknowledge(uuid), public.notif_archive_notification(uuid),
  public.notif_clear_expired(), public.notif_upsert_preference(uuid, boolean, boolean, boolean, boolean, boolean, time, time, text, text),
  public.notif_register_push_subscription(text, jsonb, text, timestamptz),
  public.notif_revoke_push_subscription(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 11. Announcements: create / submit / approve / publish / schedule / cancel
-- ---------------------------------------------------------------------------

create or replace function public.notif_publisher_role(
  p_university_id uuid, p_college_id uuid, p_department_id uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select r.role from public.notif_actor_roles(p_university_id) r
   where r.role = 'university_admin'
      or (r.role = 'principal' and r.college_id = p_college_id)
      or (r.role = 'hod' and r.college_id = p_college_id and r.department_id = p_department_id)
   order by case r.role when 'university_admin' then 0 when 'principal' then 1 else 2 end
   limit 1;
$$;

create or replace function public.notif_announcement_publish_internal(p_id uuid)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  a public.notification_announcements%rowtype;
  v_recipients uuid[];
  v_count integer := 0;
begin
  select * into a from public.notification_announcements where id = p_id for update;
  if a.id is null then raise exception 'Announcement not found' using errcode = 'P0002'; end if;
  if a.status = 'published' then return 0; end if;
  if a.status not in ('approved', 'draft', 'scheduled') then
    raise exception 'Announcement in status % cannot be published', a.status using errcode = '22023';
  end if;
  insert into public.notification_announcement_recipients (announcement_id, user_id)
  select a.id, r.user_id from public.notif_resolve_recipients(a.university_id, coalesce(a.target_spec, '{}'::jsonb)) r
  on conflict (announcement_id, user_id) do nothing;
  select coalesce(array_agg(user_id), '{}'::uuid[]) into v_recipients
    from public.notification_announcement_recipients where announcement_id = a.id;
  v_count := coalesce(cardinality(v_recipients), 0);
  update public.notification_announcements
     set status = 'published', published_at = coalesce(published_at, now())
   where id = a.id;
  if v_count > 0 then
    perform public.notif_emit_internal(
      a.university_id, a.college_id, a.created_by, 'ANNOUNCEMENTS', 'ANNOUNCEMENT_PUBLISHED',
      a.id, v_recipients, a.announcement_title, a.announcement_body,
      (select c.category_code from public.notification_categories c where c.id = a.category_id),
      a.priority, '{base}/announcements/' || a.id::text,
      a.requires_acknowledgement, 'en',
      pg_catalog.jsonb_build_object('announcement_id', a.id,
        'variables', pg_catalog.jsonb_build_object('title', a.announcement_title)),
      'announcement:' || a.id::text, a.id);
  end if;
  perform public.notif_audit(a.university_id, a.college_id, a.created_by, 'ANNOUNCEMENT_PUBLISHED', a.id,
    null, pg_catalog.jsonb_build_object('recipients', v_count));
  return v_count;
end $$;
revoke all on function public.notif_announcement_publish_internal(uuid) from public;

-- p_payload keys: university_id, college_id, department_id, title, body,
-- category_id, priority, visibility, target_spec, publish_at, expires_at,
-- requires_acknowledgement, action ('draft'|'submit'|'publish'|'schedule')
create or replace function public.notif_create_announcement(p_payload jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_university uuid := (p_payload ->> 'university_id')::uuid;
  v_college uuid := nullif(p_payload ->> 'college_id', '')::uuid;
  v_dept uuid := nullif(p_payload ->> 'department_id', '')::uuid;
  v_target jsonb := coalesce(p_payload -> 'target_spec', '{}'::jsonb);
  v_action text := coalesce(nullif(p_payload ->> 'action', ''), 'draft');
  v_role text;
  v_workflow jsonb;
  v_approver text;
  v_status text;
  v_id uuid;
begin
  if v_actor is null or v_university is null then
    raise exception 'university_id and a signed-in actor are required' using errcode = '42501';
  end if;
  v_role := public.notif_publisher_role(v_university, v_college, v_dept);
  if v_role is null and v_dept is not null then
    -- HOD creating for own department where college derived from department.
    select d.college_id into v_college from public.departments d where d.id = v_dept;
    v_role := public.notif_publisher_role(v_university, v_college, v_dept);
  end if;
  if v_role is null then
    raise exception 'Your role cannot publish announcements for this scope' using errcode = '42501';
  end if;
  if v_role = 'university_admin' and v_college is not null
     and not exists (select 1 from public.colleges c where c.id = v_college and c.university_id = v_university) then
    raise exception 'College is outside the university' using errcode = '42501';
  end if;
  perform public.notif_assert_target_scope(v_university, v_target);
  v_workflow := public.notif_setting(v_university, v_college, 'announcement_approval',
    '{"hod":"principal","principal":null,"university_admin":null}'::jsonb);
  v_approver := nullif(v_workflow ->> v_role, '');
  v_status := case
    when v_action = 'submit' then 'pending_approval'
    when v_action = 'schedule' then case when v_approver is not null then 'pending_approval' else 'scheduled' end
    when v_action = 'publish' then case when v_approver is not null then 'pending_approval' else 'draft' end
    else 'draft' end;
  insert into public.notification_announcements
    (university_id, college_id, department_id, announcement_title, announcement_body,
     category_id, priority, visibility, target_roles, target_groups, target_spec,
     publish_at, expires_at, requires_acknowledgement, status, created_by)
  values (v_university, v_college, v_dept,
    left(btrim(coalesce(p_payload ->> 'title', '')), 200),
    left(btrim(coalesce(p_payload ->> 'body', '')), 8000),
    nullif(p_payload ->> 'category_id', '')::uuid,
    coalesce(nullif(p_payload ->> 'priority', ''), 'normal'),
    coalesce(nullif(p_payload ->> 'visibility', ''), 'college'),
    coalesce((select array_agg(x) from pg_catalog.jsonb_array_elements_text(
      case when pg_catalog.jsonb_typeof(v_target -> 'roles') = 'array' then v_target -> 'roles' else '[]'::jsonb end) x), '{}'::text[]),
    pg_catalog.jsonb_build_object('target_spec', v_target),
    v_target,
    nullif(p_payload ->> 'publish_at', '')::timestamptz,
    nullif(p_payload ->> 'expires_at', '')::timestamptz,
    coalesce((p_payload ->> 'requires_acknowledgement')::boolean, false),
    v_status, v_actor)
  returning id into v_id;
  -- Category must belong to the university when supplied.
  if exists (select 1 from public.notification_announcements a
             where a.id = v_id and a.category_id is not null
               and not exists (select 1 from public.notification_categories c
                               where c.id = a.category_id and c.university_id = a.university_id)) then
    raise exception 'Category does not belong to this university' using errcode = '22023';
  end if;
  perform public.notif_audit(v_university, v_college, v_actor, 'ANNOUNCEMENT_CREATED', v_id, null,
    pg_catalog.jsonb_build_object('action', v_action, 'status', v_status, 'role', v_role));
  if v_action = 'publish' and v_status = 'draft' then
    perform public.notif_announcement_publish_internal(v_id);
  end if;
  return v_id;
end $$;
revoke all on function public.notif_create_announcement(jsonb) from public;
grant execute on function public.notif_create_announcement(jsonb) to authenticated;

create or replace function public.notif_announcement_transition(p_id uuid, p_action text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  a public.notification_announcements%rowtype;
  v_actor uuid := (select auth.uid());
  v_workflow jsonb;
  v_approver_role text;
  v_creator_roles record;
begin
  if v_actor is null then raise exception 'Signed-in user required' using errcode = '42501'; end if;
  select * into a from public.notification_announcements where id = p_id for update;
  if a.id is null then raise exception 'Announcement not found' using errcode = 'P0002'; end if;
  v_workflow := public.notif_setting(a.university_id, a.college_id, 'announcement_approval',
    '{"hod":"principal","principal":null,"university_admin":null}'::jsonb);
  select r.role into v_creator_roles from public.notif_user_roles(a.created_by, a.university_id) r
    order by case r.role when 'university_admin' then 0 when 'principal' then 1 when 'hod' then 2 else 3 end limit 1;
  v_approver_role := nullif(v_workflow ->> coalesce(v_creator_roles.role, ''), '');
  if p_action = 'submit' then
    if a.created_by <> v_actor and not public.notif_is_admin(a.university_id) then
      raise exception 'Only the creator can submit this announcement' using errcode = '42501';
    end if;
    if a.status <> 'draft' then raise exception 'Only drafts can be submitted' using errcode = '22023'; end if;
    update public.notification_announcements set status = 'pending_approval' where id = a.id;
  elsif p_action = 'approve' then
    if v_approver_role is null then
      raise exception 'This announcement does not require approval' using errcode = '22023';
    end if;
    if a.status <> 'pending_approval' then raise exception 'Announcement is not pending approval' using errcode = '22023'; end if;
    if not exists (select 1 from public.notif_actor_roles(a.university_id) r
                    where r.role = v_approver_role
                      and (v_approver_role <> 'principal' or a.college_id is null or r.college_id = a.college_id)) then
      raise exception 'Only the designated approver role can approve this announcement' using errcode = '42501';
    end if;
    if a.created_by = v_actor then raise exception 'Creator cannot approve their own announcement' using errcode = '42501'; end if;
    update public.notification_announcements
       set status = 'approved', approved_by = v_actor, approved_at = now()
     where id = a.id;
  elsif p_action = 'reject' then
    if a.status <> 'pending_approval' then raise exception 'Announcement is not pending approval' using errcode = '22023'; end if;
    if not (
      (v_approver_role is not null and exists (select 1 from public.notif_actor_roles(a.university_id) r where r.role = v_approver_role))
      or public.notif_is_admin(a.university_id)) then
      raise exception 'Only the designated approver can reject this announcement' using errcode = '42501';
    end if;
    update public.notification_announcements set status = 'draft' where id = a.id;
  elsif p_action = 'publish' then
    if a.status not in ('draft', 'approved', 'scheduled') then
      raise exception 'Announcement in status % cannot be published', a.status using errcode = '22023';
    end if;
    if a.status = 'draft' and v_approver_role is not null then
      raise exception 'Announcement requires approval before publishing' using errcode = '42501';
    end if;
    if a.created_by <> v_actor and not public.notif_is_admin(a.university_id)
       and not exists (select 1 from public.notif_actor_roles(a.university_id) r
                        where r.role = 'principal' and r.college_id = a.college_id)
       and not exists (select 1 from public.notif_actor_roles(a.university_id) r
                        where r.role = 'hod' and r.department_id = a.department_id) then
      raise exception 'You cannot publish this announcement' using errcode = '42501';
    end if;
    perform public.notif_announcement_publish_internal(a.id);
  elsif p_action = 'schedule' then
    if a.status not in ('draft', 'approved') then raise exception 'Announcement cannot be scheduled now' using errcode = '22023'; end if;
    if a.publish_at is null then raise exception 'A publish date/time is required to schedule' using errcode = '22023'; end if;
    update public.notification_announcements set status = 'scheduled' where id = a.id;
  elsif p_action = 'cancel' then
    if a.status = 'published' then raise exception 'Published announcements cannot be cancelled' using errcode = '22023'; end if;
    if a.created_by <> v_actor and not public.notif_is_admin(a.university_id) then
      raise exception 'Only the creator or a university admin can cancel this announcement' using errcode = '42501';
    end if;
    update public.notification_announcements set status = 'cancelled' where id = a.id;
  else
    raise exception 'Unknown announcement action: %', p_action using errcode = '22023';
  end if;
  perform public.notif_audit(a.university_id, a.college_id, v_actor, 'ANNOUNCEMENT_' || upper(p_action), a.id,
    pg_catalog.jsonb_build_object('status', a.status), pg_catalog.jsonb_build_object('action', p_action));
  select status into a.status from public.notification_announcements where id = a.id;
  return a.status;
end $$;
revoke all on function public.notif_announcement_transition(uuid, text) from public;
grant execute on function public.notif_announcement_transition(uuid, text) to authenticated;

create or replace function public.notif_publish_due_announcements(p_limit integer default 50)
returns integer language plpgsql security definer set search_path = ''
as $$
declare rec record; n integer := 0;
begin
  for rec in select a.id from public.notification_announcements a
              where a.status = 'scheduled' and a.publish_at is not null and a.publish_at <= now()
                 and (a.expires_at is null or a.expires_at > now())
              order by a.publish_at limit greatest(1, least(coalesce(p_limit, 50), 500))
              for update skip locked loop
    begin
      perform public.notif_announcement_publish_internal(rec.id);
      n := n + 1;
    exception when others then
      raise warning 'due announcement % publish failed: %', rec.id, sqlerrm;
    end;
  end loop;
  return n;
end $$;
revoke all on function public.notif_publish_due_announcements(integer) from public;
grant execute on function public.notif_publish_due_announcements(integer) to authenticated;

create or replace function public.notif_add_attachment(
  p_announcement_id uuid, p_notification_id uuid, p_file_name text,
  p_storage_path text, p_mime_type text, p_file_size bigint)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_actor uuid := (select auth.uid()); v_id uuid;
begin
  if v_actor is null then raise exception 'Signed-in user required' using errcode = '42501'; end if;
  if p_announcement_id is not null then
    if not exists (select 1 from public.notification_announcements a
                    where a.id = p_announcement_id and a.created_by = v_actor) then
      raise exception 'Only the announcement creator can add attachments' using errcode = '42501';
    end if;
  elsif p_notification_id is not null then
    if not exists (select 1 from public.notifications n where n.id = p_notification_id and n.user_id = v_actor) then
      raise exception 'Notification not found for this user' using errcode = '42501';
    end if;
  else
    raise exception 'announcement_id or notification_id is required' using errcode = '22023';
  end if;
  insert into public.notification_attachments
    (notification_id, announcement_id, file_name, storage_path, mime_type, file_size, uploaded_by)
  values (p_notification_id, p_announcement_id, p_file_name, p_storage_path, p_mime_type, p_file_size, v_actor)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.notif_add_attachment(uuid, uuid, text, text, text, bigint) from public;
grant execute on function public.notif_add_attachment(uuid, uuid, text, text, text, bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 12. Internal messaging: hierarchy-validated conversations
-- ---------------------------------------------------------------------------

create or replace function public.notif_primary_membership(
  p_user_id uuid, p_university_id uuid)
returns table (role text, college_id uuid, department_id uuid)
language sql stable security definer set search_path = ''
as $$
  select ur.role::text, ur.college_id, ur.department_id
  from public.user_roles ur
  where ur.user_id = p_user_id and ur.is_active and ur.university_id = p_university_id
    and (ur.expires_at is null or ur.expires_at > now())
  order by case ur.role when 'university_admin' then 0 when 'principal' then 1
    when 'hod' then 2 when 'faculty' then 3 else 4 end
  limit 1;
$$;

create or replace function public.notif_can_communicate(
  p_actor uuid, p_other uuid, p_university_id uuid)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare
  a record; o record;
  osd record;
  students_enabled boolean;
begin
  if p_actor = p_other then return false; end if;
  select * into a from public.notif_primary_membership(p_actor, p_university_id) a limit 1;
  if a.role is null then
    -- actor may be a student
    select 'student' as role, sd.college_id, sd.department_id into a
      from public.notif_student_department(p_actor) sd limit 1;
  end if;
  if a.role is null then return false; end if;
  select * into o from public.notif_primary_membership(p_other, p_university_id) o limit 1;
  if o.role is null then
    select 'student' as role, sd.college_id, sd.department_id into o
      from public.notif_student_department(p_other) sd limit 1;
  end if;
  if o.role is null then return false; end if;
  if a.role = 'university_admin' then return true; end if;
  if o.role = 'university_admin' then return true; end if;
  students_enabled := coalesce(
    (public.notif_setting(p_university_id, a.college_id, 'students_can_message_staff', 'false'::jsonb))::boolean, false);
  -- same college required for all non-admin pairs
  if a.college_id is null or o.college_id is null or a.college_id <> o.college_id then
    return false;
  end if;
  if a.role = 'principal' then
    return o.role in ('hod', 'faculty') or (o.role = 'student' and students_enabled);
  end if;
  if o.role = 'principal' then
    return a.role in ('hod', 'faculty') or (a.role = 'student' and students_enabled);
  end if;
  if a.role = 'hod' then
    return (o.role = 'faculty' and o.department_id = a.department_id)
        or (o.role = 'student' and students_enabled and o.department_id = a.department_id);
  end if;
  if o.role = 'hod' then
    return (a.role = 'faculty' and a.department_id = o.department_id)
        or (a.role = 'student' and students_enabled and a.department_id = o.department_id);
  end if;
  if a.role = 'faculty' and o.role = 'student' then
    return students_enabled and a.department_id = o.department_id;
  end if;
  if a.role = 'student' and o.role = 'faculty' then
    return students_enabled and a.department_id = o.department_id;
  end if;
  return false;  -- faculty<->faculty, student<->student, etc. are not permitted
end $$;

create or replace function public.notif_create_conversation(
  p_university_id uuid, p_title text, p_type text, p_user_ids uuid[])
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_others uuid[] := coalesce(array(select distinct x from unnest(coalesce(p_user_ids, '{}'::uuid[])) x where x <> v_actor), '{}'::uuid[]);
  v_type text := coalesce(nullif(p_type, ''), 'direct');
  v_college uuid;
  uid uuid;
  v_id uuid;
  v_existing uuid;
begin
  if v_actor is null or p_university_id is null then
    raise exception 'university_id and a signed-in actor are required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.notif_actor_roles(p_university_id)) then
    raise exception 'Actor has no role in this university' using errcode = '42501';
  end if;
  if v_type = 'direct' and coalesce(cardinality(v_others), 0) <> 1 then
    raise exception 'A direct conversation needs exactly one other participant' using errcode = '22023';
  end if;
  if v_type = 'group' then
    if coalesce(cardinality(v_others), 0) < 2 then
      raise exception 'A group conversation needs at least two other participants' using errcode = '22023';
    end if;
    if not exists (select 1 from public.notif_actor_roles(p_university_id) r where r.role in ('university_admin', 'principal', 'hod')) then
      raise exception 'Only university admins, principals and HODs can create group conversations' using errcode = '42501';
    end if;
  end if;
  if v_type not in ('direct', 'group') then
    raise exception 'Unknown conversation type: %', v_type using errcode = '22023';
  end if;
  for uid in select x from unnest(v_others) x loop
    if not public.notif_can_communicate(v_actor, uid, p_university_id) then
      raise exception 'You are not permitted to message user %', uid using errcode = '42501';
    end if;
    if not public.notif_user_in_actor_scope(uid, p_university_id) then
      raise exception 'User % is outside your authorized scope', uid using errcode = '42501';
    end if;
  end loop;
  select coalesce(r.college_id, sd.college_id) into v_college
    from public.notif_primary_membership(v_actor, p_university_id) r
    full join public.notif_student_department(v_actor) sd on true
   order by r.role limit 1;
  if v_type = 'direct' then
    select c.id into v_existing
      from public.notification_conversations c
      join public.notification_conversation_members m1
        on m1.conversation_id = c.id and m1.user_id = v_actor and m1.is_active
      join public.notification_conversation_members m2
        on m2.conversation_id = c.id and m2.user_id = v_others[1] and m2.is_active
     where c.conversation_type = 'direct' and c.university_id = p_university_id
       and not exists (select 1 from public.notification_conversation_members mx
                        where mx.conversation_id = c.id and mx.is_active
                          and mx.user_id not in (v_actor, v_others[1]))
     limit 1;
    if v_existing is not null then return v_existing; end if;
  end if;
  insert into public.notification_conversations
    (university_id, college_id, conversation_type, conversation_title, created_by)
  values (p_university_id, v_college, v_type, nullif(btrim(coalesce(p_title, '')), ''), v_actor)
  returning id into v_id;
  insert into public.notification_conversation_members (conversation_id, user_id, member_role)
  values (v_id, v_actor, 'owner');
  insert into public.notification_conversation_members (conversation_id, user_id, member_role)
  select v_id, x, 'member' from unnest(v_others) x;
  perform public.notif_audit(p_university_id, v_college, v_actor, 'CONVERSATION_CREATED', v_id, null,
    pg_catalog.jsonb_build_object('type', v_type, 'members', coalesce(cardinality(v_others), 0) + 1));
  return v_id;
end $$;
revoke all on function public.notif_create_conversation(uuid, text, text, uuid[]) from public;
grant execute on function public.notif_create_conversation(uuid, text, text, uuid[]) to authenticated;

create or replace function public.notif_send_message(
  p_conversation_id uuid, p_body text, p_parent_message_id uuid default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  c public.notification_conversations%rowtype;
  v_id uuid;
  v_recent integer;
  v_others uuid[];
  v_role_base text;
begin
  if v_actor is null then raise exception 'Signed-in user required' using errcode = '42501'; end if;
  select * into c from public.notification_conversations where id = p_conversation_id;
  if c.id is null then raise exception 'Conversation not found' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.notification_conversation_members m
                  where m.conversation_id = c.id and m.user_id = v_actor and m.is_active) then
    raise exception 'Only conversation members can send messages' using errcode = '42501';
  end if;
  if p_parent_message_id is not null and not exists (
      select 1 from public.notification_messages pm
       where pm.id = p_parent_message_id and pm.conversation_id = c.id and pm.deleted_at is null) then
    raise exception 'Parent message does not belong to this conversation' using errcode = '22023';
  end if;
  select count(*) into v_recent from public.notification_messages m
   where m.sender_id = v_actor and m.sent_at > now() - interval '1 minute';
  if v_recent >= 30 then
    raise exception 'Message rate limit exceeded; please wait a moment' using errcode = '54000';
  end if;
  insert into public.notification_messages
    (university_id, college_id, conversation_id, sender_id, message_body, parent_message_id)
  values (c.university_id, c.college_id, c.id, v_actor, left(btrim(coalesce(p_body, '')), 4000), p_parent_message_id)
  returning id into v_id;
  update public.notification_conversation_members
     set last_read_at = now()
   where conversation_id = c.id and user_id = v_actor;
  select coalesce(array_agg(m.user_id), '{}'::uuid[]) into v_others
    from public.notification_conversation_members m
   where m.conversation_id = c.id and m.is_active and m.user_id <> v_actor;
  if coalesce(cardinality(v_others), 0) > 0 then
    perform public.notif_emit_internal(
      c.university_id, c.college_id, v_actor, 'MESSAGING', 'MESSAGE_RECEIVED', v_id,
      v_others, coalesce(c.conversation_title, 'New message'),
      'You have a new internal message. Open Messages to view it.',
      'ADMINISTRATION', 'normal', '/messages/' || c.id::text, false, 'en',
      pg_catalog.jsonb_build_object('conversation_id', c.id),
      'message:' || v_id::text, null);
  end if;
  return v_id;
end $$;
revoke all on function public.notif_send_message(uuid, text, uuid) from public;
grant execute on function public.notif_send_message(uuid, text, uuid) to authenticated;

create or replace function public.notif_mark_conversation_read(p_conversation_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_actor uuid := (select auth.uid()); n integer;
begin
  if v_actor is null then raise exception 'Signed-in user required' using errcode = '42501'; end if;
  update public.notification_conversation_members set last_read_at = now()
   where conversation_id = p_conversation_id and user_id = v_actor and is_active;
  get diagnostics n = row_count;
  return n > 0;
end $$;

create or replace function public.notif_archive_conversation(p_conversation_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_actor uuid := (select auth.uid()); n integer;
begin
  if v_actor is null then raise exception 'Signed-in user required' using errcode = '42501'; end if;
  update public.notification_conversation_members set is_active = false
   where conversation_id = p_conversation_id and user_id = v_actor;
  get diagnostics n = row_count;
  return n > 0;
end $$;

create or replace function public.notif_add_message_attachment(
  p_message_id uuid, p_file_name text, p_storage_path text, p_mime_type text, p_file_size bigint)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_actor uuid := (select auth.uid()); v_id uuid;
begin
  if v_actor is null then raise exception 'Signed-in user required' using errcode = '42501'; end if;
  if not exists (select 1 from public.notification_messages m
                  join public.notification_conversation_members mem
                    on mem.conversation_id = m.conversation_id and mem.user_id = v_actor and mem.is_active
                 where m.id = p_message_id and m.sender_id = v_actor) then
    raise exception 'Only the sender (as a conversation member) can attach files to a message' using errcode = '42501';
  end if;
  insert into public.notification_message_attachments
    (message_id, file_name, storage_path, mime_type, file_size, uploaded_by)
  values (p_message_id, p_file_name, p_storage_path, p_mime_type, p_file_size, v_actor)
  returning id into v_id;
  update public.notification_messages set message_type = 'attachment' where id = p_message_id;
  return v_id;
end $$;
revoke all on function public.notif_mark_conversation_read(uuid),
  public.notif_archive_conversation(uuid),
  public.notif_add_message_attachment(uuid, text, text, text, bigint) from public;
grant execute on function public.notif_mark_conversation_read(uuid),
  public.notif_archive_conversation(uuid),
  public.notif_add_message_attachment(uuid, text, text, text, bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 13. Delivery engine RPCs (worker): claim / complete / defer / cancel
-- ---------------------------------------------------------------------------

create or replace function public.claim_notification_delivery_jobs(
  p_limit integer default 50, p_worker text default 'sveltekit-worker')
returns setof public.notification_delivery_jobs
language plpgsql security definer set search_path = ''
as $$
begin
  return query
  with claimed as (
    select j.id from public.notification_delivery_jobs j
     where (j.status in ('pending', 'retry_scheduled')
       or (j.status = 'processing' and j.locked_at is not null and j.locked_at < now() - interval '15 minutes'))
       and j.scheduled_at <= now()
       and (j.next_retry_at is null or j.next_retry_at <= now())
     order by j.scheduled_at, j.created_at
     limit greatest(1, least(coalesce(p_limit, 50), 500))
     for update skip locked
  )
  update public.notification_delivery_jobs j
     set status = 'processing', locked_at = now(), locked_by = coalesce(p_worker, 'worker'),
         attempt_count = j.attempt_count + 1, updated_at = now()
   from claimed c
   where j.id = c.id
  returning j.*;
end $$;
revoke all on function public.claim_notification_delivery_jobs(integer, text) from public;

create or replace function public.complete_notification_delivery_job(
  p_job_id uuid, p_success boolean, p_provider text default null,
  p_provider_message_id text default null, p_error text default null,
  p_retryable boolean default false, p_provider_response jsonb default null)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  j public.notification_delivery_jobs%rowtype;
  v_status text;
  v_backoff interval;
begin
  select * into j from public.notification_delivery_jobs where id = p_job_id for update;
  if j.id is null then raise exception 'Delivery job not found' using errcode = 'P0002'; end if;
  if j.status <> 'processing' then
    raise exception 'Delivery job is not processing (status %)', j.status using errcode = '22023';
  end if;
  if p_success then
    v_status := 'sent';
    update public.notification_delivery_jobs
       set status = v_status, provider = coalesce(p_provider, provider), locked_at = null, locked_by = null,
           last_error = null, next_retry_at = null, updated_at = now()
     where id = j.id;
  elsif p_retryable and j.attempt_count < j.max_attempts then
    v_status := 'retry_scheduled';
    v_backoff := make_interval(mins => least(60, power(2, greatest(j.attempt_count - 1, 0))::integer));
    update public.notification_delivery_jobs
       set status = v_status, provider = coalesce(p_provider, provider), locked_at = null, locked_by = null,
           last_error = left(coalesce(p_error, 'delivery failed'), 500),
           next_retry_at = now() + v_backoff, updated_at = now()
     where id = j.id;
  else
    v_status := 'failed';
    update public.notification_delivery_jobs
       set status = v_status, provider = coalesce(p_provider, provider), locked_at = null, locked_by = null,
           last_error = left(coalesce(p_error, 'delivery failed'), 500), next_retry_at = null, updated_at = now()
     where id = j.id;
  end if;
  insert into public.notification_delivery_logs
    (delivery_job_id, notification_id, channel, provider, provider_message_id,
     provider_response, delivery_status, error_message, attempt_number)
  values (j.id, j.notification_id, j.channel, p_provider, p_provider_message_id,
    p_provider_response, v_status, case when p_success then null else left(coalesce(p_error, 'delivery failed'), 1000) end,
    j.attempt_count);
  return v_status;
end $$;
revoke all on function public.complete_notification_delivery_job(uuid, boolean, text, text, text, boolean, jsonb) from public;

create or replace function public.defer_notification_delivery_job(
  p_job_id uuid, p_until timestamptz, p_reason text default 'quiet hours')
returns text language plpgsql security definer set search_path = ''
as $$
declare j public.notification_delivery_jobs%rowtype;
begin
  select * into j from public.notification_delivery_jobs where id = p_job_id for update;
  if j.id is null then raise exception 'Delivery job not found' using errcode = 'P0002'; end if;
  update public.notification_delivery_jobs
     set status = 'retry_scheduled', scheduled_at = greatest(scheduled_at, p_until),
         locked_at = null, locked_by = null, last_error = left(coalesce(p_reason, 'deferred'), 500),
         next_retry_at = p_until, updated_at = now()
   where id = j.id;
  insert into public.notification_delivery_logs
    (delivery_job_id, notification_id, channel, provider, delivery_status, error_message, attempt_number)
  values (j.id, j.notification_id, j.channel, null, 'retry_scheduled',
    left(coalesce(p_reason, 'deferred'), 1000), j.attempt_count);
  return 'retry_scheduled';
end $$;
revoke all on function public.defer_notification_delivery_job(uuid, timestamptz, text) from public;

create or replace function public.cancel_notification_delivery_job(p_job_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  j public.notification_delivery_jobs%rowtype;
  v_actor uuid := (select auth.uid());
  v_uni uuid; v_col uuid;
  n integer;
begin
  if v_actor is null then raise exception 'Signed-in user required' using errcode = '42501'; end if;
  select j2.* into j from public.notification_delivery_jobs j2 where j2.id = p_job_id;
  if j.id is null then return false; end if;
  select n2.university_id, n2.college_id into v_uni, v_col
    from public.notifications n2 where n2.id = j.notification_id;
  if not public.notif_scope_allows(v_uni, v_col, null) then
    raise exception 'Job is outside your authorized scope' using errcode = '42501';
  end if;
  update public.notification_delivery_jobs set status = 'cancelled', updated_at = now()
   where id = p_job_id and status in ('pending', 'retry_scheduled');
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke all on function public.cancel_notification_delivery_job(uuid) from public;
grant execute on function public.cancel_notification_delivery_job(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 14. Source-module bridges (Phases 8, 9, 10, 14, 15 -> central emit)
--     Each bridge is exception-safe: a notification failure warns but never
--     rolls back the source transaction.
-- ---------------------------------------------------------------------------

create or replace function public.notif_bridge_attendance_submitted()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_dept uuid; v_college uuid; v_uni uuid; v_recipients uuid[];
begin
  begin
    select c.department_id, d.college_id, d.university_id into v_dept, v_college, v_uni
      from public.timetables t
      join public.classes c on c.id = t.class_id
      join public.departments d on d.id = c.department_id
     where t.id = new.timetable_id;
    if v_uni is null then return new; end if;
    select coalesce(array_agg(ur.user_id), '{}'::uuid[]) into v_recipients
      from public.user_roles ur
     where ur.is_active and ur.role = 'hod' and ur.department_id = v_dept
       and (ur.expires_at is null or ur.expires_at > now());
    if coalesce(cardinality(v_recipients), 0) = 0 then return new; end if;
    perform public.notif_emit_internal(v_uni, v_college, new.submitted_by, 'ATTENDANCE',
      'ATTENDANCE_SUBMITTED', new.id, v_recipients, null, null, 'ATTENDANCE', 'normal',
      '/notifications', false, 'en',
      pg_catalog.jsonb_build_object('variables', pg_catalog.jsonb_build_object(
        'attendance_date', new.attendance_date::text)),
      'attendance:' || new.id::text || ':submitted', null);
  exception when others then
    raise warning 'attendance notification bridge failed: %', sqlerrm;
  end;
  return new;
end $$;

create or replace function public.notif_bridge_attendance_correction()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_dept uuid; v_college uuid; v_uni uuid; v_recipients uuid[]; v_code text;
begin
  begin
    select c.department_id, d.college_id, d.university_id into v_dept, v_college, v_uni
      from public.student_attendance sa
      join public.attendance_sessions s on s.id = sa.attendance_session_id
      join public.timetables t on t.id = s.timetable_id
      join public.classes c on c.id = t.class_id
      join public.departments d on d.id = c.department_id
     where sa.id = new.student_attendance_id;
    if v_uni is null then return new; end if;
    if tg_op = 'INSERT' then
      select coalesce(array_agg(ur.user_id), '{}'::uuid[]) into v_recipients
        from public.user_roles ur
       where ur.is_active and ur.role = 'hod' and ur.department_id = v_dept
         and (ur.expires_at is null or ur.expires_at > now());
      if coalesce(cardinality(v_recipients), 0) = 0 then return new; end if;
      perform public.notif_emit_internal(v_uni, v_college, new.requester_id, 'ATTENDANCE_CORRECTION',
        'ATTENDANCE_CORRECTION_REQUESTED', new.id, v_recipients, null, null, 'ATTENDANCE', 'normal',
        '/notifications', false, 'en', '{}'::jsonb,
        'attendance-correction:' || new.id::text || ':requested', null);
    elsif tg_op = 'UPDATE' and old.status is distinct from new.status and new.status in ('approved', 'rejected') then
      v_code := case new.status when 'approved' then 'ATTENDANCE_CORRECTION_APPROVED'
        else 'ATTENDANCE_CORRECTION_REJECTED' end;
      perform public.notif_emit_internal(v_uni, v_college, coalesce(new.reviewer_id, new.requester_id),
        'ATTENDANCE_CORRECTION', v_code, new.id, array[new.requester_id], null, null, 'ATTENDANCE', 'normal',
        '/notifications', false, 'en', '{}'::jsonb,
        'attendance-correction:' || new.id::text || ':' || new.status, null);
    end if;
  exception when others then
    raise warning 'attendance correction notification bridge failed: %', sqlerrm;
  end;
  return new;
end $$;

create or replace function public.notif_resolve_warning_profile(p_row public.warning_recipients)
returns uuid language sql stable security definer set search_path = ''
as $$
  select coalesce(p_row.recipient_profile_id,
    (select s.profile_id from public.students s where s.id = p_row.student_id),
    (select fp.profile_id from public.faculty_profiles fp where fp.id = p_row.faculty_id));
$$;

create or replace function public.notif_bridge_warning_recipient()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  w public.warnings%rowtype;
  v_profile uuid;
  v_priority text;
begin
  begin
    select * into w from public.warnings where id = new.warning_id;
    if w.id is null then return new; end if;
    v_priority := case w.severity when 'critical' then 'critical' when 'high' then 'high' else 'normal' end;
    if tg_op = 'INSERT' then
      v_profile := public.notif_resolve_warning_profile(new);
      if v_profile is null then return new; end if;
      -- Generic wording only: no warning details in the notification preview.
      perform public.notif_emit_internal(w.university_id, w.college_id, w.issued_by, 'WARNINGS',
        'WARNING_ISSUED', w.id, array[v_profile], null, null, 'WARNING', v_priority,
        '{base}/warnings', true, 'en',
        pg_catalog.jsonb_build_object('variables', pg_catalog.jsonb_build_object('title', w.title)),
        'warning:' || w.id::text || ':issued:' || v_profile::text, null);
    elsif old.status is distinct from new.status and new.status = 'replied'
       and w.issued_by is not null then
      perform public.notif_emit_internal(w.university_id, w.college_id, (select auth.uid()), 'WARNINGS',
        'WARNING_REPLIED', w.id, array[w.issued_by], null, null, 'WARNING', 'normal',
        '{base}/warnings', false, 'en', '{}'::jsonb,
        'warning:' || w.id::text || ':replied:' || new.id::text, null);
    end if;
  exception when others then
    raise warning 'warning notification bridge failed: %', sqlerrm;
  end;
  return new;
end $$;

create or replace function public.notif_bridge_warning_resolved()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_recipients uuid[];
begin
  begin
    if old.status is not distinct from new.status or new.status <> 'resolved' then return new; end if;
    select coalesce(array_agg(distinct public.notif_resolve_warning_profile(wr) filter (
      where public.notif_resolve_warning_profile(wr) is not null)), '{}'::uuid[])
      into v_recipients from public.warning_recipients wr where wr.warning_id = new.id;
    if coalesce(cardinality(v_recipients), 0) = 0 then return new; end if;
    perform public.notif_emit_internal(new.university_id, new.college_id, new.resolved_by, 'WARNINGS',
      'WARNING_RESOLVED', new.id, v_recipients, null, null, 'WARNING', 'normal',
      '{base}/warnings', false, 'en', '{}'::jsonb,
      'warning:' || new.id::text || ':resolved', null);
  exception when others then
    raise warning 'warning resolved notification bridge failed: %', sqlerrm;
  end;
  return new;
end $$;

create or replace function public.notif_bridge_lesson_plan()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_recipients uuid[];
  v_code text;
  v_profile uuid;
begin
  begin
    if old.status is not distinct from new.status then return new; end if;
    if new.status in ('SUBMITTED', 'RESUBMITTED') then
      v_code := case new.status when 'SUBMITTED' then 'LESSON_PLAN_SUBMITTED'
        else 'LESSON_PLAN_REVISION_SUBMITTED' end;
      select coalesce(array_agg(ur.user_id), '{}'::uuid[]) into v_recipients
        from public.user_roles ur
       where ur.is_active and ur.role = 'hod' and ur.department_id = new.department_id
         and (ur.expires_at is null or ur.expires_at > now());
      if coalesce(cardinality(v_recipients), 0) = 0 then return new; end if;
      perform public.notif_emit_internal(new.university_id, new.college_id, new.updated_by, 'LESSON_PLANS',
        v_code, new.id, v_recipients, null, null, 'LESSON_PLAN', 'normal',
        '{base}/lesson-plans', false, 'en',
        pg_catalog.jsonb_build_object('variables', pg_catalog.jsonb_build_object('title', new.title)),
        'lesson-plan:' || new.id::text || ':' || new.status || ':' || coalesce(new.submitted_at::text, now()::text), null);
    elsif new.status in ('APPROVED', 'RETURNED_FOR_REVISION') then
      select fp.profile_id into v_profile from public.faculty_profiles fp where fp.id = new.faculty_id;
      if v_profile is null then return new; end if;
      v_code := case new.status when 'APPROVED' then 'LESSON_PLAN_APPROVED' else 'LESSON_PLAN_RETURNED' end;
      perform public.notif_emit_internal(new.university_id, new.college_id, new.reviewed_by, 'LESSON_PLANS',
        v_code, new.id, array[v_profile], null, null, 'LESSON_PLAN', 'normal',
        '{base}/lesson-plans', false, 'en',
        pg_catalog.jsonb_build_object('variables', pg_catalog.jsonb_build_object('title', new.title)),
        'lesson-plan:' || new.id::text || ':' || new.status || ':' || coalesce(new.reviewed_at::text, now()::text), null);
    end if;
  exception when others then
    raise warning 'lesson plan notification bridge failed: %', sqlerrm;
  end;
  return new;
end $$;

create or replace function public.notif_calendar_recipients_for(p_event_id uuid, p_only_user uuid default null)
returns uuid[] language plpgsql stable security definer set search_path = ''
as $$
declare
  e public.academic_calendar_events%rowtype;
  v_colleges uuid[];
  v_out uuid[];
begin
  select * into e from public.academic_calendar_events where id = p_event_id;
  if e.id is null then return '{}'::uuid[]; end if;
  select coalesce(array_agg(c.college_id), case when e.college_id is null then '{}'::uuid[] else array[e.college_id] end)
    into v_colleges from public.academic_calendar_event_colleges c where c.event_id = e.id;
  select coalesce(array_agg(distinct uid), '{}'::uuid[]) into v_out from (
    select r.recipient_id as uid from public.academic_calendar_event_recipients r
     where r.event_id = e.id and r.recipient_type = 'individual' and r.recipient_id is not null
    union
    select ur.user_id from public.academic_calendar_event_recipients r
      join public.user_roles ur on ur.is_active and ur.role::text = r.recipient_role
        and (ur.expires_at is null or ur.expires_at > now())
        and (coalesce(cardinality(v_colleges), 0) = 0 or ur.college_id is null or ur.college_id = any (v_colleges))
        and (e.department_id is null or ur.department_id is null or ur.department_id = e.department_id)
     where r.event_id = e.id and r.recipient_type = 'role' and r.recipient_role is not null
    union
    select ur.user_id from public.academic_calendar_event_recipients r
      join public.user_roles ur on ur.is_active and ur.department_id = r.recipient_id
     where r.event_id = e.id and r.recipient_type = 'department'
    union
    select s.profile_id from public.academic_calendar_event_recipients r
      join public.students s on s.is_active and s.profile_id is not null
        and coalesce(s.department_id, (select c.department_id from public.classes c where c.id = s.class_id)) = r.recipient_id
     where r.event_id = e.id and r.recipient_type = 'department'
    union
    select ur.user_id from public.academic_calendar_event_recipients r
      join public.user_roles ur on ur.is_active and ur.college_id = r.recipient_id
     where r.event_id = e.id and r.recipient_type = 'college'
    union
    select s.profile_id from public.academic_calendar_event_recipients r
      join public.students s on s.is_active and s.profile_id is not null and s.college_id = r.recipient_id
     where r.event_id = e.id and r.recipient_type = 'college'
  ) q where p_only_user is null or uid = p_only_user;
  return coalesce(v_out, '{}'::uuid[]);
end $$;

create or replace function public.notif_bridge_calendar_event()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_code text;
  v_cat text;
  v_recipients uuid[];
begin
  begin
    if new.event_status <> 'published' then return new; end if;
    if tg_op = 'UPDATE' and old.event_status is not distinct from 'published' then return new; end if;
    select category_code into v_cat from public.academic_calendar_categories where id = new.category_id;
    v_code := case when v_cat in ('INTERNAL_EXAMINATION', 'EXTERNAL_EXAMINATION', 'PRACTICAL_EXAMINATION', 'VIVA')
      then 'EXAM_SCHEDULE_PUBLISHED' else 'ACADEMIC_EVENT_PUBLISHED' end;
    v_recipients := public.notif_calendar_recipients_for(new.id);
    if coalesce(cardinality(v_recipients), 0) = 0 then return new; end if;
    perform public.notif_emit_internal(new.university_id, new.college_id, new.created_by, 'ACADEMIC_CALENDAR',
      v_code, new.id, v_recipients, null, null,
      case when v_code = 'EXAM_SCHEDULE_PUBLISHED' then 'EXAMINATION' else 'ACADEMIC_CALENDAR' end,
      'normal', '{base}/academic-calendar/events/' || new.id::text, false, 'en',
      pg_catalog.jsonb_build_object('variables', pg_catalog.jsonb_build_object(
        'event_title', new.event_title, 'event_date', new.start_date::text)),
      'calendar-event:' || new.id::text || ':published', null);
  exception when others then
    raise warning 'calendar notification bridge failed: %', sqlerrm;
  end;
  return new;
end $$;

create or replace function public.notif_bridge_calendar_recipient()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  e public.academic_calendar_events%rowtype;
  v_code text;
  v_cat text;
  v_recipients uuid[];
begin
  begin
    select * into e from public.academic_calendar_events where id = new.event_id;
    if e.id is null or e.event_status <> 'published' then return new; end if;
    select category_code into v_cat from public.academic_calendar_categories where id = e.category_id;
    v_code := case when v_cat in ('INTERNAL_EXAMINATION', 'EXTERNAL_EXAMINATION', 'PRACTICAL_EXAMINATION', 'VIVA')
      then 'EXAM_SCHEDULE_PUBLISHED' else 'ACADEMIC_EVENT_PUBLISHED' end;
    v_recipients := public.notif_calendar_recipients_for(e.id, new.recipient_id);
    if coalesce(cardinality(v_recipients), 0) = 0 then
      -- role/department/college recipient rows resolve to many users: emit for
      -- the full resolved set (dedupe keys make replays no-ops).
      v_recipients := public.notif_calendar_recipients_for(e.id);
    end if;
    if coalesce(cardinality(v_recipients), 0) = 0 then return new; end if;
    perform public.notif_emit_internal(e.university_id, e.college_id, e.created_by, 'ACADEMIC_CALENDAR',
      v_code, e.id, v_recipients, null, null,
      case when v_code = 'EXAM_SCHEDULE_PUBLISHED' then 'EXAMINATION' else 'ACADEMIC_CALENDAR' end,
      'normal', '{base}/academic-calendar/events/' || e.id::text, false, 'en',
      pg_catalog.jsonb_build_object('variables', pg_catalog.jsonb_build_object(
        'event_title', e.event_title, 'event_date', e.start_date::text)),
      'calendar-event:' || e.id::text || ':published', null);
  exception when others then
    raise warning 'calendar recipient notification bridge failed: %', sqlerrm;
  end;
  return new;
end $$;

do $$
begin
  if to_regclass('public.attendance_sessions') is not null then
    drop trigger if exists notifications_bridge_attendance on public.attendance_sessions;
    create trigger notifications_bridge_attendance
      after insert on public.attendance_sessions
      for each row execute function public.notif_bridge_attendance_submitted();
  end if;
  if to_regclass('public.attendance_edit_requests') is not null then
    drop trigger if exists notifications_bridge_attendance_correction on public.attendance_edit_requests;
    create trigger notifications_bridge_attendance_correction
      after insert or update of status on public.attendance_edit_requests
      for each row execute function public.notif_bridge_attendance_correction();
  end if;
  if to_regclass('public.warning_recipients') is not null then
    drop trigger if exists notifications_bridge_warning_recipient on public.warning_recipients;
    create trigger notifications_bridge_warning_recipient
      after insert or update of status on public.warning_recipients
      for each row execute function public.notif_bridge_warning_recipient();
  end if;
  if to_regclass('public.warnings') is not null then
    drop trigger if exists notifications_bridge_warning_resolved on public.warnings;
    create trigger notifications_bridge_warning_resolved
      after update of status on public.warnings
      for each row execute function public.notif_bridge_warning_resolved();
  end if;
  if to_regclass('public.lesson_plans') is not null then
    drop trigger if exists notifications_bridge_lesson_plan on public.lesson_plans;
    create trigger notifications_bridge_lesson_plan
      after update of status on public.lesson_plans
      for each row execute function public.notif_bridge_lesson_plan();
  end if;
  if to_regclass('public.academic_calendar_events') is not null then
    drop trigger if exists notifications_bridge_calendar_event on public.academic_calendar_events;
    create trigger notifications_bridge_calendar_event
      after insert or update of event_status on public.academic_calendar_events
      for each row execute function public.notif_bridge_calendar_event();
  end if;
  if to_regclass('public.academic_calendar_event_recipients') is not null then
    drop trigger if exists notifications_bridge_calendar_recipient on public.academic_calendar_event_recipients;
    create trigger notifications_bridge_calendar_recipient
      after insert on public.academic_calendar_event_recipients
      for each row execute function public.notif_bridge_calendar_recipient();
  end if;
end $$;
revoke all on function public.notif_bridge_attendance_submitted(),
  public.notif_bridge_attendance_correction(), public.notif_bridge_warning_recipient(),
  public.notif_bridge_warning_resolved(), public.notif_bridge_lesson_plan(),
  public.notif_bridge_calendar_event(), public.notif_bridge_calendar_recipient(),
  public.notif_resolve_warning_profile(public.warning_recipients),
  public.notif_calendar_recipients_for(uuid, uuid) from public;

-- ---------------------------------------------------------------------------
-- 15. Seed: categories, settings, event registry, en/gu templates
-- ---------------------------------------------------------------------------

create or replace function public.seed_notification_masters(p_university_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  cat record;
  ev record;
  tpl record;
  v_cat_id uuid;
begin
  for cat in select * from (values
    ('General', 'GENERAL', '#475569'),
    ('Academic', 'ACADEMIC', '#2563eb'),
    ('Attendance', 'ATTENDANCE', '#059669'),
    ('Warning', 'WARNING', '#dc2626'),
    ('Assignment', 'ASSIGNMENT', '#d97706'),
    ('Leave', 'LEAVE', '#0891b2'),
    ('Proxy', 'PROXY', '#7c3aed'),
    ('Lesson Plan', 'LESSON_PLAN', '#65a30d'),
    ('Examination', 'EXAMINATION', '#b91c1c'),
    ('Academic Calendar', 'ACADEMIC_CALENDAR', '#0ea5e9'),
    ('Administration', 'ADMINISTRATION', '#334155'),
    ('Emergency', 'EMERGENCY', '#991b1b'),
    ('System Alert', 'SYSTEM_ALERT', '#111827'),
    ('Other', 'OTHER', '#737373')
  ) as t(category_name, category_code, color_code) loop
    insert into public.notification_categories
      (university_id, category_name, category_code, color_code, is_system_default)
    values (p_university_id, cat.category_name, cat.category_code, cat.color_code, true)
    on conflict do nothing;
  end loop;

  insert into public.notification_settings (university_id, setting_key, setting_value) values
    (p_university_id, 'default_preferences', '{"in_app":true,"email":true,"sms":false,"push":true}'::jsonb),
    (p_university_id, 'mandatory_event_codes', '["SECURITY_ALERT"]'::jsonb),
    (p_university_id, 'mandatory_category_codes', '["EMERGENCY","SYSTEM_ALERT"]'::jsonb),
    (p_university_id, 'mandatory_channels', '["in_app","email","push"]'::jsonb),
    (p_university_id, 'max_delivery_attempts', '3'::jsonb),
    (p_university_id, 'supported_languages', '["en","gu"]'::jsonb),
    (p_university_id, 'students_can_message_staff', 'false'::jsonb),
    (p_university_id, 'announcement_approval', '{"hod":"principal","principal":null,"university_admin":null,"faculty":null}'::jsonb),
    (p_university_id, 'timezone', '"Asia/Kolkata"'::jsonb)
  on conflict do nothing;

  for ev in select * from (values
    ('ATTENDANCE_SUBMITTED','ATTENDANCE','Attendance submitted','ATTENDANCE','normal',false,false),
    ('ATTENDANCE_NOT_SUBMITTED','ATTENDANCE','Attendance not submitted','ATTENDANCE','high',false,false),
    ('ATTENDANCE_LOW','ATTENDANCE','Student attendance below threshold','ATTENDANCE','high',false,false),
    ('ATTENDANCE_CORRECTION_REQUESTED','ATTENDANCE_CORRECTION','Attendance correction requested','ATTENDANCE','normal',false,false),
    ('ATTENDANCE_CORRECTION_APPROVED','ATTENDANCE_CORRECTION','Attendance correction approved','ATTENDANCE','normal',false,false),
    ('ATTENDANCE_CORRECTION_REJECTED','ATTENDANCE_CORRECTION','Attendance correction rejected','ATTENDANCE','normal',false,false),
    ('WARNING_ISSUED','WARNINGS','Warning issued','WARNING','high',true,false),
    ('WARNING_VIEWED','WARNINGS','Warning viewed','WARNING','normal',false,false),
    ('WARNING_ACKNOWLEDGEMENT_PENDING','WARNINGS','Warning acknowledgement pending','WARNING','high',false,false),
    ('WARNING_REPLIED','WARNINGS','Warning reply submitted','WARNING','normal',false,false),
    ('WARNING_INFO_REQUESTED','WARNINGS','More information requested','WARNING','normal',false,false),
    ('WARNING_ESCALATED','WARNINGS','Warning escalated','WARNING','high',false,false),
    ('WARNING_RESOLVED','WARNINGS','Warning resolved','WARNING','normal',false,false),
    ('ASSIGNMENT_ASSIGNED','ASSIGNMENTS','Assignment assigned','ASSIGNMENT','normal',false,false),
    ('ASSIGNMENT_DUE','ASSIGNMENTS','Assignment deadline approaching','ASSIGNMENT','high',false,false),
    ('ASSIGNMENT_SUBMITTED','ASSIGNMENTS','Assignment submitted','ASSIGNMENT','normal',false,false),
    ('ASSIGNMENT_RETURNED','ASSIGNMENTS','Assignment returned for revision','ASSIGNMENT','normal',false,false),
    ('ASSIGNMENT_APPROVED','ASSIGNMENTS','Assignment approved','ASSIGNMENT','normal',false,false),
    ('ASSIGNMENT_OVERDUE','ASSIGNMENTS','Assignment overdue','ASSIGNMENT','high',false,false),
    ('ASSIGNMENT_REMINDER','ASSIGNMENTS','Assignment reminder','ASSIGNMENT','normal',false,false),
    ('LEAVE_SUBMITTED','LEAVE','Leave application submitted','LEAVE','normal',false,false),
    ('LEAVE_APPROVAL_PENDING','LEAVE','Leave approval pending','LEAVE','normal',false,false),
    ('LEAVE_APPROVED','LEAVE','Leave approved','LEAVE','normal',false,false),
    ('LEAVE_REJECTED','LEAVE','Leave rejected','LEAVE','normal',false,false),
    ('LEAVE_CANCELLED','LEAVE','Leave cancelled','LEAVE','normal',false,false),
    ('LEAVE_MODIFIED','LEAVE','Leave modified','LEAVE','normal',false,false),
    ('PROXY_CREATED','PROXY','Proxy requirement created','PROXY','normal',false,false),
    ('PROXY_ASSIGNED','PROXY','Proxy allocated','PROXY','high',true,false),
    ('PROXY_ACCEPTANCE_PENDING','PROXY','Proxy acceptance pending','PROXY','normal',false,false),
    ('PROXY_ACCEPTED','PROXY','Proxy accepted','PROXY','normal',false,false),
    ('PROXY_DECLINED','PROXY','Proxy declined','PROXY','normal',false,false),
    ('PROXY_CANCELLED','PROXY','Proxy allocation cancelled','PROXY','normal',false,false),
    ('PROXY_TIMETABLE_PUBLISHED','PROXY','Proxy timetable published','PROXY','normal',false,false),
    ('LESSON_PLAN_PENDING','LESSON_PLANS','Lesson plan submission pending','LESSON_PLAN','normal',false,false),
    ('LESSON_PLAN_SUBMITTED','LESSON_PLANS','Lesson plan submitted','LESSON_PLAN','normal',false,false),
    ('LESSON_PLAN_APPROVED','LESSON_PLANS','Lesson plan approved','LESSON_PLAN','normal',false,false),
    ('LESSON_PLAN_RETURNED','LESSON_PLANS','Lesson plan returned','LESSON_PLAN','normal',false,false),
    ('LESSON_PLAN_REVISION_SUBMITTED','LESSON_PLANS','Lesson plan revision submitted','LESSON_PLAN','normal',false,false),
    ('LESSON_PLAN_DELIVERY_PENDING','LESSON_PLANS','Lecture delivery pending','LESSON_PLAN','normal',false,false),
    ('SYLLABUS_COVERAGE_ALERT','LESSON_PLANS','Syllabus coverage alert','LESSON_PLAN','high',false,false),
    ('ACADEMIC_EVENT_PUBLISHED','ACADEMIC_CALENDAR','Academic event published','ACADEMIC_CALENDAR','normal',false,false),
    ('ACADEMIC_EVENT_CHANGED','ACADEMIC_CALENDAR','Academic event changed','ACADEMIC_CALENDAR','normal',false,false),
    ('ACADEMIC_EVENT_CANCELLED','ACADEMIC_CALENDAR','Academic event cancelled','ACADEMIC_CALENDAR','high',false,false),
    ('EXAM_SCHEDULE_PUBLISHED','ACADEMIC_CALENDAR','Examination schedule published','EXAMINATION','high',false,false),
    ('HOLIDAY_ANNOUNCED','ACADEMIC_CALENDAR','Holiday announced','ACADEMIC_CALENDAR','normal',false,false),
    ('MEETING_SCHEDULED','ACADEMIC_CALENDAR','Meeting scheduled','ACADEMIC_CALENDAR','normal',false,false),
    ('DEADLINE_UPCOMING','ACADEMIC_CALENDAR','Upcoming deadline','ACADEMIC_CALENDAR','normal',false,false),
    ('ANNOUNCEMENT_PUBLISHED','ANNOUNCEMENTS','Announcement published','GENERAL','normal',false,false),
    ('MESSAGE_RECEIVED','MESSAGING','New internal message','ADMINISTRATION','normal',false,false),
    ('SECURITY_ALERT','SYSTEM','Security alert','SYSTEM_ALERT','critical',false,true),
    ('LEGACY_NOTIFICATION','LEGACY','Legacy notification','OTHER','normal',false,false)
  ) as t(event_code, source_module, event_name, category_code, priority, req_ack, mandatory) loop
    insert into public.notification_event_types
      (university_id, event_code, source_module, event_name, default_category_code,
       default_priority, default_requires_ack, is_mandatory)
    values (null, ev.event_code, ev.source_module, ev.event_name, ev.category_code,
       ev.priority, ev.req_ack, ev.mandatory)
    on conflict do nothing;
  end loop;

  for tpl in select * from (values
    ('ATTENDANCE_SUBMITTED','ATTENDANCE','Attendance submitted','Attendance has been submitted for your assigned division.','હાજરી સબમિટ કરી','તમારા ફાળવેલ વર્ગની હાજરી સબમિટ કરવામાં આવી છે.'),
    ('ATTENDANCE_LOW','ATTENDANCE','Attendance alert','Student attendance is below the configured threshold. Please review the details in the ERP.','હાજરી ચેતવણી','વિદ્યાર્થીની હાજરી નિર્ધારિત મર્યાદા કરતાં ઓછી છે. કૃપા કરીને ERP માં વિગત તપાસો.'),
    ('ASSIGNMENT_ASSIGNED','ASSIGNMENT','New assignment','A new assignment has been assigned to you. Please check the deadline.','નવું કાર્ય','તમને નવું કાર્ય સોંપવામાં આવ્યું છે. કૃપા કરીને તેની છેલ્લી તારીખ તપાસો.'),
    ('ASSIGNMENT_DUE','ASSIGNMENT','Assignment deadline approaching','An assignment deadline is approaching. Please check the details in the ERP.','કાર્યની છેલ્લી તારીખ નજીક છે','એક કાર્યની છેલ્લી તારીખ નજીક આવી રહી છે. કૃપા કરીને ERP માં વિગત તપાસો.'),
    ('LEAVE_SUBMITTED','LEAVE','Leave application submitted','A leave application has been submitted and is awaiting review.','રજાની અરજી સબમિટ કરી','રજાની અરજી સબમિટ કરવામાં આવી છે અને સમીક્ષા બાકી છે.'),
    ('LEAVE_APPROVED','LEAVE','Leave approved','Your leave application status has been updated.','રજા મંજૂર','તમારી રજાની અરજીની સ્થિતિ અપડેટ કરવામાં આવી છે.'),
    ('LEAVE_REJECTED','LEAVE','Leave rejected','Your leave application status has been updated.','રજા નામંજૂર','તમારી રજાની અરજીની સ્થિતિ અપડેટ કરવામાં આવી છે.'),
    ('WARNING_ISSUED','WARNING','Official notice issued','A new official notice has been issued. Please log in to view the details.','નવી સત્તાવાર નોટિસ','તમારા માટે નવી સત્તાવાર નોટિસ જાહેર કરવામાં આવી છે. વિગત જોવા માટે ERP માં Login કરો.'),
    ('WARNING_REPLIED','WARNING','Warning reply submitted','A reply to an official notice has been submitted. Please log in to view the details.','नોટિસનો જવાબ મળэд્યો','સત્તાવાર નોટિસનો જવાબ સબમિટ કરવામાં આવ્યો છે. વિગત જોવા માટે ERP માં Login કરો.'),
    ('PROXY_ASSIGNED','PROXY','Proxy lecture assigned','A proxy lecture has been assigned to you. Please check the timetable in the ERP.','પ્રોક્સી લેક્ચર ફાળવ્યું','તમને પ્રોક્સી લેક્ચર ફાળવવામાં આવ્યું છે. કૃપા કરીને ERP માં સમયપત્રક તપાસો.'),
    ('LESSON_PLAN_SUBMITTED','LESSON_PLAN','Lesson plan submitted','A lesson plan has been submitted for review.','પાઠ યોજના સબમિટ કરી','સમીક્ષા માટે પાઠ યોજના સબમિટ કરવામાં આવી છે.'),
    ('LESSON_PLAN_RETURNED','LESSON_PLAN','Lesson plan returned','Your lesson plan has been returned for revision. Please log in to view the remarks.','પાઠ યોજના પરત કરી','તમારી પાઠ યોજના સુધારા માટે પરત કરવામાં આવી છે. ટિપ્પણી જોવા માટે ERP માં Login કરો.'),
    ('ACADEMIC_EVENT_PUBLISHED','ACADEMIC_CALENDAR','Academic event published','{{event_title}} has been published for {{event_date}}. Please check the academic calendar.','શૈક્ષણિક કાર્યક્રમ પ્રકાશિત','{{event_title}} {{event_date}} માટે પ્રકાશિત કરવામાં આવ્યું છે. કૃપા કરીને શૈક્ષણિક કેલેન્ડર તપાસો.'),
    ('EXAM_SCHEDULE_PUBLISHED','EXAMINATION','Examination schedule published','The examination schedule for {{event_title}} ({{event_date}}) has been published. Please check the details.','પરીક્ષા સમયપત્રક પ્રકાશિત','{{event_title}} ({{event_date}}) નું પરીક્ષા સમયપત્રક પ્રકાશિત કરવામાં આવ્યું છે. કૃપા કરીને વિગત તપાસો.')
  ) as t(event_code, category_code, en_subject, en_msg, gu_subject, gu_msg) loop
    select c.id into v_cat_id from public.notification_categories c
     where c.university_id = p_university_id and c.category_code = tpl.category_code limit 1;
    insert into public.notification_templates
      (university_id, template_name, template_code, category_id, event_code, channel, language,
       subject_template, message_template, variables_schema)
    values (p_university_id, tpl.event_code || ' (in-app, en)', tpl.event_code, v_cat_id, tpl.event_code,
      'in_app', 'en', tpl.en_subject, tpl.en_msg, '[]'::jsonb)
    on conflict do nothing;
    insert into public.notification_templates
      (university_id, template_name, template_code, category_id, event_code, channel, language,
       subject_template, message_template, variables_schema)
    values (p_university_id, tpl.event_code || ' (in-app, gu)', tpl.event_code, v_cat_id, tpl.event_code,
      'in_app', 'gu', tpl.gu_subject, tpl.gu_msg, '[]'::jsonb)
    on conflict do nothing;
    insert into public.notification_templates
      (university_id, template_name, template_code, category_id, event_code, channel, language,
       subject_template, message_template, variables_schema)
    values (p_university_id, tpl.event_code || ' (email, en)', tpl.event_code, v_cat_id, tpl.event_code,
      'email', 'en', tpl.en_subject, tpl.en_msg, '[]'::jsonb)
    on conflict do nothing;
    insert into public.notification_templates
      (university_id, template_name, template_code, category_id, event_code, channel, language,
       subject_template, message_template, variables_schema)
    values (p_university_id, tpl.event_code || ' (email, gu)', tpl.event_code, v_cat_id, tpl.event_code,
      'email', 'gu', tpl.gu_subject, tpl.gu_msg, '[]'::jsonb)
    on conflict do nothing;
  end loop;
end $$;

do $$ begin
  perform public.seed_notification_masters(id) from public.universities;
exception when others then null; end $$;

create or replace function public.seed_notification_masters_trigger()
returns trigger language plpgsql security definer set search_path = ''
as $$ begin perform public.seed_notification_masters(new.id); return new; end $$;
drop trigger if exists universities_notification_seed on public.universities;
create trigger universities_notification_seed after insert on public.universities
  for each row execute function public.seed_notification_masters_trigger();

-- ---------------------------------------------------------------------------
-- 16. Communication dashboard summary (scope-checked, actual records)
-- ---------------------------------------------------------------------------

create or replace function public.notif_dashboard_summary(
  p_university_id uuid, p_college_id uuid default null, p_department_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_college uuid := p_college_id;
  v_dept uuid := p_department_id;
  v_is_manager boolean := false;
begin
  if v_actor is null or not exists (select 1 from public.notif_actor_roles(p_university_id)) then
    raise exception 'Dashboard is not available for this user' using errcode = '42501';
  end if;
  v_is_manager := exists (select 1 from public.notif_actor_roles(p_university_id) r
                           where r.role in ('university_admin', 'principal', 'hod'));
  if v_college is null and not public.notif_is_admin(p_university_id) then
    select r.college_id into v_college from public.notif_actor_roles(p_university_id) r
     where r.college_id is not null order by r.role limit 1;
    if v_college is null then
      select sd.college_id into v_college from public.notif_student_department(v_actor) sd limit 1;
    end if;
  end if;
  if v_dept is null and exists (select 1 from public.notif_actor_roles(p_university_id) r where r.role in ('hod', 'faculty')) then
    select r.department_id into v_dept from public.notif_actor_roles(p_university_id) r
     where r.department_id is not null order by r.role limit 1;
  end if;
  if (v_college is not null or v_dept is not null)
     and not public.notif_scope_allows(p_university_id, v_college, v_dept) then
    raise exception 'Scope is outside your authorized area' using errcode = '42501';
  end if;
  return pg_catalog.jsonb_build_object(
    'scope_college_id', v_college,
    'scope_department_id', v_dept,
    'is_manager', v_is_manager,
    'my_unread', (select count(*) from public.notifications n
                   where n.user_id = v_actor and not n.is_read and n.archived_at is null),
    'my_pending_ack', (select count(*) from public.notifications n
                   where n.user_id = v_actor and n.requires_acknowledgement
                     and n.acknowledged_at is null and n.archived_at is null),
    'total_notifications', (select count(*) from public.notifications n
                   where n.university_id = p_university_id
                     and (v_college is null or n.college_id = v_college)
                     and (v_dept is null or n.department_id = v_dept)),
    'total_announcements', (select count(*) from public.notification_announcements a
                   where a.university_id = p_university_id and a.status = 'published'
                     and (v_college is null or a.college_id = v_college)
                     and (v_dept is null or a.department_id = v_dept)),
    'pending_acknowledgements', (select count(*) from public.notifications n
                   where n.university_id = p_university_id and n.requires_acknowledgement
                     and n.acknowledged_at is null and n.archived_at is null
                     and (v_college is null or n.college_id = v_college)
                     and (v_dept is null or n.department_id = v_dept)),
    'jobs_by_status', coalesce((select pg_catalog.jsonb_object_agg(j.status, j.c)
                   from (select j2.status, count(*) as c from public.notification_delivery_jobs j2
                           join public.notifications n2 on n2.id = j2.notification_id
                          where n2.university_id = p_university_id
                            and (v_college is null or n2.college_id = v_college)
                            and (v_dept is null or n2.department_id = v_dept)
                          group by j2.status) j), '{}'::jsonb),
    'by_channel', coalesce((select pg_catalog.jsonb_object_agg(j.channel, pg_catalog.jsonb_build_object('sent', j.sent_c, 'failed', j.failed_c))
                   from (select j2.channel,
                            count(*) filter (where j2.status in ('sent', 'delivered')) as sent_c,
                            count(*) filter (where j2.status = 'failed') as failed_c
                           from public.notification_delivery_jobs j2
                           join public.notifications n2 on n2.id = j2.notification_id
                          where n2.university_id = p_university_id
                            and (v_college is null or n2.college_id = v_college)
                            and (v_dept is null or n2.department_id = v_dept)
                          group by j2.channel) j), '{}'::jsonb),
    'by_college', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('college_id', x.college_id, 'college_name', x.college_name, 'count', x.c))
                   from (select n.college_id, c.college_name, count(*) as c
                           from public.notifications n
                           left join public.colleges c on c.id = n.college_id
                          where n.university_id = p_university_id
                            and (v_college is null or n.college_id = v_college)
                            and (v_dept is null or n.department_id = v_dept)
                          group by n.college_id, c.college_name) x), '[]'::jsonb)
  );
end $$;
revoke all on function public.notif_dashboard_summary(uuid, uuid, uuid) from public;
grant execute on function public.notif_dashboard_summary(uuid, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 17. RLS (deny-by-default) + grants
-- ---------------------------------------------------------------------------

alter table public.notification_categories enable row level security;
alter table public.notification_templates enable row level security;
alter table public.notification_event_types enable row level security;
alter table public.notification_settings enable row level security;
alter table public.notification_events enable row level security;
alter table public.notification_recipients enable row level security;
alter table public.notification_delivery_jobs enable row level security;
alter table public.notification_delivery_logs enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.notification_announcements enable row level security;
alter table public.notification_announcement_recipients enable row level security;
alter table public.notification_attachments enable row level security;
alter table public.notification_conversations enable row level security;
alter table public.notification_conversation_members enable row level security;
alter table public.notification_messages enable row level security;
alter table public.notification_message_attachments enable row level security;
alter table public.notification_push_subscriptions enable row level security;
alter table public.notification_audit_logs enable row level security;
alter table public.notifications enable row level security;

-- categories / templates / settings / event types: members read, admins write
drop policy if exists notification_categories_read on public.notification_categories;
create policy notification_categories_read on public.notification_categories
  for select to authenticated using (
    exists (select 1 from public.notif_actor_roles(university_id)));
drop policy if exists notification_categories_write on public.notification_categories;
create policy notification_categories_write on public.notification_categories
  for all to authenticated
  using (public.notif_is_admin(university_id))
  with check (public.notif_is_admin(university_id));

drop policy if exists notification_templates_read on public.notification_templates;
create policy notification_templates_read on public.notification_templates
  for select to authenticated using (
    exists (select 1 from public.notif_actor_roles(university_id)));
drop policy if exists notification_templates_write on public.notification_templates;
create policy notification_templates_write on public.notification_templates
  for all to authenticated
  using (public.notif_is_admin(university_id))
  with check (public.notif_is_admin(university_id));

drop policy if exists notification_event_types_read on public.notification_event_types;
create policy notification_event_types_read on public.notification_event_types
  for select to authenticated using (
    university_id is null
    or exists (select 1 from public.notif_actor_roles(university_id)));
drop policy if exists notification_event_types_write on public.notification_event_types;
create policy notification_event_types_write on public.notification_event_types
  for all to authenticated
  using (public.notif_is_admin(university_id))
  with check (public.notif_is_admin(university_id));

drop policy if exists notification_settings_read on public.notification_settings;
create policy notification_settings_read on public.notification_settings
  for select to authenticated using (
    exists (select 1 from public.notif_actor_roles(university_id)));
drop policy if exists notification_settings_write on public.notification_settings;
create policy notification_settings_write on public.notification_settings
  for all to authenticated
  using (public.notif_is_admin(university_id))
  with check (public.notif_is_admin(university_id));

-- events / recipients / jobs / logs: manager-scope reads only (writes via RPC)
drop policy if exists notification_events_read_manager on public.notification_events;
create policy notification_events_read_manager on public.notification_events
  for select to authenticated using (
    exists (select 1 from public.notif_actor_roles(university_id) r
             where r.role = 'university_admin'
                or (r.role = 'principal' and (college_id is null or r.college_id = college_id))));

drop policy if exists notification_recipients_read on public.notification_recipients;
create policy notification_recipients_read on public.notification_recipients
  for select to authenticated using (
    user_id = (select auth.uid())
    or exists (select 1 from public.notification_events e
                where e.id = notification_recipients.notification_event_id
                  and exists (select 1 from public.notif_actor_roles(e.university_id) r
                               where r.role = 'university_admin'
                                  or (r.role = 'principal' and (e.college_id is null or r.college_id = e.college_id)))));

drop policy if exists notification_delivery_jobs_read_manager on public.notification_delivery_jobs;
create policy notification_delivery_jobs_read_manager on public.notification_delivery_jobs
  for select to authenticated using (
    exists (select 1 from public.notifications n
             where n.id = notification_delivery_jobs.notification_id
               and exists (select 1 from public.notif_actor_roles(n.university_id) r
                            where r.role = 'university_admin'
                               or (r.role = 'principal' and (n.college_id is null or r.college_id = n.college_id)))));

drop policy if exists notification_delivery_logs_read_manager on public.notification_delivery_logs;
create policy notification_delivery_logs_read_manager on public.notification_delivery_logs
  for select to authenticated using (
    exists (select 1 from public.notifications n
             where n.id = notification_delivery_logs.notification_id
               and exists (select 1 from public.notif_actor_roles(n.university_id) r
                            where r.role = 'university_admin'
                               or (r.role = 'principal' and (n.college_id is null or r.college_id = n.college_id)))));

-- inbox: own rows + manager scope (legacy policies from Phase 5 remain too)
drop policy if exists notifications_phase16_read_own on public.notifications;
create policy notifications_phase16_read_own on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists notifications_phase16_read_manager on public.notifications;
create policy notifications_phase16_read_manager on public.notifications
  for select to authenticated using (
    university_id is not null
    and exists (select 1 from public.notif_actor_roles(university_id) r
                 where r.role = 'university_admin'
                    or (r.role = 'principal' and (college_id is null or r.college_id = college_id))
                    or (r.role = 'hod' and (college_id is null or r.college_id = college_id)
                        and (department_id is null or r.department_id = department_id))));

-- preferences: own rows only
drop policy if exists notification_preferences_read_own on public.notification_preferences;
create policy notification_preferences_read_own on public.notification_preferences
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists notification_preferences_write_own on public.notification_preferences;
create policy notification_preferences_write_own on public.notification_preferences
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists notification_preferences_update_own on public.notification_preferences;
create policy notification_preferences_update_own on public.notification_preferences
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- push subscriptions: own rows only
drop policy if exists notification_push_read_own on public.notification_push_subscriptions;
create policy notification_push_read_own on public.notification_push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists notification_push_write_own on public.notification_push_subscriptions;
create policy notification_push_write_own on public.notification_push_subscriptions
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists notification_push_update_own on public.notification_push_subscriptions;
create policy notification_push_update_own on public.notification_push_subscriptions
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- announcements: creator, recipients, or in-scope managers (approvers included)
drop policy if exists notification_announcements_read on public.notification_announcements;
create policy notification_announcements_read on public.notification_announcements
  for select to authenticated using (
    created_by = (select auth.uid())
    or exists (select 1 from public.notification_announcement_recipients ar
                where ar.announcement_id = notification_announcements.id
                  and ar.user_id = (select auth.uid()))
    or exists (select 1 from public.notif_actor_roles(university_id) r
                where r.role = 'university_admin'
                   or (r.role = 'principal' and (college_id is null or r.college_id = college_id))
                   or (r.role = 'hod' and (college_id is null or r.college_id = college_id)
                       and (department_id is null or r.department_id = department_id))));

drop policy if exists notification_announcement_recipients_read on public.notification_announcement_recipients;
create policy notification_announcement_recipients_read on public.notification_announcement_recipients
  for select to authenticated using (
    user_id = (select auth.uid())
    or exists (select 1 from public.notification_announcements a
                where a.id = notification_announcement_recipients.announcement_id
                  and (a.created_by = (select auth.uid())
                    or exists (select 1 from public.notif_actor_roles(a.university_id) r
                                where r.role = 'university_admin'
                                   or (r.role = 'principal' and (a.college_id is null or r.college_id = a.college_id))
                                   or (r.role = 'hod' and (a.department_id is null or r.department_id = a.department_id))))));

drop policy if exists notification_attachments_read on public.notification_attachments;
create policy notification_attachments_read on public.notification_attachments
  for select to authenticated using (
    exists (select 1 from public.notifications n
             where n.id = notification_attachments.notification_id and n.user_id = (select auth.uid()))
    or exists (select 1 from public.notification_announcements a
                where a.id = notification_attachments.announcement_id
                  and (a.created_by = (select auth.uid())
                    or exists (select 1 from public.notification_announcement_recipients ar
                                where ar.announcement_id = a.id and ar.user_id = (select auth.uid())))));

-- messaging: members read; university admin / college principal may read for
-- activity reporting (spec section 8/18); writes only via RPCs.
drop policy if exists notification_conversations_read on public.notification_conversations;
create policy notification_conversations_read on public.notification_conversations
  for select to authenticated using (
    exists (select 1 from public.notification_conversation_members m
             where m.conversation_id = notification_conversations.id
               and m.user_id = (select auth.uid()) and m.is_active)
    or exists (select 1 from public.notif_actor_roles(university_id) r
                where r.role = 'university_admin'
                   or (r.role = 'principal' and (college_id is null or r.college_id = college_id))));

drop policy if exists notification_conversation_members_read on public.notification_conversation_members;
create policy notification_conversation_members_read on public.notification_conversation_members
  for select to authenticated using (
    user_id = (select auth.uid())
    or exists (select 1 from public.notification_conversation_members m2
                where m2.conversation_id = notification_conversation_members.conversation_id
                  and m2.user_id = (select auth.uid()) and m2.is_active)
    or exists (select 1 from public.notification_conversations c
                where c.id = notification_conversation_members.conversation_id
                  and exists (select 1 from public.notif_actor_roles(c.university_id) r
                               where r.role = 'university_admin'
                                  or (r.role = 'principal' and (c.college_id is null or r.college_id = c.college_id)))));

drop policy if exists notification_messages_read on public.notification_messages;
create policy notification_messages_read on public.notification_messages
  for select to authenticated using (
    deleted_at is null
    and (exists (select 1 from public.notification_conversation_members m
                  where m.conversation_id = notification_messages.conversation_id
                    and m.user_id = (select auth.uid()) and m.is_active)
      or exists (select 1 from public.notif_actor_roles(university_id) r
                  where r.role = 'university_admin'
                     or (r.role = 'principal' and (college_id is null or r.college_id = college_id)))));

drop policy if exists notification_message_attachments_read on public.notification_message_attachments;
create policy notification_message_attachments_read on public.notification_message_attachments
  for select to authenticated using (
    exists (select 1 from public.notification_messages m
             join public.notification_conversation_members mem
               on mem.conversation_id = m.conversation_id and mem.is_active
             where m.id = notification_message_attachments.message_id
               and (mem.user_id = (select auth.uid())
                 or exists (select 1 from public.notif_actor_roles(m.university_id) r
                             where r.role = 'university_admin'
                                or (r.role = 'principal' and (m.college_id is null or r.college_id = m.college_id))))));

-- audit: manager-scope reads; append-only (trigger) writes via definer RPCs
drop policy if exists notification_audit_logs_read_manager on public.notification_audit_logs;
create policy notification_audit_logs_read_manager on public.notification_audit_logs
  for select to authenticated using (
    exists (select 1 from public.notif_actor_roles(university_id) r
             where r.role = 'university_admin'
                or (r.role = 'principal' and (college_id is null or r.college_id = college_id))));

-- grants (writes beyond select go through SECURITY DEFINER RPCs above, except
-- admin-maintained masters / own preferences / own push subscriptions)
grant select on public.notification_categories, public.notification_templates,
  public.notification_event_types, public.notification_settings,
  public.notification_events, public.notification_recipients,
  public.notification_delivery_jobs, public.notification_delivery_logs,
  public.notification_announcements, public.notification_announcement_recipients,
  public.notification_attachments, public.notification_conversations,
  public.notification_conversation_members, public.notification_messages,
  public.notification_message_attachments, public.notification_audit_logs
  to authenticated;
grant select, insert, update, delete on public.notification_categories,
  public.notification_templates, public.notification_event_types, public.notification_settings
  to authenticated;
grant select, insert, update on public.notification_preferences,
  public.notification_push_subscriptions to authenticated;

-- ---------------------------------------------------------------------------
-- 18. Private storage bucket for announcement/message attachments
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'notification-attachments', 'notification-attachments', false, 10485760,
  array[
    'application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/jpeg', 'image/png', 'text/plain', 'text/csv', 'application/zip'
  ]
)
on conflict (id) do update set public = false;

drop policy if exists notification_attachments_bucket_read on storage.objects;
create policy notification_attachments_bucket_read on storage.objects for select to authenticated
  using (
    bucket_id = 'notification-attachments'
    and (
      exists (select 1 from public.notification_attachments a
               where a.storage_path = name
                 and (exists (select 1 from public.notifications n
                               where n.id = a.notification_id and n.user_id = (select auth.uid()))
                   or exists (select 1 from public.notification_announcements ann
                               where ann.id = a.announcement_id
                                 and (ann.created_by = (select auth.uid())
                                   or exists (select 1 from public.notification_announcement_recipients ar
                                               where ar.announcement_id = ann.id and ar.user_id = (select auth.uid()))))))
      or exists (select 1 from public.notification_message_attachments ma
                  join public.notification_messages m on m.id = ma.message_id
                  join public.notification_conversation_members mem
                    on mem.conversation_id = m.conversation_id and mem.is_active
                 where ma.storage_path = name and mem.user_id = (select auth.uid()))
    )
  );

drop policy if exists notification_attachments_bucket_insert on storage.objects;
create policy notification_attachments_bucket_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'notification-attachments'
    and exists (select 1 from public.user_roles ur
                 where ur.user_id = (select auth.uid()) and ur.is_active
                   and ur.university_id::text = split_part(name, '/', 1))
  );

drop policy if exists notification_attachments_bucket_update on storage.objects;
create policy notification_attachments_bucket_update on storage.objects for update to authenticated
  using (bucket_id = 'notification-attachments' and owner = (select auth.uid()))
  with check (bucket_id = 'notification-attachments' and owner = (select auth.uid()));

drop policy if exists notification_attachments_bucket_delete on storage.objects;
create policy notification_attachments_bucket_delete on storage.objects for delete to authenticated
  using (bucket_id = 'notification-attachments' and owner = (select auth.uid()));
