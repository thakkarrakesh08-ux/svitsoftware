-- Phase 5: Dynamic Student Management.
-- Incremental migration. Extends the existing students table, adds addresses,
-- guardians, admissions, academic enrollments, documents and status history,
-- then adds secure RLS, storage buckets, transaction-safe workflows (promotion,
-- transfer, status changes, import) and report RPCs.
--
-- This migration never recreates existing master tables. It relies on the
-- university / college / academic-structure tables created in earlier phases.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Extend the existing students table (never recreate it)
-- ---------------------------------------------------------------------------

alter table public.students
  alter column class_id drop not null;

alter table public.students
  add column if not exists university_id uuid,
  add column if not exists college_id uuid,
  add column if not exists department_id uuid,
  add column if not exists programme_id uuid,
  add column if not exists branch_id uuid,
  add column if not exists current_semester_id uuid,
  add column if not exists current_division_id uuid,
  add column if not exists academic_year_id uuid,
  add column if not exists student_code text,
  add column if not exists date_of_birth date,
  add column if not exists gender text,
  add column if not exists blood_group text,
  add column if not exists category text,
  add column if not exists religion text,
  add column if not exists nationality text,
  add column if not exists aadhaar_number text,
  add column if not exists personal_email text,
  add column if not exists mobile_number text,
  add column if not exists alternate_mobile text,
  add column if not exists admission_date date,
  add column if not exists admission_year integer,
  add column if not exists status text not null default 'active',
  add column if not exists status_changed_at timestamptz not null default now(),
  add column if not exists photo_path text,
  add column if not exists remarks text,
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists updated_by uuid references auth.users(id) on delete set null,
  add column if not exists updated_at timestamptz not null default now();

-- Backfill tenant scope and admission year for legacy rows that used classes.
update public.students s
set department_id = d.id,
    college_id = d.college_id,
    university_id = d.university_id,
    admission_year = coalesce(s.admission_year, extract(year from s.created_at)::integer),
    status_changed_at = coalesce(s.status_changed_at, s.created_at)
from public.classes c
join public.departments d on d.id = c.department_id
where s.class_id = c.id
  and (
    s.department_id is null
    or s.college_id is null
    or s.university_id is null
    or s.admission_year is null
  );

update public.students
set admission_year = coalesce(admission_year, extract(year from created_at)::integer)
where admission_year is null;

create unique index if not exists students_college_code_ci_key
  on public.students(college_id, upper(btrim(student_code)))
  where student_code is not null;
create index if not exists students_university_status_idx
  on public.students(university_id, status, is_active);
create index if not exists students_college_status_idx
  on public.students(college_id, status, is_active);
create index if not exists students_department_idx
  on public.students(college_id, department_id, is_active);
create index if not exists students_branch_semester_idx
  on public.students(branch_id, current_semester_id, is_active);
create index if not exists students_division_idx
  on public.students(current_division_id, is_active);
create index if not exists students_name_search_idx
  on public.students using gin (to_tsvector('simple', coalesce(full_name, '') || ' ' || coalesce(student_code, '') || ' ' || coalesce(enrollment_number, '')));

do $$
begin
  alter table public.students
    add constraint students_college_university_fkey
      foreign key (college_id, university_id) references public.colleges(id, university_id),
    add constraint students_department_scope_fkey
      foreign key (department_id, college_id, university_id)
      references public.departments(id, college_id, university_id),
    add constraint students_programme_scope_fkey
      foreign key (programme_id, college_id, university_id)
      references public.programmes(id, college_id, university_id),
    add constraint students_branch_scope_fkey
      foreign key (branch_id, college_id, university_id)
      references public.branches(id, college_id, university_id),
    add constraint students_semester_scope_fkey
      foreign key (current_semester_id, college_id, university_id)
      references public.semesters(id, college_id, university_id),
    add constraint students_division_scope_fkey
      foreign key (current_division_id, college_id, university_id)
      references public.divisions(id, college_id, university_id),
    add constraint students_academic_year_scope_fkey
      foreign key (academic_year_id, college_id, university_id)
      references public.academic_years(id, college_id, university_id),
    add constraint students_id_scope_key unique (id, college_id, university_id),
    add constraint students_status_check check (
      status in ('active', 'inactive', 'graduated', 'withdrawn', 'suspended',
                 'transferred', 'dropped', 'alumni')
    ),
    add constraint students_gender_check check (
      gender is null or gender in ('male', 'female', 'other', 'prefer_not_to_say')
    ),
    add constraint students_admission_year_check check (
      admission_year is null or (admission_year between 1900 and 2200)
    );
exception when duplicate_object then null;
end $$;

-- Enforce student_code formats where present.
do $$
begin
  alter table public.students
    add constraint students_code_format_check check (
      student_code is null or student_code ~ '^[A-Za-z0-9._-]{2,40}$'
    ),
    add constraint students_roll_number_length_check check (
      length(btrim(roll_number)) between 1 and 40
    ),
    add constraint students_personal_email_check check (
      personal_email is null or personal_email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'
    );
exception when duplicate_object then null;
end $$;

drop trigger if exists students_touch_updated_at on public.students;
create trigger students_touch_updated_at
  before update on public.students
  for each row execute function public.touch_updated_at();

drop trigger if exists students_set_phase2_actor_fields on public.students;
create trigger students_set_phase2_actor_fields
  before insert or update on public.students
  for each row execute function public.set_phase2_actor_fields();

drop trigger if exists students_audit_log on public.students;
create trigger students_audit_log
  after insert or update or delete on public.students
  for each row execute function public.write_phase1_audit_log();

-- ---------------------------------------------------------------------------
-- 2. Student code generation
-- ---------------------------------------------------------------------------

create sequence if not exists public.student_code_seq;

