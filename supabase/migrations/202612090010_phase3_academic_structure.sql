-- Phase 3: Dynamic academic structure management.
-- Incremental migration. It extends the existing departments/subjects tables and
-- adds programmes, branches, semesters, divisions, subject mappings, configurable
-- master options, validation, audit triggers and tenant-scoped RLS.

-- ---------------------------------------------------------------------------
-- 1. Extend existing core tables
-- ---------------------------------------------------------------------------

do $$
begin
  alter table public.academic_years
    add constraint academic_years_id_scope_key unique (id, college_id, university_id);
exception when others then null;
end $$;

alter table public.departments
  add column if not exists short_name text,
  add column if not exists description text,
  add column if not exists department_email text,
  add column if not exists contact_number text,
  add column if not exists hod_user_id uuid references public.profiles(id) on delete set null,
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists updated_by uuid references auth.users(id) on delete set null;

create unique index if not exists departments_college_code_ci_key
  on public.departments(college_id, upper(btrim(department_code)));
create index if not exists departments_college_active_idx
  on public.departments(college_id, is_active, department_name);
create index if not exists departments_hod_idx
  on public.departments(college_id, hod_user_id)
  where hod_user_id is not null;

do $$
begin
  alter table public.departments
    add constraint departments_name_length_check check (length(btrim(department_name)) between 1 and 160),
    add constraint departments_code_format_check check (department_code ~ '^[A-Za-z0-9._-]{1,32}$'),
    add constraint departments_email_check check (
      department_email is null or department_email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'
    );
exception when others then null;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Configurable academic master options
-- ---------------------------------------------------------------------------

create table if not exists public.academic_master_options (
  id uuid primary key default gen_random_uuid(),
  university_id uuid references public.universities(id) on delete cascade,
  category text not null check (category in (
    'programme_type', 'qualification_level', 'subject_type', 'semester_level', 'elective_category'
  )),
  code text not null,
  label text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null
);

create unique index if not exists academic_master_options_scope_key
  on public.academic_master_options(
    coalesce(university_id, '00000000-0000-0000-0000-000000000000'::uuid),
    category,
    lower(btrim(code))
  );
create index if not exists academic_master_options_category_idx
  on public.academic_master_options(category, sort_order, label);

insert into public.academic_master_options (university_id, category, code, label, sort_order)
values
  (null, 'programme_type', 'Engineering', 'Engineering', 10),
  (null, 'programme_type', 'Management', 'Management', 20),
  (null, 'programme_type', 'Architecture', 'Architecture', 30),
  (null, 'programme_type', 'Diploma', 'Diploma', 40),
  (null, 'programme_type', 'Science', 'Science', 50),
  (null, 'programme_type', 'Commerce', 'Commerce', 60),
  (null, 'programme_type', 'Other', 'Other', 90),
  (null, 'qualification_level', 'Diploma', 'Diploma', 10),
  (null, 'qualification_level', 'Undergraduate', 'Undergraduate', 20),
  (null, 'qualification_level', 'Postgraduate', 'Postgraduate', 30),
  (null, 'qualification_level', 'Doctoral', 'Doctoral', 40),
  (null, 'qualification_level', 'Certificate', 'Certificate', 50),
  (null, 'subject_type', 'Theory', 'Theory', 10),
  (null, 'subject_type', 'Practical', 'Practical', 20),
  (null, 'subject_type', 'Tutorial', 'Tutorial', 30),
  (null, 'subject_type', 'Laboratory', 'Laboratory', 40),
  (null, 'subject_type', 'Project', 'Project', 50),
  (null, 'subject_type', 'Seminar', 'Seminar', 60),
  (null, 'subject_type', 'Other', 'Other', 90),
  (null, 'semester_level', 'Foundation', 'Foundation', 10),
  (null, 'semester_level', 'Intermediate', 'Intermediate', 20),
  (null, 'semester_level', 'Advanced', 'Advanced', 30),
  (null, 'elective_category', 'compulsory', 'Compulsory', 10),
  (null, 'elective_category', 'elective', 'Elective', 20),
  (null, 'elective_category', 'open_elective', 'Open Elective', 30),
  (null, 'elective_category', 'department_elective', 'Department Elective', 40)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 3. Programmes
-- ---------------------------------------------------------------------------

create table if not exists public.programmes (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id),
  college_id uuid not null,
  programme_code text not null,
  programme_name text not null,
  programme_type text not null,
  qualification_level text not null,
  duration_years numeric(4,1) not null,
  total_semesters smallint not null,
  regulatory_body text,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  constraint programmes_college_university_fkey
    foreign key (college_id, university_id) references public.colleges(id, university_id),
  constraint programmes_id_scope_key unique (id, college_id, university_id),
  constraint programmes_code_format_check check (programme_code ~ '^[A-Za-z0-9._-]{1,32}$'),
  constraint programmes_name_length_check check (length(btrim(programme_name)) between 1 and 200),
  constraint programmes_duration_check check (duration_years > 0 and duration_years <= 20),
  constraint programmes_semesters_check check (total_semesters between 1 and 24)
);
create unique index if not exists programmes_college_code_ci_key
  on public.programmes(college_id, upper(btrim(programme_code)));
create index if not exists programmes_college_active_idx
  on public.programmes(college_id, is_active, programme_name);
create index if not exists programmes_university_active_idx
  on public.programmes(university_id, is_active);

-- ---------------------------------------------------------------------------
-- 4. Branches
-- ---------------------------------------------------------------------------

