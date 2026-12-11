-- Phase 4: Dynamic User, Role & Permission Management.
-- Incremental migration. Extends profiles with account management fields,
-- adds roles, permissions, role_permissions, user_permission_overrides,
-- user_invitations tables, RLS policies, authorization helper functions,
-- and idempotent seed data for system roles and permissions.

-- ---------------------------------------------------------------------------
-- 1. Create account_status enum if not exists
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_type where typname = 'account_status_enum') then
    create type public.account_status_enum as enum (
      'invited', 'active', 'inactive', 'suspended', 'archived'
    );
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Extend profiles table with account management fields
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists university_id uuid references public.universities(id) on delete set null,
  add column if not exists college_id uuid references public.colleges(id) on delete set null,
  add column if not exists display_name text,
  add column if not exists mobile_number text,
  add column if not exists profile_photo text,
  add column if not exists employee_code text,
  add column if not exists student_code text,
  add column if not exists designation text,
  add column if not exists account_status public.account_status_enum not null default 'active',
  add column if not exists must_change_password boolean not null default false,
  add column if not exists last_login_at timestamptz,
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists updated_by uuid references auth.users(id) on delete set null;

create unique index if not exists profiles_employee_code_college_idx
  on public.profiles(college_id, employee_code)
  where employee_code is not null;
create unique index if not exists profiles_student_code_college_idx
  on public.profiles(college_id, student_code)
  where student_code is not null;
create index if not exists profiles_university_active_idx
  on public.profiles(university_id, is_active, account_status);
create index if not exists profiles_college_active_idx
  on public.profiles(college_id, is_active, account_status);

do $$
begin
  alter table public.profiles
    add constraint profiles_email_format_check check (
      email is null or email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'
    ),
    add constraint profiles_account_status_check check (
      account_status in ('invited', 'active', 'inactive', 'suspended', 'archived')
    );
exception when others then null;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Roles table
-- ---------------------------------------------------------------------------

create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  role_code text not null,
  role_name text not null,
  description text,
  is_system_role boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  constraint roles_code_format_check check (role_code ~ '^[a-z][a-z0-9_]{1,31}$'),
  constraint roles_university_code_key unique (university_id, role_code)
);

create index if not exists roles_university_active_idx
  on public.roles(university_id, is_active, role_code);
create index if not exists roles_system_idx
  on public.roles(is_system_role, is_active)
  where is_system_role;

-- ---------------------------------------------------------------------------
-- 3b. Seed: System roles for legacy university
-- ---------------------------------------------------------------------------

do $$
declare
  legacy_university_id uuid;
begin
  select id into legacy_university_id
  from public.universities
  where code = 'LEGACY'
  limit 1;

  if legacy_university_id is not null then
    insert into public.roles (
      id, university_id, role_code, role_name, description,
      is_system_role, is_active, created_by, updated_by
    ) values
      (gen_random_uuid(), legacy_university_id, 'university_admin', 'University Admin',
       'Full university-level management authority', true, true, null, null),
      (gen_random_uuid(), legacy_university_id, 'principal', 'Principal',
       'College-level management authority', true, true, null, null),
      (gen_random_uuid(), legacy_university_id, 'hod', 'Head of Department',
       'Department-level academic authority', true, true, null, null),
      (gen_random_uuid(), legacy_university_id, 'faculty', 'Faculty',
       'Teaching staff with academic assignments', true, true, null, null),
      (gen_random_uuid(), legacy_university_id, 'student', 'Student',
       'Enrolled student with academic records', true, true, null, null)
    on conflict (university_id, role_code) do update set
      role_name = excluded.role_name,
      description = excluded.description,
      is_system_role = excluded.is_system_role,
      is_active = excluded.is_active,
      updated_by = excluded.updated_by,
      updated_at = now();
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Permissions table
-- ---------------------------------------------------------------------------

create table if not exists public.permissions (
  id uuid primary key default gen_random_uuid(),
  permission_code text not null,
  permission_name text not null,
  module_name text not null,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  constraint permissions_module_code_key unique (module_name, permission_code)
);

