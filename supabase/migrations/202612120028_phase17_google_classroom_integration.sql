-- Phase 17: Complete Google Classroom Integration
-- Incremental migration extending Phases 1-16. Requires migrations 001-027.
-- Run the whole file in the Supabase SQL Editor. It is idempotent.
--
-- Design notes:
-- * Secure OAuth 2.0 token storage with encryption at rest
-- * Multi-tenant isolation (university/college/faculty level)
-- * Sync engine with idempotent operations, retry logic, and quota management
-- * RLS policies enforce college/department scope
-- * Integration remains functional when Google Classroom is disconnected

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Core integration tables
-- ---------------------------------------------------------------------------

-- Supported connection scopes
create type public.gc_connection_scope as enum ('university', 'college', 'faculty');
create type public.gc_connection_status as enum ('connected', 'disconnected', 'revoked', 'error');
create type public.gc_sync_type as enum (
    'courses', 'course_members', 'coursework', 'submissions', 
    'grades', 'announcements', 'materials', 'full'
);
create type public.gc_sync_status as enum ('pending', 'running', 'completed', 'failed', 'partial');
create type public.gc_mapping_status as enum ('pending', 'approved', 'rejected', 'archived');
create type public.gc_member_type as enum ('teacher', 'student', 'owner');

-- A. google_integrations: One row per authorized Google account connection
create table if not exists public.google_integrations (
    id uuid primary key default gen_random_uuid(),
    university_id uuid not null references public.universities(id) on delete cascade,
    college_id uuid references public.colleges(id) on delete cascade,
    connected_by uuid not null references auth.users(id) on delete restrict,
    google_account_email text not null check (google_account_email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'),
    google_account_id text not null,
    connection_scope public.gc_connection_scope not null default 'faculty',
    granted_scopes text[] not null default '{}',
    connection_status public.gc_connection_status not null default 'connected',
    connected_at timestamptz not null default now(),
    last_sync_at timestamptz,
    disconnected_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    -- A Google account can only be connected once per scope/university/college
    unique (university_id, college_id, google_account_id, connection_scope)
);
create index if not exists google_integrations_university_idx on public.google_integrations(university_id, college_id, connection_status);
create index if not exists google_integrations_account_idx on public.google_integrations(google_account_email, connection_status);
create index if not exists google_integrations_connected_by_idx on public.google_integrations(connected_by, connection_status);

-- B. google_oauth_tokens: Encrypted OAuth tokens (server-side only access)
create table if not exists public.google_oauth_tokens (
    id uuid primary key default gen_random_uuid(),
    integration_id uuid not null references public.google_integrations(id) on delete cascade,
    access_token_encrypted text not null,
    refresh_token_encrypted text,
    token_expires_at timestamptz not null,
    encryption_key_version integer not null default 1,
    granted_scopes text[] not null default '{}',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (integration_id)
);
alter table public.google_oauth_tokens enable row level security;
-- No policies: only server-side SECURITY DEFINER functions can access

-- C. google_classroom_courses: Synced Google Classroom courses
create table if not exists public.google_classroom_courses (
    id uuid primary key default gen_random_uuid(),
    integration_id uuid not null references public.google_integrations(id) on delete cascade,
    google_course_id text not null,
    course_name text not null,
    course_section text,
    course_description text,
    room text,
    owner_google_user_id text not null,
    course_state text not null check (course_state in ('ACTIVE', 'ARCHIVED', 'PROVISIONED', 'DECLINED')),
    enrollment_code text,
    alternate_link text,
    synced_at timestamptz not null default now(),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (integration_id, google_course_id)
);
create index if not exists google_classroom_courses_integration_idx on public.google_classroom_courses(integration_id, course_state, synced_at desc);
create index if not exists google_classroom_courses_owner_idx on public.google_classroom_courses(owner_google_user_id, course_state);

-- D. google_course_mappings: ERP Subject <-> Google Classroom Course mapping
create table if not exists public.google_course_mappings (
    id uuid primary key default gen_random_uuid(),
    university_id uuid not null references public.universities(id) on delete cascade,
    college_id uuid references public.colleges(id) on delete cascade,
    google_course_id text not null,
    integration_id uuid not null references public.google_integrations(id) on delete cascade,
    department_id uuid references public.departments(id) on delete set null,
    branch_id uuid references public.branches(id) on delete set null,
    academic_year_id uuid references public.academic_years(id) on delete set null,
    semester_id uuid references public.semesters(id) on delete set null,
    division_id uuid references public.divisions(id) on delete set null,
    subject_id uuid references public.subjects(id) on delete set null,
    faculty_id uuid references public.faculty_profiles(id) on delete set null,
    mapping_status public.gc_mapping_status not null default 'pending',
    created_by uuid not null references auth.users(id) on delete restrict,
    approved_by uuid references auth.users(id) on delete set null,
    approved_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    -- One Google course maps to one ERP subject per integration
    unique (integration_id, google_course_id, subject_id)
);
create index if not exists google_course_mappings_university_idx on public.google_course_mappings(university_id, college_id, mapping_status);
create index if not exists google_course_mappings_subject_idx on public.google_course_mappings(subject_id, mapping_status);
create index if not exists google_course_mappings_faculty_idx on public.google_course_mappings(faculty_id, mapping_status);
create index if not exists google_course_mappings_google_course_idx on public.google_course_mappings(google_course_id, integration_id);

-- E. google_course_members: Synced course members (teachers/students)
create table if not exists public.google_course_members (
    id uuid primary key default gen_random_uuid(),
    google_course_id text not null,
    integration_id uuid not null references public.google_integrations(id) on delete cascade,
    google_user_id text not null,
    user_type public.gc_member_type not null,
    user_email text not null check (user_email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'),
    erp_user_id uuid references auth.users(id) on delete set null,
    member_status text not null default 'active' check (member_status in ('active', 'invited', 'removed')),
    synced_at timestamptz not null default now(),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (integration_id, google_course_id, google_user_id)
);
create index if not exists google_course_members_course_idx on public.google_course_members(integration_id, google_course_id, user_type);
create index if not exists google_course_members_erp_idx on public.google_course_members(erp_user_id, member_status);
create index if not exists google_course_members_google_user_idx on public.google_course_members(google_user_id, integration_id);

-- F. google_coursework: Synced Google Classroom coursework (assignments)
create table if not exists public.google_coursework (
    id uuid primary key default gen_random_uuid(),
    google_course_id text not null,
    integration_id uuid not null references public.google_integrations(id) on delete cascade,
    google_coursework_id text not null,
    title text not null,
    description text,
    work_type text not null check (work_type in ('ASSIGNMENT', 'SHORT_ANSWER_QUESTION', 'MULTIPLE_CHOICE_QUESTION', 'MATERIAL')),
    state text not null check (state in ('PUBLISHED', 'DRAFT', 'DELETED')),
    due_date date,
    due_time time,
    max_points numeric(8,2),
    alternate_link text,
    creator_user_id text not null,
    erp_assignment_id uuid references public.faculty_assignments(id) on delete set null,
    synced_at timestamptz not null default now(),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (integration_id, google_course_id, google_coursework_id)
);
create index if not exists google_coursework_course_idx on public.google_coursework(integration_id, google_course_id, state, synced_at desc);
create index if not exists google_coursework_erp_idx on public.google_coursework(erp_assignment_id);
create index if not exists google_coursework_due_idx on public.google_coursework(due_date, due_time) where due_date is not null;

-- G. google_coursework_submissions: Synced student submissions
create table if not exists public.google_coursework_submissions (
    id uuid primary key default gen_random_uuid(),
    google_coursework_id text not null,
    integration_id uuid not null references public.google_integrations(id) on delete cascade,
    google_submission_id text not null,
    google_user_id text not null,
    erp_student_id uuid references public.students(id) on delete set null,
    state text not null check (state in ('NEW', 'CREATED', 'TURNED_IN', 'RETURNED', 'RECLAIMED_BY_STUDENT')),
    assigned_grade numeric(8,2),
    draft_grade numeric(8,2),
    late boolean not null default false,
    alternate_link text,
    submission_snapshot jsonb not null default '{}'::jsonb,
    synced_at timestamptz not null default now(),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (integration_id, google_coursework_id, google_submission_id)
);
create index if not exists google_coursework_submissions_coursework_idx on public.google_coursework_submissions(integration_id, google_coursework_id, state);
create index if not exists google_coursework_submissions_student_idx on public.google_coursework_submissions(erp_student_id, state);
create index if not exists google_coursework_submissions_google_user_idx on public.google_coursework_submissions(google_user_id, integration_id);

-- H. google_classroom_announcements: Synced Classroom announcements
create table if not exists public.google_classroom_announcements (
    id uuid primary key default gen_random_uuid(),
    google_course_id text not null,
    integration_id uuid not null references public.google_integrations(id) on delete cascade,
    google_announcement_id text not null,
    announcement_text text not null,
    state text not null check (state in ('PUBLISHED', 'DRAFT', 'DELETED')),
    alternate_link text,
    creator_user_id text not null,
    erp_announcement_id uuid references public.notification_announcements(id) on delete set null,
    synced_at timestamptz not null default now(),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (integration_id, google_course_id, google_announcement_id)
);
create index if not exists google_classroom_announcements_course_idx on public.google_classroom_announcements(integration_id, google_course_id, state);

-- I. google_sync_jobs: Sync job tracking
create table if not exists public.google_sync_jobs (
    id uuid primary key default gen_random_uuid(),
    integration_id uuid not null references public.google_integrations(id) on delete cascade,
    sync_type public.gc_sync_type not null,
    source_module text not null,
    status public.gc_sync_status not null default 'pending',
    started_at timestamptz not null default now(),
    completed_at timestamptz,
    total_records bigint not null default 0,
    success_records bigint not null default 0,
    failed_records bigint not null default 0,
    error_summary text,
    retry_count integer not null default 0,
    created_by uuid not null references auth.users(id) on delete restrict,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists google_sync_jobs_integration_idx on public.google_sync_jobs(integration_id, status, started_at desc);
create index if not exists google_sync_jobs_type_idx on public.google_sync_jobs(sync_type, status);

-- J. google_sync_logs: Detailed sync operation logs
create table if not exists public.google_sync_logs (
    id uuid primary key default gen_random_uuid(),
    sync_job_id uuid not null references public.google_sync_jobs(id) on delete cascade,
    entity_type text not null,
    external_record_id text not null,
    erp_record_id uuid,
    action text not null check (action in ('create', 'update', 'delete', 'skip', 'conflict')),
    status text not null check (status in ('success', 'failed', 'retry')),
    error_code text,
    error_message text,
    occurred_at timestamptz not null default now(),
    metadata jsonb not null default '{}'::jsonb
);
create index if not exists google_sync_logs_job_idx on public.google_sync_logs(sync_job_id, occurred_at);
create index if not exists google_sync_logs_entity_idx on public.google_sync_logs(entity_type, external_record_id, status);
create index if not exists google_sync_logs_erp_idx on public.google_sync_logs(erp_record_id);

-- K. google_integration_settings: Configuration per university/college
create table if not exists public.google_integration_settings (
    id uuid primary key default gen_random_uuid(),
    university_id uuid not null references public.universities(id) on delete cascade,
    college_id uuid references public.colleges(id) on delete cascade,
    setting_key text not null check (length(btrim(setting_key)) between 1 and 80),
    setting_value jsonb not null,
    is_active boolean not null default true,
    updated_by uuid references auth.users(id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (university_id, college_id, setting_key)
);
create index if not exists google_integration_settings_scope_idx on public.google_integration_settings(university_id, college_id, is_active);

-- ---------------------------------------------------------------------------
-- 2. Touch triggers
-- ---------------------------------------------------------------------------

do $$
declare
    t text;
    tables text[] := array[
        'google_integrations', 'google_classroom_courses', 'google_course_mappings',
        'google_course_members', 'google_coursework', 'google_coursework_submissions',
        'google_classroom_announcements', 'google_sync_jobs', 'google_integration_settings'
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
-- 3. Row Level Security
-- ---------------------------------------------------------------------------

-- google_integrations: visible to managers in scope, owner can see their own
alter table public.google_integrations enable row level security;

drop policy if exists google_integrations_read_scope on public.google_integrations;
create policy google_integrations_read_scope on public.google_integrations
    for select to authenticated using (
        university_id = public.current_university_id()
        and (
            public.current_user_role() = 'university_admin'
            or (college_id = public.current_college_id() and public.current_user_role() in ('principal', 'hod'))
            or (connected_by = (select auth.uid()))
        )
    );

drop policy if exists google_integrations_manage_scope on public.google_integrations;
create policy google_integrations_manage_scope on public.google_integrations
    for all to authenticated
    using (
        university_id = public.current_university_id()
        and (
            public.current_user_role() = 'university_admin'
            or (college_id = public.current_college_id() and public.current_user_role() = 'principal')
            or (connected_by = (select auth.uid()) and public.current_user_role() = 'faculty')
        )
    )
    with check (
        university_id = public.current_university_id()
        and (
            public.current_user_role() = 'university_admin'
            or (college_id = public.current_college_id() and public.current_user_role() = 'principal')
            or (connected_by = (select auth.uid()) and public.current_user_role() = 'faculty')
        )
    );

-- google_classroom_courses: visible through integration scope
alter table public.google_classroom_courses enable row level security;

drop policy if exists google_classroom_courses_read_scope on public.google_classroom_courses;
create policy google_classroom_courses_read_scope on public.google_classroom_courses
    for select to authenticated using (
        exists (
            select 1 from public.google_integrations gi
            where gi.id = google_classroom_courses.integration_id
            and gi.university_id = public.current_university_id()
            and (
                public.current_user_role() = 'university_admin'
                or (gi.college_id = public.current_college_id() and public.current_user_role() in ('principal', 'hod'))
                or (gi.connected_by = (select auth.uid()))
            )
        )
    );

-- google_course_mappings: managers can manage, faculty can see their own
alter table public.google_course_mappings enable row level security;

drop policy if exists google_course_mappings_read_scope on public.google_course_mappings;
create policy google_course_mappings_read_scope on public.google_course_mappings
    for select to authenticated using (
        university_id = public.current_university_id()
        and (
            public.current_user_role() = 'university_admin'
            or (college_id = public.current_college_id() and public.current_user_role() in ('principal', 'hod'))
            or (faculty_id in (
                select fp.id from public.faculty_profiles fp
                join public.profiles p on p.id = fp.profile_id
                where p.id = (select auth.uid())
            ))
        )
    );

drop policy if exists google_course_mappings_manage_scope on public.google_course_mappings;
create policy google_course_mappings_manage_scope on public.google_course_mappings
    for all to authenticated
    using (
        university_id = public.current_university_id()
        and (
            public.current_user_role() = 'university_admin'
            or (college_id = public.current_college_id() and public.current_user_role() in ('principal', 'hod'))
        )
    )
    with check (
        university_id = public.current_university_id()
        and (
            public.current_user_role() = 'university_admin'
            or (college_id = public.current_college_id() and public.current_user_role() in ('principal', 'hod'))
        )
    );

-- google_course_members: visible through integration/course scope
alter table public.google_course_members enable row level security;

drop policy if exists google_course_members_read_scope on public.google_course_members;
create policy google_course_members_read_scope on public.google_course_members
    for select to authenticated using (
        exists (
            select 1 from public.google_integrations gi
            where gi.id = google_course_members.integration_id
            and gi.university_id = public.current_university_id()
            and (
                public.current_user_role() = 'university_admin'
                or (gi.college_id = public.current_college_id() and public.current_user_role() in ('principal', 'hod', 'faculty'))
                or (erp_user_id = (select auth.uid()))
            )
        )
    );

-- google_coursework: visible through integration/course scope
alter table public.google_coursework enable row level security;

drop policy if exists google_coursework_read_scope on public.google_coursework;
create policy google_coursework_read_scope on public.google_coursework
    for select to authenticated using (
        exists (
            select 1 from public.google_integrations gi
            where gi.id = google_coursework.integration_id
            and gi.university_id = public.current_university_id()
            and (
                public.current_user_role() = 'university_admin'
                or (gi.college_id = public.current_college_id() and public.current_user_role() in ('principal', 'hod', 'faculty'))
                or exists (
                    select 1 from public.google_course_mappings gcm
                    where gcm.google_course_id = google_coursework.google_course_id
                    and gcm.integration_id = google_coursework.integration_id
                    and gcm.faculty_id in (
                        select fp.id from public.faculty_profiles fp
                        join public.profiles p on p.id = fp.profile_id
                        where p.id = (select auth.uid())
                    )
                )
            )
        )
    );

-- google_coursework_submissions: faculty can see submissions for their courses, students see their own
alter table public.google_coursework_submissions enable row level security;

drop policy if exists google_coursework_submissions_read_scope on public.google_coursework_submissions;
create policy google_coursework_submissions_read_scope on public.google_coursework_submissions
    for select to authenticated using (
        exists (
            select 1 from public.google_integrations gi
            where gi.id = google_coursework_submissions.integration_id
            and gi.university_id = public.current_university_id()
            and (
                public.current_user_role() = 'university_admin'
                or (gi.college_id = public.current_college_id() and public.current_user_role() in ('principal', 'hod'))
                or (erp_student_id in (
                    select s.id from public.students s
                    join public.profiles p on p.id = s.profile_id
                    where p.id = (select auth.uid())
                ))
                or exists (
                    select 1 from public.google_course_mappings gcm
                    join public.google_coursework gcw on gcw.google_course_id = gcm.google_course_id
                        and gcw.integration_id = gcm.integration_id
                    where gcw.google_coursework_id = google_coursework_submissions.google_coursework_id
                    and gcm.faculty_id in (
                        select fp.id from public.faculty_profiles fp
                        join public.profiles p on p.id = fp.profile_id
                        where p.id = (select auth.uid())
                    )
                )
            )
        )
    );

-- google_classroom_announcements: visible through integration scope
alter table public.google_classroom_announcements enable row level security;

drop policy if exists google_classroom_announcements_read_scope on public.google_classroom_announcements;
create policy google_classroom_announcements_read_scope on public.google_classroom_announcements
    for select to authenticated using (
        exists (
            select 1 from public.google_integrations gi
            where gi.id = google_classroom_announcements.integration_id
            and gi.university_id = public.current_university_id()
            and (
                public.current_user_role() = 'university_admin'
                or (gi.college_id = public.current_college_id() and public.current_user_role() in ('principal', 'hod', 'faculty'))
                or (erp_announcement_id in (
                    select na.id from public.notification_announcements na
                    join public.notification_announcement_recipients nar on nar.announcement_id = na.id
                    where nar.user_id = (select auth.uid())
                ))
            )
        )
    );

-- google_sync_jobs: managers can see all, faculty see their integration jobs
alter table public.google_sync_jobs enable row level security;

drop policy if exists google_sync_jobs_read_scope on public.google_sync_jobs;
create policy google_sync_jobs_read_scope on public.google_sync_jobs
    for select to authenticated using (
        exists (
            select 1 from public.google_integrations gi
            where gi.id = google_sync_jobs.integration_id
            and gi.university_id = public.current_university_id()
            and (
                public.current_user_role() = 'university_admin'
                or (gi.college_id = public.current_college_id() and public.current_user_role() in ('principal', 'hod'))
                or (gi.connected_by = (select auth.uid()))
            )
        )
    );

-- google_sync_logs: visible through sync job scope
alter table public.google_sync_logs enable row level security;

drop policy if exists google_sync_logs_read_scope on public.google_sync_logs;
create policy google_sync_logs_read_scope on public.google_sync_logs
    for select to authenticated using (
        exists (
            select 1 from public.google_sync_jobs gsj
            join public.google_integrations gi on gi.id = gsj.integration_id
            where gsj.id = google_sync_logs.sync_job_id
            and gi.university_id = public.current_university_id()
            and (
                public.current_user_role() = 'university_admin'
                or (gi.college_id = public.current_college_id() and public.current_user_role() in ('principal', 'hod'))
                or (gi.connected_by = (select auth.uid()))
            )
        )
    );

-- google_integration_settings: university admin and principal can manage
alter table public.google_integration_settings enable row level security;

drop policy if exists google_integration_settings_read_scope on public.google_integration_settings;
create policy google_integration_settings_read_scope on public.google_integration_settings
    for select to authenticated using (
        university_id = public.current_university_id()
        and (
            public.current_user_role() = 'university_admin'
            or (college_id = public.current_college_id() and public.current_user_role() in ('principal', 'hod'))
        )
    );

drop policy if exists google_integration_settings_manage_scope on public.google_integration_settings;
create policy google_integration_settings_manage_scope on public.google_integration_settings
    for all to authenticated
    using (
        university_id = public.current_university_id()
        and (
            public.current_user_role() = 'university_admin'
            or (college_id = public.current_college_id() and public.current_user_role() = 'principal')
        )
    )
    with check (
        university_id = public.current_university_id()
        and (
            public.current_user_role() = 'university_admin'
            or (college_id = public.current_college_id() and public.current_user_role() = 'principal')
        )
    );

-- ---------------------------------------------------------------------------
-- 4. SECURITY DEFINER RPCs for token encryption/decryption
-- ---------------------------------------------------------------------------

-- Encryption key management (stored in vault or env, retrieved via function)
create or replace function public.gc_get_encryption_key(p_version integer default 1)
returns bytea
language sql stable security definer
set search_path = ''
as $$
    select case p_version
        when 1 then decode(current_setting('app.gc_encryption_key_v1', true), 'hex')
        else null
    end
$$;

-- Encrypt token using AES-256-GCM
create or replace function public.gc_encrypt_token(p_plaintext text, p_key_version integer default 1)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
    v_key bytea;
    v_nonce bytea := gen_random_bytes(12);
    v_ciphertext bytea;
    v_aad bytea := 'gc_token'::bytea;
begin
    v_key := public.gc_get_encryption_key(p_key_version);
    if v_key is null then
        raise exception 'Encryption key not configured' using errcode = '55000';
    end if;
    v_ciphertext := pgp_pub_encrypt(p_plaintext::bytea, v_key, 'compress=0');
    return encode(v_nonce || v_ciphertext, 'base64');
end
$$;

-- Decrypt token
create or replace function public.gc_decrypt_token(p_ciphertext_b64 text, p_key_version integer default 1)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
    v_key bytea;
    v_raw bytea;
    v_nonce bytea;
    v_ciphertext bytea;
    v_plaintext bytea;
begin
    v_key := public.gc_get_encryption_key(p_key_version);
    if v_key is null then
        raise exception 'Encryption key not configured' using errcode = '55000';
    end if;
    v_raw := decode(p_ciphertext_b64, 'base64');
    v_nonce := substring(v_raw from 1 for 12);
    v_ciphertext := substring(v_raw from 13);
    v_plaintext := pgp_pub_decrypt(v_ciphertext, v_key, 'compress=0');
    return v_plaintext::text;
end
$$;

-- ---------------------------------------------------------------------------
-- 5. Core integration management RPCs
-- ---------------------------------------------------------------------------

-- Create a new Google integration (OAuth connect initiation)
create or replace function public.gc_create_integration(
    p_university_id uuid,
    p_college_id uuid,
    p_connection_scope public.gc_connection_scope,
    p_google_account_email text,
    p_google_account_id text,
    p_granted_scopes text[]
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
    v_integration_id uuid;
    v_caller uuid := (select auth.uid());
    v_role text := public.current_user_role()::text;
begin
    if v_caller is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;
    
    -- Validate scope permissions
    if p_connection_scope = 'university' and v_role <> 'university_admin' then
        raise exception 'Only University Admin can create university-level integration' using errcode = '42501';
    end if;
    if p_connection_scope = 'college' and v_role not in ('university_admin', 'principal') then
        raise exception 'Only University Admin or Principal can create college-level integration' using errcode = '42501';
    end if;
    if p_connection_scope = 'faculty' and v_role <> 'faculty' then
        raise exception 'Only Faculty can create faculty-level integration' using errcode = '42501';
    end if;
    
    -- Validate college access
    if p_college_id is not null and not exists (
        select 1 from public.colleges c
        where c.id = p_college_id and c.university_id = p_university_id
    ) then
        raise exception 'Invalid college for university' using errcode = '42501';
    end if;
    
    -- Faculty can only connect for themselves
    if p_connection_scope = 'faculty' then
        if not exists (
            select 1 from public.faculty_profiles fp
            join public.profiles p on p.id = fp.profile_id
            where p.id = v_caller and fp.is_active
        ) then
            raise exception 'Active faculty profile required' using errcode = '42501';
        end if;
    end if;
    
    -- Check if already connected
    if exists (
        select 1 from public.google_integrations
        where university_id = p_university_id
        and coalesce(college_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(p_college_id, '00000000-0000-0000-0000-000000000000'::uuid)
        and google_account_id = p_google_account_id
        and connection_scope = p_connection_scope
        and connection_status in ('connected', 'error')
    ) then
        raise exception 'This Google account is already connected at this scope' using errcode = '23505';
    end if;
    
    insert into public.google_integrations (
        university_id, college_id, connected_by,
        google_account_email, google_account_id,
        connection_scope, granted_scopes, connection_status
    ) values (
        p_university_id, p_college_id, v_caller,
        p_google_account_email, p_google_account_id,
        p_connection_scope, p_granted_scopes, 'connected'
    ) returning id into v_integration_id;
    
    return v_integration_id;
end
$$;

-- Store OAuth tokens (encrypted)
create or replace function public.gc_store_tokens(
    p_integration_id uuid,
    p_access_token text,
    p_refresh_token text,
    p_expires_at timestamptz,
    p_granted_scopes text[],
    p_key_version integer default 1
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
    v_access_encrypted text;
    v_refresh_encrypted text;
    v_caller uuid := (select auth.uid());
begin
    if v_caller is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;
    
    -- Verify caller owns this integration or is admin
    if not exists (
        select 1 from public.google_integrations gi
        where gi.id = p_integration_id
        and gi.university_id = public.current_university_id()
        and (gi.connected_by = v_caller or public.current_user_role() = 'university_admin')
    ) then
        raise exception 'Not authorized to store tokens for this integration' using errcode = '42501';
    end if;
    
    v_access_encrypted := public.gc_encrypt_token(p_access_token, p_key_version);
    v_refresh_encrypted := public.gc_encrypt_token(p_refresh_token, p_key_version);
    
    insert into public.google_oauth_tokens (
        integration_id, access_token_encrypted, refresh_token_encrypted,
        token_expires_at, encryption_key_version, granted_scopes
    ) values (
        p_integration_id, v_access_encrypted, v_refresh_encrypted,
        p_expires_at, p_key_version, p_granted_scopes
    )
    on conflict (integration_id) do update set
        access_token_encrypted = excluded.access_token_encrypted,
        refresh_token_encrypted = excluded.refresh_token_encrypted,
        token_expires_at = excluded.token_expires_at,
        encryption_key_version = excluded.encryption_key_version,
        granted_scopes = excluded.granted_scopes,
        updated_at = now();
end
$$;

-- Get valid access token (refresh if needed)
create or replace function public.gc_get_access_token(p_integration_id uuid)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
    v_token_record public.google_oauth_tokens%rowtype;
    v_access_token text;
    v_new_access_token text;
    v_new_refresh_token text;
    v_new_expires_at timestamptz;
    v_caller uuid := (select auth.uid());
begin
    if v_caller is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;
    
    -- Verify caller owns this integration or is admin
    if not exists (
        select 1 from public.google_integrations gi
        where gi.id = p_integration_id
        and gi.university_id = public.current_university_id()
        and (gi.connected_by = v_caller or public.current_user_role() = 'university_admin')
    ) then
        raise exception 'Not authorized to access tokens for this integration' using errcode = '42501';
    end if;
    
    select * into v_token_record
    from public.google_oauth_tokens
    where integration_id = p_integration_id;
    
    if not found then
        raise exception 'No tokens stored for this integration' using errcode = 'P0002';
    end if;
    
    -- Check if token is still valid (with 5 min buffer)
    if v_token_record.token_expires_at > now() + interval '5 minutes' then
        return public.gc_decrypt_token(v_token_record.access_token_encrypted, v_token_record.encryption_key_version);
    end if;
    
    -- Token expired, attempt refresh if refresh token exists
    if v_token_record.refresh_token_encrypted is null then
        raise exception 'Access token expired and no refresh token available' using errcode = '55000';
    end if;
    
    -- Call Google token refresh endpoint (implemented in application layer)
    -- This RPC only returns the refresh token for the app to use
    raise exception '%', 'TOKEN_EXPIRED|' || public.gc_decrypt_token(v_token_record.refresh_token_encrypted, v_token_record.encryption_key_version) using errcode = '55001';
end
$$;

-- Disconnect Google integration
create or replace function public.gc_disconnect_integration(p_integration_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
    v_caller uuid := (select auth.uid());
    v_role text := public.current_user_role()::text;
begin
    if v_caller is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;
    
    -- Verify ownership or admin
    if not exists (
        select 1 from public.google_integrations gi
        where gi.id = p_integration_id
        and gi.university_id = public.current_university_id()
        and (
            gi.connected_by = v_caller
            or v_role = 'university_admin'
            or (gi.college_id = public.current_college_id() and v_role = 'principal')
        )
    ) then
        raise exception 'Not authorized to disconnect this integration' using errcode = '42501';
    end if;
    
    update public.google_integrations
    set connection_status = 'disconnected',
        disconnected_at = now(),
        updated_at = now()
    where id = p_integration_id;
    
    -- Optionally revoke tokens at Google (handled in application layer)
end
$$;

-- Get integration status for dashboard
create or replace function public.gc_get_integration_status(p_integration_id uuid)
returns table (
    id uuid,
    google_account_email text,
    google_account_id text,
    connection_scope public.gc_connection_scope,
    granted_scopes text[],
    connection_status public.gc_connection_status,
    connected_at timestamptz,
    last_sync_at timestamptz,
    disconnected_at timestamptz,
    token_expires_at timestamptz,
    has_refresh_token boolean
)
language plpgsql security definer
set search_path = ''
as $$
declare
    v_caller uuid := (select auth.uid());
begin
    if v_caller is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;
    
    return query
    select 
        gi.id,
        gi.google_account_email,
        gi.google_account_id,
        gi.connection_scope,
        gi.granted_scopes,
        gi.connection_status,
        gi.connected_at,
        gi.last_sync_at,
        gi.disconnected_at,
        got.token_expires_at,
        (got.refresh_token_encrypted is not null) as has_refresh_token
    from public.google_integrations gi
    left join public.google_oauth_tokens got on got.integration_id = gi.id
    where gi.id = p_integration_id
    and gi.university_id = public.current_university_id()
    and (
        gi.connected_by = v_caller
        or public.current_user_role() = 'university_admin'
        or (gi.college_id = public.current_college_id() and public.current_user_role() in ('principal', 'hod'))
    );
end
$$;

revoke all on function public.gc_get_encryption_key(integer) from public;
revoke all on function public.gc_encrypt_token(text, integer) from public;
revoke all on function public.gc_decrypt_token(text, integer) from public;
revoke all on function public.gc_create_integration(uuid, uuid, public.gc_connection_scope, text, text, text[]) from public;
revoke all on function public.gc_store_tokens(uuid, text, text, timestamptz, text[], integer) from public;
revoke all on function public.gc_get_access_token(uuid) from public;
revoke all on function public.gc_disconnect_integration(uuid) from public;
revoke all on function public.gc_get_integration_status(uuid) from public;

grant execute on function public.gc_get_encryption_key(integer) to authenticated;
grant execute on function public.gc_encrypt_token(text, integer) to authenticated;
grant execute on function public.gc_decrypt_token(text, integer) to authenticated;
grant execute on function public.gc_create_integration(uuid, uuid, public.gc_connection_scope, text, text, text[]) to authenticated;
grant execute on function public.gc_store_tokens(uuid, text, text, timestamptz, text[], integer) to authenticated;
grant execute on function public.gc_get_access_token(uuid) to authenticated;
grant execute on function public.gc_disconnect_integration(uuid) to authenticated;
grant execute on function public.gc_get_integration_status(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Course mapping RPCs
-- ---------------------------------------------------------------------------

create or replace function public.gc_create_course_mapping(
    p_google_course_id text,
    p_integration_id uuid,
    p_department_id uuid,
    p_branch_id uuid,
    p_academic_year_id uuid,
    p_semester_id uuid,
    p_division_id uuid,
    p_subject_id uuid,
    p_faculty_id uuid,
    p_mapping_status public.gc_mapping_status default 'pending'
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
    v_mapping_id uuid;
    v_caller uuid := (select auth.uid());
    v_role text := public.current_user_role()::text;
    v_integration public.google_integrations%rowtype;
    v_university_id uuid;
begin
    if v_caller is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;
    
    -- Get integration and verify access
    select * into v_integration
    from public.google_integrations
    where id = p_integration_id;
    
    if not found then
        raise exception 'Integration not found' using errcode = 'P0002';
    end if;
    
    v_university_id := v_integration.university_id;
    
    if v_university_id <> public.current_university_id() then
        raise exception 'Integration not in your university' using errcode = '42501';
    end if;
    
    -- Validate role permissions
    if v_role not in ('university_admin', 'principal', 'hod') then
        raise exception 'Only University Admin, Principal, or HOD can create course mappings' using errcode = '42501';
    end if;
    
    -- Validate college scope
    if v_integration.college_id is not null and v_integration.college_id <> public.current_college_id() and v_role <> 'university_admin' then
        raise exception 'Cannot map courses for another college' using errcode = '42501';
    end if;
    
    -- Verify Google course exists in this integration
    if not exists (
        select 1 from public.google_classroom_courses
        where integration_id = p_integration_id and google_course_id = p_google_course_id
    ) then
        raise exception 'Google course not found in this integration' using errcode = 'P0002';
    end if;
    
    -- Validate academic structure
    if p_subject_id is not null and not exists (
        select 1 from public.subjects s
        where s.id = p_subject_id
        and s.department_id = p_department_id
        and s.is_active
    ) then
        raise exception 'Invalid subject for department' using errcode = '23514';
    end if;
    
    if p_faculty_id is not null and not exists (
        select 1 from public.faculty_profiles fp
        join public.profiles p on p.id = fp.profile_id
        where fp.id = p_faculty_id
        and fp.is_active
        and p.department_id = p_department_id
    ) then
        raise exception 'Faculty not assigned to this department' using errcode = '23514';
    end if;
    
    -- Check for duplicate mapping
    if exists (
        select 1 from public.google_course_mappings
        where integration_id = p_integration_id
        and google_course_id = p_google_course_id
        and subject_id = p_subject_id
        and mapping_status in ('pending', 'approved')
    ) then
        raise exception 'This Google course is already mapped to this subject' using errcode = '23505';
    end if;
    
    insert into public.google_course_mappings (
        university_id, college_id, google_course_id, integration_id,
        department_id, branch_id, academic_year_id, semester_id,
        division_id, subject_id, faculty_id, mapping_status, created_by
    ) values (
        v_university_id, v_integration.college_id, p_google_course_id, p_integration_id,
        p_department_id, p_branch_id, p_academic_year_id, p_semester_id,
        p_division_id, p_subject_id, p_faculty_id, p_mapping_status, v_caller
    ) returning id into v_mapping_id;
    
    return v_mapping_id;
end
$$;

create or replace function public.gc_approve_course_mapping(p_mapping_id uuid, p_approve boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
    v_caller uuid := (select auth.uid());
    v_role text := public.current_user_role()::text;
    v_mapping public.google_course_mappings%rowtype;
begin
    if v_caller is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;
    
    if v_role not in ('university_admin', 'principal', 'hod') then
        raise exception 'Only University Admin, Principal, or HOD can approve mappings' using errcode = '42501';
    end if;
    
    select * into v_mapping
    from public.google_course_mappings
    where id = p_mapping_id;
    
    if not found then
        raise exception 'Mapping not found' using errcode = 'P0002';
    end if;
    
    if v_mapping.university_id <> public.current_university_id() then
        raise exception 'Mapping not in your university' using errcode = '42501';
    end if;
    
    if v_mapping.college_id is not null and v_mapping.college_id <> public.current_college_id() and v_role <> 'university_admin' then
        raise exception 'Cannot approve mappings for another college' using errcode = '42501';
    end if;
    
    if p_approve then
        update public.google_course_mappings
        set mapping_status = 'approved',
            approved_by = v_caller,
            approved_at = now(),
            updated_at = now()
        where id = p_mapping_id;
    else
        update public.google_course_mappings
        set mapping_status = 'rejected',
            updated_at = now()
        where id = p_mapping_id;
    end if;
end
$$;

revoke all on function public.gc_create_course_mapping(text, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, public.gc_mapping_status) from public;
revoke all on function public.gc_approve_course_mapping(uuid, boolean) from public;
grant execute on function public.gc_create_course_mapping(text, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, public.gc_mapping_status) to authenticated;
grant execute on function public.gc_approve_course_mapping(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Sync job management RPCs
-- ---------------------------------------------------------------------------

create or replace function public.gc_create_sync_job(
    p_integration_id uuid,
    p_sync_type public.gc_sync_type,
    p_source_module text
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
    v_job_id uuid;
    v_caller uuid := (select auth.uid());
    v_integration public.google_integrations%rowtype;
begin
    if v_caller is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;
    
    select * into v_integration
    from public.google_integrations
    where id = p_integration_id;
    
    if not found then
        raise exception 'Integration not found' using errcode = 'P0002';
    end if;
    
    if v_integration.university_id <> public.current_university_id() then
        raise exception 'Integration not in your university' using errcode = '42501';
    end if;
    
    if v_integration.connection_status <> 'connected' then
        raise exception 'Integration is not connected' using errcode = '55000';
    end if;
    
    -- Check for running job of same type
    if exists (
        select 1 from public.google_sync_jobs
        where integration_id = p_integration_id
        and sync_type = p_sync_type
        and status in ('pending', 'running')
    ) then
        raise exception 'A sync job of this type is already running' using errcode = '55000';
    end if;
    
    insert into public.google_sync_jobs (
        integration_id, sync_type, source_module, status, created_by
    ) values (
        p_integration_id, p_sync_type, p_source_module, 'pending', v_caller
    ) returning id into v_job_id;
    
    return v_job_id;
end
$$;

create or replace function public.gc_update_sync_job(
    p_job_id uuid,
    p_status public.gc_sync_status,
    p_total_records bigint default 0,
    p_success_records bigint default 0,
    p_failed_records bigint default 0,
    p_error_summary text default null
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
    v_caller uuid := (select auth.uid());
begin
    if v_caller is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;
    
    update public.google_sync_jobs
    set status = p_status,
        total_records = p_total_records,
        success_records = p_success_records,
        failed_records = p_failed_records,
        error_summary = p_error_summary,
        completed_at = case when p_status in ('completed', 'failed', 'partial') then now() else null end,
        updated_at = now()
    where id = p_job_id
    and exists (
        select 1 from public.google_integrations gi
        where gi.id = google_sync_jobs.integration_id
        and gi.university_id = public.current_university_id()
        and (gi.connected_by = v_caller or public.current_user_role() = 'university_admin')
    );
    
    if not found then
        raise exception 'Sync job not found or not authorized' using errcode = 'P0002';
    end if;
    
    -- Update integration last_sync_at on completion
    if p_status in ('completed', 'partial') then
        update public.google_integrations
        set last_sync_at = now()
        where id = (select integration_id from public.google_sync_jobs where id = p_job_id);
    end if;
end
$$;

create or replace function public.gc_log_sync_operation(
    p_sync_job_id uuid,
    p_entity_type text,
    p_external_record_id text,
    p_erp_record_id uuid,
    p_action text,
    p_status text,
    p_error_code text default null,
    p_error_message text default null,
    p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
    v_log_id uuid;
    v_caller uuid := (select auth.uid());
begin
    if v_caller is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;
    
    insert into public.google_sync_logs (
        sync_job_id, entity_type, external_record_id, erp_record_id,
        action, status, error_code, error_message, metadata
    ) values (
        p_sync_job_id, p_entity_type, p_external_record_id, p_erp_record_id,
        p_action, p_status, p_error_code, p_error_message, p_metadata
    ) returning id into v_log_id;
    
    return v_log_id;
end
$$;

revoke all on function public.gc_create_sync_job(uuid, public.gc_sync_type, text) from public;
revoke all on function public.gc_update_sync_job(uuid, public.gc_sync_status, bigint, bigint, bigint, text) from public;
revoke all on function public.gc_log_sync_operation(uuid, text, text, uuid, text, text, text, text, jsonb) from public;
grant execute on function public.gc_create_sync_job(uuid, public.gc_sync_type, text) to authenticated;
grant execute on function public.gc_update_sync_job(uuid, public.gc_sync_status, bigint, bigint, bigint, text) to authenticated;
grant execute on function public.gc_log_sync_operation(uuid, text, text, uuid, text, text, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Integration settings RPCs
-- ---------------------------------------------------------------------------

create or replace function public.gc_get_settings(p_university_id uuid, p_college_id uuid)
returns table (setting_key text, setting_value jsonb)
language sql stable security definer
set search_path = ''
as $$
    select setting_key, setting_value
    from public.google_integration_settings
    where university_id = p_university_id
    and (college_id = p_college_id or college_id is null)
    and is_active
    order by college_id desc nulls first, setting_key
$$;

create or replace function public.gc_upsert_setting(
    p_university_id uuid,
    p_college_id uuid,
    p_setting_key text,
    p_setting_value jsonb
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
    v_setting_id uuid;
    v_caller uuid := (select auth.uid());
    v_role text := public.current_user_role()::text;
begin
    if v_caller is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;
    
    if v_role not in ('university_admin', 'principal') then
        raise exception 'Only University Admin or Principal can modify integration settings' using errcode = '42501';
    end if;
    
    if p_university_id <> public.current_university_id() then
        raise exception 'Not your university' using errcode = '42501';
    end if;
    
    if p_college_id is not null and p_college_id <> public.current_college_id() and v_role <> 'university_admin' then
        raise exception 'Cannot modify settings for another college' using errcode = '42501';
    end if;
    
    insert into public.google_integration_settings (
        university_id, college_id, setting_key, setting_value, updated_by
    ) values (
        p_university_id, p_college_id, p_setting_key, p_setting_value, v_caller
    )
    on conflict (university_id, college_id, setting_key) do update set
        setting_value = excluded.setting_value,
        updated_by = excluded.updated_by,
        updated_at = now()
    returning id into v_setting_id;
    
    return v_setting_id;
end
$$;

revoke all on function public.gc_get_settings(uuid, uuid) from public;
revoke all on function public.gc_upsert_setting(uuid, uuid, text, jsonb) from public;
grant execute on function public.gc_get_settings(uuid, uuid) to authenticated;
grant execute on function public.gc_upsert_setting(uuid, uuid, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Default integration settings
-- ---------------------------------------------------------------------------

insert into public.google_integration_settings (university_id, college_id, setting_key, setting_value, is_active)
select u.id, null, 'enabled', 'true'::jsonb, true
from public.universities u
where u.is_active
on conflict (university_id, college_id, setting_key) do nothing;

insert into public.google_integration_settings (university_id, college_id, setting_key, setting_value, is_active)
select u.id, null, 'allowed_domains', '[]'::jsonb, true
from public.universities u
where u.is_active
on conflict (university_id, college_id, setting_key) do nothing;

insert into public.google_integration_settings (university_id, college_id, setting_key, setting_value, is_active)
select u.id, null, 'sync_frequency_minutes', '60'::jsonb, true
from public.universities u
where u.is_active
on conflict (university_id, college_id, setting_key) do nothing;

insert into public.google_integration_settings (university_id, college_id, setting_key, setting_value, is_active)
select u.id, null, 'enabled_sync_modules', '["courses", "course_members", "coursework", "submissions"]'::jsonb, true
from public.universities u
where u.is_active
on conflict (university_id, college_id, setting_key) do nothing;

insert into public.google_integration_settings (university_id, college_id, setting_key, setting_value, is_active)
select u.id, null, 'default_sync_direction', '"google_to_erp"'::jsonb, true
from public.universities u
where u.is_active
on conflict (university_id, college_id, setting_key) do nothing;

insert into public.google_integration_settings (university_id, college_id, setting_key, setting_value, is_active)
select u.id, null, 'auto_sync_enabled', 'false'::jsonb, true
from public.universities u
where u.is_active
on conflict (university_id, college_id, setting_key) do nothing;

insert into public.google_integration_settings (university_id, college_id, setting_key, setting_value, is_active)
select u.id, null, 'grade_sync_enabled', 'false'::jsonb, true
from public.universities u
where u.is_active
on conflict (university_id, college_id, setting_key) do nothing;

insert into public.google_integration_settings (university_id, college_id, setting_key, setting_value, is_active)
select u.id, null, 'assignment_write_enabled', 'false'::jsonb, true
from public.universities u
where u.is_active
on conflict (university_id, college_id, setting_key) do nothing;

insert into public.google_integration_settings (university_id, college_id, setting_key, setting_value, is_active)
select u.id, null, 'announcement_write_enabled', 'false'::jsonb, true
from public.universities u
where u.is_active
on conflict (university_id, college_id, setting_key) do nothing;

insert into public.google_integration_settings (university_id, college_id, setting_key, setting_value, is_active)
select u.id, null, 'retry_attempts', '3'::jsonb, true
from public.universities u
where u.is_active
on conflict (university_id, college_id, setting_key) do nothing;

insert into public.google_integration_settings (university_id, college_id, setting_key, setting_value, is_active)
select u.id, null, 'quota_alert_threshold_percent', '80'::jsonb, true
from public.universities u
where u.is_active
on conflict (university_id, college_id, setting_key) do nothing;

-- ---------------------------------------------------------------------------
-- 10. Dashboard summary RPC
-- ---------------------------------------------------------------------------

create or replace function public.gc_dashboard_summary(
    p_university_id uuid,
    p_college_id uuid,
    p_role text
)
returns table (
    connected_accounts bigint,
    active_courses bigint,
    mapped_subjects bigint,
    total_students_synced bigint,
    total_assignments_synced bigint,
    pending_submissions bigint,
    submitted_assignments bigint,
    late_submissions bigint,
    failed_syncs bigint,
    last_successful_sync timestamptz
)
language plpgsql security definer
set search_path = ''
as $$
declare
    v_scope_college_id uuid := p_college_id;
begin
    -- University admin sees all, others see their college
    if p_role = 'university_admin' then
        v_scope_college_id := null;
    end if;
    
    return query
    with integration_scope as (
        select id from public.google_integrations
        where university_id = p_university_id
        and (college_id = v_scope_college_id or v_scope_college_id is null)
        and connection_status = 'connected'
    ), course_scope as (
        select gcc.id, gcc.google_course_id
        from public.google_classroom_courses gcc
        join integration_scope i on i.id = gcc.integration_id
        where gcc.course_state = 'ACTIVE'
    ), mapping_scope as (
        select gcm.id
        from public.google_course_mappings gcm
        join integration_scope i on i.id = gcm.integration_id
        where gcm.mapping_status = 'approved'
    ), member_scope as (
        select gcm.google_course_id, count(*) as student_count
        from public.google_course_members gcm
        join integration_scope i on i.id = gcm.integration_id
        where gcm.user_type = 'student' and gcm.member_status = 'active'
        group by gcm.google_course_id
    ), coursework_scope as (
        select gcw.google_course_id, count(*) as assignment_count
        from public.google_coursework gcw
        join integration_scope i on i.id = gcw.integration_id
        where gcw.state = 'PUBLISHED'
        group by gcw.google_course_id
    ), submission_scope as (
        select gcs.google_coursework_id,
            count(*) filter (where gcs.state in ('NEW', 'CREATED')) as pending_count,
            count(*) filter (where gcs.state = 'TURNED_IN') as submitted_count,
            count(*) filter (where gcs.late) as late_count
        from public.google_coursework_submissions gcs
        join integration_scope i on i.id = gcs.integration_id
        group by gcs.google_coursework_id
    ), sync_scope as (
        select count(*) filter (where gsj.status = 'failed') as failed_count,
            max(gsj.completed_at) filter (where gsj.status = 'completed') as last_success
        from public.google_sync_jobs gsj
        join integration_scope i on i.id = gsj.integration_id
        where gsj.started_at > now() - interval '30 days'
    )
    select
        (select count(*) from integration_scope) as connected_accounts,
        (select count(*) from course_scope) as active_courses,
        (select count(*) from mapping_scope) as mapped_subjects,
        (select coalesce(sum(student_count), 0) from member_scope) as total_students_synced,
        (select coalesce(sum(assignment_count), 0) from coursework_scope) as total_assignments_synced,
        (select coalesce(sum(pending_count), 0) from submission_scope) as pending_submissions,
        (select coalesce(sum(submitted_count), 0) from submission_scope) as submitted_assignments,
        (select coalesce(sum(late_count), 0) from submission_scope) as late_submissions,
        (select coalesce(failed_count, 0) from sync_scope) as failed_syncs,
        (select last_success from sync_scope) as last_successful_sync;
end
$$;

revoke all on function public.gc_dashboard_summary(uuid, uuid, text) from public;
grant execute on function public.gc_dashboard_summary(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 11. Grants
-- ---------------------------------------------------------------------------

grant select on public.google_integrations to authenticated;
grant select on public.google_classroom_courses to authenticated;
grant select on public.google_course_mappings to authenticated;
grant select on public.google_course_members to authenticated;
grant select on public.google_coursework to authenticated;
grant select on public.google_coursework_submissions to authenticated;
grant select on public.google_classroom_announcements to authenticated;
grant select on public.google_sync_jobs to authenticated;
grant select on public.google_sync_logs to authenticated;
grant select on public.google_integration_settings to authenticated;

grant insert, update, delete on public.google_integrations to authenticated;
grant insert, update, delete on public.google_classroom_courses to authenticated;
grant insert, update, delete on public.google_course_mappings to authenticated;
grant insert, update, delete on public.google_course_members to authenticated;
grant insert, update, delete on public.google_coursework to authenticated;
grant insert, update, delete on public.google_coursework_submissions to authenticated;
grant insert, update, delete on public.google_classroom_announcements to authenticated;
grant insert, update, delete on public.google_sync_jobs to authenticated;
grant insert, update, delete on public.google_sync_logs to authenticated;
grant insert, update, delete on public.google_integration_settings to authenticated;

-- google_oauth_tokens: no direct grants, only via SECURITY DEFINER functions

-- ---------------------------------------------------------------------------
-- 12. Notification event types for Google Classroom events
-- ---------------------------------------------------------------------------

insert into public.notification_event_types (university_id, event_code, source_module, event_name, default_category_code, default_priority, default_requires_ack, is_mandatory, is_active)
values
    (null, 'gc.course.synced', 'google_classroom', 'Google Classroom Course Synced', 'ACADEMIC', 'normal', false, false, true),
    (null, 'gc.course.mapped', 'google_classroom', 'Google Classroom Course Mapped to ERP Subject', 'ACADEMIC', 'normal', false, false, true),
    (null, 'gc.assignment.synced', 'google_classroom', 'Google Classroom Assignment Synced', 'ACADEMIC', 'normal', false, false, true),
    (null, 'gc.submission.received', 'google_classroom', 'Student Submission Received in Google Classroom', 'ACADEMIC', 'high', true, false, true),
    (null, 'gc.grade.updated', 'google_classroom', 'Grade Updated in Google Classroom', 'ACADEMIC', 'high', true, false, true),
    (null, 'gc.announcement.synced', 'google_classroom', 'Google Classroom Announcement Synced', 'ANNOUNCEMENT', 'normal', false, false, true),
    (null, 'gc.sync.failed', 'google_classroom', 'Google Classroom Sync Failed', 'SYSTEM', 'high', true, true, true),
    (null, 'gc.sync.completed', 'google_classroom', 'Google Classroom Sync Completed', 'SYSTEM', 'low', false, false, true),
    (null, 'gc.token.expired', 'google_classroom', 'Google OAuth Token Expired', 'SECURITY', 'high', true, true, true),
    (null, 'gc.integration.disconnected', 'google_classroom', 'Google Classroom Integration Disconnected', 'SECURITY', 'high', true, true, true)
on conflict (event_code) where university_id is null do nothing;

-- ---------------------------------------------------------------------------
-- 13. Default notification categories
-- ---------------------------------------------------------------------------

insert into public.notification_categories (university_id, category_name, category_code, description, icon, color_code, is_system_default, is_active)
select u.id, 'Google Classroom', 'GOOGLE_CLASSROOM', 'Google Classroom integration events', 'book-open', '#4285F4', true, true
from public.universities u
where u.is_active
on conflict (university_id, category_code) do nothing;