create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id),
  college_id uuid not null,
  department_id uuid not null,
  programme_id uuid not null,
  branch_code text not null,
  branch_name text not null,
  short_name text,
  total_intake integer not null default 0,
  duration_years numeric(4,1) not null,
  total_semesters smallint not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  constraint branches_college_university_fkey
    foreign key (college_id, university_id) references public.colleges(id, university_id),
  constraint branches_department_scope_fkey
    foreign key (department_id, college_id, university_id)
    references public.departments(id, college_id, university_id),
  constraint branches_programme_scope_fkey
    foreign key (programme_id, college_id, university_id)
    references public.programmes(id, college_id, university_id),
  constraint branches_id_scope_key unique (id, college_id, university_id),
  constraint branches_code_format_check check (branch_code ~ '^[A-Za-z0-9._-]{1,32}$'),
  constraint branches_name_length_check check (length(btrim(branch_name)) between 1 and 200),
  constraint branches_intake_check check (total_intake >= 0),
  constraint branches_duration_check check (duration_years > 0 and duration_years <= 20),
  constraint branches_semesters_check check (total_semesters between 1 and 24)
);
create unique index if not exists branches_college_code_ci_key
  on public.branches(college_id, upper(btrim(branch_code)));
create index if not exists branches_college_department_idx
  on public.branches(college_id, department_id, is_active);
create index if not exists branches_programme_idx
  on public.branches(programme_id, is_active);

-- ---------------------------------------------------------------------------
-- 5. Semesters
-- ---------------------------------------------------------------------------

create table if not exists public.semesters (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id),
  college_id uuid not null,
  branch_id uuid not null,
  semester_number smallint not null,
  semester_name text not null,
  academic_level text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  constraint semesters_college_university_fkey
    foreign key (college_id, university_id) references public.colleges(id, university_id),
  constraint semesters_branch_scope_fkey
    foreign key (branch_id, college_id, university_id)
    references public.branches(id, college_id, university_id),
  constraint semesters_id_scope_key unique (id, college_id, university_id),
  constraint semesters_number_check check (semester_number between 1 and 24),
  constraint semesters_name_length_check check (length(btrim(semester_name)) between 1 and 120),
  constraint semesters_branch_number_key unique (branch_id, semester_number)
);
create index if not exists semesters_branch_active_idx
  on public.semesters(branch_id, is_active, semester_number);

-- ---------------------------------------------------------------------------
-- 6. Divisions
-- ---------------------------------------------------------------------------

create table if not exists public.divisions (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id),
  college_id uuid not null,
  branch_id uuid not null,
  semester_id uuid not null,
  academic_year_id uuid not null,
  division_code text not null,
  division_name text not null,
  capacity integer not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  constraint divisions_college_university_fkey
    foreign key (college_id, university_id) references public.colleges(id, university_id),
  constraint divisions_branch_scope_fkey
    foreign key (branch_id, college_id, university_id)
    references public.branches(id, college_id, university_id),
  constraint divisions_semester_scope_fkey
    foreign key (semester_id, college_id, university_id)
    references public.semesters(id, college_id, university_id),
  constraint divisions_academic_year_scope_fkey
    foreign key (academic_year_id, college_id, university_id)
    references public.academic_years(id, college_id, university_id),
  constraint divisions_id_scope_key unique (id, college_id, university_id),
  constraint divisions_code_format_check check (division_code ~ '^[A-Za-z0-9._-]{1,20}$'),
  constraint divisions_name_length_check check (length(btrim(division_name)) between 1 and 120),
  constraint divisions_capacity_check check (capacity > 0)
);
create unique index if not exists divisions_semester_year_code_ci_key
  on public.divisions(semester_id, academic_year_id, upper(btrim(division_code)));
create index if not exists divisions_branch_active_idx
  on public.divisions(branch_id, is_active, division_name);
create index if not exists divisions_academic_year_idx
  on public.divisions(academic_year_id, is_active);

-- ---------------------------------------------------------------------------
-- 7. Extend existing subjects table (do not recreate)
-- ---------------------------------------------------------------------------

alter table public.subjects
  add column if not exists university_id uuid,
  add column if not exists college_id uuid,
  add column if not exists subject_code text,
  add column if not exists subject_name text,
  add column if not exists short_name text,
  add column if not exists subject_type text not null default 'Theory',
  add column if not exists subject_category text not null default 'compulsory',
  add column if not exists elective_group text,
  add column if not exists credits numeric(5,1) not null default 0,
  add column if not exists lecture_hours numeric(5,1) not null default 0,
  add column if not exists tutorial_hours numeric(5,1) not null default 0,
  add column if not exists practical_hours numeric(5,1) not null default 0,
  add column if not exists total_hours numeric(6,1) not null default 0,
  add column if not exists description text,
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists updated_by uuid references auth.users(id) on delete set null;

update public.subjects s
set university_id = d.university_id,
    college_id = d.college_id,
    subject_code = upper(btrim(s.code)),
    subject_name = s.name,
    total_hours = 0
from public.departments d
where d.id = s.department_id
  and (s.university_id is null or s.college_id is null or s.subject_code is null or s.subject_name is null);

do $$
begin
  alter table public.subjects
    alter column university_id set not null,
    alter column college_id set not null,
    alter column subject_code set not null,
    alter column subject_name set not null;
exception when others then null;
end $$;