create index if not exists permissions_module_active_idx
  on public.permissions(module_name, is_active, permission_code);
create index if not exists permissions_code_idx
  on public.permissions(permission_code);

-- ---------------------------------------------------------------------------
-- 5. Role permissions table
-- ---------------------------------------------------------------------------

create table if not exists public.role_permissions (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null references public.roles(id) on delete cascade,
  permission_id uuid not null references public.permissions(id) on delete cascade,
  is_allowed boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  constraint role_permissions_role_permission_key unique (role_id, permission_id)
);

create index if not exists role_permissions_role_idx
  on public.role_permissions(role_id, is_allowed);
create index if not exists role_permissions_permission_idx
  on public.role_permissions(permission_id, is_allowed);

-- ---------------------------------------------------------------------------
-- 6. User permission overrides table
-- ---------------------------------------------------------------------------

create table if not exists public.user_permission_overrides (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete set null,
  permission_id uuid not null references public.permissions(id) on delete cascade,
  is_allowed boolean not null,
  reason text,
  valid_from timestamptz,
  valid_until timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint user_permission_overrides_user_permission_college_key unique (
    user_id, permission_id, college_id
  ),
  constraint user_permission_overrides_validity_check check (
    valid_from is null or valid_until is null or valid_from < valid_until
  )
);

create index if not exists user_permission_overrides_user_idx
  on public.user_permission_overrides(user_id, is_allowed);
create index if not exists user_permission_overrides_permission_idx
  on public.user_permission_overrides(permission_id, is_allowed);

-- ---------------------------------------------------------------------------
-- 7. User invitations table
-- ---------------------------------------------------------------------------

create table if not exists public.user_invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  full_name text not null,
  role_id uuid not null references public.roles(id) on delete cascade,
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  invited_by uuid not null references auth.users(id) on delete cascade,
  invited_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'expired', 'revoked')),
  invitation_token text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists user_invitations_email_idx
  on public.user_invitations(email, status);
create index if not exists user_invitations_token_idx
  on public.user_invitations(invitation_token);
create index if not exists user_invitations_expires_idx
  on public.user_invitations(expires_at, status)
  where status = 'pending';

-- ---------------------------------------------------------------------------
-- 8b. Extend user_roles with role_id and expires_at
-- ---------------------------------------------------------------------------

alter table public.user_roles
  add column if not exists role_id uuid references public.roles(id) on delete set null,
  add column if not exists expires_at timestamptz,
  add column if not exists is_primary boolean not null default false,
  add column if not exists assigned_at timestamptz,
  add column if not exists assigned_by uuid references auth.users(id) on delete set null;

-- Backfill role_id from existing role text column
do $$
declare
  legacy_university_id uuid;
begin
  select id into legacy_university_id
  from public.universities
  where code = 'LEGACY'
  limit 1;

  if legacy_university_id is not null then
    update public.user_roles ur
    set role_id = r.id
    from public.roles r
    where r.university_id = ur.university_id
      and r.role_code = ur.role::text
      and ur.role_id is null;
  end if;
end $$;

-- Update unique constraint to use role_id instead of role text
alter table public.user_roles
  drop constraint if exists user_roles_membership_unique;
alter table public.user_roles
  add constraint user_roles_membership_unique unique nulls not distinct
    (user_id, university_id, college_id, department_id, role_id);

-- ---------------------------------------------------------------------------
-- 8. Helper: user_has_permission function
-- ---------------------------------------------------------------------------

