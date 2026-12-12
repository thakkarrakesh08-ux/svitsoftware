create extension if not exists btree_gist;

create table if not exists public.hod_appointment_settings (
  university_id uuid primary key references public.universities(id) on delete cascade,
  principal_approval_required boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.hod_appointments (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete restrict,
  college_id uuid not null,
  department_id uuid not null,
  faculty_profile_id uuid references public.faculty_profiles(id) on delete set null,
  user_id uuid not null references public.profiles(id) on delete restrict,
  appointment_type text not null check (
    appointment_type in ('regular', 'acting', 'in_charge', 'temporary')
  ),
  start_date date not null,
  end_date date,
  approval_status text not null default 'draft' check (
    approval_status in ('draft', 'pending_approval', 'active', 'completed', 'cancelled')
  ),
  principal_recommended_by uuid references auth.users(id) on delete set null,
  principal_recommended_at timestamptz,
  principal_recommendation_note text,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  appointment_order_number text,
  appointment_document_path text,
  is_primary boolean not null default true,
  cross_department_requested boolean not null default false,
  cross_department_approved boolean not null default false,
  cross_department_reason text,
  multiple_departments_authorized boolean not null default false,
  multiple_departments_reason text,
  overlap_exception_authorized boolean not null default false,
  overlap_exception_reason text,
  last_rejection_reason text,
  parent_appointment_id uuid references public.hod_appointments(id) on delete restrict,
  change_type text not null default 'appointment' check (
    change_type in ('appointment', 'renewal', 'transfer')
  ),
  user_role_assignment_id uuid unique references public.user_roles(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hod_appointments_college_scope_fkey
    foreign key (college_id, university_id)
    references public.colleges(id, university_id) on delete restrict,
  constraint hod_appointments_department_scope_fkey
    foreign key (department_id, college_id, university_id)
    references public.departments(id, college_id, university_id) on delete restrict,
  constraint hod_appointments_date_range_check
    check (end_date is null or end_date >= start_date),
  constraint hod_appointments_order_number_check
    check (appointment_order_number is null or length(btrim(appointment_order_number)) > 0),
  constraint hod_appointments_parent_change_check
    check ((parent_appointment_id is null and change_type = 'appointment') or parent_appointment_id is not null)
);

alter table public.user_roles
  add column if not exists hod_appointment_id uuid
    references public.hod_appointments(id) on delete restrict;

create index if not exists hod_appointments_scope_status_idx
  on public.hod_appointments(university_id, college_id, department_id, approval_status, start_date);
create index if not exists hod_appointments_user_history_idx
  on public.hod_appointments(user_id, start_date desc);
create unique index if not exists hod_appointments_order_number_idx
  on public.hod_appointments(university_id, appointment_order_number)
  where appointment_order_number is not null;
create index if not exists user_roles_hod_appointment_idx
  on public.user_roles(hod_appointment_id)
  where hod_appointment_id is not null;

alter table public.hod_appointments
  add constraint hod_appointments_active_primary_no_overlap
  exclude using gist (
    department_id with =,
    daterange(start_date, coalesce(end_date, 'infinity'::date), '[]') with &&
  )
  where (
    is_primary
    and approval_status = 'active'
    and not overlap_exception_authorized
  );

create table if not exists public.hod_appointment_audit_logs (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.hod_appointments(id) on delete restrict,
  university_id uuid not null references public.universities(id) on delete restrict,
  college_id uuid not null references public.colleges(id) on delete restrict,
  department_id uuid not null references public.departments(id) on delete restrict,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (
    action in (
      'created', 'edited', 'principal_recommended', 'approved', 'activated',
      'rejected', 'renewed', 'transferred', 'cancelled', 'completed', 'expired',
      'cross_department_approved', 'multiple_departments_authorized',
      'overlap_exception_authorized'
    )
  ),
  details jsonb not null default '{}'::jsonb,
  performed_at timestamptz not null default now()
);

create index if not exists hod_appointment_audit_history_idx
  on public.hod_appointment_audit_logs(appointment_id, performed_at desc);
create index if not exists hod_appointment_audit_scope_idx
  on public.hod_appointment_audit_logs(university_id, college_id, performed_at desc);

alter table public.hod_appointments enable row level security;
alter table public.hod_appointment_settings enable row level security;
alter table public.hod_appointment_audit_logs enable row level security;

drop policy if exists hod_appointments_read_scope on public.hod_appointments;
create policy hod_appointments_read_scope on public.hod_appointments
  for select to authenticated
  using (
    (
      public.current_user_role() = 'university_admin'
      and university_id = public.current_university_id()
      and public.user_has_permission(auth.uid(), 'hod_appointment.view', college_id)
    )
    or (
      public.current_user_role() = 'principal'
      and college_id = public.current_college_id()
      and public.user_has_permission(auth.uid(), 'hod_appointment.view', college_id)
    )
    or (
      user_id = auth.uid()
      and public.current_user_role() = 'hod'
      and department_id = public.current_department_id()
    )
  );

drop policy if exists hod_appointment_settings_read_admin on public.hod_appointment_settings;
create policy hod_appointment_settings_read_admin on public.hod_appointment_settings
  for select to authenticated
  using (
    university_id = public.current_university_id()
    and public.current_user_role() = 'university_admin'
    and public.user_has_permission(auth.uid(), 'hod_appointment.manage')
  );

drop policy if exists hod_appointment_audit_read_scope on public.hod_appointment_audit_logs;
create policy hod_appointment_audit_read_scope on public.hod_appointment_audit_logs
  for select to authenticated
  using (
    (
      public.current_user_role() = 'university_admin'
      and university_id = public.current_university_id()
      and public.user_has_permission(auth.uid(), 'hod_appointment.view', college_id)
    )
    or (
      public.current_user_role() = 'principal'
      and college_id = public.current_college_id()
      and public.user_has_permission(auth.uid(), 'hod_appointment.view', college_id)
    )
  );

revoke all on public.hod_appointments, public.hod_appointment_settings,
  public.hod_appointment_audit_logs from public, anon, authenticated;
grant select on public.hod_appointments, public.hod_appointment_settings,
  public.hod_appointment_audit_logs to authenticated;

create or replace function public.active_user_role_assignments()
returns setof public.user_roles
language sql
stable
security definer
set search_path = ''
as $$
  select ur.*
  from public.user_roles ur
  where ur.user_id = (select auth.uid())
    and ur.is_active
    and (ur.expires_at is null or ur.expires_at > now())
    and (ur.assigned_at is null or ur.assigned_at <= now())
    and (
      ur.role <> 'hod'
      or (
        ur.hod_appointment_id is null
        and exists (
          select 1
          from public.hod_appointments legacy_appointment
          where legacy_appointment.user_id = ur.user_id
            and legacy_appointment.department_id = ur.department_id
            and legacy_appointment.college_id = ur.college_id
            and legacy_appointment.approval_status = 'active'
            and legacy_appointment.start_date <= current_date
            and (legacy_appointment.end_date is null or legacy_appointment.end_date >= current_date)
        )
      )
      or exists (
        select 1
        from public.hod_appointments appointment
        where appointment.id = ur.hod_appointment_id
          and appointment.approval_status = 'active'
          and appointment.start_date <= current_date
          and (appointment.end_date is null or appointment.end_date >= current_date)
      )
    )
  order by ur.created_at
$$;

create or replace function public.current_user_role()
returns public.user_role_type
language sql
stable
security definer
set search_path = ''
as $$
  select ur.role
  from public.user_roles ur
  where ur.id = public.current_role_assignment_id()
    and ur.user_id = (select auth.uid())
    and ur.is_active
    and (ur.expires_at is null or ur.expires_at > now())
    and (ur.assigned_at is null or ur.assigned_at <= now())
    and (
      ur.role <> 'hod'
      or exists (
        select 1 from public.hod_appointments appointment
        where appointment.id = ur.hod_appointment_id
          and appointment.user_id = ur.user_id
          and appointment.approval_status = 'active'
          and appointment.start_date <= current_date
          and (appointment.end_date is null or appointment.end_date >= current_date)
      )
      or (
        ur.hod_appointment_id is null
        and exists (
          select 1 from public.hod_appointments legacy_appointment
          where legacy_appointment.user_id = ur.user_id
            and legacy_appointment.department_id = ur.department_id
            and legacy_appointment.college_id = ur.college_id
            and legacy_appointment.approval_status = 'active'
            and legacy_appointment.start_date <= current_date
            and (legacy_appointment.end_date is null or legacy_appointment.end_date >= current_date)
        )
      )
    )
$$;

create or replace function public.current_department_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select ur.department_id
  from public.user_roles ur
  where ur.id = public.current_role_assignment_id()
    and ur.user_id = (select auth.uid())
    and ur.is_active
    and (ur.expires_at is null or ur.expires_at > now())
    and (ur.assigned_at is null or ur.assigned_at <= now())
    and (
      ur.role <> 'hod'
      or exists (
        select 1 from public.hod_appointments appointment
        where appointment.id = ur.hod_appointment_id
          and appointment.user_id = ur.user_id
          and appointment.approval_status = 'active'
          and appointment.start_date <= current_date
          and (appointment.end_date is null or appointment.end_date >= current_date)
      )
      or (
        ur.hod_appointment_id is null
        and exists (
          select 1 from public.hod_appointments legacy_appointment
          where legacy_appointment.user_id = ur.user_id
            and legacy_appointment.department_id = ur.department_id
            and legacy_appointment.college_id = ur.college_id
            and legacy_appointment.approval_status = 'active'
            and legacy_appointment.start_date <= current_date
            and (legacy_appointment.end_date is null or legacy_appointment.end_date >= current_date)
        )
      )
    )
$$;

create or replace function public.current_college_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select ur.college_id
  from public.user_roles ur
  where ur.id = public.current_role_assignment_id()
    and ur.user_id = (select auth.uid())
    and ur.is_active
    and (ur.expires_at is null or ur.expires_at > now())
    and (ur.assigned_at is null or ur.assigned_at <= now())
    and (
      ur.role <> 'hod'
      or exists (
        select 1 from public.hod_appointments appointment
        where appointment.id = ur.hod_appointment_id
          and appointment.user_id = ur.user_id
          and appointment.approval_status = 'active'
          and appointment.start_date <= current_date
          and (appointment.end_date is null or appointment.end_date >= current_date)
      )
      or (
        ur.hod_appointment_id is null
        and exists (
          select 1 from public.hod_appointments legacy_appointment
          where legacy_appointment.user_id = ur.user_id
            and legacy_appointment.department_id = ur.department_id
            and legacy_appointment.college_id = ur.college_id
            and legacy_appointment.approval_status = 'active'
            and legacy_appointment.start_date <= current_date
            and (legacy_appointment.end_date is null or legacy_appointment.end_date >= current_date)
        )
      )
    )
$$;

create or replace function public.current_university_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select ur.university_id
  from public.user_roles ur
  where ur.id = public.current_role_assignment_id()
    and ur.user_id = (select auth.uid())
    and ur.is_active
    and (ur.expires_at is null or ur.expires_at > now())
    and (ur.assigned_at is null or ur.assigned_at <= now())
    and (
      ur.role <> 'hod'
      or exists (
        select 1 from public.hod_appointments appointment
        where appointment.id = ur.hod_appointment_id
          and appointment.user_id = ur.user_id
          and appointment.approval_status = 'active'
          and appointment.start_date <= current_date
          and (appointment.end_date is null or appointment.end_date >= current_date)
      )
      or (
        ur.hod_appointment_id is null
        and exists (
          select 1 from public.hod_appointments legacy_appointment
          where legacy_appointment.user_id = ur.user_id
            and legacy_appointment.department_id = ur.department_id
            and legacy_appointment.college_id = ur.college_id
            and legacy_appointment.approval_status = 'active'
            and legacy_appointment.start_date <= current_date
            and (legacy_appointment.end_date is null or legacy_appointment.end_date >= current_date)
        )
      )
    )
$$;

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
      and (ur.assigned_at is null or ur.assigned_at <= now())
      and (
        ur.role <> 'hod'
        or exists (
          select 1 from public.hod_appointments appointment
          where appointment.id = ur.hod_appointment_id
            and appointment.user_id = ur.user_id
            and appointment.approval_status = 'active'
            and appointment.start_date <= current_date
            and (appointment.end_date is null or appointment.end_date >= current_date)
        )
        or (
          ur.hod_appointment_id is null
          and exists (
            select 1 from public.hod_appointments legacy_appointment
            where legacy_appointment.user_id = ur.user_id
              and legacy_appointment.department_id = ur.department_id
              and legacy_appointment.college_id = ur.college_id
              and legacy_appointment.approval_status = 'active'
              and legacy_appointment.start_date <= current_date
              and (legacy_appointment.end_date is null or legacy_appointment.end_date >= current_date)
          )
        )
      )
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
  )
$$;

create or replace function public.expire_hod_appointments()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  expired_appointment record;
  expired_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  for expired_appointment in
    update public.hod_appointments
    set approval_status = 'completed',
        updated_by = (select auth.uid()),
        updated_at = now()
    where approval_status = 'active'
      and end_date is not null
      and end_date < current_date
    returning id, university_id, college_id, department_id, user_id, user_role_assignment_id, end_date
  loop
    if expired_appointment.user_role_assignment_id is not null then
      update public.user_roles
      set is_active = false,
          expires_at = least(
            coalesce(expires_at, (expired_appointment.end_date + 1)::timestamptz),
            (expired_appointment.end_date + 1)::timestamptz
          )
      where id = expired_appointment.user_role_assignment_id;
    end if;

    insert into public.hod_appointment_audit_logs (
      appointment_id, university_id, college_id, department_id, actor_id, action, details
    ) values (
      expired_appointment.id, expired_appointment.university_id, expired_appointment.college_id,
      expired_appointment.department_id, (select auth.uid()), 'expired',
      jsonb_build_object('end_date', expired_appointment.end_date)
    );
    expired_count := expired_count + 1;
  end loop;

  return expired_count;
end
$$;

create or replace function public.guard_hod_role_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  appointment public.hod_appointments%rowtype;
begin
  if tg_op = 'DELETE' then
    if old.role = 'hod' and old.hod_appointment_id is not null then
      raise exception 'HOD role assignments are historical records; cancel the appointment instead';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' and old.role = 'hod' and new.role <> 'hod' then
    raise exception 'HOD roles must be ended through the appointment workflow';
  end if;

  if new.role <> 'hod' then
    new.hod_appointment_id := null;
    return new;
  end if;

  if new.hod_appointment_id is null then
    raise exception 'HOD roles must be linked to an appointment';
  end if;

  select * into appointment
  from public.hod_appointments
  where id = new.hod_appointment_id;

  if not found
    or appointment.user_id <> new.user_id
    or appointment.university_id <> new.university_id
    or appointment.college_id <> new.college_id
    or appointment.department_id <> new.department_id
    or appointment.is_primary <> new.is_primary
  then
    raise exception 'HOD role assignment does not match its appointment';
  end if;

  if new.is_active and appointment.approval_status <> 'active' then
    raise exception 'HOD role assignment requires an approved active appointment';
  end if;

  if new.is_active
    and appointment.end_date is not null
    and appointment.end_date < current_date
  then
    raise exception 'HOD appointment is outside its effective dates';
  end if;

  return new;
end
$$;

drop trigger if exists user_roles_guard_hod_appointment on public.user_roles;
create trigger user_roles_guard_hod_appointment
  before insert or update or delete on public.user_roles
  for each row execute function public.guard_hod_role_assignment();

drop trigger if exists hod_appointments_audit_log on public.hod_appointments;
create trigger hod_appointments_audit_log
  after insert or update or delete on public.hod_appointments
  for each row execute function public.write_phase1_audit_log();

insert into public.hod_appointment_settings (university_id)
select id from public.universities
on conflict (university_id) do nothing;

insert into public.roles (university_id, role_code, role_name, description, is_system_role, is_active)
select u.id, 'university_admin', 'University Admin', 'Full university-level management authority', true, true
from public.universities u
on conflict (university_id, role_code) do nothing;
insert into public.roles (university_id, role_code, role_name, description, is_system_role, is_active)
select u.id, 'principal', 'Principal', 'College-level management authority', true, true
from public.universities u
on conflict (university_id, role_code) do nothing;
insert into public.roles (university_id, role_code, role_name, description, is_system_role, is_active)
select u.id, 'hod', 'Head of Department', 'Department-level academic authority', true, true
from public.universities u
on conflict (university_id, role_code) do nothing;

insert into public.permissions (permission_code, permission_name, module_name, description)
values
  ('hod_appointment.view', 'View HOD Appointments', 'HOD_APPOINTMENT', 'View scoped HOD appointment records and history'),
  ('hod_appointment.manage', 'Manage HOD Appointments', 'HOD_APPOINTMENT', 'Create, edit, approve, and manage HOD appointments'),
  ('hod_appointment.recommend', 'Recommend HOD Appointments', 'HOD_APPOINTMENT', 'Record Principal recommendation for HOD appointments'),
  ('department.dashboard.view', 'View Department Dashboard', 'DEPARTMENT', 'View authorized department dashboard metrics'),
  ('department.faculty.view', 'View Department Faculty', 'DEPARTMENT', 'View faculty within the assigned department'),
  ('department.students.view', 'View Department Students', 'DEPARTMENT', 'View students within the assigned department'),
  ('attendance.monitor', 'Monitor Department Attendance', 'ATTENDANCE', 'Monitor department attendance status and percentages'),
  ('attendance.correction.approve', 'Approve Attendance Corrections', 'ATTENDANCE', 'Approve attendance corrections within the assigned department'),
  ('warning.student.view', 'View Student Warnings', 'WARNING', 'View student warning records within the assigned department'),
  ('warning.faculty.view', 'View Faculty Warnings', 'WARNING', 'View faculty warning records within the assigned department'),
  ('assignment.monitor', 'Monitor Department Assignments', 'ASSIGNMENT', 'Monitor department assignments and overdue work'),
  ('faculty.leave.review', 'Review Faculty Leave', 'LEAVE', 'Review faculty leave within the assigned department'),
  ('proxy.manage', 'Manage Department Proxy', 'PROXY', 'Manage proxy lectures within the assigned department'),
  ('timetable.review', 'Review Department Timetable', 'TIMETABLE', 'Review timetable records within the assigned department'),
  ('lesson_plan.approve', 'Approve Department Lesson Plans', 'LESSON_PLAN', 'Review and approve department lesson plans'),
  ('academic_calendar.view', 'View Academic Calendar', 'ACADEMIC_CALENDAR', 'View the academic calendar for the assigned department'),
  ('department.report.view', 'View Department Reports', 'REPORTS', 'View scoped department reports')
on conflict (module_name, permission_code) do update set
  permission_name = excluded.permission_name,
  description = excluded.description,
  is_active = true,
  updated_at = now();

insert into public.role_permissions (role_id, permission_id, is_allowed)
select r.id, p.id, true
from public.roles r
join public.permissions p on p.is_active
where r.role_code = 'university_admin'
  and p.permission_code like 'hod_appointment.%'
on conflict (role_id, permission_id) do nothing;

insert into public.role_permissions (role_id, permission_id, is_allowed)
select r.id, p.id, true
from public.roles r
join public.permissions p
  on p.permission_code in ('hod_appointment.view', 'hod_appointment.recommend')
where r.role_code = 'principal'
on conflict (role_id, permission_id) do nothing;

insert into public.role_permissions (role_id, permission_id, is_allowed)
select r.id, p.id, true
from public.roles r
join public.permissions p
  on p.permission_code in (
    'hod_appointment.view',
    'department.dashboard.view', 'department.faculty.view', 'department.students.view',
    'attendance.monitor', 'attendance.correction.approve',
    'warning.student.view', 'warning.faculty.view',
    'assignment.create', 'assignment.monitor', 'faculty.leave.review', 'proxy.manage',
    'timetable.review', 'lesson_plan.approve', 'academic_calendar.view', 'department.report.view'
  )
where r.role_code = 'hod'
on conflict (role_id, permission_id) do nothing;

do $$
declare
  legacy_role record;
  appointment_id uuid;
begin
  for legacy_role in
    select ur.id, ur.user_id, ur.university_id, ur.college_id, ur.department_id,
           ur.is_active, ur.is_primary, ur.assigned_at, ur.assigned_by, ur.expires_at,
           (
             ur.is_primary
             and not (
               ur.is_active
               and exists (
                 select 1 from public.user_roles earlier
                 where earlier.role = 'hod'
                   and earlier.is_active
                   and earlier.is_primary
                   and earlier.university_id = ur.university_id
                   and earlier.department_id = ur.department_id
                   and (earlier.expires_at is null or earlier.expires_at > now())
                   and (coalesce(earlier.assigned_at, earlier.created_at), earlier.id)
                     < (coalesce(ur.assigned_at, ur.created_at), ur.id)
               )
             )
           ) as appointment_is_primary,
           fp.id as faculty_profile_id
    from public.user_roles ur
    left join public.faculty_profiles fp
      on fp.profile_id = ur.user_id
      and fp.university_id = ur.university_id
      and fp.college_id = ur.college_id
    where ur.role = 'hod'
      and ur.hod_appointment_id is null
  loop
    insert into public.hod_appointments (
      university_id, college_id, department_id, faculty_profile_id, user_id,
      appointment_type, start_date, end_date, approval_status, approved_by, approved_at,
      is_primary, user_role_assignment_id, created_by, created_at
    ) values (
      legacy_role.university_id, legacy_role.college_id, legacy_role.department_id,
      legacy_role.faculty_profile_id, legacy_role.user_id, 'regular',
      coalesce(legacy_role.assigned_at::date, current_date),
      case when legacy_role.expires_at is not null and legacy_role.expires_at::date < current_date
        then legacy_role.expires_at::date else null end,
      case when legacy_role.is_active
             and (legacy_role.expires_at is null or legacy_role.expires_at > now())
        then 'active' else 'completed' end,
      legacy_role.assigned_by, legacy_role.assigned_at, legacy_role.appointment_is_primary,
      legacy_role.id, legacy_role.assigned_by,
      coalesce(legacy_role.assigned_at, now())
    )
    returning id into appointment_id;

    update public.user_roles
    set hod_appointment_id = appointment_id,
        is_primary = legacy_role.appointment_is_primary,
        is_active = legacy_role.is_active
          and (legacy_role.expires_at is null or legacy_role.expires_at > now())
    where id = legacy_role.id;
  end loop;
end $$;

create or replace function public.create_hod_appointment(
  p_id uuid,
  p_university_id uuid,
  p_college_id uuid,
  p_department_id uuid,
  p_faculty_profile_id uuid,
  p_appointment_type text,
  p_start_date date,
  p_end_date date,
  p_is_primary boolean,
  p_appointment_order_number text,
  p_appointment_document_path text,
  p_approval_status text,
  p_cross_department_requested boolean,
  p_cross_department_reason text,
  p_parent_appointment_id uuid default null,
  p_change_type text default 'appointment'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_user_id uuid;
  target_college_id uuid;
begin
  if auth.uid() is null
    or public.current_user_role() <> 'university_admin'
    or public.current_university_id() is distinct from p_university_id
    or not public.user_has_permission(auth.uid(), 'hod_appointment.manage')
  then
    raise exception 'University Admin appointment permission required' using errcode = '42501';
  end if;

  if p_id is null
    or p_appointment_type not in ('regular', 'acting', 'in_charge', 'temporary')
    or p_approval_status not in ('draft', 'pending_approval')
    or p_change_type not in ('appointment', 'renewal', 'transfer')
    or (p_parent_appointment_id is null and p_change_type <> 'appointment')
    or (p_parent_appointment_id is not null and p_change_type = 'appointment')
    or (p_end_date is not null and p_end_date < p_start_date)
  then
    raise exception 'Invalid appointment details' using errcode = '23514';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_department_id::text, 0));

  if not exists (
    select 1 from public.departments d
    where d.id = p_department_id
      and d.college_id = p_college_id
      and d.university_id = p_university_id
      and d.is_active
  ) or not exists (
    select 1 from public.colleges c
    where c.id = p_college_id and c.university_id = p_university_id and c.is_active
  ) then
    raise exception 'Select an active department and college in this university' using errcode = '23503';
  end if;

  select fp.profile_id, fp.college_id
    into target_user_id, target_college_id
  from public.faculty_profiles fp
  join public.profiles profile
    on profile.id = fp.profile_id
   and profile.is_active
   and profile.account_status = 'active'
  where fp.id = p_faculty_profile_id
    and fp.university_id = p_university_id
    and fp.employment_status = 'Active'
    and fp.profile_id is not null
    and exists (
      select 1 from public.user_roles faculty_role
      where faculty_role.user_id = fp.profile_id
        and faculty_role.university_id = p_university_id
        and faculty_role.college_id = fp.college_id
        and faculty_role.role = 'faculty'
        and faculty_role.is_active
        and (faculty_role.expires_at is null or faculty_role.expires_at > now())
    );

  if target_user_id is null then
    raise exception 'Select an active Faculty account' using errcode = '23514';
  end if;

  if target_college_id <> p_college_id then
    raise exception 'The Faculty member must belong to the selected college' using errcode = '23514';
  end if;

  if not exists (
    select 1 from public.user_roles faculty_role
    where faculty_role.user_id = target_user_id
      and faculty_role.university_id = p_university_id
      and faculty_role.college_id = p_college_id
      and faculty_role.department_id = p_department_id
      and faculty_role.role = 'faculty'
      and faculty_role.is_active
      and (faculty_role.expires_at is null or faculty_role.expires_at > now())
  ) and (
    not p_cross_department_requested
    or nullif(btrim(coalesce(p_cross_department_reason, '')), '') is null
  ) then
    raise exception 'A cross-department appointment requires an explicit reason and University Admin approval'
      using errcode = '23514';
  end if;

  if p_parent_appointment_id is not null and not exists (
    select 1 from public.hod_appointments previous
    where previous.id = p_parent_appointment_id
      and previous.user_id = target_user_id
      and previous.university_id = p_university_id
      and previous.approval_status = 'active'
      and p_start_date > previous.start_date
  ) then
    raise exception 'Renewal or transfer must refer to an active prior appointment for this Faculty member'
      using errcode = '23514';
  end if;

  insert into public.hod_appointments (
    id, university_id, college_id, department_id, faculty_profile_id, user_id,
    appointment_type, start_date, end_date, approval_status, appointment_order_number,
    appointment_document_path, is_primary, cross_department_requested, cross_department_reason,
    parent_appointment_id, change_type, created_by, updated_by
  ) values (
    p_id, p_university_id, p_college_id, p_department_id, p_faculty_profile_id, target_user_id,
    p_appointment_type, p_start_date, p_end_date, p_approval_status,
    nullif(btrim(coalesce(p_appointment_order_number, '')), ''),
    nullif(btrim(coalesce(p_appointment_document_path, '')), ''),
    p_is_primary, p_cross_department_requested,
    nullif(btrim(coalesce(p_cross_department_reason, '')), ''),
    p_parent_appointment_id, p_change_type, auth.uid(), auth.uid()
  );

  insert into public.hod_appointment_audit_logs (
    appointment_id, university_id, college_id, department_id, actor_id, action, details
  ) values (
    p_id, p_university_id, p_college_id, p_department_id, auth.uid(), 'created',
    jsonb_build_object('approval_status', p_approval_status, 'change_type', p_change_type)
  );

  return p_id;