do $$
begin
  alter table public.subjects
    add constraint subjects_college_university_fkey
      foreign key (college_id, university_id) references public.colleges(id, university_id),
    add constraint subjects_department_scope_fkey
      foreign key (department_id, college_id, university_id)
      references public.departments(id, college_id, university_id),
    add constraint subjects_id_scope_key unique (id, college_id, university_id),
    add constraint subjects_code_format_check check (subject_code ~ '^[A-Za-z0-9._-]{1,32}$'),
    add constraint subjects_name_length_check check (length(btrim(subject_name)) between 1 and 200),
    add constraint subjects_type_length_check check (length(btrim(subject_type)) between 1 and 80),
    add constraint subjects_category_check check (
      subject_category in ('compulsory', 'elective', 'open_elective', 'department_elective')
    ),
    add constraint subjects_credits_check check (credits >= 0 and credits <= 100),
    add constraint subjects_hours_check check (
      lecture_hours >= 0 and tutorial_hours >= 0 and practical_hours >= 0 and total_hours >= 0
    );
exception when others then null;
end $$;

create unique index if not exists subjects_college_department_code_ci_key
  on public.subjects(college_id, department_id, upper(btrim(subject_code)));
create index if not exists subjects_college_active_idx
  on public.subjects(college_id, is_active, subject_name);
create index if not exists subjects_category_idx
  on public.subjects(college_id, subject_category, is_active);

-- ---------------------------------------------------------------------------
-- 8. Branch / semester subject mapping
-- ---------------------------------------------------------------------------

create table if not exists public.branch_subjects (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id),
  college_id uuid not null,
  branch_id uuid not null,
  semester_id uuid not null,
  subject_id uuid not null,
  subject_type text not null default 'Theory',
  is_elective boolean not null default false,
  elective_category text not null default 'compulsory',
  effective_from date not null default current_date,
  effective_to date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  constraint branch_subjects_college_university_fkey
    foreign key (college_id, university_id) references public.colleges(id, university_id),
  constraint branch_subjects_branch_scope_fkey
    foreign key (branch_id, college_id, university_id)
    references public.branches(id, college_id, university_id),
  constraint branch_subjects_semester_scope_fkey
    foreign key (semester_id, college_id, university_id)
    references public.semesters(id, college_id, university_id),
  constraint branch_subjects_subject_scope_fkey
    foreign key (subject_id, college_id, university_id)
    references public.subjects(id, college_id, university_id),
  constraint branch_subjects_id_scope_key unique (id, college_id, university_id),
  constraint branch_subjects_category_check check (
    elective_category in ('compulsory', 'elective', 'open_elective', 'department_elective')
  ),
  constraint branch_subjects_effective_dates_check check (
    effective_to is null or effective_to >= effective_from
  )
);
create unique index if not exists branch_subjects_period_key
  on public.branch_subjects(branch_id, semester_id, subject_id, effective_from);
create index if not exists branch_subjects_branch_semester_idx
  on public.branch_subjects(branch_id, semester_id, is_active);
create index if not exists branch_subjects_subject_idx
  on public.branch_subjects(subject_id, is_active);

-- ---------------------------------------------------------------------------
-- 9. Tenant-scoped helper functions (security definer, empty search_path)
-- ---------------------------------------------------------------------------

create or replace function public.college_is_active(target_college_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.colleges c
    where c.id = target_college_id and c.is_active
  )
$$;

create or replace function public.can_manage_academic_structure(
  target_university_id uuid,
  target_college_id uuid
)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce(
    public.current_user_role() = 'university_admin'
    and target_university_id = public.current_university_id()
    and exists (
      select 1 from public.colleges c
      where c.id = target_college_id and c.university_id = target_university_id
    ),
    false
  )
$$;

create or replace function public.can_read_academic_structure(
  target_university_id uuid,
  target_college_id uuid,
  target_department_id uuid default null
)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select case public.current_user_role()
    when 'university_admin' then
      target_university_id = public.current_university_id()
      and exists (
        select 1 from public.colleges c
        where c.id = target_college_id and c.university_id = target_university_id
      )
    when 'principal' then
      target_college_id = public.current_college_id()
      and exists (
        select 1 from public.colleges c
        where c.id = target_college_id and c.university_id = target_university_id
      )
    when 'hod' then
      target_college_id = public.current_college_id()
      and (target_department_id is null or target_department_id = public.current_department_id())
      and exists (
        select 1 from public.colleges c
        where c.id = target_college_id and c.university_id = target_university_id
      )
    when 'faculty' then
      target_college_id = public.current_college_id()
      and (target_department_id is null or target_department_id = public.current_department_id())
      and exists (
        select 1 from public.colleges c
        where c.id = target_college_id and c.university_id = target_university_id
      )
    when 'student' then
      target_college_id = public.current_college_id()
      and (
        target_department_id is null
        or exists (
          select 1
          from public.students s
          join public.classes c on c.id = s.class_id
          where s.profile_id = (select auth.uid())
            and s.is_active
            and c.department_id = target_department_id
        )
      )
      and exists (
        select 1 from public.colleges c
        where c.id = target_college_id and c.university_id = target_university_id
      )
    else false
  end
$$;