create or replace function public.user_has_permission(
  p_user_id uuid,
  p_permission_code text,
  p_college_id uuid default null
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with user_role_assignments as (
    select ur.role_id, ur.college_id as assignment_college_id
    from public.user_roles ur
    where ur.user_id = p_user_id
      and ur.is_active
      and (ur.expires_at is null or ur.expires_at > now())
  ),
  role_permission_grants as (
    select rp.permission_id, rp.is_allowed, ura.assignment_college_id
    from public.role_permissions rp
    join user_role_assignments ura on ura.role_id = rp.role_id
    where rp.is_allowed = true
  ),
  direct_overrides as (
    select upo.permission_id, upo.is_allowed, upo.college_id as override_college_id,
           upo.valid_from, upo.valid_until
    from public.user_permission_overrides upo
    where upo.user_id = p_user_id
      and (upo.valid_from is null or upo.valid_from <= now())
      and (upo.valid_until is null or upo.valid_until > now())
  ),
  matched_permissions as (
    select p.id as permission_id
    from public.permissions p
    where p.permission_code = p_permission_code
      and p.is_active = true
  ),
  effective_grants as (
    select rpg.permission_id, rpg.is_allowed, rpg.assignment_college_id as scope_college_id
    from role_permission_grants rpg
    join matched_permissions mp on mp.permission_id = rpg.permission_id
    where p_college_id is null or rpg.assignment_college_id is null or rpg.assignment_college_id = p_college_id
    union all
    select uo.permission_id, uo.is_allowed, uo.override_college_id
    from direct_overrides uo
    join matched_permissions mp on mp.permission_id = uo.permission_id
    where p_college_id is null or uo.override_college_id is null or uo.override_college_id = p_college_id
  )
  select not exists (
    select 1 from effective_grants eg
    where eg.permission_id = (select permission_id from matched_permissions)
      and eg.is_allowed = false
  ) and exists (
    select 1 from effective_grants eg
    where eg.permission_id = (select permission_id from matched_permissions)
      and eg.is_allowed = true
  );
$$;

-- ---------------------------------------------------------------------------
-- 9. Helper: user_has_role function
-- ---------------------------------------------------------------------------

create or replace function public.user_has_role(
  p_user_id uuid,
  p_role_code text,
  p_college_id uuid default null
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id and r.is_active
    where ur.user_id = p_user_id
      and ur.is_active
      and (ur.expires_at is null or ur.expires_at > now())
      and r.role_code = p_role_code
      and (p_college_id is null or ur.college_id is null or ur.college_id = p_college_id)
  );
$$;

-- ---------------------------------------------------------------------------
-- 10. Helper: can_manage_user_role function (secure server-side check)
-- ---------------------------------------------------------------------------

create or replace function public.can_manage_user_role(
  p_actor_user_id uuid,
  p_target_university_id uuid,
  p_target_college_id uuid default null,
  p_target_role_code text default null
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- University admin can manage any role in their university
  -- Principals can manage roles within their college scope (not university_admin)
  -- HODs can manage faculty/student roles within their department scope

  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id and r.is_active
    where ur.user_id = p_actor_user_id
      and ur.is_active
      and (ur.expires_at is null or ur.expires_at > now())
      and (
        -- University admin can manage any role in their university
        (r.role_code = 'university_admin'
         and ur.university_id = p_target_university_id
         and (p_target_college_id is null or ur.college_id is null))
        -- Principal can manage non-super-admin roles within their college
        or (r.role_code = 'principal'
            and ur.college_id = p_target_college_id
            and (p_target_role_code is null or p_target_role_code <> 'university_admin'))
        -- HOD can manage faculty/student roles within their department and college
        or (r.role_code = 'hod'
            and ur.department_id is not null
            and ur.college_id = p_target_college_id
            and p_target_role_code in ('faculty', 'student'))
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- 11. Helper: is_only_university_admin function (prevent deleting last super admin)
-- ---------------------------------------------------------------------------

create or replace function public.is_only_university_admin(
  p_user_id uuid,
  p_university_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (
    select count(*)
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id and r.is_active
    where ur.user_id = p_user_id
      and ur.is_active
      and ur.university_id = p_university_id
      and r.role_code = 'university_admin'
  ) <= 1;
$$;

-- ---------------------------------------------------------------------------
-- 12. RLS policies for roles table
-- ---------------------------------------------------------------------------

alter table public.roles disable row level security;
alter table public.roles enable row level security;

drop policy if exists roles_read_authenticated on public.roles;
create policy roles_read_authenticated on public.roles
  for select to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = (select auth.uid())
        and ur.is_active
        and ur.university_id = roles.university_id
    )
  );

drop policy if exists roles_manage_university_admin on public.roles;
create policy roles_manage_university_admin on public.roles
  for all to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id and r.is_active
      where ur.user_id = (select auth.uid())
        and ur.is_active
        and r.role_code = 'university_admin'
        and ur.university_id = roles.university_id
    )
  )
  with check (
    exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id and r.is_active
      where ur.user_id = (select auth.uid())
        and ur.is_active
        and r.role_code = 'university_admin'
        and ur.university_id = roles.university_id
    )
  );