end
$$;

create or replace function public.update_hod_appointment(
  p_id uuid,
  p_appointment_type text,
  p_start_date date,
  p_end_date date,
  p_is_primary boolean,
  p_appointment_order_number text,
  p_appointment_document_path text,
  p_approval_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  appointment public.hod_appointments%rowtype;
begin
  if auth.uid() is null
    or public.current_user_role() <> 'university_admin'
    or not public.user_has_permission(auth.uid(), 'hod_appointment.manage')
  then
    raise exception 'University Admin appointment permission required' using errcode = '42501';
  end if;

  select * into appointment
  from public.hod_appointments
  where id = p_id and university_id = public.current_university_id()
  for update;
  if not found then raise exception 'Appointment not found' using errcode = 'P0002'; end if;
  if appointment.approval_status not in ('draft', 'pending_approval') then
    raise exception 'Only draft or pending appointments can be edited' using errcode = '23514';
  end if;
  if p_appointment_type not in ('regular', 'acting', 'in_charge', 'temporary')
    or p_approval_status not in ('draft', 'pending_approval')
    or (p_end_date is not null and p_end_date < p_start_date)
  then
    raise exception 'Invalid appointment details' using errcode = '23514';
  end if;

  update public.hod_appointments
  set appointment_type = p_appointment_type,
      start_date = p_start_date,
      end_date = p_end_date,
      is_primary = p_is_primary,
      appointment_order_number = nullif(btrim(coalesce(p_appointment_order_number, '')), ''),
      appointment_document_path = nullif(btrim(coalesce(p_appointment_document_path, '')), ''),
      approval_status = p_approval_status,
      principal_recommended_by = null,
      principal_recommended_at = null,
      principal_recommendation_note = null,
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_id;

  insert into public.hod_appointment_audit_logs (
    appointment_id, university_id, college_id, department_id, actor_id, action, details
  ) values (
    p_id, appointment.university_id, appointment.college_id, appointment.department_id,
    auth.uid(), 'edited', jsonb_build_object('approval_status', p_approval_status)
  );
end
$$;

create or replace function public.recommend_hod_appointment(
  p_id uuid,
  p_recommendation_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  appointment public.hod_appointments%rowtype;
begin
  if auth.uid() is null
    or public.current_user_role() <> 'principal'
    or not public.user_has_permission(auth.uid(), 'hod_appointment.recommend', public.current_college_id())
  then
    raise exception 'Principal recommendation permission required' using errcode = '42501';
  end if;

  select * into appointment
  from public.hod_appointments
  where id = p_id
    and college_id = public.current_college_id()
    and university_id = public.current_university_id()
  for update;
  if not found then raise exception 'Appointment not found in this college' using errcode = 'P0002'; end if;
  if appointment.approval_status <> 'pending_approval' then
    raise exception 'Only pending appointments can be recommended' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.hod_appointment_settings settings
    where settings.university_id = appointment.university_id
      and settings.principal_approval_required
  ) then
    raise exception 'Principal recommendation is not required for this university' using errcode = '23514';
  end if;
  if nullif(btrim(coalesce(p_recommendation_note, '')), '') is null then
    raise exception 'Enter a Principal recommendation' using errcode = '23514';
  end if;

  update public.hod_appointments
  set principal_recommended_by = auth.uid(),
      principal_recommended_at = now(),
      principal_recommendation_note = btrim(p_recommendation_note),
      last_rejection_reason = null,
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_id;

  insert into public.hod_appointment_audit_logs (
    appointment_id, university_id, college_id, department_id, actor_id, action, details
  ) values (
    p_id, appointment.university_id, appointment.college_id, appointment.department_id,
    auth.uid(), 'principal_recommended',
    jsonb_build_object('recommendation_note', btrim(p_recommendation_note))
  );
end
$$;

create or replace function public.approve_hod_appointment(
  p_id uuid,
  p_cross_department_approved boolean default false,
  p_cross_department_reason text default null,
  p_multiple_departments_authorized boolean default false,
  p_multiple_departments_reason text default null,
  p_overlap_exception_authorized boolean default false,
  p_overlap_exception_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  appointment public.hod_appointments%rowtype;
  principal_required boolean;
  active_faculty_department boolean;
  has_other_hod_department boolean;
  prior_appointment public.hod_appointments%rowtype;
  hod_role_id uuid;
  role_assignment_id uuid;
  overlap_record uuid;
begin
  if auth.uid() is null
    or public.current_user_role() <> 'university_admin'
    or not public.user_has_permission(auth.uid(), 'hod_appointment.manage')
  then
    raise exception 'University Admin appointment permission required' using errcode = '42501';
  end if;

  select * into appointment
  from public.hod_appointments
  where id = p_id and university_id = public.current_university_id()
  for update;
  if not found then raise exception 'Appointment not found' using errcode = 'P0002'; end if;
  if appointment.approval_status <> 'pending_approval' then
    raise exception 'Only pending appointments can be approved' using errcode = '23514';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(appointment.department_id::text, 0));

  select principal_approval_required into principal_required
  from public.hod_appointment_settings
  where university_id = appointment.university_id;
  if coalesce(principal_required, true) and appointment.principal_recommended_at is null then
    raise exception 'Principal recommendation is required before University Admin approval'
      using errcode = '23514';
  end if;

  if p_cross_department_approved and (
    not appointment.cross_department_requested
    or nullif(btrim(coalesce(p_cross_department_reason, '')), '') is null
  ) then
    raise exception 'A requested cross-department appointment requires an approval reason'
      using errcode = '23514';
  end if;

  select exists (
    select 1 from public.user_roles faculty_role
    where faculty_role.user_id = appointment.user_id
      and faculty_role.university_id = appointment.university_id
      and faculty_role.college_id = appointment.college_id
      and faculty_role.department_id = appointment.department_id
      and faculty_role.role = 'faculty'
      and faculty_role.is_active
      and (faculty_role.expires_at is null or faculty_role.expires_at > now())
  ) into active_faculty_department;
  if not active_faculty_department
    and (not appointment.cross_department_requested or not p_cross_department_approved)
  then
    raise exception 'This Faculty member needs explicit cross-department approval'
      using errcode = '23514';
  end if;

  select exists (
    select 1 from public.user_roles existing_hod
    where existing_hod.user_id = appointment.user_id
      and existing_hod.role = 'hod'
      and existing_hod.is_active
      and existing_hod.department_id <> appointment.department_id
      and existing_hod.hod_appointment_id is distinct from appointment.parent_appointment_id
      and (existing_hod.expires_at is null or existing_hod.expires_at > now())
      and exists (
        select 1 from public.hod_appointments existing_appointment
        where existing_appointment.id = existing_hod.hod_appointment_id
          and existing_appointment.approval_status = 'active'
          and daterange(existing_appointment.start_date, coalesce(existing_appointment.end_date, 'infinity'::date), '[]')
            && daterange(appointment.start_date, coalesce(appointment.end_date, 'infinity'::date), '[]')
      )
  ) into has_other_hod_department;

  if has_other_hod_department and (
    not p_multiple_departments_authorized
    or nullif(btrim(coalesce(p_multiple_departments_reason, '')), '') is null
  ) then
    raise exception 'An active HOD in another department requires explicit multi-department authorization'
      using errcode = '23514';
  end if;

  if appointment.parent_appointment_id is not null then
    select * into prior_appointment
    from public.hod_appointments
    where id = appointment.parent_appointment_id
    for update;
    if not found or prior_appointment.approval_status <> 'active' then
      raise exception 'The prior appointment is no longer active' using errcode = '23514';
    end if;

    update public.hod_appointments
    set end_date = appointment.start_date - 1,
        approval_status = case
          when appointment.start_date - 1 < current_date then 'completed'
          else 'active'
        end,
        updated_by = auth.uid(),
        updated_at = now()
    where id = appointment.parent_appointment_id
      and approval_status = 'active';

    update public.user_roles
    set expires_at = (appointment.start_date)::timestamptz,
        is_active = appointment.start_date > current_date
    where hod_appointment_id = appointment.parent_appointment_id;

    insert into public.hod_appointment_audit_logs (
      appointment_id, university_id, college_id, department_id, actor_id, action, details
    ) values (
      prior_appointment.id, prior_appointment.university_id,
      prior_appointment.college_id, prior_appointment.department_id, auth.uid(),
      case when appointment.change_type = 'transfer' then 'transferred' else 'renewed' end,
      jsonb_build_object('replacement_appointment_id', p_id, 'effective_date', appointment.start_date)
    );
  end if;

  if appointment.is_primary and not p_overlap_exception_authorized then
    select existing.id into overlap_record
    from public.hod_appointments existing
    where existing.department_id = appointment.department_id
      and existing.id <> appointment.id
      and existing.is_primary
      and existing.approval_status = 'active'
      and not existing.overlap_exception_authorized
      and daterange(existing.start_date, coalesce(existing.end_date, 'infinity'::date), '[]')
        && daterange(appointment.start_date, coalesce(appointment.end_date, 'infinity'::date), '[]')
    limit 1;
    if overlap_record is not null then
      raise exception 'A primary HOD appointment already overlaps this date range'
        using errcode = '23P01';
    end if;
  end if;

  if p_overlap_exception_authorized
    and nullif(btrim(coalesce(p_overlap_exception_reason, '')), '') is null
  then
    raise exception 'An overlap exception requires a reason' using errcode = '23514';
  end if;

  update public.hod_appointments
  set approval_status = 'active',
      approved_by = auth.uid(),
      approved_at = now(),
      cross_department_approved = p_cross_department_approved,
      cross_department_reason = case
        when p_cross_department_approved then btrim(coalesce(p_cross_department_reason, ''))
        else cross_department_reason
      end,
      multiple_departments_authorized = p_multiple_departments_authorized,
      multiple_departments_reason = case
        when p_multiple_departments_authorized then btrim(coalesce(p_multiple_departments_reason, ''))
        else null
      end,
      overlap_exception_authorized = p_overlap_exception_authorized,
      overlap_exception_reason = case
        when p_overlap_exception_authorized then btrim(coalesce(p_overlap_exception_reason, ''))
        else null
      end,
      last_rejection_reason = null,
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_id;

  select id into hod_role_id
  from public.roles
  where university_id = appointment.university_id and role_code = 'hod' and is_active;
  if hod_role_id is null then
    raise exception 'The University HOD role is not configured' using errcode = '23514';
  end if;

  insert into public.user_roles (
    user_id, university_id, college_id, department_id, role, role_id,
    is_active, is_primary, assigned_at, assigned_by, expires_at, hod_appointment_id
  ) values (
    appointment.user_id, appointment.university_id, appointment.college_id,
    appointment.department_id, 'hod', hod_role_id, true, appointment.is_primary,
    appointment.start_date::timestamptz, auth.uid(),
    case when appointment.end_date is null then null
      else (appointment.end_date + 1)::timestamptz end,
    appointment.id
  )
  on conflict (user_id, university_id, college_id, department_id, role_id)
  do update set
    is_active = true,
    is_primary = excluded.is_primary,
    assigned_at = excluded.assigned_at,
    assigned_by = excluded.assigned_by,
    expires_at = excluded.expires_at,
    hod_appointment_id = excluded.hod_appointment_id
  returning id into role_assignment_id;

  update public.hod_appointments
  set user_role_assignment_id = role_assignment_id,
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_id;

  insert into public.hod_appointment_audit_logs (
    appointment_id, university_id, college_id, department_id, actor_id, action, details
  ) values (
    p_id, appointment.university_id, appointment.college_id, appointment.department_id,
    auth.uid(), 'approved', jsonb_build_object('principal_recommended', appointment.principal_recommended_at is not null)
  );

  insert into public.hod_appointment_audit_logs (
    appointment_id, university_id, college_id, department_id, actor_id, action, details
  ) values (
    p_id, appointment.university_id, appointment.college_id, appointment.department_id,
    auth.uid(), 'activated', jsonb_build_object('role_assignment_id', role_assignment_id)
  );

  if p_cross_department_approved then
    insert into public.hod_appointment_audit_logs (
      appointment_id, university_id, college_id, department_id, actor_id, action, details
    ) values (
      p_id, appointment.university_id, appointment.college_id, appointment.department_id,
      auth.uid(), 'cross_department_approved',
      jsonb_build_object('reason', btrim(p_cross_department_reason))
    );
  end if;

  if p_multiple_departments_authorized then
    insert into public.hod_appointment_audit_logs (
      appointment_id, university_id, college_id, department_id, actor_id, action, details
    ) values (
      p_id, appointment.university_id, appointment.college_id, appointment.department_id,
      auth.uid(), 'multiple_departments_authorized',
      jsonb_build_object('reason', btrim(p_multiple_departments_reason))
    );
  end if;

  if p_overlap_exception_authorized then
    insert into public.hod_appointment_audit_logs (
      appointment_id, university_id, college_id, department_id, actor_id, action, details
    ) values (
      p_id, appointment.university_id, appointment.college_id, appointment.department_id,
      auth.uid(), 'overlap_exception_authorized',
      jsonb_build_object('reason', btrim(p_overlap_exception_reason))
    );
  end if;

  return role_assignment_id;
end
$$;

create or replace function public.reject_hod_appointment(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  appointment public.hod_appointments%rowtype;
begin
  if auth.uid() is null
    or public.current_user_role() <> 'university_admin'
    or not public.user_has_permission(auth.uid(), 'hod_appointment.manage')
  then
    raise exception 'University Admin appointment permission required' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'Enter a rejection reason' using errcode = '23514';
  end if;

  select * into appointment
  from public.hod_appointments
  where id = p_id and university_id = public.current_university_id()
  for update;
  if not found then raise exception 'Appointment not found' using errcode = 'P0002'; end if;
  if appointment.approval_status <> 'pending_approval' then
    raise exception 'Only pending appointments can be rejected' using errcode = '23514';
  end if;

  update public.hod_appointments
  set approval_status = 'draft',
      last_rejection_reason = btrim(p_reason),
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_id;

  insert into public.hod_appointment_audit_logs (
    appointment_id, university_id, college_id, department_id, actor_id, action, details
  ) values (
    p_id, appointment.university_id, appointment.college_id, appointment.department_id,
    auth.uid(), 'rejected', jsonb_build_object('reason', btrim(p_reason))
  );
end
$$;

create or replace function public.cancel_hod_appointment(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  appointment public.hod_appointments%rowtype;
begin
  if auth.uid() is null
    or public.current_user_role() <> 'university_admin'
    or not public.user_has_permission(auth.uid(), 'hod_appointment.manage')
  then
    raise exception 'University Admin appointment permission required' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'Enter a cancellation reason' using errcode = '23514';
  end if;

  select * into appointment
  from public.hod_appointments
  where id = p_id and university_id = public.current_university_id()
  for update;
  if not found then raise exception 'Appointment not found' using errcode = 'P0002'; end if;
  if appointment.approval_status in ('completed', 'cancelled') then
    raise exception 'Historical appointments cannot be changed' using errcode = '23514';
  end if;

  update public.hod_appointments
  set approval_status = 'cancelled',
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_id;
  update public.user_roles
  set is_active = false
  where hod_appointment_id = p_id;

  insert into public.hod_appointment_audit_logs (
    appointment_id, university_id, college_id, department_id, actor_id, action, details
  ) values (
    p_id, appointment.university_id, appointment.college_id, appointment.department_id,
    auth.uid(), 'cancelled', jsonb_build_object('reason', btrim(p_reason))
  );
end
$$;

create or replace function public.set_hod_appointment_policy(
  p_university_id uuid,
  p_principal_approval_required boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
    or public.current_user_role() <> 'university_admin'
    or public.current_university_id() is distinct from p_university_id
    or not public.user_has_permission(auth.uid(), 'hod_appointment.manage')
  then
    raise exception 'University Admin appointment permission required' using errcode = '42501';
  end if;

  insert into public.hod_appointment_settings (
    university_id, principal_approval_required, updated_by, updated_at
  ) values (
    p_university_id, p_principal_approval_required, auth.uid(), now()
  )
  on conflict (university_id) do update set
    principal_approval_required = excluded.principal_approval_required,
    updated_by = excluded.updated_by,
    updated_at = now();
end
$$;

revoke all on function public.active_user_role_assignments() from public, anon;
revoke all on function public.expire_hod_appointments() from public, anon;
revoke all on function public.create_hod_appointment(uuid, uuid, uuid, uuid, uuid, text, date, date, boolean, text, text, text, boolean, text, uuid, text) from public, anon;
revoke all on function public.update_hod_appointment(uuid, text, date, date, boolean, text, text, text) from public, anon;
revoke all on function public.recommend_hod_appointment(uuid, text) from public, anon;
revoke all on function public.approve_hod_appointment(uuid, boolean, text, boolean, text, boolean, text) from public, anon;
revoke all on function public.reject_hod_appointment(uuid, text) from public, anon;
revoke all on function public.cancel_hod_appointment(uuid, text) from public, anon;
revoke all on function public.set_hod_appointment_policy(uuid, boolean) from public, anon;
grant execute on function public.active_user_role_assignments() to authenticated;
grant execute on function public.expire_hod_appointments() to authenticated;
grant execute on function public.create_hod_appointment(uuid, uuid, uuid, uuid, uuid, text, date, date, boolean, text, text, text, boolean, text, uuid, text) to authenticated;
grant execute on function public.update_hod_appointment(uuid, text, date, date, boolean, text, text, text) to authenticated;
grant execute on function public.recommend_hod_appointment(uuid, text) to authenticated;
grant execute on function public.approve_hod_appointment(uuid, boolean, text, boolean, text, boolean, text) to authenticated;
grant execute on function public.reject_hod_appointment(uuid, text) to authenticated;
grant execute on function public.cancel_hod_appointment(uuid, text) to authenticated;
grant execute on function public.set_hod_appointment_policy(uuid, boolean) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'hod-appointment-orders',
  'hod-appointment-orders',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists hod_appointment_order_upload on storage.objects;
create policy hod_appointment_order_upload on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'hod-appointment-orders'
    and split_part(name, '/', 1) = public.current_university_id()::text
    and public.current_user_role() = 'university_admin'
    and public.user_has_permission(auth.uid(), 'hod_appointment.manage')
  );

drop policy if exists hod_appointment_order_read on storage.objects;
create policy hod_appointment_order_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'hod-appointment-orders'
    and (
      (
        public.current_user_role() = 'university_admin'
        and split_part(name, '/', 1) = public.current_university_id()::text
        and public.user_has_permission(auth.uid(), 'hod_appointment.view')
      )
      or exists (
        select 1 from public.hod_appointments appointment
        where appointment.appointment_document_path = storage.objects.name
          and (
            (
              public.current_user_role() = 'principal'
              and appointment.college_id = public.current_college_id()
              and public.user_has_permission(auth.uid(), 'hod_appointment.view', appointment.college_id)
            )
            or (
              appointment.user_id = auth.uid()
              and public.current_user_role() = 'hod'
              and appointment.department_id = public.current_department_id()
            )
          )
      )
    )
  );

drop policy if exists hod_appointment_order_manage on storage.objects;
create policy hod_appointment_order_manage on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'hod-appointment-orders'
    and split_part(name, '/', 1) = public.current_university_id()::text
    and public.current_user_role() = 'university_admin'
    and public.user_has_permission(auth.uid(), 'hod_appointment.manage')
  );