create or replace function public.can_read_academic_branch(target_branch_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((
    select public.can_read_academic_structure(b.university_id, b.college_id, b.department_id)
    from public.branches b
    where b.id = target_branch_id
  ), false)
$$;

-- ---------------------------------------------------------------------------
-- 10. Actor, timestamp and audit triggers
-- ---------------------------------------------------------------------------

drop trigger if exists departments_set_phase2_actor_fields on public.departments;
create trigger departments_set_phase2_actor_fields
  before insert or update on public.departments
  for each row execute function public.set_phase2_actor_fields();

drop trigger if exists subjects_set_phase2_actor_fields on public.subjects;
create trigger subjects_set_phase2_actor_fields
  before insert or update on public.subjects
  for each row execute function public.set_phase2_actor_fields();

drop trigger if exists subjects_touch_updated_at on public.subjects;
create trigger subjects_touch_updated_at
  before update on public.subjects
  for each row execute function public.touch_updated_at();

do $$
declare
  target_table text;
begin
  foreach target_table in array array[
    'academic_master_options', 'programmes', 'branches', 'semesters', 'divisions', 'branch_subjects'
  ] loop
    execute format('drop trigger if exists %I on public.%I', target_table || '_touch_updated_at', target_table);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.touch_updated_at()',
      target_table || '_touch_updated_at', target_table
    );
    execute format('drop trigger if exists %I on public.%I', target_table || '_set_phase2_actor_fields', target_table);
    execute format(
      'create trigger %I before insert or update on public.%I for each row execute function public.set_phase2_actor_fields()',
      target_table || '_set_phase2_actor_fields', target_table
    );
  end loop;
end
$$;

drop trigger if exists departments_audit_log on public.departments;
drop trigger if exists subjects_audit_log on public.subjects;
drop trigger if exists programmes_audit_log on public.programmes;
drop trigger if exists branches_audit_log on public.branches;
drop trigger if exists semesters_audit_log on public.semesters;
drop trigger if exists divisions_audit_log on public.divisions;
drop trigger if exists branch_subjects_audit_log on public.branch_subjects;

create trigger departments_audit_log
  after insert or update or delete on public.departments
  for each row execute function public.write_phase1_audit_log();
create trigger subjects_audit_log
  after insert or update or delete on public.subjects
  for each row execute function public.write_phase1_audit_log();
create trigger programmes_audit_log
  after insert or update or delete on public.programmes
  for each row execute function public.write_phase1_audit_log();
create trigger branches_audit_log
  after insert or update or delete on public.branches
  for each row execute function public.write_phase1_audit_log();
create trigger semesters_audit_log
  after insert or update or delete on public.semesters
  for each row execute function public.write_phase1_audit_log();
create trigger divisions_audit_log
  after insert or update or delete on public.divisions
  for each row execute function public.write_phase1_audit_log();
create trigger branch_subjects_audit_log
  after insert or update or delete on public.branch_subjects
  for each row execute function public.write_phase1_audit_log();

-- ---------------------------------------------------------------------------
-- 11. Department and HOD validation
-- ---------------------------------------------------------------------------

create or replace function public.validate_department_record()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  new.department_code := upper(btrim(new.department_code));
  if length(btrim(coalesce(new.department_name, ''))) = 0 then
    raise exception 'Department name is required' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' and not exists (
    select 1 from public.colleges c
    where c.id = new.college_id and c.university_id = new.university_id and c.is_active
  ) then
    raise exception 'New academic master records require an active college' using errcode = '23514';
  end if;
  if new.hod_user_id is not null and not exists (
    select 1
    from public.user_roles ur
    join public.profiles p on p.id = ur.user_id and p.is_active
    where ur.user_id = new.hod_user_id
      and ur.university_id = new.university_id
      and ur.college_id = new.college_id
      and ur.department_id = new.id
      and ur.role = 'hod'::public.user_role_type
      and ur.is_active
  ) then
    raise exception 'HOD must have an active HOD membership in this department and college'
      using errcode = '23514';
  end if;
  return new;
end
$$;

drop trigger if exists departments_validate_record on public.departments;
create trigger departments_validate_record
  before insert or update of university_id, college_id, department_code, department_name, hod_user_id
  on public.departments
  for each row execute function public.validate_department_record();

create or replace function public.clear_invalid_department_hod()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  membership_removed boolean := false;
begin
  if old.role = 'hod'::public.user_role_type and old.is_active then
    if tg_op = 'DELETE' then
      membership_removed := true;
    else
      membership_removed := (
        new.is_active is distinct from true
        or new.role is distinct from 'hod'::public.user_role_type
        or new.user_id is distinct from old.user_id
        or new.university_id is distinct from old.university_id
        or new.college_id is distinct from old.college_id
        or new.department_id is distinct from old.department_id
      );
    end if;
    if membership_removed and not exists (
      select 1 from public.user_roles ur
      where ur.user_id = old.user_id
        and ur.university_id = old.university_id
        and ur.college_id = old.college_id
        and ur.department_id = old.department_id
        and ur.role = 'hod'::public.user_role_type
        and ur.is_active
        and (tg_op = 'DELETE' or ur.id <> old.id)
    ) then
      update public.departments
      set hod_user_id = null
      where id = old.department_id
        and college_id = old.college_id
        and university_id = old.university_id
        and hod_user_id = old.user_id;
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$$;

drop trigger if exists user_roles_clear_invalid_department_hod on public.user_roles;
create trigger user_roles_clear_invalid_department_hod
  after update of user_id, university_id, college_id, department_id, role, is_active or delete
  on public.user_roles
  for each row execute function public.clear_invalid_department_hod();

-- ---------------------------------------------------------------------------
-- 12. Programme validation
-- ---------------------------------------------------------------------------

create or replace function public.validate_programme_record()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  new.programme_code := upper(btrim(new.programme_code));
  if tg_op = 'INSERT' and not exists (
    select 1 from public.colleges c
    where c.id = new.college_id and c.university_id = new.university_id and c.is_active
  ) then
    raise exception 'New academic master records require an active college' using errcode = '23514';
  end if;
  return new;