-- ---------------------------------------------------------------------------
-- 13. RLS policies for permissions table
-- ---------------------------------------------------------------------------

alter table public.permissions disable row level security;
alter table public.permissions enable row level security;

drop policy if exists permissions_read_authenticated on public.permissions;
create policy permissions_read_authenticated on public.permissions
  for select to authenticated
  using (true);

drop policy if exists permissions_manage_university_admin on public.permissions;
create policy permissions_manage_university_admin on public.permissions
  for all to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id and r.is_active
      where ur.user_id = (select auth.uid())
        and ur.is_active
        and r.role_code = 'university_admin'
    )
  )
  with check (
    exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id and r.is_active
      where ur.user_id = (select auth.uid())
        and ur.is_active
        and r.role_code = 'university_admin'
    )
  );

-- ---------------------------------------------------------------------------
-- 14. RLS policies for role_permissions table
-- ---------------------------------------------------------------------------

alter table public.role_permissions disable row level security;
alter table public.role_permissions enable row level security;

drop policy if exists role_permissions_read_authenticated on public.role_permissions;
create policy role_permissions_read_authenticated on public.role_permissions
  for select to authenticated
  using (
    exists (
      select 1 from public.roles r
      where r.id = role_permissions.role_id
        and exists (
          select 1 from public.user_roles ur
          where ur.user_id = (select auth.uid())
            and ur.is_active
            and ur.university_id = r.university_id
        )
    )
  );

drop policy if exists role_permissions_manage_university_admin on public.role_permissions;
create policy role_permissions_manage_university_admin on public.role_permissions
  for all to authenticated
  using (
    exists (
      select 1 from public.roles r
      where r.id = role_permissions.role_id
        and exists (
          select 1 from public.user_roles ur
          join public.roles r2 on r2.id = ur.role_id and r2.is_active
          where ur.user_id = (select auth.uid())
            and ur.is_active
            and r2.role_code = 'university_admin'
            and ur.university_id = r.university_id
        )
    )
  )
  with check (
    exists (
      select 1 from public.roles r
      where r.id = role_permissions.role_id
        and exists (
          select 1 from public.user_roles ur
          join public.roles r2 on r2.id = ur.role_id and r2.is_active
          where ur.user_id = (select auth.uid())
            and ur.is_active
            and r2.role_code = 'university_admin'
            and ur.university_id = r.university_id
        )
    )
  );

-- ---------------------------------------------------------------------------
-- 15. RLS policies for user_permission_overrides table
-- ---------------------------------------------------------------------------

alter table public.user_permission_overrides disable row level security;
alter table public.user_permission_overrides enable row level security;

drop policy if exists user_permission_overrides_read_authenticated on public.user_permission_overrides;
create policy user_permission_overrides_read_authenticated on public.user_permission_overrides
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id and r.is_active
      where ur.user_id = (select auth.uid())
        and ur.is_active
        and r.role_code in ('university_admin', 'principal', 'hod')
        and (
          ur.college_id is null
          or ur.college_id = user_permission_overrides.college_id
        )
    )
  );

drop policy if exists user_permission_overrides_manage_university_admin on public.user_permission_overrides;
create policy user_permission_overrides_manage_university_admin on public.user_permission_overrides
  for all to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id and r.is_active
      where ur.user_id = (select auth.uid())
        and ur.is_active
        and r.role_code = 'university_admin'
    )
  )
  with check (
    exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id and r.is_active
      where ur.user_id = (select auth.uid())
        and ur.is_active
        and r.role_code = 'university_admin'
    )
  );