create or replace function public.generate_student_code(p_college_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  college_code text;
begin
  select c.college_code into college_code
  from public.colleges c
  where c.id = p_college_id;

  if college_code is null then
    return null;
  end if;

  return upper(btrim(college_code)) || '-' || to_char(now(), 'YY') || '-' ||
    lpad(nextval('public.student_code_seq')::text, 5, '0');
end
$$;

-- ---------------------------------------------------------------------------
-- 3. Validation trigger for students
-- ---------------------------------------------------------------------------

create or replace function public.validate_student_record()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  branch_row public.branches%rowtype;
  semester_row public.semesters%rowtype;
  division_row public.divisions%rowtype;
  college_row public.colleges%rowtype;
  class_college uuid;
  class_university uuid;
  class_department uuid;
begin
  new.full_name := btrim(new.full_name);
  if new.full_name = '' then
    raise exception 'Student full name is required' using errcode = '23514';
  end if;
  new.roll_number := btrim(new.roll_number);
  new.enrollment_number := nullif(btrim(coalesce(new.enrollment_number, '')), '');
  new.student_code := nullif(upper(btrim(coalesce(new.student_code, ''))), '');

  -- Legacy integrations may only provide class_id. Derive scope when possible.
  if new.class_id is not null then
    select c.department_id, d.college_id, d.university_id
      into class_department, class_college, class_university
    from public.classes c
    join public.departments d on d.id = c.department_id
    where c.id = new.class_id;

    if class_college is not null then
      new.department_id := coalesce(new.department_id, class_department);
      new.college_id := coalesce(new.college_id, class_college);
      new.university_id := coalesce(new.university_id, class_university);
    end if;
  end if;

  if new.branch_id is not null then
    select * into branch_row from public.branches b where b.id = new.branch_id;
    if not found then
      raise exception 'Branch not found' using errcode = '23503';
    end if;
    new.college_id := coalesce(new.college_id, branch_row.college_id);
    new.university_id := coalesce(new.university_id, branch_row.university_id);
    new.department_id := coalesce(new.department_id, branch_row.department_id);
    new.programme_id := coalesce(new.programme_id, branch_row.programme_id);

    if new.college_id <> branch_row.college_id
       or new.department_id <> branch_row.department_id
       or new.programme_id <> branch_row.programme_id then
      raise exception 'Branch does not belong to the selected college, department and programme'
        using errcode = '23514';
    end if;
  end if;

  if new.current_semester_id is not null then
    select * into semester_row from public.semesters s where s.id = new.current_semester_id;
    if not found then
      raise exception 'Semester not found' using errcode = '23503';
    end if;
    new.college_id := coalesce(new.college_id, semester_row.college_id);
    new.university_id := coalesce(new.university_id, semester_row.university_id);
    new.branch_id := coalesce(new.branch_id, semester_row.branch_id);

    if new.college_id <> semester_row.college_id
       or new.branch_id <> semester_row.branch_id then
      raise exception 'Semester does not belong to the selected college and branch'
        using errcode = '23514';
    end if;
  end if;

  if new.current_division_id is not null then
    select * into division_row from public.divisions d where d.id = new.current_division_id;
    if not found then
      raise exception 'Division not found' using errcode = '23503';
    end if;
    new.college_id := coalesce(new.college_id, division_row.college_id);
    new.university_id := coalesce(new.university_id, division_row.university_id);
    new.branch_id := coalesce(new.branch_id, division_row.branch_id);
    new.current_semester_id := coalesce(new.current_semester_id, division_row.semester_id);
    new.academic_year_id := coalesce(new.academic_year_id, division_row.academic_year_id);

    if new.college_id <> division_row.college_id
       or new.branch_id <> division_row.branch_id
       or new.current_semester_id <> division_row.semester_id then
      raise exception 'Division does not belong to the selected college, branch and semester'
        using errcode = '23514';
    end if;
  end if;

  if new.college_id is null or new.university_id is null then
    raise exception 'Student must belong to a college and university' using errcode = '23514';
  end if;

  select * into college_row from public.colleges c
  where c.id = new.college_id and c.university_id = new.university_id;
  if not found then
    raise exception 'College does not belong to the selected university' using errcode = '23514';
  end if;

  if new.student_code is null then
    new.student_code := public.generate_student_code(new.college_id);
  end if;

  new.status := lower(btrim(new.status));
  if new.status = '' then
    new.status := 'active';
  end if;
  if new.status not in ('active', 'inactive', 'graduated', 'withdrawn', 'suspended',
                        'transferred', 'dropped', 'alumni') then
    raise exception 'Unsupported student status: %', new.status using errcode = '23514';
  end if;

  new.admission_year := coalesce(
    new.admission_year,
    extract(year from coalesce(new.admission_date, current_date))::integer
  );

  if tg_op = 'INSERT' then
    new.status_changed_at := coalesce(new.status_changed_at, now());
  elsif new.status is distinct from old.status then
    new.status_changed_at := now();
  else
    new.status_changed_at := old.status_changed_at;
  end if;

  return new;
end
$$;

drop trigger if exists students_validate_record on public.students;
create trigger students_validate_record
  before insert or update on public.students
  for each row execute function public.validate_student_record();

-- ---------------------------------------------------------------------------
-- 4. Student addresses
-- ---------------------------------------------------------------------------

create table if not exists public.student_addresses (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  university_id uuid not null,
  college_id uuid not null,
  address_type text not null default 'permanent'
    check (address_type in ('permanent', 'current', 'guardian', 'correspondence')),
  address_line_1 text not null,
  address_line_2 text,
  city text not null,
  district text,
  state text not null,
  country text not null default 'India',
  pin_code text,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  constraint student_addresses_student_type_key unique (student_id, address_type),
  constraint student_addresses_line1_length_check check (length(btrim(address_line_1)) between 1 and 250),
  constraint student_addresses_city_length_check check (length(btrim(city)) between 1 and 120),
  constraint student_addresses_state_length_check check (length(btrim(state)) between 1 and 120),
  constraint student_addresses_pin_check check (pin_code is null or pin_code ~ '^[A-Za-z0-9 -]{3,12}$')
);
create index if not exists student_addresses_student_idx on public.student_addresses(student_id);

-- ---------------------------------------------------------------------------
-- 5. Student guardians
-- ---------------------------------------------------------------------------

create table if not exists public.student_guardians (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  university_id uuid not null,
  college_id uuid not null,
  relation text not null,
  full_name text not null,
  occupation text,
  qualification text,
  annual_income numeric(12,2),
  email text,
  mobile_number text not null,
  alternate_mobile text,
  address text,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  constraint student_guardians_full_name_check check (length(btrim(full_name)) between 1 and 160),
  constraint student_guardians_mobile_check check (length(btrim(mobile_number)) between 5 and 30),
  constraint student_guardians_email_check check (
    email is null or email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'
  )
);
create index if not exists student_guardians_student_idx on public.student_guardians(student_id);
create unique index if not exists student_guardians_primary_idx
  on public.student_guardians(student_id)
  where is_primary;

-- ---------------------------------------------------------------------------
-- 6. Student admissions
-- ---------------------------------------------------------------------------

create table if not exists public.student_admissions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  university_id uuid not null,
  college_id uuid not null,
  admission_number text not null,
  admission_date date not null default current_date,
  admission_type text not null default 'regular',
  quota text,
  entrance_exam text,
  entrance_roll_number text,
  entrance_score numeric(8,2),
  previous_institution text,
  previous_board text,
  previous_percentage numeric(5,2),
  admission_status text not null default 'confirmed'
    check (admission_status in ('provisional', 'confirmed', 'cancelled', 'waitlisted')),
  remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  constraint student_admissions_previous_percentage_check check (
    previous_percentage is null or (previous_percentage >= 0 and previous_percentage <= 100)
  )
);
create unique index if not exists student_admissions_college_number_ci_key
  on public.student_admissions(college_id, upper(btrim(admission_number)));
create unique index if not exists student_admissions_student_idx
  on public.student_admissions(student_id);
create index if not exists student_admissions_date_idx
  on public.student_admissions(college_id, admission_date);

-- ---------------------------------------------------------------------------
-- 7. Student academic enrollments
-- ---------------------------------------------------------------------------

create table if not exists public.student_academic_enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  university_id uuid not null references public.universities(id),
  college_id uuid not null,
  department_id uuid not null,
  programme_id uuid not null,
  branch_id uuid not null,
  semester_id uuid not null,
  division_id uuid,
  academic_year_id uuid not null,
  enrollment_number text,
  roll_number text,
  enrollment_date date not null default current_date,
  completion_date date,
  status text not null default 'active'
    check (status in ('active', 'completed', 'promoted', 'transferred', 'dropped', 'withdrawn')),
  is_current boolean not null default true,
  remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  constraint enrollments_college_university_fkey
    foreign key (college_id, university_id) references public.colleges(id, university_id),
  constraint enrollments_student_scope_fkey
    foreign key (student_id, college_id, university_id)
    references public.students(id, college_id, university_id) on delete cascade,
  constraint enrollments_department_scope_fkey
    foreign key (department_id, college_id, university_id)
    references public.departments(id, college_id, university_id),
  constraint enrollments_programme_scope_fkey
    foreign key (programme_id, college_id, university_id)
    references public.programmes(id, college_id, university_id),
  constraint enrollments_branch_scope_fkey
    foreign key (branch_id, college_id, university_id)
    references public.branches(id, college_id, university_id),
  constraint enrollments_semester_scope_fkey
    foreign key (semester_id, college_id, university_id)
    references public.semesters(id, college_id, university_id),
  constraint enrollments_division_scope_fkey
    foreign key (division_id, college_id, university_id)
    references public.divisions(id, college_id, university_id),
  constraint enrollments_academic_year_scope_fkey
    foreign key (academic_year_id, college_id, university_id)
    references public.academic_years(id, college_id, university_id),
  constraint enrollments_dates_check check (
    completion_date is null or completion_date >= enrollment_date
  )
);
create unique index if not exists enrollments_current_student_key
  on public.student_academic_enrollments(student_id)
  where is_current;
create unique index if not exists enrollments_period_key
  on public.student_academic_enrollments(student_id, semester_id, academic_year_id);
create index if not exists enrollments_student_idx
  on public.student_academic_enrollments(student_id, enrollment_date desc);
create index if not exists enrollments_semester_idx
  on public.student_academic_enrollments(college_id, semester_id, status);

-- ---------------------------------------------------------------------------
-- 8. Student documents
-- ---------------------------------------------------------------------------

create table if not exists public.student_documents (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  university_id uuid not null,
  college_id uuid not null,
  document_type text not null,
  document_name text not null,
  file_path text not null,
  file_name text,
  mime_type text,
  file_size bigint,
  is_verified boolean not null default false,
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  constraint student_documents_name_check check (length(btrim(document_name)) between 1 and 200),
  constraint student_documents_path_check check (length(btrim(file_path)) between 1 and 500),
  constraint student_documents_size_check check (file_size is null or file_size >= 0)
);
create index if not exists student_documents_student_idx
  on public.student_documents(student_id, document_type);
create unique index if not exists student_documents_path_key
  on public.student_documents(file_path);

-- ---------------------------------------------------------------------------
-- 9. Student status history
-- ---------------------------------------------------------------------------