end
$$;

drop trigger if exists programmes_validate_record on public.programmes;
create trigger programmes_validate_record
  before insert or update of university_id, college_id, programme_code
  on public.programmes
  for each row execute function public.validate_programme_record();

-- ---------------------------------------------------------------------------
-- 13. Branch validation
-- ---------------------------------------------------------------------------

create or replace function public.validate_branch_record()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  new.branch_code := upper(btrim(new.branch_code));
  if tg_op = 'INSERT' then
    if not exists (
      select 1 from public.colleges c
      where c.id = new.college_id and c.university_id = new.university_id and c.is_active
    ) then
      raise exception 'New academic master records require an active college' using errcode = '23514';
    end if;
    if not exists (
      select 1 from public.departments d
      where d.id = new.department_id and d.college_id = new.college_id
        and d.university_id = new.university_id and d.is_active
    ) then
      raise exception 'Branch requires an active department in the same college' using errcode = '23514';
    end if;
    if not exists (
      select 1 from public.programmes p
      where p.id = new.programme_id and p.college_id = new.college_id
        and p.university_id = new.university_id and p.is_active
    ) then
      raise exception 'Branch programme must be active and belong to the same college' using errcode = '23514';
    end if;
  end if;
  return new;
end
$$;

drop trigger if exists branches_validate_record on public.branches;
create trigger branches_validate_record
  before insert or update of university_id, college_id, department_id, programme_id, branch_code
  on public.branches
  for each row execute function public.validate_branch_record();

-- ---------------------------------------------------------------------------
-- 14. Semester validation
-- ---------------------------------------------------------------------------

create or replace function public.validate_semester_record()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and not exists (
    select 1 from public.branches b
    where b.id = new.branch_id and b.college_id = new.college_id
      and b.university_id = new.university_id and b.is_active
  ) then
    raise exception 'Semester requires an active branch in the same college' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.branches b
    where b.id = new.branch_id and b.college_id = new.college_id
      and b.university_id = new.university_id
  ) then
    raise exception 'Semester branch must belong to the same college' using errcode = '23514';
  end if;
  new.semester_name := coalesce(nullif(btrim(new.semester_name), ''), 'Semester ' || new.semester_number::text);
  return new;
end
$$;

drop trigger if exists semesters_validate_record on public.semesters;
create trigger semesters_validate_record
  before insert or update of university_id, college_id, branch_id, semester_number, semester_name
  on public.semesters
  for each row execute function public.validate_semester_record();

-- ---------------------------------------------------------------------------
-- 15. Division validation
-- ---------------------------------------------------------------------------

create or replace function public.validate_division_record()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  new.division_code := upper(btrim(new.division_code));
  if tg_op = 'INSERT' and not exists (
    select 1 from public.branches b
    where b.id = new.branch_id and b.college_id = new.college_id
      and b.university_id = new.university_id and b.is_active
  ) then
    raise exception 'Division requires an active branch in the same college' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.semesters s
    where s.id = new.semester_id and s.branch_id = new.branch_id
      and s.college_id = new.college_id and s.university_id = new.university_id
  ) then
    raise exception 'Division semester must belong to the selected branch and college' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.academic_years ay
    where ay.id = new.academic_year_id and ay.college_id = new.college_id
      and ay.university_id = new.university_id
  ) then
    raise exception 'Division academic year must exist in the same college' using errcode = '23514';
  end if;
  return new;
end
$$;

drop trigger if exists divisions_validate_record on public.divisions;
create trigger divisions_validate_record
  before insert or update of university_id, college_id, branch_id, semester_id, academic_year_id, division_code
  on public.divisions
  for each row execute function public.validate_division_record();

-- ---------------------------------------------------------------------------
-- 16. Subject validation and legacy-field compatibility
-- ---------------------------------------------------------------------------

create or replace function public.validate_subject_record()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  parent_department public.departments%rowtype;
begin
  select * into parent_department
  from public.departments d
  where d.id = new.department_id;

  if parent_department.id is null then
    raise exception 'Subject department not found' using errcode = '23514';
  end if;

  new.university_id := parent_department.university_id;
  new.college_id := parent_department.college_id;
  if tg_op = 'INSERT' and not parent_department.is_active then
    raise exception 'Subject requires an active department' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' and not exists (
    select 1 from public.colleges c
    where c.id = new.college_id and c.university_id = new.university_id and c.is_active
  ) then
    raise exception 'New academic master records require an active college' using errcode = '23514';
  end if;

  new.subject_code := upper(btrim(coalesce(new.subject_code, new.code)));
  new.subject_name := coalesce(nullif(btrim(coalesce(new.subject_name, new.name, '')), ''), new.code);
  new.code := new.subject_code;
  new.name := new.subject_name;
  new.total_hours := coalesce(new.lecture_hours, 0) + coalesce(new.tutorial_hours, 0) + coalesce(new.practical_hours, 0);
  return new;
end
$$;

drop trigger if exists subjects_validate_record on public.subjects;
create trigger subjects_validate_record
  before insert or update of department_id, code, name, subject_code, subject_name, lecture_hours, tutorial_hours, practical_hours
  on public.subjects
  for each row execute function public.validate_subject_record();

-- ---------------------------------------------------------------------------
-- 17. Branch-subject mapping validation
-- ---------------------------------------------------------------------------