-- ---------------------------------------------------------------------------
-- 16. RLS policies for user_invitations table
-- ---------------------------------------------------------------------------

alter table public.user_invitations disable row level security;
alter table public.user_invitations enable row level security;

drop policy if exists user_invitations_read_authenticated on public.user_invitations;
create policy user_invitations_read_authenticated on public.user_invitations
  for select to authenticated
  using (
    invited_by = (select auth.uid())
    or exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id and r.is_active
      where ur.user_id = (select auth.uid())
        and ur.is_active
        and r.role_code in ('university_admin', 'principal')
        and (
          ur.college_id is null
          or ur.college_id = user_invitations.college_id
        )
    )
  );

drop policy if exists user_invitations_manage_authenticated on public.user_invitations;
create policy user_invitations_manage_authenticated on public.user_invitations
  for all to authenticated
  using (
    invited_by = (select auth.uid())
    or exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id and r.is_active
      where ur.user_id = (select auth.uid())
        and ur.is_active
        and r.role_code in ('university_admin', 'principal')
        and (
          ur.college_id is null
          or ur.college_id = user_invitations.college_id
        )
    )
  )
  with check (
    invited_by = (select auth.uid())
    or exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id and r.is_active
      where ur.user_id = (select auth.uid())
        and ur.is_active
        and r.role_code in ('university_admin', 'principal')
        and (
          ur.college_id is null
          or ur.college_id = user_invitations.college_id
        )
    )
  );

-- ---------------------------------------------------------------------------
-- 17. RLS policies for profiles (extend existing)
-- ---------------------------------------------------------------------------

drop policy if exists profiles_manage_account on public.profiles;
create policy profiles_manage_account on public.profiles
  for all to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id and r.is_active
      where ur.user_id = (select auth.uid())
        and ur.is_active
        and r.role_code in ('university_admin', 'principal', 'hod')
        and (
          ur.college_id is null
          or ur.college_id = profiles.college_id
        )
        and (
          ur.department_id is null
          or ur.department_id = profiles.department_id
        )
    )
  )
  with check (
    id = (select auth.uid())
    or exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id and r.is_active
      where ur.user_id = (select auth.uid())
        and ur.is_active
        and r.role_code in ('university_admin', 'principal', 'hod')
        and (
          ur.college_id is null
          or ur.college_id = profiles.college_id
        )
        and (
          ur.department_id is null
          or ur.department_id = profiles.department_id
        )
    )
  );

-- ---------------------------------------------------------------------------
-- 18. RLS policies for user_roles (restrict inserts - no self-assignment of privileged roles)
-- ---------------------------------------------------------------------------