create table if not exists public.student_status_history (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  university_id uuid not null,
  college_id uuid not null,
  from_status text,
  to_status text not null,
  action_type text not null default 'status_change'
    check (action_type in ('registration', 'status_change', 'promotion', 'transfer', 'readmission', 'correction')),
  reason text,
  effective_date date not null default current_date,
  changed_by uuid references auth.users(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists student_status_history_student_idx
  on public.student_status_history(student_id, created_at desc);
create index if not exists student_status_history_action_idx
  on public.student_status_history(university_id, action_type, created_at desc);

-- ---------------------------------------------------------------------------
-- 10. Child scope, timestamps and audit triggers
-- ---------------------------------------------------------------------------

create or replace function public.set_student_child_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  scope_college uuid;
  scope_university uuid;
begin
  select s.college_id, s.university_id
    into scope_college, scope_university
  from public.students s
  where s.id = new.student_id;

  if scope_college is null then
    raise exception 'Student not found for child record' using errcode = '23503';
  end if;

  new.college_id := scope_college;
  new.university_id := scope_university;
  return new;
end
$$;

do $$
declare
  target_table text;
begin
  foreach target_table in array array[
    'student_addresses', 'student_guardians', 'student_admissions',
    'student_academic_enrollments', 'student_documents'
  ] loop
    execute format('drop trigger if exists %I on public.%I', target_table || '_set_child_scope', target_table);
    execute format(
      'create trigger %I before insert or update of student_id on public.%I for each row execute function public.set_student_child_scope()',
      target_table || '_set_child_scope', target_table
    );
    execute format('drop trigger if exists %I on public.%I', target_table || '_set_phase2_actor_fields', target_table);
    execute format(
      'create trigger %I before insert or update on public.%I for each row execute function public.set_phase2_actor_fields()',
      target_table || '_set_phase2_actor_fields', target_table
    );
    execute format('drop trigger if exists %I on public.%I', target_table || '_touch_updated_at', target_table);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.touch_updated_at()',
      target_table || '_touch_updated_at', target_table
    );
    execute format('drop trigger if exists %I on public.%I', target_table || '_audit_log', target_table);
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function public.write_phase1_audit_log()',
      target_table || '_audit_log', target_table
    );
  end loop;
end
$$;

-- Status history is append-only: no touch/actor/audit triggers needed.
drop trigger if exists student_status_history_set_child_scope on public.student_status_history;
create trigger student_status_history_set_child_scope
  before insert on public.student_status_history
  for each row execute function public.set_student_child_scope();

create or replace function public.log_student_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  action_reason text := nullif(current_setting('edutrack.student_status_reason', true), '');
  action_date date := coalesce(
    nullif(current_setting('edutrack.student_status_effective_date', true), '')::date,
    current_date
  );
begin
  if tg_op = 'INSERT' then
    insert into public.student_status_history (
      student_id, university_id, college_id, from_status, to_status,
      action_type, reason, effective_date, changed_by, metadata
    ) values (
      new.id, new.university_id, new.college_id, null, new.status,
      'registration', 'Student record created', current_date, (select auth.uid()),
      jsonb_build_object('student_code', new.student_code)
    );
  elsif new.status is distinct from old.status then
    insert into public.student_status_history (
      student_id, university_id, college_id, from_status, to_status,
      action_type, reason, effective_date, changed_by, metadata
    ) values (
      new.id, new.university_id, new.college_id, old.status, new.status,
      'status_change', action_reason, action_date, (select auth.uid()),
      jsonb_build_object('previous_is_active', old.is_active, 'is_active', new.is_active)
    );
  end if;
  return new;
end
$$;

drop trigger if exists students_log_status_change on public.students;
create trigger students_log_status_change
  after insert or update of status on public.students
  for each row execute function public.log_student_status_change();

-- ---------------------------------------------------------------------------
-- 11. Scope helpers for RLS
-- ---------------------------------------------------------------------------

create or replace function public.can_manage_student_record(
  target_university_id uuid,
  target_college_id uuid,
  target_department_id uuid
)
returns boolean
language sql
stable
security definer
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
    else false
  end
$$;

create or replace function public.can_manage_student(target_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.can_manage_student_record(s.university_id, s.college_id, s.department_id)
    from public.students s
    where s.id = target_student_id
  ), false)
$$;

create or replace function public.can_read_student(target_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case public.current_user_role()
      when 'university_admin' then s.university_id = public.current_university_id()
      when 'principal' then s.college_id = public.current_college_id()
      when 'hod' then
        s.college_id = public.current_college_id()
        and s.department_id = public.current_department_id()
      when 'faculty' then
        s.college_id = public.current_college_id()
        and s.department_id = public.current_department_id()
        and (
          s.class_id is null
          or exists (
            select 1 from public.timetables t
            where t.class_id = s.class_id and t.faculty_id = (select auth.uid())
          )
        )
      when 'student' then s.profile_id = (select auth.uid())
      else false
    end
    from public.students s
    where s.id = target_student_id
  ), false)
$$;

-- ---------------------------------------------------------------------------
-- 12. RLS for students and child tables
-- ---------------------------------------------------------------------------

alter table public.students disable row level security;
alter table public.students enable row level security;

drop policy if exists students_read_scope on public.students;
drop policy if exists students_update_scope on public.students;
drop policy if exists students_insert_scope on public.students;
drop policy if exists students_delete_scope on public.students;
drop policy if exists students_manage_scope on public.students;

create policy students_read_scope on public.students
  for select to authenticated
  using (public.can_read_student(id));

create policy students_insert_scope on public.students
  for insert to authenticated
  with check (public.can_manage_student_record(university_id, college_id, department_id));

create policy students_update_scope on public.students
  for update to authenticated
  using (public.can_manage_student(id))
  with check (public.can_manage_student_record(university_id, college_id, department_id));

create policy students_delete_scope on public.students
  for delete to authenticated
  using (public.can_manage_student(id));

-- Child tables share the same scope rules as their parent student.
do $$
declare
  target_table text;
begin
  foreach target_table in array array[
    'student_addresses', 'student_guardians', 'student_admissions',
    'student_academic_enrollments', 'student_documents'
  ] loop
    execute format('alter table public.%I disable row level security', target_table);
    execute format('alter table public.%I enable row level security', target_table);
    execute format('drop policy if exists %I on public.%I', target_table || '_read_scope', target_table);
    execute format(
      'create policy %I on public.%I for select to authenticated using (public.can_read_student(student_id))',
      target_table || '_read_scope', target_table
    );
    execute format('drop policy if exists %I on public.%I', target_table || '_insert_scope', target_table);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (public.can_manage_student(student_id))',
      target_table || '_insert_scope', target_table
    );
    execute format('drop policy if exists %I on public.%I', target_table || '_update_scope', target_table);
    execute format(
      'create policy %I on public.%I for update to authenticated using (public.can_manage_student(student_id)) with check (public.can_manage_student(student_id))',
      target_table || '_update_scope', target_table
    );
    execute format('drop policy if exists %I on public.%I', target_table || '_delete_scope', target_table);
    execute format(
      'create policy %I on public.%I for delete to authenticated using (public.can_manage_student(student_id))',
      target_table || '_delete_scope', target_table
    );
  end loop;
end
$$;

alter table public.student_status_history disable row level security;
alter table public.student_status_history enable row level security;
drop policy if exists student_status_history_read_scope on public.student_status_history;
create policy student_status_history_read_scope on public.student_status_history
  for select to authenticated
  using (public.can_read_student(student_id));
drop policy if exists student_status_history_insert_scope on public.student_status_history;
create policy student_status_history_insert_scope on public.student_status_history
  for insert to authenticated
  with check (public.can_manage_student(student_id));

-- ---------------------------------------------------------------------------
-- 13. Grants
-- ---------------------------------------------------------------------------

grant select, insert, update, delete on public.students to authenticated;
grant select, insert, update, delete on
  public.student_addresses, public.student_guardians, public.student_admissions,
  public.student_academic_enrollments, public.student_documents
  to authenticated;
grant select, insert on public.student_status_history to authenticated;
grant usage, select on sequence public.student_code_seq to authenticated;

grant execute on function public.generate_student_code(uuid) to authenticated;
grant execute on function public.can_manage_student_record(uuid, uuid, uuid) to authenticated;
grant execute on function public.can_manage_student(uuid) to authenticated;
grant execute on function public.can_read_student(uuid) to authenticated;

revoke all on function public.validate_student_record() from public;
revoke all on function public.set_student_child_scope() from public;
revoke all on function public.log_student_status_change() from public;

