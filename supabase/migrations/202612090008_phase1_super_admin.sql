alter table public.universities
  add column if not exists updated_at timestamptz not null default now();
alter table public.colleges
  add column if not exists updated_at timestamptz not null default now();
alter table public.departments
  add column if not exists updated_at timestamptz not null default now();
alter table public.profiles
  add column if not exists updated_at timestamptz not null default now();
alter table public.user_roles
  add column if not exists updated_at timestamptz not null default now();
alter table public.academic_years
  add column if not exists is_active boolean not null default true,
  add column if not exists updated_at timestamptz not null default now();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end
$$;

drop trigger if exists universities_touch_updated_at on public.universities;
create trigger universities_touch_updated_at
  before update on public.universities
  for each row execute function public.touch_updated_at();

drop trigger if exists colleges_touch_updated_at on public.colleges;
create trigger colleges_touch_updated_at
  before update on public.colleges
  for each row execute function public.touch_updated_at();

drop trigger if exists departments_touch_updated_at on public.departments;
create trigger departments_touch_updated_at
  before update on public.departments
  for each row execute function public.touch_updated_at();

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function public.touch_updated_at();

drop trigger if exists user_roles_touch_updated_at on public.user_roles;
create trigger user_roles_touch_updated_at
  before update on public.user_roles
  for each row execute function public.touch_updated_at();

drop trigger if exists academic_years_touch_updated_at on public.academic_years;
create trigger academic_years_touch_updated_at
  before update on public.academic_years
  for each row execute function public.touch_updated_at();

create index if not exists colleges_university_active_idx
  on public.colleges(university_id, is_active, college_name);
create index if not exists departments_university_college_active_idx
  on public.departments(university_id, college_id, is_active);
create index if not exists profiles_active_idx
  on public.profiles(is_active, id);
create index if not exists academic_years_university_college_idx
  on public.academic_years(university_id, college_id, is_active);

create or replace function public.current_user_role()
returns public.user_role_type
language sql
stable
security definer
set search_path = ''
as $$
  select ur.role
  from public.user_roles ur
  join public.profiles p on p.id = ur.user_id and p.is_active
  join public.universities u on u.id = ur.university_id and u.is_active
  where ur.id = public.current_role_assignment_id()
    and ur.user_id = (select auth.uid())
    and ur.is_active