drop policy if exists user_roles_manage_scope on public.user_roles;
create policy user_roles_manage_scope on public.user_roles
  for all to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id and r.is_active
      where ur.user_id = (select auth.uid())
        and ur.is_active
        and (
          r.role_code = 'university_admin'
          or (r.role_code = 'principal' and ur.college_id = user_roles.college_id)
          or (r.role_code = 'hod' and ur.department_id = user_roles.department_id)
        )
    )
  )
  with check (
    exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id and r.is_active
      where ur.user_id = (select auth.uid())
        and ur.is_active
        and (
          r.role_code = 'university_admin'
          or (r.role_code = 'principal' and ur.college_id = user_roles.college_id)
          or (r.role_code = 'hod' and ur.department_id = user_roles.department_id)
        )
    )
    and not (
      -- Cannot assign university_admin role to self or others unless actor is university_admin at university scope
      user_roles.role = 'university_admin'
      and not exists (
        select 1 from public.user_roles actor_ur
        join public.roles actor_r on actor_r.id = actor_ur.role_id and actor_r.is_active
        where actor_ur.user_id = (select auth.uid())
          and actor_ur.is_active
          and actor_r.role_code = 'university_admin'
          and actor_ur.university_id = user_roles.university_id
          and (actor_ur.college_id is null)
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 20. Seed: Permissions
-- ---------------------------------------------------------------------------

do $$
declare
  legacy_university_id uuid;
begin
  select id into legacy_university_id
  from public.universities
  where code = 'LEGACY'
  limit 1;

  if legacy_university_id is not null then
    insert into public.permissions (
      permission_code, permission_name, module_name, description,
      is_active, created_by, updated_by
    ) values
      -- Dashboard
      ('dashboard.view', 'View Dashboard', 'DASHBOARD', 'View university/college dashboard metrics', true, null, null),
      -- College
      ('college.view', 'View Colleges', 'COLLEGE', 'View college list and details', true, null, null),
      ('college.create', 'Create Colleges', 'COLLEGE', 'Create new colleges', true, null, null),
      ('college.edit', 'Edit Colleges', 'COLLEGE', 'Edit college details', true, null, null),
      ('college.deactivate', 'Deactivate Colleges', 'COLLEGE', 'Deactivate colleges', true, null, null),
      -- Academic Structure
      ('department.view', 'View Departments', 'ACADEMIC_STRUCTURE', 'View department list and details', true, null, null),
      ('department.create', 'Create Departments', 'ACADEMIC_STRUCTURE', 'Create new departments', true, null, null),
      ('department.edit', 'Edit Departments', 'ACADEMIC_STRUCTURE', 'Edit department details', true, null, null),
      ('department.deactivate', 'Deactivate Departments', 'ACADEMIC_STRUCTURE', 'Deactivate departments', true, null, null),
      ('branch.manage', 'Manage Branches', 'ACADEMIC_STRUCTURE', 'Manage branches within departments', true, null, null),
      ('semester.manage', 'Manage Semesters', 'ACADEMIC_STRUCTURE', 'Manage semesters', true, null, null),
      ('division.manage', 'Manage Divisions', 'ACADEMIC_STRUCTURE', 'Manage divisions', true, null, null),
      ('subject.manage', 'Manage Subjects', 'ACADEMIC_STRUCTURE', 'Manage subjects', true, null, null),
      -- User Management
      ('user.view', 'View Users', 'USER_MANAGEMENT', 'View user profiles and accounts', true, null, null),
      ('user.create', 'Create Users', 'USER_MANAGEMENT', 'Create new user accounts', true, null, null),
      ('user.edit', 'Edit Users', 'USER_MANAGEMENT', 'Edit user profiles', true, null, null),
      ('user.deactivate', 'Deactivate Users', 'USER_MANAGEMENT', 'Deactivate user accounts', true, null, null),
      ('user.suspend', 'Suspend Users', 'USER_MANAGEMENT', 'Suspend user accounts', true, null, null),
      ('user.reset_password', 'Reset Passwords', 'USER_MANAGEMENT', 'Initiate password reset for users', true, null, null),
      ('user.assign_role', 'Assign Roles', 'USER_MANAGEMENT', 'Assign roles to users', true, null, null),
      ('user.import', 'Import Users', 'USER_MANAGEMENT', 'Bulk import users from CSV/Excel', true, null, null),
      ('user.export', 'Export Users', 'USER_MANAGEMENT', 'Export user data', true, null, null),
      -- Faculty
      ('faculty.view', 'View Faculty', 'FACULTY', 'View faculty records', true, null, null),
      ('faculty.create', 'Create Faculty', 'FACULTY', 'Create faculty accounts', true, null, null),
      ('faculty.edit', 'Edit Faculty', 'FACULTY', 'Edit faculty records', true, null, null),
      ('faculty.manage', 'Manage Faculty', 'FACULTY', 'Full faculty management', true, null, null),
      -- Student
      ('student.view', 'View Students', 'STUDENT', 'View student records', true, null, null),
      ('student.create', 'Create Students', 'STUDENT', 'Create student accounts', true, null, null),
      ('student.edit', 'Edit Students', 'STUDENT', 'Edit student records', true, null, null),
      ('student.manage', 'Manage Students', 'STUDENT', 'Full student management', true, null, null),
      -- Attendance
      ('attendance.view', 'View Attendance', 'ATTENDANCE', 'View attendance records', true, null, null),
      ('attendance.mark', 'Mark Attendance', 'ATTENDANCE', 'Mark student attendance', true, null, null),
      ('attendance.submit', 'Submit Attendance', 'ATTENDANCE', 'Submit attendance records', true, null, null),
      ('attendance.correct', 'Correct Attendance', 'ATTENDANCE', 'Request attendance corrections', true, null, null),
      ('attendance.approve', 'Approve Attendance', 'ATTENDANCE', 'Approve attendance corrections', true, null, null),
      -- Warning
      ('warning.view', 'View Warnings', 'WARNING', 'View warning records', true, null, null),
      ('warning.issue', 'Issue Warnings', 'WARNING', 'Issue warnings to users', true, null, null),
      ('warning.respond', 'Respond to Warnings', 'WARNING', 'Respond to received warnings', true, null, null),
      ('warning.review', 'Review Warnings', 'WARNING', 'Review warning submissions', true, null, null),
      -- Assignment
      ('assignment.view', 'View Assignments', 'ASSIGNMENT', 'View assignments', true, null, null),
      ('assignment.create', 'Create Assignments', 'ASSIGNMENT', 'Create assignments', true, null, null),
      ('assignment.review', 'Review Assignments', 'ASSIGNMENT', 'Review submitted assignments', true, null, null),
      -- Leave
      ('leave.view', 'View Leave', 'LEAVE', 'View leave requests', true, null, null),
      ('leave.apply', 'Apply Leave', 'LEAVE', 'Apply for leave', true, null, null),
      ('leave.approve', 'Approve Leave', 'LEAVE', 'Approve leave requests', true, null, null),
      -- Proxy
      ('proxy.view', 'View Proxy', 'PROXY', 'View proxy assignments', true, null, null),
      ('proxy.allocate', 'Allocate Proxy', 'PROXY', 'Allocate proxy faculty', true, null, null),
      ('proxy.approve', 'Approve Proxy', 'PROXY', 'Approve proxy allocations', true, null, null),
      -- Reports
      ('report.view', 'View Reports', 'REPORTS', 'View reports', true, null, null),
      ('report.export', 'Export Reports', 'REPORTS', 'Export report data', true, null, null),
      -- Settings
      ('settings.view', 'View Settings', 'SETTINGS', 'View system settings', true, null, null),
      ('settings.manage', 'Manage Settings', 'SETTINGS', 'Manage system settings', true, null, null)
    on conflict (module_name, permission_code) do update set
      permission_name = excluded.permission_name,
      description = excluded.description,
      is_active = excluded.is_active,
      updated_by = excluded.updated_by,
      updated_at = now();
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 21. Seed: Default role permissions for legacy university
-- ---------------------------------------------------------------------------

do $$
declare
  legacy_university_id uuid;
  role_university_admin uuid;
  role_principal uuid;
  role_hod uuid;
  role_faculty uuid;
  role_student uuid;
  perm_record record;
begin
  select id into legacy_university_id
  from public.universities
  where code = 'LEGACY'
  limit 1;

  if legacy_university_id is null then return; end if;

  select id into role_university_admin from public.roles
   where university_id = legacy_university_id and role_code = 'university_admin' limit 1;
  select id into role_principal from public.roles
   where university_id = legacy_university_id and role_code = 'principal' limit 1;
  select id into role_hod from public.roles
   where university_id = legacy_university_id and role_code = 'hod' limit 1;
  select id into role_faculty from public.roles
   where university_id = legacy_university_id and role_code = 'faculty' limit 1;
  select id into role_student from public.roles
   where university_id = legacy_university_id and role_code = 'student' limit 1;

  -- University Admin: all permissions
  for perm_record in select id from public.permissions where is_active loop
    insert into public.role_permissions (role_id, permission_id, is_allowed, created_by, updated_by)
    values (role_university_admin, perm_record.id, true, null, null)
    on conflict (role_id, permission_id) do update set
      is_allowed = excluded.is_allowed,
      updated_by = excluded.updated_by,
      updated_at = now();
  end loop;

  -- Principal: college-scoped management (no university_admin permissions)
  for perm_record in select id from public.permissions where is_active and module_name in (
    'DASHBOARD', 'COLLEGE', 'ACADEMIC_STRUCTURE', 'USER_MANAGEMENT', 'FACULTY',
    'STUDENT', 'ATTENDANCE', 'WARNING', 'ASSIGNMENT', 'LEAVE', 'PROXY', 'REPORTS', 'SETTINGS'
  ) and permission_code not in ('user.create', 'user.deactivate', 'user.suspend', 'user.assign_role')
  loop
    insert into public.role_permissions (role_id, permission_id, is_allowed, created_by, updated_by)
    values (role_principal, perm_record.id, true, null, null)
    on conflict (role_id, permission_id) do update set
      is_allowed = excluded.is_allowed,
      updated_by = excluded.updated_by,
      updated_at = now();
  end loop;

  -- HOD: department-scoped management
  for perm_record in select id from public.permissions where is_active and module_name in (
    'DASHBOARD', 'ACADEMIC_STRUCTURE', 'USER_MANAGEMENT', 'FACULTY', 'STUDENT',
    'ATTENDANCE', 'WARNING', 'ASSIGNMENT', 'LEAVE', 'REPORTS'
  ) and permission_code not in ('user.create', 'user.deactivate', 'user.suspend', 'user.assign_role',
                                'user.import', 'user.export')
  loop
    insert into public.role_permissions (role_id, permission_id, is_allowed, created_by, updated_by)
    values (role_hod, perm_record.id, true, null, null)
    on conflict (role_id, permission_id) do update set
      is_allowed = excluded.is_allowed,
      updated_by = excluded.updated_by,
      updated_at = now();
  end loop;

  -- Faculty: limited academic permissions
  for perm_record in select id from public.permissions where is_active and module_name in (
    'DASHBOARD', 'FACULTY', 'STUDENT', 'ATTENDANCE', 'ASSIGNMENT', 'LEAVE', 'WARNING', 'REPORTS'
  ) and permission_code in (
    'dashboard.view', 'faculty.view', 'student.view', 'attendance.view', 'attendance.mark',
    'attendance.submit', 'attendance.correct', 'assignment.view', 'assignment.create',
    'leave.view', 'leave.apply', 'warning.view', 'warning.respond', 'report.view'
  ) loop
    insert into public.role_permissions (role_id, permission_id, is_allowed, created_by, updated_by)
    values (role_faculty, perm_record.id, true, null, null)
    on conflict (role_id, permission_id) do update set
      is_allowed = excluded.is_allowed,
      updated_by = excluded.updated_by,
      updated_at = now();
  end loop;

  -- Student: own records only
  for perm_record in select id from public.permissions where is_active and module_name in (
    'DASHBOARD', 'STUDENT', 'ATTENDANCE', 'ASSIGNMENT', 'LEAVE', 'WARNING', 'REPORTS'
  ) and permission_code in (
    'dashboard.view', 'student.view', 'attendance.view', 'assignment.view',
    'leave.view', 'leave.apply', 'warning.view', 'report.view'
  ) loop
    insert into public.role_permissions (role_id, permission_id, is_allowed, created_by, updated_by)
    values (role_student, perm_record.id, true, null, null)
    on conflict (role_id, permission_id) do update set
      is_allowed = excluded.is_allowed,
      updated_by = excluded.updated_by,
      updated_at = now();
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 22. Grants
-- ---------------------------------------------------------------------------

grant select, insert, update, delete on public.roles to authenticated;
grant select, insert, update, delete on public.permissions to authenticated;
grant select, insert, update, delete on public.role_permissions to authenticated;
grant select, insert, update, delete on public.user_permission_overrides to authenticated;
grant select, insert, update, delete on public.user_invitations to authenticated;
grant execute on function public.user_has_permission(uuid, text, uuid) to authenticated;
grant execute on function public.user_has_role(uuid, text, uuid) to authenticated;
grant execute on function public.can_manage_user_role(uuid, uuid, uuid, text) to authenticated;
grant execute on function public.is_only_university_admin(uuid, uuid) to authenticated;