create or replace function public.validate_branch_subject_record()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  target_branch public.branches%rowtype;
  target_semester public.semesters%rowtype;
  target_subject public.subjects%rowtype;
begin
  select * into target_branch from public.branches b where b.id = new.branch_id;
  select * into target_semester from public.semesters s where s.id = new.semester_id;
  select * into target_subject from public.subjects s where s.id = new.subject_id;

  if target_branch.id is null or target_semester.id is null or target_subject.id is null then
    raise exception 'Branch, semester and subject must all exist' using errcode = '23514';
  end if;
  if target_branch.college_id <> new.college_id or target_branch.university_id <> new.university_id
     or target_semester.college_id <> new.college_id or target_semester.university_id <> new.university_id
     or target_subject.college_id <> new.college_id or target_subject.university_id <> new.university_id then
    raise exception 'Branch, semester and subject must belong to the same college' using errcode = '23514';
  end if;
  if target_semester.branch_id <> new.branch_id then
    raise exception 'Semester must belong to the selected branch' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' and not (
    target_branch.is_active and target_semester.is_active and target_subject.is_active
    and exists (
      select 1 from public.colleges c
      where c.id = new.college_id and c.university_id = new.university_id and c.is_active
    )
  ) then
    raise exception 'New subject mappings require active parents and an active college' using errcode = '23514';
  end if;
  if new.effective_from is null then
    new.effective_from := current_date;
  end if;
  if new.effective_to is not null and new.effective_to < new.effective_from then
    raise exception 'Effective end date cannot be before the start date' using errcode = '23514';
  end if;
  if exists (
    select 1
    from public.branch_subjects bs
    where bs.branch_id = new.branch_id
      and bs.semester_id = new.semester_id
      and bs.subject_id = new.subject_id
      and bs.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
      and daterange(
        bs.effective_from,
        coalesce(bs.effective_to, 'infinity'::date),
        '[]'
      ) && daterange(
        new.effective_from,
        coalesce(new.effective_to, 'infinity'::date),
        '[]'
      )
  ) then
    raise exception 'This subject is already mapped to the branch and semester for an overlapping period'
      using errcode = '23P01';
  end if;
  return new;
end
$$;

drop trigger if exists branch_subjects_validate_record on public.branch_subjects;
create trigger branch_subjects_validate_record
  before insert or update of university_id, college_id, branch_id, semester_id, subject_id,
    effective_from, effective_to, is_active
  on public.branch_subjects
  for each row execute function public.validate_branch_subject_record();

-- ---------------------------------------------------------------------------
-- 18. Enable RLS and define policies
-- ---------------------------------------------------------------------------

alter table public.departments disable row level security;
alter table public.departments enable row level security;
alter table public.programmes disable row level security;
alter table public.programmes enable row level security;
alter table public.branches disable row level security;
alter table public.branches enable row level security;
alter table public.semesters disable row level security;
alter table public.semesters enable row level security;
alter table public.divisions disable row level security;
alter table public.divisions enable row level security;
alter table public.subjects disable row level security;
alter table public.subjects enable row level security;
alter table public.branch_subjects disable row level security;
alter table public.branch_subjects enable row level security;
alter table public.academic_master_options disable row level security;
alter table public.academic_master_options enable row level security;

-- Departments: existing read policy remains scoped by can_access_department.
drop policy if exists departments_manage_scope on public.departments;
drop policy if exists departments_manage_scope on public.departments;
create policy departments_manage_scope on public.departments
  for all to authenticated
  using (public.can_manage_academic_structure(university_id, college_id))
  with check (public.can_manage_academic_structure(university_id, college_id));

drop policy if exists programmes_read_scope on public.programmes;
drop policy if exists programmes_read_scope on public.programmes;
create policy programmes_read_scope on public.programmes
  for select to authenticated
  using (public.can_read_academic_structure(university_id, college_id, null));
drop policy if exists programmes_manage_scope on public.programmes;
drop policy if exists programmes_manage_scope on public.programmes;
create policy programmes_manage_scope on public.programmes
  for all to authenticated
  using (public.can_manage_academic_structure(university_id, college_id))
  with check (public.can_manage_academic_structure(university_id, college_id));

drop policy if exists branches_read_scope on public.branches;
drop policy if exists branches_read_scope on public.branches;
create policy branches_read_scope on public.branches
  for select to authenticated
  using (public.can_read_academic_structure(university_id, college_id, department_id));
drop policy if exists branches_manage_scope on public.branches;
drop policy if exists branches_manage_scope on public.branches;
create policy branches_manage_scope on public.branches
  for all to authenticated
  using (public.can_manage_academic_structure(university_id, college_id))
  with check (public.can_manage_academic_structure(university_id, college_id));

drop policy if exists semesters_read_scope on public.semesters;
drop policy if exists semesters_read_scope on public.semesters;
create policy semesters_read_scope on public.semesters
  for select to authenticated
  using (public.can_read_academic_branch(branch_id));
drop policy if exists semesters_manage_scope on public.semesters;
drop policy if exists semesters_manage_scope on public.semesters;
create policy semesters_manage_scope on public.semesters
  for all to authenticated
  using (public.can_manage_academic_structure(university_id, college_id))
  with check (public.can_manage_academic_structure(university_id, college_id));

drop policy if exists divisions_read_scope on public.divisions;
drop policy if exists divisions_read_scope on public.divisions;
create policy divisions_read_scope on public.divisions
  for select to authenticated
  using (public.can_read_academic_branch(branch_id));