$$;

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id),
  college_id uuid references public.colleges(id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null,
  entity_type text not null,
  entity_id uuid not null,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  changes jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_logs_university_created_idx
  on public.audit_logs(university_id, created_at desc);
create index if not exists audit_logs_college_created_idx
  on public.audit_logs(college_id, created_at desc);
create index if not exists audit_logs_actor_created_idx
  on public.audit_logs(actor_id, created_at desc);

create or replace function public.write_phase1_audit_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_data jsonb;
  before_data jsonb;
  after_data jsonb;
  target_university_id uuid;
  target_college_id uuid;
  target_entity_id uuid;
begin
  if tg_op = 'DELETE' then
    row_data := pg_catalog.to_jsonb(old);
    before_data := row_data;
    after_data := null;
  elsif tg_op = 'INSERT' then
    row_data := pg_catalog.to_jsonb(new);
    before_data := null;
    after_data := row_data;
  else
    row_data := pg_catalog.to_jsonb(new);
    before_data := pg_catalog.to_jsonb(old);
    after_data := row_data;
  end if;

  if tg_table_name = 'universities' then
    target_university_id := (row_data ->> 'id')::uuid;
  else
    target_university_id := nullif(row_data ->> 'university_id', '')::uuid;
  end if;

  if tg_table_name = 'colleges' then
    target_college_id := (row_data ->> 'id')::uuid;
  else
    target_college_id := nullif(row_data ->> 'college_id', '')::uuid;
  end if;

  if target_university_id is null and target_college_id is not null then
    select c.university_id
      into target_university_id
      from public.colleges c
      where c.id = target_college_id;
  end if;

  target_entity_id := coalesce(
    nullif(row_data ->> 'id', '')::uuid,
    nullif(row_data ->> 'profile_id', '')::uuid
  );

  if target_university_id is null or target_entity_id is null then
    raise exception 'Cannot determine tenant or entity for audit log'
      using errcode = '23514';
  end if;

  insert into public.audit_logs (
    university_id, college_id, actor_id, entity_type, entity_id, action, changes
  )
  values (
    target_university_id,
    target_college_id,
    (select auth.uid()),
    tg_table_name,
    target_entity_id,
    tg_op,
    pg_catalog.jsonb_build_object('before', before_data, 'after', after_data)
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$$;

drop trigger if exists universities_audit_log on public.universities;
create trigger universities_audit_log
  after insert or update or delete on public.universities
  for each row execute function public.write_phase1_audit_log();

drop trigger if exists colleges_audit_log on public.colleges;
create trigger colleges_audit_log
  after insert or update or delete on public.colleges
  for each row execute function public.write_phase1_audit_log();

drop trigger if exists departments_audit_log on public.departments;
create trigger departments_audit_log
  after insert or update or delete on public.departments
  for each row execute function public.write_phase1_audit_log();

drop trigger if exists user_roles_audit_log on public.user_roles;
create trigger user_roles_audit_log
  after insert or update or delete on public.user_roles
  for each row execute function public.write_phase1_audit_log();

drop trigger if exists academic_years_audit_log on public.academic_years;
create trigger academic_years_audit_log
  after insert or update or delete on public.academic_years
  for each row execute function public.write_phase1_audit_log();

create or replace function public.prevent_self_university_admin_assignment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.role = 'university_admin'::public.user_role_type
     and new.user_id = (select auth.uid()) then
    raise exception 'University admin memberships must be provisioned by a trusted administrator'
      using errcode = '42501';
  end if;
  return new;
end
$$;

drop trigger if exists user_roles_prevent_self_admin on public.user_roles;
create trigger user_roles_prevent_self_admin
  before insert or update of user_id, role on public.user_roles
  for each row execute function public.prevent_self_university_admin_assignment();

revoke all on function public.touch_updated_at() from public;
revoke all on function public.write_phase1_audit_log() from public;
revoke all on function public.prevent_self_university_admin_assignment() from public;
revoke all on function public.current_user_role() from public;
grant execute on function public.current_user_role() to authenticated;
revoke insert, update, delete on public.user_roles from public, anon, authenticated;

alter table public.audit_logs disable row level security;
alter table public.audit_logs enable row level security;
drop policy if exists audit_logs_read_university_admin on public.audit_logs;
drop policy if exists audit_logs_read_university_admin on public.audit_logs;
create policy audit_logs_read_university_admin on public.audit_logs
  for select to authenticated
  using (
    public.current_user_role() = 'university_admin'
    and university_id = public.current_university_id()
  );

revoke all on public.audit_logs from anon, authenticated;
grant select on public.audit_logs to authenticated;

create or replace function public.university_dashboard_summary()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'total_colleges',
      (select count(*) from public.colleges c where c.university_id = scope.university_id),
    'active_colleges',
      (select count(*) from public.colleges c
       where c.university_id = scope.university_id and c.is_active),
    'inactive_colleges',
      (select count(*) from public.colleges c
       where c.university_id = scope.university_id and not c.is_active),
    'total_departments',
      (select count(*) from public.departments d where d.university_id = scope.university_id),
    'total_faculty',
      (select count(distinct ur.user_id)
       from public.user_roles ur
       join public.profiles p on p.id = ur.user_id and p.is_active
       where ur.university_id = scope.university_id
         and ur.role = 'faculty'::public.user_role_type and ur.is_active),
    'total_students',
      (select count(*)
       from public.students s
       join public.classes cl on cl.id = s.class_id
       join public.departments d on d.id = cl.department_id
       where d.university_id = scope.university_id),
    'colleges',
      coalesce((
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'id', metrics.id,
            'college_name', metrics.college_name,
            'college_code', metrics.college_code,
            'is_active', metrics.is_active,
            'department_count', metrics.department_count,
            'faculty_count', metrics.faculty_count,
            'student_count', metrics.student_count
          ) order by metrics.college_name
        )
        from (
          select
            c.id,
            c.college_name,
            c.college_code,
            c.is_active,
            (select count(*) from public.departments d where d.college_id = c.id) as department_count,
            (select count(distinct ur.user_id)
             from public.user_roles ur
             join public.profiles p on p.id = ur.user_id and p.is_active
             where ur.university_id = c.university_id and ur.college_id = c.id
               and ur.role = 'faculty'::public.user_role_type and ur.is_active) as faculty_count,
            (select count(*)
             from public.students s
             join public.classes cl on cl.id = s.class_id
             join public.departments d on d.id = cl.department_id
             where d.college_id = c.id) as student_count
          from public.colleges c
          where c.university_id = scope.university_id
        ) metrics
      ), '[]'::jsonb),
    'notifications',
      coalesce((
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'id', latest.id,
            'title', latest.title,
            'message', latest.message,
            'created_at', latest.created_at
          ) order by latest.created_at desc
        )
        from (
          select n.id, n.title, n.message, n.created_at
          from public.notifications n
          join public.departments d on d.id = n.department_id
          where d.university_id = scope.university_id
          order by n.created_at desc
          limit 5
        ) latest
      ), '[]'::jsonb)
  )
  from (
    select public.current_university_id() as university_id
    where public.current_user_role() = 'university_admin'::public.user_role_type
  ) scope
$$;

revoke all on function public.university_dashboard_summary() from public;
grant execute on function public.university_dashboard_summary() to authenticated;

comment on function public.university_dashboard_summary() is
  'Returns live RLS-scoped counts, college overview, and notifications for the selected university admin membership.';
