-- Seed system roles for new universities
-- Ensures university_admin, principal, hod, faculty, student roles exist
-- and have their default permissions configured.

create or replace function public.seed_system_roles(p_university_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role_id uuid;
begin
  -- Create system roles
  insert into public.roles (university_id, role_code, role_name, description, is_system_role, is_active)
  values
    (p_university_id, 'university_admin', 'University Admin', 'Full university-level management authority', true, true),
    (p_university_id, 'principal', 'Principal', 'College-level management authority', true, true),
    (p_university_id, 'hod', 'Head of Department', 'Department-level academic authority', true, true),
    (p_university_id, 'faculty', 'Faculty', 'Teaching staff with academic assignments', true, true),
    (p_university_id, 'student', 'Student', 'Enrolled student with academic records', true, true)
  on conflict (university_id, role_code) do nothing;

  -- Ensure HOD appointment permissions exist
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
  on conflict (module_name, permission_code) do nothing;

  -- University Admin: all HOD appointment permissions
  insert into public.role_permissions (role_id, permission_id, is_allowed)
  select r.id, p.id, true
  from public.roles r
  join public.permissions p on p.is_active
  where r.university_id = p_university_id
    and r.role_code = 'university_admin'
    and p.permission_code like 'hod_appointment.%'
  on conflict (role_id, permission_id) do nothing;

  -- Principal: view and recommend HOD appointments
  insert into public.role_permissions (role_id, permission_id, is_allowed)
  select r.id, p.id, true
  from public.roles r
  join public.permissions p
    on p.permission_code in ('hod_appointment.view', 'hod_appointment.recommend')
  where r.university_id = p_university_id
    and r.role_code = 'principal'
  on conflict (role_id, permission_id) do nothing;

  -- HOD: department-level permissions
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
  where r.university_id = p_university_id
    and r.role_code = 'hod'
  on conflict (role_id, permission_id) do nothing;

  -- Ensure HOD appointment settings exist
  insert into public.hod_appointment_settings (university_id, principal_approval_required)
  values (p_university_id, true)
  on conflict (university_id) do nothing;
end $$;

-- Run for any existing universities that might be missing roles
do $$ begin
  perform public.seed_system_roles(id) from public.universities;
exception when others then null; end $$;

-- Trigger function
create or replace function public.seed_system_roles_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$ begin
  perform public.seed_system_roles(new.id);
  return new;
end $$;

-- Trigger on universities insert
drop trigger if exists universities_seed_system_roles on public.universities;
create trigger universities_seed_system_roles
after insert on public.universities
for each row execute function public.seed_system_roles_trigger();

grant execute on function public.seed_system_roles(uuid) to service_role;
grant execute on function public.seed_system_roles_trigger() to service_role;