-- ---------------------------------------------------------------------------
-- 14. Transaction-safe workflows: status, promotion, transfer, import
-- ---------------------------------------------------------------------------

create or replace function public.change_student_status(
  p_student_ids uuid[],
  p_status text,
  p_reason text default null,
  p_effective_date date default current_date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_id uuid;
  changed_count integer := 0;
  normalized text := lower(btrim(coalesce(p_status, '')));
begin
  if normalized not in ('active', 'inactive', 'graduated', 'withdrawn', 'suspended',
                        'transferred', 'dropped', 'alumni') then
    raise exception 'Unsupported student status: %', p_status using errcode = '22023';
  end if;

  if p_student_ids is null or cardinality(p_student_ids) = 0 then
    raise exception 'Select at least one student' using errcode = '22023';
  end if;

  perform set_config('edutrack.student_status_reason', coalesce(p_reason, ''), true);
  perform set_config('edutrack.student_status_effective_date', p_effective_date::text, true);

  foreach target_id in array p_student_ids loop
    if not public.can_manage_student(target_id) then
      raise exception 'You are not allowed to update student %', target_id using errcode = '42501';
    end if;

    update public.students
    set status = normalized,
        is_active = (normalized = 'active')
    where id = target_id;

    changed_count := changed_count + 1;
  end loop;

  return jsonb_build_object('updated', changed_count, 'status', normalized);
end
$$;

create or replace function public.promote_students(
  p_student_ids uuid[],
  p_target_semester_id uuid,
  p_target_division_id uuid default null,
  p_target_academic_year_id uuid default null,
  p_effective_date date default current_date,
  p_remarks text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_id uuid;
  semester_row public.semesters%rowtype;
  division_row public.divisions%rowtype;
  student_row public.students%rowtype;
  target_academic_year uuid;
  promoted_count integer := 0;
begin
  if p_student_ids is null or cardinality(p_student_ids) = 0 then
    raise exception 'Select at least one student' using errcode = '22023';
  end if;

  select * into semester_row from public.semesters s where s.id = p_target_semester_id;
  if not found then
    raise exception 'Target semester not found' using errcode = '23503';
  end if;

  if p_target_division_id is not null then
    select * into division_row from public.divisions d where d.id = p_target_division_id;
    if not found then
      raise exception 'Target division not found' using errcode = '23503';
    end if;
    if division_row.semester_id <> semester_row.id then
      raise exception 'Target division does not belong to the target semester' using errcode = '23514';
    end if;
  end if;

  target_academic_year := coalesce(p_target_academic_year_id, division_row.academic_year_id);

  foreach target_id in array p_student_ids loop
    select * into student_row from public.students s where s.id = target_id;
    if not found then
      raise exception 'Student % not found', target_id using errcode = '23503';
    end if;
    if not public.can_manage_student(target_id) then
      raise exception 'You are not allowed to promote student %', target_id using errcode = '42501';
    end if;
    if student_row.college_id <> semester_row.college_id
       or student_row.branch_id <> semester_row.branch_id then
      raise exception 'Student % does not belong to the target branch and college', target_id
        using errcode = '23514';
    end if;

    update public.student_academic_enrollments
    set is_current = false,
        status = case when status = 'active' then 'completed' else status end,
        completion_date = coalesce(completion_date, p_effective_date)
    where student_id = target_id and is_current;

    insert into public.student_academic_enrollments (
      student_id, university_id, college_id, department_id, programme_id,
      branch_id, semester_id, division_id, academic_year_id,
      enrollment_number, roll_number, enrollment_date, status, is_current, remarks
    ) values (
      student_row.id, student_row.university_id, student_row.college_id,
      student_row.department_id, student_row.programme_id, student_row.branch_id,
      semester_row.id, p_target_division_id, target_academic_year,
      student_row.enrollment_number, student_row.roll_number,
      p_effective_date, 'active', true, p_remarks
    )
    on conflict (student_id, semester_id, academic_year_id) do update
      set division_id = excluded.division_id,
          status = 'active',
          is_current = true,
          completion_date = null,
          remarks = excluded.remarks;

    update public.students
    set current_semester_id = semester_row.id,
        current_division_id = p_target_division_id,
        academic_year_id = target_academic_year
    where id = target_id;

    insert into public.student_status_history (
      student_id, university_id, college_id, from_status, to_status,
      action_type, reason, effective_date, changed_by, metadata
    ) values (
      student_row.id, student_row.university_id, student_row.college_id,
      student_row.status, student_row.status, 'promotion', p_remarks, p_effective_date,
      (select auth.uid()),
      jsonb_build_object(
        'target_semester_id', semester_row.id,
        'target_division_id', p_target_division_id,
        'academic_year_id', target_academic_year
      )
    );

    promoted_count := promoted_count + 1;
  end loop;

  return jsonb_build_object('promoted', promoted_count, 'semester_id', p_target_semester_id);
end
$$;

create or replace function public.transfer_students(
  p_student_ids uuid[],
  p_target_college_id uuid,
  p_target_branch_id uuid,
  p_target_semester_id uuid,
  p_target_division_id uuid default null,
  p_target_academic_year_id uuid default null,
  p_effective_date date default current_date,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_id uuid;
  student_row public.students%rowtype;
  branch_row public.branches%rowtype;
  semester_row public.semesters%rowtype;
  division_row public.divisions%rowtype;
  target_university uuid;
  target_department uuid;
  target_programme uuid;
  target_academic_year uuid;
  transferred_count integer := 0;
begin
  if p_student_ids is null or cardinality(p_student_ids) = 0 then
    raise exception 'Select at least one student' using errcode = '22023';
  end if;

  select * into branch_row from public.branches b
  where b.id = p_target_branch_id and b.college_id = p_target_college_id;
  if not found then
    raise exception 'Target branch does not belong to the target college' using errcode = '23514';
  end if;

  select * into semester_row from public.semesters s
  where s.id = p_target_semester_id and s.branch_id = p_target_branch_id;
  if not found then
    raise exception 'Target semester does not belong to the target branch' using errcode = '23514';
  end if;

  if p_target_division_id is not null then
    select * into division_row from public.divisions d where d.id = p_target_division_id;
    if not found or division_row.semester_id <> semester_row.id then
      raise exception 'Target division does not belong to the target semester' using errcode = '23514';
    end if;
  end if;

  target_university := branch_row.university_id;
  target_department := branch_row.department_id;
  target_programme := branch_row.programme_id;
  target_academic_year := coalesce(p_target_academic_year_id, division_row.academic_year_id);

  if not public.can_manage_student_record(target_university, p_target_college_id, target_department) then
    raise exception 'You are not allowed to transfer students into the target college' using errcode = '42501';
  end if;

  foreach target_id in array p_student_ids loop
    select * into student_row from public.students s where s.id = target_id;
    if not found then
      raise exception 'Student % not found', target_id using errcode = '23503';
    end if;
    if not public.can_manage_student(target_id) then
      raise exception 'You are not allowed to transfer student %', target_id using errcode = '42501';
    end if;

    update public.student_academic_enrollments
    set is_current = false,
        status = 'transferred',
        completion_date = coalesce(completion_date, p_effective_date)
    where student_id = target_id and is_current;

    update public.students
    set university_id = target_university,
        college_id = p_target_college_id,
        department_id = target_department,
        programme_id = target_programme,
        branch_id = p_target_branch_id,
        current_semester_id = p_target_semester_id,
        current_division_id = p_target_division_id,
        academic_year_id = target_academic_year,
        class_id = null
    where id = target_id;

    insert into public.student_academic_enrollments (
      student_id, university_id, college_id, department_id, programme_id,
      branch_id, semester_id, division_id, academic_year_id,
      enrollment_number, roll_number, enrollment_date, status, is_current, remarks
    ) values (
      student_row.id, target_university, p_target_college_id, target_department,
      target_programme, p_target_branch_id, p_target_semester_id,
      p_target_division_id, target_academic_year,
      student_row.enrollment_number, student_row.roll_number,
      p_effective_date, 'active', true, p_reason
    );

    insert into public.student_status_history (
      student_id, university_id, college_id, from_status, to_status,
      action_type, reason, effective_date, changed_by, metadata
    ) values (
      target_id, target_university, p_target_college_id,
      student_row.status, student_row.status, 'transfer', p_reason, p_effective_date,
      (select auth.uid()),
      jsonb_build_object(
        'from_college_id', student_row.college_id,
        'to_college_id', p_target_college_id,
        'to_branch_id', p_target_branch_id,
        'to_semester_id', p_target_semester_id
      )
    );

    transferred_count := transferred_count + 1;
  end loop;

  return jsonb_build_object('transferred', transferred_count, 'college_id', p_target_college_id);
end
$$;

create or replace function public.import_student_rows(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  inserted_count integer := 0;
  scoped_university uuid := public.current_university_id();
  target_college uuid;
  target_branch uuid;
  target_semester uuid;
  target_division uuid;
  target_academic_year uuid;
  target_programme uuid;
  target_department uuid;
begin
  if public.current_user_role() not in ('university_admin', 'principal', 'hod') then
    raise exception 'You are not allowed to import students' using errcode = '42501';
  end if;
  if scoped_university is null then
    raise exception 'No active university scope' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'Import rows must be a JSON array' using errcode = '22023';
  end if;

  for item in select value from jsonb_array_elements(p_rows) loop
    target_college := nullif(item ->> 'college_id', '')::uuid;
    target_branch := nullif(item ->> 'branch_id', '')::uuid;
    target_semester := nullif(item ->> 'current_semester_id', '')::uuid;
    target_division := nullif(item ->> 'current_division_id', '')::uuid;
    target_academic_year := nullif(item ->> 'academic_year_id', '')::uuid;

    if target_college is null or not exists (
      select 1 from public.colleges c
      where c.id = target_college and c.university_id = scoped_university
    ) then
      raise exception 'Import row references a college outside the current university' using errcode = '42501';
    end if;

    if target_branch is not null then
      select b.department_id, b.programme_id into target_department, target_programme
      from public.branches b
      where b.id = target_branch and b.college_id = target_college;
    end if;

    if target_semester is not null then
      target_branch := coalesce(target_branch, (select s.branch_id from public.semesters s where s.id = target_semester));
    end if;

    if target_division is not null then
      select d.semester_id, d.branch_id, d.academic_year_id
        into target_semester, target_branch, target_academic_year
      from public.divisions d
      where d.id = target_division;
    end if;

    insert into public.students (
      university_id, college_id, department_id, programme_id, branch_id,
      current_semester_id, current_division_id, academic_year_id,
      full_name, student_code, enrollment_number, roll_number,
      date_of_birth, gender, blood_group, category, religion, nationality,
      personal_email, mobile_number, alternate_mobile,
      admission_date, admission_year, status, remarks
    ) values (
      scoped_university, target_college, target_department, target_programme, target_branch,
      target_semester, target_division, target_academic_year,
      item ->> 'full_name',
      nullif(item ->> 'student_code', ''),
      nullif(item ->> 'enrollment_number', ''),
      item ->> 'roll_number',
      nullif(item ->> 'date_of_birth', '')::date,
      nullif(item ->> 'gender', ''),
      nullif(item ->> 'blood_group', ''),
      nullif(item ->> 'category', ''),
      nullif(item ->> 'religion', ''),
      nullif(item ->> 'nationality', ''),
      nullif(item ->> 'personal_email', ''),
      nullif(item ->> 'mobile_number', ''),
      nullif(item ->> 'alternate_mobile', ''),
      coalesce(nullif(item ->> 'admission_date', '')::date, current_date),
      nullif(item ->> 'admission_year', '')::integer,
      coalesce(nullif(item ->> 'status', ''), 'active'),
      nullif(item ->> 'remarks', '')
    );
    inserted_count := inserted_count + 1;
  end loop;

  return jsonb_build_object('inserted', inserted_count);
end
$$;

-- Atomic registration: inserts the student plus optional address, guardian,
-- admission and the initial academic enrollment in a single transaction.
create or replace function public.register_student(
  p_student jsonb,
  p_address jsonb default null,
  p_guardian jsonb default null,
  p_admission jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id uuid;
  new_code text;
  target_university uuid;
  target_college uuid;
  target_department uuid;
  target_programme uuid;
  target_branch uuid;
  target_semester uuid;
  target_division uuid;
  target_year uuid;
begin
  if p_student is null or jsonb_typeof(p_student) is distinct from 'object' then
    raise exception 'Student payload must be an object' using errcode = '22023';
  end if;

  target_university := coalesce(nullif(p_student ->> 'university_id', '')::uuid, public.current_university_id());
  target_college := nullif(p_student ->> 'college_id', '')::uuid;
  target_department := nullif(p_student ->> 'department_id', '')::uuid;
  target_programme := nullif(p_student ->> 'programme_id', '')::uuid;
  target_branch := nullif(p_student ->> 'branch_id', '')::uuid;
  target_semester := nullif(p_student ->> 'current_semester_id', '')::uuid;
  target_division := nullif(p_student ->> 'current_division_id', '')::uuid;
  target_year := nullif(p_student ->> 'academic_year_id', '')::uuid;

  if target_branch is not null then
    select b.college_id, b.department_id, b.programme_id, b.university_id
      into target_college, target_department, target_programme, target_university
    from public.branches b where b.id = target_branch;
    if not found then
      raise exception 'Branch not found' using errcode = '23503';
    end if;
  elsif target_semester is not null then
    select s.branch_id, b.college_id, b.department_id, b.programme_id, b.university_id
      into target_branch, target_college, target_department, target_programme, target_university
    from public.semesters s
    join public.branches b on b.id = s.branch_id
    where s.id = target_semester;
    if not found then
      raise exception 'Semester not found' using errcode = '23503';
    end if;
  end if;

  if target_division is not null then
    select d.semester_id, d.branch_id, d.academic_year_id, d.college_id, d.university_id
      into target_semester, target_branch, target_year, target_college, target_university
    from public.divisions d where d.id = target_division;
    if not found then
      raise exception 'Division not found' using errcode = '23503';
    end if;
  end if;

  if target_university is null or target_college is null then
    raise exception 'A college is required to register a student' using errcode = '23514';
  end if;
  if not public.can_manage_student_record(target_university, target_college, target_department) then
    raise exception 'You are not allowed to register students for this scope' using errcode = '42501';
  end if;

  insert into public.students (
    university_id, college_id, department_id, programme_id, branch_id,
    current_semester_id, current_division_id, academic_year_id,
    full_name, enrollment_number, roll_number, student_code,
    date_of_birth, gender, blood_group, category, religion, nationality,
    aadhaar_number, personal_email, mobile_number, alternate_mobile,
    admission_date, admission_year, status, photo_path, remarks
  ) values (
    target_university, target_college, target_department, target_programme, target_branch,
    target_semester, target_division, target_year,
    p_student ->> 'full_name',
    nullif(btrim(coalesce(p_student ->> 'enrollment_number', '')), ''),
    p_student ->> 'roll_number',
    nullif(upper(btrim(coalesce(p_student ->> 'student_code', ''))), ''),
    nullif(p_student ->> 'date_of_birth', '')::date,
    nullif(p_student ->> 'gender', ''),
    nullif(p_student ->> 'blood_group', ''),
    nullif(p_student ->> 'category', ''),
    nullif(p_student ->> 'religion', ''),
    nullif(p_student ->> 'nationality', ''),
    nullif(p_student ->> 'aadhaar_number', ''),
    nullif(p_student ->> 'personal_email', ''),
    nullif(p_student ->> 'mobile_number', ''),
    nullif(p_student ->> 'alternate_mobile', ''),
    nullif(p_student ->> 'admission_date', '')::date,
    nullif(p_student ->> 'admission_year', '')::integer,
    coalesce(nullif(p_student ->> 'status', ''), 'active'),
    nullif(p_student ->> 'photo_path', ''),
    nullif(p_student ->> 'remarks', '')
  ) returning id, student_code into new_id, new_code;

  if p_address is not null and jsonb_typeof(p_address) = 'object'
     and coalesce(btrim(p_address ->> 'address_line_1'), '') <> '' then
    insert into public.student_addresses (
      student_id, address_type, address_line_1, address_line_2, city, district,
      state, country, pin_code, is_primary
    ) values (
      new_id,
      coalesce(nullif(p_address ->> 'address_type', ''), 'permanent'),
      p_address ->> 'address_line_1',
      nullif(p_address ->> 'address_line_2', ''),
      p_address ->> 'city',
      nullif(p_address ->> 'district', ''),
      p_address ->> 'state',
      coalesce(nullif(p_address ->> 'country', ''), 'India'),
      nullif(p_address ->> 'pin_code', ''),
      coalesce(nullif(p_address ->> 'is_primary', '')::boolean, true)
    );
  end if;

  if p_guardian is not null and jsonb_typeof(p_guardian) = 'object'
     and coalesce(btrim(p_guardian ->> 'full_name'), '') <> '' then
    insert into public.student_guardians (
      student_id, relation, full_name, occupation, qualification, annual_income,
      email, mobile_number, alternate_mobile, address, is_primary
    ) values (
      new_id,
      coalesce(nullif(p_guardian ->> 'relation', ''), 'Guardian'),
      p_guardian ->> 'full_name',
      nullif(p_guardian ->> 'occupation', ''),
      nullif(p_guardian ->> 'qualification', ''),
      nullif(p_guardian ->> 'annual_income', '')::numeric,
      nullif(p_guardian ->> 'email', ''),
      p_guardian ->> 'mobile_number',
      nullif(p_guardian ->> 'alternate_mobile', ''),
      nullif(p_guardian ->> 'address', ''),
      coalesce(nullif(p_guardian ->> 'is_primary', '')::boolean, true)
    );
  end if;

  if p_admission is not null and jsonb_typeof(p_admission) = 'object'
     and coalesce(btrim(p_admission ->> 'admission_number'), '') <> '' then
    insert into public.student_admissions (
      student_id, admission_number, admission_date, admission_type, quota,
      entrance_exam, entrance_roll_number, entrance_score, previous_institution,
      previous_board, previous_percentage, admission_status, remarks
    ) values (
      new_id,
      p_admission ->> 'admission_number',
      coalesce(nullif(p_admission ->> 'admission_date', '')::date, current_date),
      coalesce(nullif(p_admission ->> 'admission_type', ''), 'regular'),
      nullif(p_admission ->> 'quota', ''),
      nullif(p_admission ->> 'entrance_exam', ''),
      nullif(p_admission ->> 'entrance_roll_number', ''),
      nullif(p_admission ->> 'entrance_score', '')::numeric,
      nullif(p_admission ->> 'previous_institution', ''),
      nullif(p_admission ->> 'previous_board', ''),
      nullif(p_admission ->> 'previous_percentage', '')::numeric,
      coalesce(nullif(p_admission ->> 'admission_status', ''), 'confirmed'),
      nullif(p_admission ->> 'remarks', '')
    );
  end if;

  if target_branch is not null and target_semester is not null then
    if target_year is null then
      select ay.id into target_year
      from public.academic_years ay
      where ay.college_id = target_college and ay.is_current
      order by ay.start_date desc
      limit 1;
    end if;
    if target_year is not null then
      insert into public.student_academic_enrollments (
        student_id, university_id, college_id, department_id, programme_id,
        branch_id, semester_id, division_id, academic_year_id,
        enrollment_number, roll_number, enrollment_date, status, is_current
      ) values (
        new_id, target_university, target_college, target_department, target_programme,
        target_branch, target_semester, target_division, target_year,
        nullif(btrim(coalesce(p_student ->> 'enrollment_number', '')), ''),
        p_student ->> 'roll_number',
        coalesce(nullif(p_student ->> 'admission_date', '')::date, current_date),
        'active', true
      );
    end if;
  end if;

  return jsonb_build_object('id', new_id, 'student_code', new_code);
end
$$;

create or replace function public.student_dashboard_summary()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with scoped as (
    select s.*
    from public.students s
    where (
      (public.current_user_role() = 'university_admin' and s.university_id = public.current_university_id())
      or (public.current_user_role() = 'principal' and s.college_id = public.current_college_id())
      or (public.current_user_role() = 'hod' and s.college_id = public.current_college_id()
          and s.department_id = public.current_department_id())
      or (public.current_user_role() = 'faculty' and s.college_id = public.current_college_id()
          and s.department_id = public.current_department_id())
      or (public.current_user_role() = 'student' and s.profile_id = (select auth.uid()))
    )
  )
  select jsonb_build_object(
    'total', (select count(*) from scoped),
    'active', (select count(*) from scoped where status = 'active'),
    'inactive', (select count(*) from scoped where status = 'inactive'),
    'graduated', (select count(*) from scoped where status = 'graduated'),
    'withdrawn', (select count(*) from scoped where status in ('withdrawn', 'dropped')),
    'suspended', (select count(*) from scoped where status = 'suspended'),
    'transferred', (select count(*) from scoped where status = 'transferred'),
    'new_admissions', (select count(*) from scoped where created_at >= date_trunc('month', now())),
    'with_documents', (select count(distinct d.student_id) from public.student_documents d
                       join scoped s on s.id = d.student_id),
    'by_status', coalesce((
      select jsonb_agg(jsonb_build_object('status', status, 'count', count) order by status)
      from (select status, count(*) from scoped group by status) grouped
    ), '[]'::jsonb),
    'by_college', coalesce((
      select jsonb_agg(jsonb_build_object('college_id', college_id, 'college_name', college_name, 'count', count) order by college_name)
      from (
        select s.college_id, c.college_name, count(*)
        from scoped s
        left join public.colleges c on c.id = s.college_id
        group by s.college_id, c.college_name
      ) grouped
    ), '[]'::jsonb),
    'by_programme', coalesce((
      select jsonb_agg(jsonb_build_object('programme_id', programme_id, 'programme_name', programme_name, 'count', count) order by programme_name)
      from (
        select s.programme_id, p.programme_name, count(*)
        from scoped s
        left join public.programmes p on p.id = s.programme_id
        group by s.programme_id, p.programme_name
      ) grouped
    ), '[]'::jsonb)
  )
$$;

revoke all on function public.change_student_status(uuid[], text, text, date) from public;
revoke all on function public.promote_students(uuid[], uuid, uuid, uuid, date, text) from public;
revoke all on function public.transfer_students(uuid[], uuid, uuid, uuid, uuid, uuid, date, text) from public;
revoke all on function public.import_student_rows(jsonb) from public;
revoke all on function public.student_dashboard_summary() from public;
revoke all on function public.register_student(jsonb, jsonb, jsonb, jsonb) from public;

grant execute on function public.change_student_status(uuid[], text, text, date) to authenticated;
grant execute on function public.promote_students(uuid[], uuid, uuid, uuid, date, text) to authenticated;
grant execute on function public.transfer_students(uuid[], uuid, uuid, uuid, uuid, uuid, date, text) to authenticated;
grant execute on function public.import_student_rows(jsonb) to authenticated;
grant execute on function public.student_dashboard_summary() to authenticated;
grant execute on function public.register_student(jsonb, jsonb, jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 15. Reporting source and report RPC
-- ---------------------------------------------------------------------------

create or replace function public.student_report_rows(p_filters jsonb default '{}'::jsonb)
returns table (
  id uuid,
  student_code text,
  full_name text,
  enrollment_number text,
  roll_number text,
  status text,
  is_active boolean,
  gender text,
  category text,
  blood_group text,
  religion text,
  nationality text,
  date_of_birth date,
  admission_date date,
  admission_year integer,
  mobile_number text,
  personal_email text,
  college_id uuid,
  college_name text,
  programme_id uuid,
  programme_name text,
  branch_id uuid,
  branch_name text,
  semester_id uuid,
  semester_name text,
  division_id uuid,
  division_name text,
  academic_year_name text,
  admission_number text,
  admission_type text,
  quota text,
  guardian_name text,
  guardian_relation text,
  guardian_mobile text,
  city text,
  state text,
  pin_code text,
  document_count bigint,
  verified_document_count bigint,
  photo_path text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    s.id,
    s.student_code,
    s.full_name,
    s.enrollment_number,
    s.roll_number,
    s.status,
    s.is_active,
    s.gender,
    s.category,
    s.blood_group,
    s.religion,
    s.nationality,
    s.date_of_birth,
    s.admission_date,
    s.admission_year,
    s.mobile_number,
    s.personal_email,
    s.college_id,
    c.college_name,
    s.programme_id,
    p.programme_name,
    s.branch_id,
    b.branch_name,
    s.current_semester_id,
    sem.semester_name,
    s.current_division_id,
    dv.division_name,
    ay.year_name,
    (select a.admission_number from public.student_admissions a
      where a.student_id = s.id order by a.admission_date desc limit 1),
    (select a.admission_type from public.student_admissions a
      where a.student_id = s.id order by a.admission_date desc limit 1),
    (select a.quota from public.student_admissions a
      where a.student_id = s.id order by a.admission_date desc limit 1),
    (select g.full_name from public.student_guardians g
      where g.student_id = s.id order by g.is_primary desc, g.created_at limit 1),
    (select g.relation from public.student_guardians g
      where g.student_id = s.id order by g.is_primary desc, g.created_at limit 1),
    (select g.mobile_number from public.student_guardians g
      where g.student_id = s.id order by g.is_primary desc, g.created_at limit 1),
    (select a.city from public.student_addresses a
      where a.student_id = s.id and a.address_type in ('permanent', 'current')
      order by (a.address_type = 'permanent') desc, a.created_at limit 1),
    (select a.state from public.student_addresses a
      where a.student_id = s.id and a.address_type in ('permanent', 'current')
      order by (a.address_type = 'permanent') desc, a.created_at limit 1),
    (select a.pin_code from public.student_addresses a
      where a.student_id = s.id and a.address_type in ('permanent', 'current')
      order by (a.address_type = 'permanent') desc, a.created_at limit 1),
    (select count(*) from public.student_documents d where d.student_id = s.id),
    (select count(*) from public.student_documents d where d.student_id = s.id and d.is_verified),
    s.photo_path
  from public.students s
  left join public.colleges c on c.id = s.college_id
  left join public.programmes p on p.id = s.programme_id
  left join public.branches b on b.id = s.branch_id
  left join public.semesters sem on sem.id = s.current_semester_id
  left join public.divisions dv on dv.id = s.current_division_id
  left join public.academic_years ay on ay.id = s.academic_year_id
  where (
    (public.current_user_role() = 'university_admin' and s.university_id = public.current_university_id())
    or (public.current_user_role() = 'principal' and s.college_id = public.current_college_id())
    or (public.current_user_role() = 'hod' and s.college_id = public.current_college_id()
        and s.department_id = public.current_department_id())
    or (public.current_user_role() = 'faculty' and s.college_id = public.current_college_id()
        and s.department_id = public.current_department_id())
    or (public.current_user_role() = 'student' and s.profile_id = (select auth.uid()))
  )
  and (nullif(p_filters ->> 'college_id', '') is null or s.college_id = (p_filters ->> 'college_id')::uuid)
  and (nullif(p_filters ->> 'programme_id', '') is null or s.programme_id = (p_filters ->> 'programme_id')::uuid)
  and (nullif(p_filters ->> 'branch_id', '') is null or s.branch_id = (p_filters ->> 'branch_id')::uuid)
  and (nullif(p_filters ->> 'semester_id', '') is null or s.current_semester_id = (p_filters ->> 'semester_id')::uuid)
  and (nullif(p_filters ->> 'division_id', '') is null or s.current_division_id = (p_filters ->> 'division_id')::uuid)
  and (nullif(p_filters ->> 'status', '') is null or s.status = p_filters ->> 'status')
  and (nullif(p_filters ->> 'gender', '') is null or s.gender = p_filters ->> 'gender')
  and (
    nullif(p_filters ->> 'search', '') is null
    or s.full_name ilike '%' || (p_filters ->> 'search') || '%'
    or coalesce(s.student_code, '') ilike '%' || (p_filters ->> 'search') || '%'
    or coalesce(s.enrollment_number, '') ilike '%' || (p_filters ->> 'search') || '%'
    or coalesce(s.roll_number, '') ilike '%' || (p_filters ->> 'search') || '%'
  )
  order by s.full_name
$$;

create or replace function public.student_report(p_report text, p_filters jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  key text := lower(btrim(coalesce(p_report, 'master_list')));
  f jsonb := coalesce(p_filters, '{}'::jsonb);
begin
  if key in ('master_list', 'active_students') then
    return (
      select jsonb_build_object(
        'title', case when key = 'active_students' then 'Active Student List' else 'Student Master List' end,
        'columns', jsonb_build_array('Student Code', 'Name', 'Enrollment No.', 'Roll No.', 'College', 'Programme', 'Branch', 'Semester', 'Division', 'Status', 'Gender', 'Mobile'),
        'rows', coalesce(jsonb_agg(jsonb_build_array(
          student_code, full_name, enrollment_number, roll_number, college_name,
          programme_name, branch_name, semester_name, division_name, status, gender, mobile_number
        )), '[]'::jsonb)
      )
      from public.student_report_rows(f) r
      where key = 'master_list' or r.status = 'active'
    );
  elsif key = 'by_college' then
    return (
      select jsonb_build_object(
        'title', 'Students by College',
        'columns', jsonb_build_array('College', 'Total', 'Active', 'Male', 'Female', 'Other'),
        'rows', coalesce(jsonb_agg(jsonb_build_array(college_name, total, active, male, female, other) order by college_name), '[]'::jsonb)
      )
      from (
        select coalesce(college_name, 'Unassigned') as college_name,
          count(*) as total,
          count(*) filter (where status = 'active') as active,
          count(*) filter (where gender = 'male') as male,
          count(*) filter (where gender = 'female') as female,
          count(*) filter (where gender = 'other') as other
        from public.student_report_rows(f)
        group by college_name
      ) g
    );
  elsif key = 'by_programme' then
    return (
      select jsonb_build_object(
        'title', 'Students by Programme',
        'columns', jsonb_build_array('Programme', 'Total', 'Active', 'Male', 'Female'),
        'rows', coalesce(jsonb_agg(jsonb_build_array(programme_name, total, active, male, female) order by programme_name), '[]'::jsonb)
      )
      from (
        select coalesce(programme_name, 'Unassigned') as programme_name,
          count(*) as total,
          count(*) filter (where status = 'active') as active,
          count(*) filter (where gender = 'male') as male,
          count(*) filter (where gender = 'female') as female
        from public.student_report_rows(f)
        group by programme_name
      ) g
    );
  elsif key = 'by_branch' then
    return (
      select jsonb_build_object(
        'title', 'Students by Branch',
        'columns', jsonb_build_array('Branch', 'Total', 'Active', 'Male', 'Female'),
        'rows', coalesce(jsonb_agg(jsonb_build_array(branch_name, total, active, male, female) order by branch_name), '[]'::jsonb)
      )
      from (
        select coalesce(branch_name, 'Unassigned') as branch_name,
          count(*) as total,
          count(*) filter (where status = 'active') as active,
          count(*) filter (where gender = 'male') as male,
          count(*) filter (where gender = 'female') as female
        from public.student_report_rows(f)
        group by branch_name
      ) g
    );
  elsif key = 'by_semester' then
    return (
      select jsonb_build_object(
        'title', 'Students by Semester',
        'columns', jsonb_build_array('Semester', 'Total', 'Active', 'Male', 'Female'),
        'rows', coalesce(jsonb_agg(jsonb_build_array(semester_name, total, active, male, female) order by semester_name), '[]'::jsonb)
      )
      from (
        select coalesce(semester_name, 'Unassigned') as semester_name,
          count(*) as total,
          count(*) filter (where status = 'active') as active,
          count(*) filter (where gender = 'male') as male,
          count(*) filter (where gender = 'female') as female
        from public.student_report_rows(f)
        group by semester_name
      ) g
    );
  elsif key = 'by_division' then
    return (
      select jsonb_build_object(
        'title', 'Students by Division',
        'columns', jsonb_build_array('Division', 'Semester', 'Total', 'Active'),
        'rows', coalesce(jsonb_agg(jsonb_build_array(division_name, semester_name, total, active) order by semester_name, division_name), '[]'::jsonb)
      )
      from (
        select coalesce(division_name, 'Unassigned') as division_name,
          coalesce(semester_name, 'Unassigned') as semester_name,
          count(*) as total,
          count(*) filter (where status = 'active') as active
        from public.student_report_rows(f)
        group by division_name, semester_name
      ) g
    );
  elsif key = 'gender_distribution' then
    return (
      select jsonb_build_object(
        'title', 'Gender Distribution',
        'columns', jsonb_build_array('Gender', 'Students', 'Percentage'),
        'rows', coalesce(jsonb_agg(jsonb_build_array(gender_label, total, percentage) order by total desc), '[]'::jsonb)
      )
      from (
        select coalesce(gender, 'not specified') as gender_label,
          count(*) as total,
          round(100.0 * count(*) / greatest(sum(count(*)) over (), 1), 1) as percentage
        from public.student_report_rows(f)
        group by gender
      ) g
    );
  elsif key = 'category_distribution' then
    return (
      select jsonb_build_object(
        'title', 'Category Distribution',
        'columns', jsonb_build_array('Category', 'Students'),
        'rows', coalesce(jsonb_agg(jsonb_build_array(category_label, total) order by total desc), '[]'::jsonb)
      )
      from (
        select coalesce(category, 'not specified') as category_label, count(*) as total
        from public.student_report_rows(f)
        group by category
      ) g
    );
  elsif key = 'admission_report' then
    return (
      select jsonb_build_object(
        'title', 'Admission Report',
        'columns', jsonb_build_array('Admission No.', 'Student Code', 'Name', 'Admission Date', 'Year', 'Type', 'Quota', 'Programme', 'Status'),
        'rows', coalesce(jsonb_agg(jsonb_build_array(admission_number, student_code, full_name, admission_date, admission_year, admission_type, quota, programme_name, status) order by admission_date desc nulls last), '[]'::jsonb)
      )
      from public.student_report_rows(f)
    );
  elsif key = 'status_report' then
    return (
      select jsonb_build_object(
        'title', 'Student Status Report',
        'columns', jsonb_build_array('Status', 'Students'),
        'rows', coalesce(jsonb_agg(jsonb_build_array(status, total) order by total desc), '[]'::jsonb)
      )
      from (
        select status, count(*) as total
        from public.student_report_rows(f)
        group by status
      ) g
    );
  elsif key = 'guardian_contacts' then
    return (
      select jsonb_build_object(
        'title', 'Guardian Contact List',
        'columns', jsonb_build_array('Student Code', 'Student', 'Guardian', 'Relation', 'Guardian Mobile', 'Student Mobile'),
        'rows', coalesce(jsonb_agg(jsonb_build_array(student_code, full_name, guardian_name, guardian_relation, guardian_mobile, mobile_number)), '[]'::jsonb)
      )
      from public.student_report_rows(f)
    );
  elsif key = 'address_directory' then
    return (
      select jsonb_build_object(
        'title', 'Student Address Directory',
        'columns', jsonb_build_array('Student Code', 'Student', 'City', 'State', 'PIN', 'Mobile'),
        'rows', coalesce(jsonb_agg(jsonb_build_array(student_code, full_name, city, state, pin_code, mobile_number)), '[]'::jsonb)
      )
      from public.student_report_rows(f)
    );
  elsif key = 'document_verification' then
    return (
      select jsonb_build_object(
        'title', 'Document Verification Report',
        'columns', jsonb_build_array('Student Code', 'Student', 'Documents', 'Verified', 'Pending'),
        'rows', coalesce(jsonb_agg(jsonb_build_array(student_code, full_name, document_count, verified_document_count, document_count - verified_document_count)), '[]'::jsonb)
      )
      from public.student_report_rows(f)
    );
  elsif key = 'promotion_history' then
    return (
      select jsonb_build_object(
        'title', 'Promotion and Transfer History',
        'columns', jsonb_build_array('Effective Date', 'Student Code', 'Student', 'Action', 'From', 'To', 'Reason'),
        'rows', coalesce(jsonb_agg(jsonb_build_array(h.effective_date, r.student_code, r.full_name, h.action_type, h.from_status, h.to_status, h.reason) order by h.effective_date desc), '[]'::jsonb)
      )
      from public.student_status_history h
      join public.student_report_rows(f) r on r.id = h.student_id
      where h.action_type in ('promotion', 'transfer')
    );
  elsif key = 'id_card_readiness' then
    return (
      select jsonb_build_object(
        'title', 'ID Card Readiness',
        'columns', jsonb_build_array('Student Code', 'Student', 'Photo', 'Guardian Mobile', 'Programme', 'Branch'),
        'rows', coalesce(jsonb_agg(jsonb_build_array(
          student_code, full_name,
          case when photo_path is null or btrim(photo_path) = '' then 'Missing' else 'Ready' end,
          case when guardian_mobile is null or btrim(guardian_mobile) = '' then 'Missing' else 'Ready' end,
          programme_name, branch_name
        )), '[]'::jsonb)
      )
      from public.student_report_rows(f)
    );
  elsif key = 'semester_enrollment' then
    return (
      select jsonb_build_object(
        'title', 'Semester-wise Enrollment',
        'columns', jsonb_build_array('Academic Year', 'Semester', 'Students'),
        'rows', coalesce(jsonb_agg(jsonb_build_array(academic_year_name, semester_name, total) order by academic_year_name, semester_name), '[]'::jsonb)
      )
      from (
        select coalesce(academic_year_name, 'Unassigned') as academic_year_name,
          coalesce(semester_name, 'Unassigned') as semester_name,
          count(*) as total
        from public.student_report_rows(f)
        group by academic_year_name, semester_name
      ) g
    );
  elsif key = 'new_admissions' then
    return (
      select jsonb_build_object(
        'title', 'New Admissions',
        'columns', jsonb_build_array('Student Code', 'Name', 'Admission Date', 'Programme', 'Branch', 'Status'),
        'rows', coalesce(jsonb_agg(jsonb_build_array(student_code, full_name, admission_date, programme_name, branch_name, status) order by admission_date desc nulls last), '[]'::jsonb)
      )
      from public.student_report_rows(f)
      where admission_date >= date_trunc('month', now())::date
    );
  else
    raise exception 'Unsupported student report: %', p_report using errcode = '22023';
  end if;
end
$$;

grant execute on function public.student_report_rows(jsonb) to authenticated;
grant execute on function public.student_report(text, jsonb) to authenticated;

revoke all on function public.student_report_rows(jsonb) from public;
revoke all on function public.student_report(text, jsonb) from public;
grant execute on function public.student_report_rows(jsonb) to authenticated;
grant execute on function public.student_report(text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 16. Private storage buckets and scoped storage policies
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('student-photos', 'student-photos', false, 5242880,
   array['image/png', 'image/jpeg', 'image/webp']),
  ('student-documents', 'student-documents', false, 10485760,
   array['application/pdf', 'image/png', 'image/jpeg', 'image/webp',
         'application/msword',
         'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists student_photos_read_scope on storage.objects;
create policy student_photos_read_scope on storage.objects
  for select to authenticated
  using (
    bucket_id = 'student-photos'
    and public.can_read_student(split_part(name, '/', 1)::uuid)
  );

drop policy if exists student_photos_insert_scope on storage.objects;
create policy student_photos_insert_scope on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'student-photos'
    and split_part(name, '/', 1) ~* '^[0-9a-f-]{36}$'
    and (
      public.can_manage_student(split_part(name, '/', 1)::uuid)
      or exists (
        select 1 from public.students s
        where s.id = split_part(name, '/', 1)::uuid
          and s.profile_id = (select auth.uid())
      )
    )
  );

drop policy if exists student_photos_update_scope on storage.objects;
create policy student_photos_update_scope on storage.objects
  for update to authenticated
  using (
    bucket_id = 'student-photos'
    and (
      public.can_manage_student(split_part(name, '/', 1)::uuid)
      or exists (
        select 1 from public.students s
        where s.id = split_part(name, '/', 1)::uuid
          and s.profile_id = (select auth.uid())
      )
    )
  )
  with check (
    bucket_id = 'student-photos'
    and (
      public.can_manage_student(split_part(name, '/', 1)::uuid)
      or exists (
        select 1 from public.students s
        where s.id = split_part(name, '/', 1)::uuid
          and s.profile_id = (select auth.uid())
      )
    )
  );

drop policy if exists student_photos_delete_scope on storage.objects;
create policy student_photos_delete_scope on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'student-photos'
    and public.can_manage_student(split_part(name, '/', 1)::uuid)
  );

drop policy if exists student_documents_read_scope on storage.objects;
create policy student_documents_read_scope on storage.objects
  for select to authenticated
  using (
    bucket_id = 'student-documents'
    and public.can_read_student(split_part(name, '/', 1)::uuid)
  );

drop policy if exists student_documents_insert_scope on storage.objects;
create policy student_documents_insert_scope on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'student-documents'
    and split_part(name, '/', 1) ~* '^[0-9a-f-]{36}$'
    and public.can_manage_student(split_part(name, '/', 1)::uuid)
  );

drop policy if exists student_documents_update_scope on storage.objects;
create policy student_documents_update_scope on storage.objects
  for update to authenticated
  using (
    bucket_id = 'student-documents'
    and public.can_manage_student(split_part(name, '/', 1)::uuid)
  )
  with check (
    bucket_id = 'student-documents'
    and public.can_manage_student(split_part(name, '/', 1)::uuid)
  );

drop policy if exists student_documents_delete_scope on storage.objects;
create policy student_documents_delete_scope on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'student-documents'
    and public.can_manage_student(split_part(name, '/', 1)::uuid)
  );

comment on table public.students is
  'Phase 5 student master. Extends the legacy students table with tenant scope, lifecycle status and academic placement.';
comment on function public.student_report(text, jsonb) is
  'Returns a JSON report payload (title, columns, rows) for the student reporting module.';