drop policy if exists divisions_manage_scope on public.divisions;
drop policy if exists divisions_manage_scope on public.divisions;
create policy divisions_manage_scope on public.divisions
  for all to authenticated
  using (public.can_manage_academic_structure(university_id, college_id))
  with check (public.can_manage_academic_structure(university_id, college_id));

-- Subjects read scope is broadened to department/college academic structure;
-- HOD/Principal/Faculty are read-only for Phase 3 masters.
drop policy if exists subjects_read_scope on public.subjects;
drop policy if exists subjects_read_scope on public.subjects;
create policy subjects_read_scope on public.subjects
  for select to authenticated
  using (public.can_read_academic_structure(university_id, college_id, department_id));
drop policy if exists subjects_manage_scope on public.subjects;
drop policy if exists subjects_manage_scope on public.subjects;
create policy subjects_manage_scope on public.subjects
  for all to authenticated
  using (public.can_manage_academic_structure(university_id, college_id))
  with check (public.can_manage_academic_structure(university_id, college_id));

drop policy if exists branch_subjects_read_scope on public.branch_subjects;
drop policy if exists branch_subjects_read_scope on public.branch_subjects;
create policy branch_subjects_read_scope on public.branch_subjects
  for select to authenticated
  using (public.can_read_academic_branch(branch_id));
drop policy if exists branch_subjects_manage_scope on public.branch_subjects;
drop policy if exists branch_subjects_manage_scope on public.branch_subjects;
create policy branch_subjects_manage_scope on public.branch_subjects
  for all to authenticated
  using (public.can_manage_academic_structure(university_id, college_id))
  with check (public.can_manage_academic_structure(university_id, college_id));

drop policy if exists academic_master_options_read_scope on public.academic_master_options;
drop policy if exists academic_master_options_read_scope on public.academic_master_options;
create policy academic_master_options_read_scope on public.academic_master_options
  for select to authenticated
  using (university_id is null or university_id = public.current_university_id());
drop policy if exists academic_master_options_manage_scope on public.academic_master_options;
drop policy if exists academic_master_options_manage_scope on public.academic_master_options;
create policy academic_master_options_manage_scope on public.academic_master_options
  for all to authenticated
  using (
    public.current_user_role() = 'university_admin'
    and university_id = public.current_university_id()
  )
  with check (
    public.current_user_role() = 'university_admin'
    and university_id = public.current_university_id()
  );

grant select on public.programmes, public.branches, public.semesters, public.divisions,
  public.branch_subjects, public.academic_master_options to authenticated;
grant insert, update, delete on public.programmes, public.branches, public.semesters,
  public.divisions, public.branch_subjects, public.academic_master_options to authenticated;
grant execute on function public.college_is_active(uuid) to authenticated;
grant execute on function public.can_manage_academic_structure(uuid, uuid) to authenticated;
grant execute on function public.can_read_academic_structure(uuid, uuid, uuid) to authenticated;
grant execute on function public.can_read_academic_branch(uuid) to authenticated;

revoke all on function public.validate_department_record() from public;
revoke all on function public.clear_invalid_department_hod() from public;
revoke all on function public.validate_programme_record() from public;
revoke all on function public.validate_branch_record() from public;
revoke all on function public.validate_semester_record() from public;
revoke all on function public.validate_division_record() from public;
revoke all on function public.validate_subject_record() from public;
revoke all on function public.validate_branch_subject_record() from public;

-- ---------------------------------------------------------------------------
-- 19. Transaction-safe bulk import RPC
-- ---------------------------------------------------------------------------

create or replace function public.import_academic_rows(p_entity text, p_rows jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  item jsonb;
  inserted_count integer := 0;
  scoped_university uuid;
begin
  if public.current_user_role() is distinct from 'university_admin'::public.user_role_type then
    raise exception 'Only a University Super Admin can import academic data' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'Import rows must be a JSON array' using errcode = '22023';
  end if;
  scoped_university := public.current_university_id();
  if scoped_university is null then
    raise exception 'No active university scope' using errcode = '42501';
  end if;

  for item in select value from jsonb_array_elements(p_rows) loop
    if (item ->> 'college_id') is null or not exists (
      select 1 from public.colleges c
      where c.id = (item ->> 'college_id')::uuid and c.university_id = scoped_university
    ) then
      raise exception 'Import row references a college outside the current university' using errcode = '42501';
    end if;

    if p_entity = 'departments' then
      insert into public.departments (
        university_id, college_id, department_code, department_name, short_name,
        description, department_email, contact_number, hod_user_id, is_active
      ) values (
        scoped_university, (item ->> 'college_id')::uuid, item ->> 'department_code',
        item ->> 'department_name', nullif(item ->> 'short_name', ''),
        nullif(item ->> 'description', ''), nullif(item ->> 'department_email', ''),
        nullif(item ->> 'contact_number', ''), nullif(item ->> 'hod_user_id', '')::uuid,
        coalesce((item ->> 'is_active')::boolean, true)
      );
    elsif p_entity = 'programmes' then
      insert into public.programmes (
        university_id, college_id, programme_code, programme_name, programme_type,
        qualification_level, duration_years, total_semesters, regulatory_body,
        description, is_active
      ) values (
        scoped_university, (item ->> 'college_id')::uuid, item ->> 'programme_code',
        item ->> 'programme_name', item ->> 'programme_type', item ->> 'qualification_level',
        (item ->> 'duration_years')::numeric, (item ->> 'total_semesters')::smallint,
        nullif(item ->> 'regulatory_body', ''), nullif(item ->> 'description', ''),
        coalesce((item ->> 'is_active')::boolean, true)
      );
    elsif p_entity = 'branches' then
      insert into public.branches (
        university_id, college_id, department_id, programme_id, branch_code,
        branch_name, short_name, total_intake, duration_years, total_semesters, is_active
      ) values (
        scoped_university, (item ->> 'college_id')::uuid, (item ->> 'department_id')::uuid,
        (item ->> 'programme_id')::uuid, item ->> 'branch_code', item ->> 'branch_name',
        nullif(item ->> 'short_name', ''), coalesce((item ->> 'total_intake')::integer, 0),
        (item ->> 'duration_years')::numeric, (item ->> 'total_semesters')::smallint,
        coalesce((item ->> 'is_active')::boolean, true)
      );
    elsif p_entity = 'semesters' then
      insert into public.semesters (
        university_id, college_id, branch_id, semester_number, semester_name,
        academic_level, is_active
      ) values (
        scoped_university, (item ->> 'college_id')::uuid, (item ->> 'branch_id')::uuid,
        (item ->> 'semester_number')::smallint, item ->> 'semester_name',
        nullif(item ->> 'academic_level', ''), coalesce((item ->> 'is_active')::boolean, true)
      );
    elsif p_entity = 'divisions' then
      insert into public.divisions (
        university_id, college_id, branch_id, semester_id, academic_year_id,
        division_code, division_name, capacity, is_active
      ) values (
        scoped_university, (item ->> 'college_id')::uuid, (item ->> 'branch_id')::uuid,
        (item ->> 'semester_id')::uuid, (item ->> 'academic_year_id')::uuid,
        item ->> 'division_code', item ->> 'division_name', (item ->> 'capacity')::integer,
        coalesce((item ->> 'is_active')::boolean, true)
      );
    elsif p_entity = 'subjects' then
      insert into public.subjects (
        university_id, college_id, department_id, subject_code, subject_name, short_name,
        subject_type, subject_category, elective_group, credits, lecture_hours,
        tutorial_hours, practical_hours, description, is_active
      ) values (
        scoped_university, (item ->> 'college_id')::uuid, (item ->> 'department_id')::uuid,
        item ->> 'subject_code', item ->> 'subject_name', nullif(item ->> 'short_name', ''),
        coalesce(nullif(item ->> 'subject_type', ''), 'Theory'),
        coalesce(nullif(item ->> 'subject_category', ''), 'compulsory'),
        nullif(item ->> 'elective_group', ''), coalesce((item ->> 'credits')::numeric, 0),
        coalesce((item ->> 'lecture_hours')::numeric, 0),
        coalesce((item ->> 'tutorial_hours')::numeric, 0),
        coalesce((item ->> 'practical_hours')::numeric, 0),
        nullif(item ->> 'description', ''), coalesce((item ->> 'is_active')::boolean, true)
      );
    elsif p_entity = 'branch_subjects' then
      insert into public.branch_subjects (
        university_id, college_id, branch_id, semester_id, subject_id, subject_type,
        is_elective, elective_category, effective_from, effective_to, is_active
      ) values (
        scoped_university, (item ->> 'college_id')::uuid, (item ->> 'branch_id')::uuid,
        (item ->> 'semester_id')::uuid, (item ->> 'subject_id')::uuid,
        coalesce(nullif(item ->> 'subject_type', ''), 'Theory'),
        coalesce((item ->> 'is_elective')::boolean, false),
        coalesce(nullif(item ->> 'elective_category', ''), 'compulsory'),
        coalesce((item ->> 'effective_from')::date, current_date),
        nullif(item ->> 'effective_to', '')::date,
        coalesce((item ->> 'is_active')::boolean, true)
      );
    else
      raise exception 'Unsupported import entity: %', p_entity using errcode = '22023';
    end if;
    inserted_count := inserted_count + 1;
  end loop;

  return jsonb_build_object(
    'entity', p_entity,
    'inserted', inserted_count,
    'transaction', 'all-or-nothing'
  );
end
$$;

revoke all on function public.import_academic_rows(text, jsonb) from public;
grant execute on function public.import_academic_rows(text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 20. Dashboard live counts
-- ---------------------------------------------------------------------------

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
    'total_programmes',
      (select count(*) from public.programmes p where p.university_id = scope.university_id),
    'total_branches',
      (select count(*) from public.branches b where b.university_id = scope.university_id),
    'total_semesters',
      (select count(*) from public.semesters s where s.university_id = scope.university_id),
    'total_divisions',
      (select count(*) from public.divisions dv where dv.university_id = scope.university_id),
    'total_subjects',
      (select count(*) from public.subjects sub where sub.university_id = scope.university_id),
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
            'programme_count', metrics.programme_count,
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
            (select count(*) from public.programmes p where p.college_id = c.id) as programme_count,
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

comment on table public.programmes is 'College-scoped programme master. Codes are unique case-insensitively within a college.';
comment on table public.branches is 'Department/programme-scoped branch master with tenant-isolated composite foreign keys.';
comment on table public.semesters is 'Dynamic semester master; counts are not assumed to be eight.';
comment on table public.divisions is 'Semester and academic-year-scoped divisions with positive capacity validation.';
comment on table public.branch_subjects is 'Historical, effective-dated branch/semester subject mappings. Overlaps are rejected by trigger.';
comment on function public.import_academic_rows(text, jsonb) is
  'Super Admin-only, all-or-nothing import used by the Phase 3 preview/import workflow.';
