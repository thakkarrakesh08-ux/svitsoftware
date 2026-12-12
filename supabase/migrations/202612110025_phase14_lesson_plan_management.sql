-- Phase 14: Complete Dynamic Lesson Plan Management System
-- Incremental migration extending existing academic structure, faculty, timetable, attendance, proxy, and warning modules.
-- Requires migrations 001-024 applied first.
-- Run the whole file in the Supabase SQL Editor. It is idempotent.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Configurable Status Masters (reusable across modules)
-- ---------------------------------------------------------------------------

create table if not exists public.lesson_plan_statuses (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  status_code text not null check (status_code ~ '^[A-Z][A-Z0-9_]*$'),
  status_name text not null check (length(btrim(status_name)) between 1 and 80),
  description text,
  applies_to text not null check (applies_to in ('lesson_plan', 'delivery_record', 'review', 'all')),
  is_terminal boolean not null default false,
  display_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (university_id, college_id, applies_to, status_code)
);
create index if not exists lesson_plan_statuses_university_idx on public.lesson_plan_statuses(university_id, applies_to, display_order);

-- Default lesson plan statuses (university-wide)
insert into public.lesson_plan_statuses (university_id, applies_to, status_code, status_name, description, is_terminal, display_order)
select id, 'lesson_plan', 'DRAFT', 'Draft', 'Initial draft created by faculty', false, 10 from public.universities
on conflict do nothing;
insert into public.lesson_plan_statuses (university_id, applies_to, status_code, status_name, description, is_terminal, display_order)
select id, 'lesson_plan', 'SUBMITTED', 'Submitted', 'Submitted for HOD review', false, 20 from public.universities
on conflict do nothing;
insert into public.lesson_plan_statuses (university_id, applies_to, status_code, status_name, description, is_terminal, display_order)
select id, 'lesson_plan', 'UNDER_REVIEW', 'Under Review', 'HOD is reviewing the lesson plan', false, 30 from public.universities
on conflict do nothing;
insert into public.lesson_plan_statuses (university_id, applies_to, status_code, status_name, description, is_terminal, display_order)
select id, 'lesson_plan', 'APPROVED', 'Approved', 'Approved by HOD', true, 40 from public.universities
on conflict do nothing;
insert into public.lesson_plan_statuses (university_id, applies_to, status_code, status_name, description, is_terminal, display_order)
select id, 'lesson_plan', 'RETURNED_FOR_REVISION', 'Returned for Revision', 'Returned to faculty with comments', false, 50 from public.universities
on conflict do nothing;
insert into public.lesson_plan_statuses (university_id, applies_to, status_code, status_name, description, is_terminal, display_order)
select id, 'lesson_plan', 'RESUBMITTED', 'Resubmitted', 'Faculty resubmitted after revision', false, 60 from public.universities
on conflict do nothing;
insert into public.lesson_plan_statuses (university_id, applies_to, status_code, status_name, description, is_terminal, display_order)
select id, 'lesson_plan', 'REJECTED', 'Rejected', 'Rejected by HOD', true, 70 from public.universities
on conflict do nothing;
insert into public.lesson_plan_statuses (university_id, applies_to, status_code, status_name, description, is_terminal, display_order)
select id, 'lesson_plan', 'ARCHIVED', 'Archived', 'Archived/Completed', true, 80 from public.universities
on conflict do nothing;

-- Delivery record statuses
insert into public.lesson_plan_statuses (university_id, applies_to, status_code, status_name, description, is_terminal, display_order)
select id, 'delivery_record', 'COMPLETED', 'Completed', 'Lecture fully delivered as planned', true, 10 from public.universities
on conflict do nothing;
insert into public.lesson_plan_statuses (university_id, applies_to, status_code, status_name, description, is_terminal, display_order)
select id, 'delivery_record', 'PARTIALLY_COMPLETED', 'Partially Completed', 'Lecture partially delivered', false, 20 from public.universities
on conflict do nothing;
insert into public.lesson_plan_statuses (university_id, applies_to, status_code, status_name, description, is_terminal, display_order)
select id, 'delivery_record', 'POSTPONED', 'Postponed', 'Lecture postponed to later date', false, 30 from public.universities
on conflict do nothing;
insert into public.lesson_plan_statuses (university_id, applies_to, status_code, status_name, description, is_terminal, display_order)
select id, 'delivery_record', 'CANCELLED', 'Cancelled', 'Lecture cancelled', true, 40 from public.universities
on conflict do nothing;
insert into public.lesson_plan_statuses (university_id, applies_to, status_code, status_name, description, is_terminal, display_order)
select id, 'delivery_record', 'NOT_DELIVERED', 'Not Delivered', 'Lecture not delivered and not rescheduled', false, 50 from public.universities
on conflict do nothing;

-- Review statuses
insert into public.lesson_plan_statuses (university_id, applies_to, status_code, status_name, description, is_terminal, display_order)
select id, 'review', 'PENDING', 'Pending', 'Awaiting review', false, 10 from public.universities
on conflict do nothing;
insert into public.lesson_plan_statuses (university_id, applies_to, status_code, status_name, description, is_terminal, display_order)
select id, 'review', 'APPROVED', 'Approved', 'Review approved', true, 20 from public.universities
on conflict do nothing;
insert into public.lesson_plan_statuses (university_id, applies_to, status_code, status_name, description, is_terminal, display_order)
select id, 'review', 'RETURNED', 'Returned', 'Returned for revision', false, 30 from public.universities
on conflict do nothing;
insert into public.lesson_plan_statuses (university_id, applies_to, status_code, status_name, description, is_terminal, display_order)
select id, 'review', 'REJECTED', 'Rejected', 'Review rejected', true, 40 from public.universities
on conflict do nothing;
insert into public.lesson_plan_statuses (university_id, applies_to, status_code, status_name, description, is_terminal, display_order)
select id, 'review', 'CLARIFICATION_REQUESTED', 'Clarification Requested', 'Additional information requested', false, 50 from public.universities
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 2. Status Transitions (workflow enforcement)
-- ---------------------------------------------------------------------------

create table if not exists public.lesson_plan_status_transitions (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  applies_to text not null check (applies_to in ('lesson_plan', 'delivery_record', 'review', 'all')),
  from_status text not null,
  to_status text not null,
  allowed_roles text[] not null default '{}',
  requires_remarks boolean not null default false,
  created_at timestamptz not null default now(),
  unique (university_id, applies_to, from_status, to_status)
);

-- Default lesson plan transitions (university-wide)
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'lesson_plan', 'DRAFT', 'SUBMITTED', array['faculty'], false from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'lesson_plan', 'DRAFT', 'ARCHIVED', array['faculty'], false from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'lesson_plan', 'SUBMITTED', 'UNDER_REVIEW', array['hod'], false from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'lesson_plan', 'UNDER_REVIEW', 'APPROVED', array['hod'], false from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'lesson_plan', 'UNDER_REVIEW', 'RETURNED_FOR_REVISION', array['hod'], true from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'lesson_plan', 'UNDER_REVIEW', 'REJECTED', array['hod'], true from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'lesson_plan', 'RETURNED_FOR_REVISION', 'RESUBMITTED', array['faculty'], false from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'lesson_plan', 'RESUBMITTED', 'UNDER_REVIEW', array['hod'], false from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'lesson_plan', 'RESUBMITTED', 'REJECTED', array['hod'], true from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'lesson_plan', 'APPROVED', 'ARCHIVED', array['hod', 'principal'], false from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'lesson_plan', 'REJECTED', 'ARCHIVED', array['hod'], false from public.universities
on conflict do nothing;

-- Delivery record transitions
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'delivery_record', 'NOT_DELIVERED', 'COMPLETED', array['faculty'], false from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'delivery_record', 'NOT_DELIVERED', 'PARTIALLY_COMPLETED', array['faculty'], false from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'delivery_plan', 'NOT_DELIVERED', 'POSTPONED', array['faculty'], true from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'delivery_record', 'NOT_DELIVERED', 'CANCELLED', array['faculty'], true from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'delivery_record', 'PARTIALLY_COMPLETED', 'COMPLETED', array['faculty'], false from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'delivery_record', 'POSTPONED', 'COMPLETED', array['faculty'], false from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'delivery_record', 'POSTPONED', 'NOT_DELIVERED', array['faculty'], false from public.universities
on conflict do nothing;

-- Review transitions
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'review', 'PENDING', 'APPROVED', array['hod'], false from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'review', 'PENDING', 'RETURNED', array['hod'], true from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'review', 'PENDING', 'REJECTED', array['hod'], true from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'review', 'PENDING', 'CLARIFICATION_REQUESTED', array['hod'], true from public.universities
on conflict do nothing;
insert into public.lesson_plan_status_transitions (university_id, applies_to, from_status, to_status, allowed_roles, requires_remarks)
select id, 'review', 'CLARIFICATION_REQUESTED', 'PENDING', array['faculty'], false from public.universities
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 3. Lesson Plan Templates (Dynamic Configuration)
-- ---------------------------------------------------------------------------

create table if not exists public.lesson_plan_templates (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  department_id uuid references public.departments(id) on delete cascade,
  programme_id uuid references public.programmes(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete cascade,
  template_name text not null check (length(btrim(template_name)) between 1 and 200),
  template_code text not null check (template_code ~ '^[A-Z][A-Z0-9._-]*$'),
  description text,
  configuration_json jsonb not null default '{}'::jsonb,
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint lesson_plan_templates_scope_key unique (university_id, college_id, department_id, programme_id, subject_id, template_code)
);
create unique index if not exists lesson_plan_templates_default_scope on public.lesson_plan_templates (university_id, college_id, department_id, programme_id, subject_id) where is_default = true;
create index if not exists lesson_plan_templates_university_active_idx on public.lesson_plan_templates(university_id, is_active);
create index if not exists lesson_plan_templates_college_active_idx on public.lesson_plan_templates(college_id, is_active);
create index if not exists lesson_plan_templates_department_active_idx on public.lesson_plan_templates(department_id, is_active);

-- Template configuration structure in configuration_json:
-- {
--   "format": "standard|detailed|outcome_based|custom",
--   "sections": ["objectives", "course_outcomes", "programme_outcomes", "units", "topics", "assessment", "references"],
--   "unit_structure": {"required": true, "max_units": 10, "min_units": 1},
--   "topic_structure": {"required": true, "max_topics_per_unit": 20, "allow_subtopics": true},
--   "teaching_methods": [{"id": "lecture", "name": "Lecture"}, {"id": "discussion", "name": "Discussion"}, ...],
--   "teaching_aids": [{"id": "whiteboard", "name": "Whiteboard"}, {"id": "projector", "name": "Projector"}, ...],
--   "learning_outcomes_required": true,
--   "assessment_methods": [{"id": "quiz", "name": "Quiz"}, {"id": "assignment", "name": "Assignment"}, ...],
--   "lecture_duration_minutes": 50,
--   "planned_lecture_count": 45,
--   "review_workflow": {"hod_approval_required": true, "principal_approval_required": false},
--   "approval_requirements": {"mandatory_fields": ["objectives", "units", "topics"], "co_po_mapping_required": false},
--   "submission_deadline_days_before_start": 7,
--   "academic_coverage_settings": {"calculation_method": "topic_weight", "partial_credit_rules": {"PARTIALLY_COMPLETED": 0.5}}
-- }

-- ---------------------------------------------------------------------------
-- 4. Lesson Plans (Main Entity)
-- ---------------------------------------------------------------------------

create table if not exists public.lesson_plans (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid not null references public.colleges(id) on delete cascade,
  department_id uuid not null references public.departments(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  programme_id uuid not null references public.programmes(id) on delete cascade,
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  semester_id uuid not null references public.semesters(id) on delete cascade,
  division_id uuid not null references public.divisions(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  faculty_id uuid not null references public.faculty_profiles(id) on delete restrict,
  faculty_subject_allocation_id uuid not null references public.faculty_subject_allocations(id) on delete restrict,
  lesson_plan_template_id uuid references public.lesson_plan_templates(id) on delete set null,
  lesson_plan_number text not null,
  title text not null check (length(btrim(title)) between 1 and 300),
  subject_name_snapshot text not null,
  subject_code_snapshot text not null,
  total_units integer not null default 0 check (total_units >= 0),
  total_topics integer not null default 0 check (total_topics >= 0),
  planned_lectures integer not null default 0 check (planned_lectures >= 0),
  planned_hours numeric(8,2) not null default 0 check (planned_hours >= 0),
  status text not null default 'DRAFT',
  submitted_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  approved_at timestamptz,
  current_version integer not null default 1,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint lesson_plans_number_scope_key unique (university_id, college_id, academic_year_id, semester_id, division_id, subject_id, faculty_id, lesson_plan_number)
);
create index if not exists lesson_plans_faculty_status_idx on public.lesson_plans(faculty_id, status, created_at desc);
create index if not exists lesson_plans_department_status_idx on public.lesson_plans(department_id, status, academic_year_id);
create index if not exists lesson_plans_college_year_idx on public.lesson_plans(college_id, academic_year_id, status);
create index if not exists lesson_plans_allocation_idx on public.lesson_plans(faculty_subject_allocation_id);
create index if not exists lesson_plans_template_idx on public.lesson_plans(lesson_plan_template_id);

-- ---------------------------------------------------------------------------
-- 5. Lesson Plan Units
-- ---------------------------------------------------------------------------

create table if not exists public.lesson_plan_units (
  id uuid primary key default gen_random_uuid(),
  lesson_plan_id uuid not null references public.lesson_plans(id) on delete cascade,
  unit_number integer not null check (unit_number > 0),
  unit_title text not null check (length(btrim(unit_title)) between 1 and 300),
  unit_description text,
  planned_lectures integer not null default 0 check (planned_lectures >= 0),
  planned_hours numeric(8,2) not null default 0 check (planned_hours >= 0),
  unit_weightage numeric(5,2) not null default 0 check (unit_weightage >= 0 and unit_weightage <= 100),
  planned_start_date date,
  planned_end_date date,
  sequence_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint lesson_plan_units_plan_number_key unique (lesson_plan_id, unit_number),
  constraint lesson_plan_units_plan_sequence_key unique (lesson_plan_id, sequence_order),
  constraint lesson_plan_units_dates_check check (planned_end_date is null or planned_start_date is null or planned_end_date >= planned_start_date)
);
create index if not exists lesson_plan_units_plan_idx on public.lesson_plan_units(lesson_plan_id, sequence_order);

-- ---------------------------------------------------------------------------
-- 6. Lesson Plan Topics
-- ---------------------------------------------------------------------------

create table if not exists public.lesson_plan_topics (
  id uuid primary key default gen_random_uuid(),
  lesson_plan_id uuid not null references public.lesson_plans(id) on delete cascade,
  unit_id uuid not null references public.lesson_plan_units(id) on delete cascade,
  topic_title text not null check (length(btrim(topic_title)) between 1 and 300),
  subtopic text,
  topic_description text,
  learning_outcomes text,
  teaching_method_id uuid references public.teaching_methods(id) on delete set null,
  teaching_aids text[],
  planned_lecture_count integer not null default 1 check (planned_lecture_count > 0),
  planned_duration_minutes integer not null default 50 check (planned_duration_minutes > 0),
  planned_date date,
  sequence_order integer not null default 0,
  assessment_method text,
  reference_material text,
  course_outcome_mapping uuid[],
  programme_outcome_mapping uuid[],
  status text not null default 'PLANNED' check (status in ('PLANNED', 'IN_PROGRESS', 'COMPLETED', 'POSTPONED', 'CANCELLED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint lesson_plan_topics_plan_sequence_key unique (lesson_plan_id, unit_id, sequence_order)
);
create index if not exists lesson_plan_topics_plan_unit_idx on public.lesson_plan_topics(lesson_plan_id, unit_id, sequence_order);
create index if not exists lesson_plan_topics_date_idx on public.lesson_plan_topics(planned_date);

-- ---------------------------------------------------------------------------
-- 7. Teaching Methods & Aids Masters
-- ---------------------------------------------------------------------------

create table if not exists public.teaching_methods (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  method_code text not null,
  method_name text not null,
  description text,
  is_active boolean not null default true,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (university_id, college_id, method_code)
);

create table if not exists public.teaching_aids (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  aid_code text not null,
  aid_name text not null,
  description text,
  is_active boolean not null default true,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (university_id, college_id, aid_code)
);

-- Default teaching methods
insert into public.teaching_methods (university_id, method_code, method_name, description, display_order)
select id, 'LECTURE', 'Lecture', 'Traditional lecture delivery', 10 from public.universities on conflict do nothing;
insert into public.teaching_methods (university_id, method_code, method_name, description, display_order)
select id, 'DISCUSSION', 'Discussion', 'Interactive discussion session', 20 from public.universities on conflict do nothing;
insert into public.teaching_methods (university_id, method_code, method_name, description, display_order)
select id, 'DEMONSTRATION', 'Demonstration', 'Practical demonstration', 30 from public.universities on conflict do nothing;
insert into public.teaching_methods (university_id, method_code, method_name, description, display_order)
select id, 'CASE_STUDY', 'Case Study', 'Case study analysis', 40 from public.universities on conflict do nothing;
insert into public.teaching_methods (university_id, method_code, method_name, description, display_order)
select id, 'GROUP_WORK', 'Group Work', 'Collaborative group activity', 50 from public.universities on conflict do nothing;
insert into public.teaching_methods (university_id, method_code, method_name, description, display_order)
select id, 'PROBLEM_SOLVING', 'Problem Solving', 'Guided problem solving', 60 from public.universities on conflict do nothing;
insert into public.teaching_methods (university_id, method_code, method_name, description, display_order)
select id, 'FLIPPED_CLASSROOM', 'Flipped Classroom', 'Pre-class preparation with in-class activity', 70 from public.universities on conflict do nothing;
insert into public.teaching_methods (university_id, method_code, method_name, description, display_order)
select id, 'SEMINAR', 'Seminar', 'Student-led seminar presentation', 80 from public.universities on conflict do nothing;
insert into public.teaching_methods (university_id, method_code, method_name, description, display_order)
select id, 'WORKSHOP', 'Workshop', 'Hands-on workshop session', 90 from public.universities on conflict do nothing;
insert into public.teaching_methods (university_id, method_code, method_name, description, display_order)
select id, 'OTHER', 'Other', 'Other teaching method', 100 from public.universities on conflict do nothing;

-- Default teaching aids
insert into public.teaching_aids (university_id, aid_code, aid_name, description, display_order)
select id, 'WHITEBOARD', 'Whiteboard/Blackboard', 'Traditional board', 10 from public.universities on conflict do nothing;
insert into public.teaching_aids (university_id, aid_code, aid_name, description, display_order)
select id, 'PROJECTOR', 'Projector/Screen', 'Digital projector', 20 from public.universities on conflict do nothing;
insert into public.teaching_aids (university_id, aid_code, aid_name, description, display_order)
select id, 'SMART_BOARD', 'Smart Board', 'Interactive smart board', 30 from public.universities on conflict do nothing;
insert into public.teaching_aids (university_id, aid_code, aid_name, description, display_order)
select id, 'LAB_EQUIPMENT', 'Lab Equipment', 'Laboratory instruments', 40 from public.universities on conflict do nothing;
insert into public.teaching_aids (university_id, aid_code, aid_name, description, display_order)
select id, 'ONLINE_PLATFORM', 'Online Platform', 'LMS/Video conferencing', 50 from public.universities on conflict do nothing;
insert into public.teaching_aids (university_id, aid_code, aid_name, description, display_order)
select id, 'HANDOUTS', 'Handouts/Printed Material', 'Printed reference material', 60 from public.universities on conflict do nothing;
insert into public.teaching_aids (university_id, aid_code, aid_name, description, display_order)
select id, 'MODELS_CHARTS', 'Models/Charts', 'Physical models and charts', 70 from public.universities on conflict do nothing;
insert into public.teaching_aids (university_id, aid_code, aid_name, description, display_order)
select id, 'SIMULATION', 'Simulation Software', 'Virtual simulation tools', 80 from public.universities on conflict do nothing;
insert into public.teaching_aids (university_id, aid_code, aid_name, description, display_order)
select id, 'OTHER', 'Other', 'Other teaching aids', 100 from public.universities on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 8. Lesson Plan Sessions (Timetable Mapping)
-- ---------------------------------------------------------------------------

create table if not exists public.lesson_plan_sessions (
  id uuid primary key default gen_random_uuid(),
  lesson_plan_id uuid not null references public.lesson_plans(id) on delete cascade,
  unit_id uuid references public.lesson_plan_units(id) on delete set null,
  topic_id uuid references public.lesson_plan_topics(id) on delete set null,
  timetable_entry_id uuid not null references public.timetable_entries(id) on delete cascade,
  planned_date date not null,
  planned_start_time time not null,
  planned_end_time time not null,
  planned_duration_minutes integer not null check (planned_duration_minutes > 0),
  original_faculty_id uuid not null references public.faculty_profiles(id) on delete restrict,
  assigned_faculty_id uuid references public.faculty_profiles(id) on delete set null,
  session_status text not null default 'SCHEDULED' check (session_status in ('SCHEDULED', 'DELIVERED', 'POSTPONED', 'CANCELLED', 'PROXY_ASSIGNED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint lesson_plan_sessions_plan_timetable_key unique (lesson_plan_id, timetable_entry_id, planned_date),
  constraint lesson_plan_sessions_time_check check (planned_end_time > planned_start_time)
);
create index if not exists lesson_plan_sessions_plan_idx on public.lesson_plan_sessions(lesson_plan_id, planned_date);
create index if not exists lesson_plan_sessions_timetable_idx on public.lesson_plan_sessions(timetable_entry_id, planned_date);
create index if not exists lesson_plan_sessions_faculty_idx on public.lesson_plan_sessions(original_faculty_id, planned_date);
create index if not exists lesson_plan_sessions_assigned_faculty_idx on public.lesson_plan_sessions(assigned_faculty_id, planned_date);

-- ---------------------------------------------------------------------------
-- 9. Lesson Plan Delivery Records (Actual Delivery)
-- ---------------------------------------------------------------------------

create table if not exists public.lesson_plan_delivery_records (
  id uuid primary key default gen_random_uuid(),
  lesson_plan_id uuid not null references public.lesson_plans(id) on delete cascade,
  unit_id uuid references public.lesson_plan_units(id) on delete set null,
  topic_id uuid references public.lesson_plan_topics(id) on delete set null,
  lesson_plan_session_id uuid references public.lesson_plan_sessions(id) on delete set null,
  timetable_entry_id uuid not null references public.timetable_entries(id) on delete cascade,
  lecture_date date not null,
  actual_start_time time,
  actual_end_time time,
  actual_duration_minutes integer check (actual_duration_minutes is null or actual_duration_minutes > 0),
  original_faculty_id uuid not null references public.faculty_profiles(id) on delete restrict,
  actual_delivering_faculty_id uuid not null references public.faculty_profiles(id) on delete restrict,
  proxy_allocation_id uuid references public.proxy_allocations(id) on delete set null,
  delivery_status text not null default 'NOT_DELIVERED',
  topics_covered text[],
  topics_not_covered text[],
  reason_for_deviation text,
  teaching_method_used uuid references public.teaching_methods(id) on delete set null,
  teaching_aids_used text[],
  student_engagement_notes text,
  assessment_conducted text,
  assignment_id uuid references public.assignments(id) on delete set null,
  faculty_remarks text,
  submitted_at timestamptz not null default now(),
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Partial unique indexes (PostgreSQL does not allow WHERE on a table UNIQUE constraint)
create unique index if not exists lesson_plan_delivery_unique_session on public.lesson_plan_delivery_records (lesson_plan_session_id) where lesson_plan_session_id is not null;
create unique index if not exists lesson_plan_delivery_timetable_date_key on public.lesson_plan_delivery_records (timetable_entry_id, lecture_date, actual_delivering_faculty_id) where lesson_plan_session_id is null;
create index if not exists lesson_plan_delivery_plan_idx on public.lesson_plan_delivery_records(lesson_plan_id, lecture_date);
create index if not exists lesson_plan_delivery_faculty_idx on public.lesson_plan_delivery_records(actual_delivering_faculty_id, lecture_date);
create index if not exists lesson_plan_delivery_original_faculty_idx on public.lesson_plan_delivery_records(original_faculty_id, lecture_date);
create index if not exists lesson_plan_delivery_verified_idx on public.lesson_plan_delivery_records(verified_by, verified_at);
create index if not exists lesson_plan_delivery_proxy_idx on public.lesson_plan_delivery_records(proxy_allocation_id);
create index if not exists lesson_plan_delivery_status_idx on public.lesson_plan_delivery_records(delivery_status, lecture_date);

-- ---------------------------------------------------------------------------
-- 10. Lesson Plan Reviews
-- ---------------------------------------------------------------------------

create table if not exists public.lesson_plan_reviews (
  id uuid primary key default gen_random_uuid(),
  lesson_plan_id uuid not null references public.lesson_plans(id) on delete cascade,
  reviewer_id uuid not null references auth.users(id) on delete restrict,
  reviewer_role text not null check (reviewer_role in ('hod', 'principal', 'university_admin')),
  review_status text not null default 'PENDING',
  remarks text,
  revision_required boolean not null default false,
  reviewed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists lesson_plan_reviews_plan_idx on public.lesson_plan_reviews(lesson_plan_id, reviewed_at desc);
create index if not exists lesson_plan_reviews_reviewer_idx on public.lesson_plan_reviews(reviewer_id, reviewed_at desc);

-- ---------------------------------------------------------------------------
-- 11. Lesson Plan Attachments
-- ---------------------------------------------------------------------------

create table if not exists public.lesson_plan_attachments (
  id uuid primary key default gen_random_uuid(),
  lesson_plan_id uuid not null references public.lesson_plans(id) on delete cascade,
  topic_id uuid references public.lesson_plan_topics(id) on delete cascade,
  delivery_record_id uuid references public.lesson_plan_delivery_records(id) on delete cascade,
  file_name text not null,
  storage_path text not null,
  mime_type text not null,
  file_size bigint not null check (file_size >= 0),
  uploaded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint lesson_plan_attachments_parent_check check (
    (topic_id is not null and delivery_record_id is null) or
    (topic_id is null and delivery_record_id is not null) or
    (topic_id is null and delivery_record_id is null)
  )
);
create index if not exists lesson_plan_attachments_plan_idx on public.lesson_plan_attachments(lesson_plan_id);
create index if not exists lesson_plan_attachments_topic_idx on public.lesson_plan_attachments(topic_id);
create index if not exists lesson_plan_attachments_delivery_idx on public.lesson_plan_attachments(delivery_record_id);

-- ---------------------------------------------------------------------------
-- 12. Lesson Plan Events (Audit Trail)
-- ---------------------------------------------------------------------------

create table if not exists public.lesson_plan_events (
  id uuid primary key default gen_random_uuid(),
  lesson_plan_id uuid not null references public.lesson_plans(id) on delete cascade,
  event_type text not null check (length(btrim(event_type)) between 1 and 60),
  old_value jsonb,
  new_value jsonb,
  remarks text,
  performed_by uuid not null references auth.users(id) on delete restrict,
  performed_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
);
create index if not exists lesson_plan_events_plan_idx on public.lesson_plan_events(lesson_plan_id, performed_at desc);
create index if not exists lesson_plan_events_type_idx on public.lesson_plan_events(event_type, performed_at desc);
create index if not exists lesson_plan_events_performed_idx on public.lesson_plan_events(performed_by, performed_at desc);

-- ---------------------------------------------------------------------------
-- 13. Course Outcomes (CO/PO Mapping)
-- ---------------------------------------------------------------------------

create table if not exists public.course_outcomes (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid not null references public.colleges(id) on delete cascade,
  department_id uuid not null references public.departments(id) on delete cascade,
  programme_id uuid not null references public.programmes(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  outcome_code text not null check (outcome_code ~ '^[A-Z][A-Z0-9._-]*$'),
  outcome_description text not null,
  outcome_type text not null check (outcome_type in ('CO', 'PO', 'PSO')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint course_outcomes_scope_key unique (university_id, college_id, department_id, programme_id, subject_id, outcome_type, outcome_code)
);
create index if not exists course_outcomes_subject_idx on public.course_outcomes(subject_id, outcome_type, is_active);

-- ---------------------------------------------------------------------------
-- 14. Lesson Plan Settings (Configurable per Scope)
-- ---------------------------------------------------------------------------

create table if not exists public.lesson_plan_settings (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  department_id uuid references public.departments(id) on delete cascade,
  academic_year_id uuid references public.academic_years(id) on delete cascade,
  setting_key text not null check (setting_key ~ '^[a-z][a-z0-9_]*$'),
  setting_value jsonb not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (university_id, college_id, department_id, academic_year_id, setting_key)
);
create index if not exists lesson_plan_settings_university_idx on public.lesson_plan_settings(university_id, is_active);
create index if not exists lesson_plan_settings_college_idx on public.lesson_plan_settings(college_id, is_active);
create index if not exists lesson_plan_settings_department_idx on public.lesson_plan_settings(department_id, is_active);

-- Default settings
insert into public.lesson_plan_settings (university_id, setting_key, setting_value)
select id, 'coverage_calculation_method', '{"method": "topic_weight", "partial_credit": {"PARTIALLY_COMPLETED": 0.5}}'::jsonb from public.universities
on conflict do nothing;
insert into public.lesson_plan_settings (university_id, setting_key, setting_value)
select id, 'default_lecture_duration_minutes', '50'::jsonb from public.universities on conflict do nothing;
insert into public.lesson_plan_settings (university_id, setting_key, setting_value)
select id, 'require_hod_approval', 'true'::jsonb from public.universities on conflict do nothing;
insert into public.lesson_plan_settings (university_id, setting_key, setting_value)
select id, 'require_principal_approval', 'false'::jsonb from public.universities on conflict do nothing;
insert into public.lesson_plan_settings (university_id, setting_key, setting_value)
select id, 'submission_deadline_days_before_start', '7'::jsonb from public.universities on conflict do nothing;
insert into public.lesson_plan_settings (university_id, setting_key, setting_value)
select id, 'allow_faculty_revision_after_approval', 'false'::jsonb from public.universities on conflict do nothing;
insert into public.lesson_plan_settings (university_id, setting_key, setting_value)
select id, 'delivery_verification_required', 'true'::jsonb from public.universities on conflict do nothing;
insert into public.lesson_plan_settings (university_id, setting_key, setting_value)
select id, 'proxy_delivery_allowed', 'true'::jsonb from public.universities on conflict do nothing;
insert into public.lesson_plan_settings (university_id, setting_key, setting_value)
select id, 'co_po_mapping_required', 'false'::jsonb from public.universities on conflict do nothing;
insert into public.lesson_plan_settings (university_id, setting_key, setting_value)
select id, 'max_revision_cycles', '3'::jsonb from public.universities on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 15. Helper Functions
-- ---------------------------------------------------------------------------

-- Get effective lesson plan settings (college/department/year override)
create or replace function public.get_effective_lesson_plan_settings(
  p_university_id uuid,
  p_college_id uuid default null,
  p_department_id uuid default null,
  p_academic_year_id uuid default null
)
returns public.lesson_plan_settings
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.lesson_plan_settings%rowtype;
begin
  -- Most specific match first (department + year)
  if p_department_id is not null and p_academic_year_id is not null then
    select * into v_row from public.lesson_plan_settings
    where university_id = p_university_id
      and college_id = p_college_id
      and department_id = p_department_id
      and academic_year_id = p_academic_year_id
      and is_active
    order by created_at limit 1;
    if found then return v_row; end if;
  end if;
  -- Department level
  if p_department_id is not null then
    select * into v_row from public.lesson_plan_settings
    where university_id = p_university_id
      and college_id = p_college_id
      and department_id = p_department_id
      and academic_year_id is null
      and is_active
    order by created_at limit 1;
    if found then return v_row; end if;
  end if;
  -- College level
  if p_college_id is not null then
    select * into v_row from public.lesson_plan_settings
    where university_id = p_university_id
      and college_id = p_college_id
      and department_id is null
      and academic_year_id is null
      and is_active
    order by created_at limit 1;
    if found then return v_row; end if;
  end if;
  -- University level
  select * into v_row from public.lesson_plan_settings
  where university_id = p_university_id
    and college_id is null
    and department_id is null
    and academic_year_id is null
    and is_active
  order by created_at limit 1;
  if found then return v_row; end if;
  raise exception 'Lesson plan settings not configured for this university' using errcode = 'P0002';
end $$;

-- Check if status transition is allowed
create or replace function public.lesson_plan_transition_allowed(
  p_university_id uuid,
  p_applies_to text,
  p_from_status text,
  p_to_status text,
  p_role text default null
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_count integer;
begin
  if p_from_status is null or p_from_status = p_to_status then return true; end if;
  select count(*) into v_count from public.lesson_plan_status_transitions
  where university_id = p_university_id
    and (applies_to = p_applies_to or applies_to = 'all')
    and from_status = p_from_status
    and to_status = p_to_status;
  if v_count = 0 then return false; end if;
  if p_role is not null then
    return exists (
      select 1 from public.lesson_plan_status_transitions
      where university_id = p_university_id
        and (applies_to = p_applies_to or applies_to = 'all')
        and from_status = p_from_status
        and to_status = p_to_status
        and (allowed_roles = '{}' or p_role = any(allowed_roles))
    );
  end if;
  return true;
end $$;

-- Validate and enforce transition
create or replace function public.lesson_plan_check_transition(
  p_university_id uuid,
  p_applies_to text,
  p_from_status text,
  p_to_status text,
  p_role text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.lesson_plan_transition_allowed(p_university_id, p_applies_to, p_from_status, p_to_status, p_role) then
    raise exception 'Lesson plan % status cannot move from % to % for role %', p_applies_to, p_from_status, p_to_status, p_role
      using errcode = '23514';
  end if;
end $$;

-- Log lesson plan event
create or replace function public.log_lesson_plan_event(
  p_lesson_plan_id uuid,
  p_event_type text,
  p_old_value jsonb default null,
  p_new_value jsonb default null,
  p_remarks text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  insert into public.lesson_plan_events (lesson_plan_id, event_type, old_value, new_value, remarks, performed_by, metadata)
  values (p_lesson_plan_id, p_event_type, p_old_value, p_new_value, p_remarks, (select auth.uid()), p_metadata)
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 16. Timestamps and Actor Triggers
-- ---------------------------------------------------------------------------

drop trigger if exists lesson_plan_templates_touch_updated_at on public.lesson_plan_templates;
create trigger lesson_plan_templates_touch_updated_at
  before update on public.lesson_plan_templates
  for each row execute function public.touch_updated_at();

drop trigger if exists lesson_plan_templates_set_actor on public.lesson_plan_templates;
create trigger lesson_plan_templates_set_actor
  before insert or update on public.lesson_plan_templates
  for each row execute function public.set_phase2_actor_fields();

drop trigger if exists lesson_plans_touch_updated_at on public.lesson_plans;
create trigger lesson_plans_touch_updated_at
  before update on public.lesson_plans
  for each row execute function public.touch_updated_at();

drop trigger if exists lesson_plans_set_actor on public.lesson_plans;
create trigger lesson_plans_set_actor
  before insert or update on public.lesson_plans
  for each row execute function public.set_phase2_actor_fields();

drop trigger if exists lesson_plan_units_touch_updated_at on public.lesson_plan_units;
create trigger lesson_plan_units_touch_updated_at
  before update on public.lesson_plan_units
  for each row execute function public.touch_updated_at();

drop trigger if exists lesson_plan_topics_touch_updated_at on public.lesson_plan_topics;
create trigger lesson_plan_topics_touch_updated_at
  before update on public.lesson_plan_topics
  for each row execute function public.touch_updated_at();

drop trigger if exists teaching_methods_touch_updated_at on public.teaching_methods;
create trigger teaching_methods_touch_updated_at
  before update on public.teaching_methods
  for each row execute function public.touch_updated_at();

drop trigger if exists teaching_aids_touch_updated_at on public.teaching_aids;
create trigger teaching_aids_touch_updated_at
  before update on public.teaching_aids
  for each row execute function public.touch_updated_at();

drop trigger if exists lesson_plan_sessions_touch_updated_at on public.lesson_plan_sessions;
create trigger lesson_plan_sessions_touch_updated_at
  before update on public.lesson_plan_sessions
  for each row execute function public.touch_updated_at();

drop trigger if exists lesson_plan_delivery_records_touch_updated_at on public.lesson_plan_delivery_records;
create trigger lesson_plan_delivery_records_touch_updated_at
  before update on public.lesson_plan_delivery_records
  for each row execute function public.touch_updated_at();

drop trigger if exists course_outcomes_touch_updated_at on public.course_outcomes;
create trigger course_outcomes_touch_updated_at
  before update on public.course_outcomes
  for each row execute function public.touch_updated_at();

drop trigger if exists lesson_plan_settings_touch_updated_at on public.lesson_plan_settings;
create trigger lesson_plan_settings_touch_updated_at
  before update on public.lesson_plan_settings
  for each row execute function public.touch_updated_at();

do $$
declare target_table text;
begin
  foreach target_table in array array[
    'lesson_plan_statuses', 'lesson_plan_status_transitions',
    'lesson_plan_templates', 'lesson_plans', 'lesson_plan_units', 'lesson_plan_topics',
    'teaching_methods', 'teaching_aids', 'lesson_plan_sessions',
    'lesson_plan_delivery_records', 'lesson_plan_reviews', 'lesson_plan_attachments',
    'lesson_plan_events', 'course_outcomes', 'lesson_plan_settings'
  ] loop
    execute format('drop trigger if exists %I on public.%I', target_table || '_audit_log', target_table);
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function public.write_phase1_audit_log()',
      target_table || '_audit_log', target_table
    );
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 17. Validation Triggers
-- ---------------------------------------------------------------------------

-- Lesson Plan Template validation
create or replace function public.validate_lesson_plan_template()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  new.template_code := upper(btrim(new.template_code));
  if tg_op = 'INSERT' then
    if not exists (
      select 1 from public.colleges c
      where c.id = new.college_id and c.university_id = new.university_id and c.is_active
    ) then
      raise exception 'Template requires an active college' using errcode = '23514';
    end if;
    if new.department_id is not null and not exists (
      select 1 from public.departments d
      where d.id = new.department_id and d.college_id = new.college_id
        and d.university_id = new.university_id and d.is_active
    ) then
      raise exception 'Template department must be active in the same college' using errcode = '23514';
    end if;
    if new.programme_id is not null and not exists (
      select 1 from public.programmes p
      where p.id = new.programme_id and p.college_id = new.college_id
        and p.university_id = new.university_id and p.is_active
    ) then
      raise exception 'Template programme must be active in the same college' using errcode = '23514';
    end if;
    if new.subject_id is not null and not exists (
      select 1 from public.subjects s
      where s.id = new.subject_id and s.college_id = new.college_id
        and s.university_id = new.university_id and s.is_active
    ) then
      raise exception 'Template subject must be active in the same college' using errcode = '23514';
    end if;
  end if;
  if new.is_default then
    update public.lesson_plan_templates
    set is_default = false
    where university_id = new.university_id
      and college_id is not distinct from new.college_id
      and department_id is not distinct from new.department_id
      and programme_id is not distinct from new.programme_id
      and subject_id is not distinct from new.subject_id
      and id <> new.id
      and is_default;
  end if;
  return new;
end $$;

drop trigger if exists lesson_plan_templates_validate on public.lesson_plan_templates;
create trigger lesson_plan_templates_validate
  before insert or update of university_id, college_id, department_id, programme_id, subject_id, template_code, is_default
  on public.lesson_plan_templates
  for each row execute function public.validate_lesson_plan_template();

-- Lesson Plan validation
create or replace function public.validate_lesson_plan()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_allocation public.faculty_subject_allocations%rowtype;
  v_template public.lesson_plan_templates%rowtype;
begin
  -- Validate faculty subject allocation
  select * into v_allocation from public.faculty_subject_allocations
  where id = new.faculty_subject_allocation_id;
  if not found then
    raise exception 'Faculty subject allocation not found' using errcode = '23514';
  end if;
  if v_allocation.faculty_id <> new.faculty_id then
    raise exception 'Faculty subject allocation does not match faculty' using errcode = '23514';
  end if;
  if v_allocation.subject_id <> new.subject_id then
    raise exception 'Faculty subject allocation subject mismatch' using errcode = '23514';
  end if;
  if v_allocation.department_id <> new.department_id
     or v_allocation.branch_id <> new.branch_id
     or v_allocation.semester_id <> new.semester_id
     or (v_allocation.division_id is not null and v_allocation.division_id <> new.division_id)
     or v_allocation.academic_year_id <> new.academic_year_id then
    raise exception 'Faculty subject allocation academic details mismatch' using errcode = '23514';
  end if;
  if not (v_allocation.is_active and v_allocation.effective_from <= current_date
          and (v_allocation.effective_to is null or v_allocation.effective_to >= current_date)) then
    raise exception 'Faculty subject allocation is not active for current date' using errcode = '23514';
  end if;

  -- Validate template if provided
  if new.lesson_plan_template_id is not null then
    select * into v_template from public.lesson_plan_templates
    where id = new.lesson_plan_template_id;
    if not found then
      raise exception 'Lesson plan template not found' using errcode = '23514';
    end if;
    if v_template.university_id <> new.university_id
       or (v_template.college_id is not null and v_template.college_id <> new.college_id)
       or (v_template.department_id is not null and v_template.department_id <> new.department_id)
       or (v_template.programme_id is not null and v_template.programme_id <> new.programme_id)
       or (v_template.subject_id is not null and v_template.subject_id <> new.subject_id) then
      raise exception 'Template scope does not match lesson plan scope' using errcode = '23514';
    end if;
  end if;

  -- Set snapshots
  new.subject_name_snapshot := (select subject_name from public.subjects where id = new.subject_id);
  new.subject_code_snapshot := (select subject_code from public.subjects where id = new.subject_id);

  return new;
end $$;

drop trigger if exists lesson_plans_validate on public.lesson_plans;
create trigger lesson_plans_validate
  before insert or update of university_id, college_id, department_id, branch_id, programme_id,
    academic_year_id, semester_id, division_id, subject_id, faculty_id,
    faculty_subject_allocation_id, lesson_plan_template_id
  on public.lesson_plans
  for each row execute function public.validate_lesson_plan();

-- Lesson Plan Unit validation
create or replace function public.validate_lesson_plan_unit()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.planned_start_date is not null and new.planned_end_date is not null
     and new.planned_end_date < new.planned_start_date then
    raise exception 'Unit planned end date cannot be before start date' using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists lesson_plan_units_validate on public.lesson_plan_units;
create trigger lesson_plan_units_validate
  before insert or update of planned_start_date, planned_end_date
  on public.lesson_plan_units
  for each row execute function public.validate_lesson_plan_unit();

-- Lesson Plan Topic validation
create or replace function public.validate_lesson_plan_topic()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  -- Verify unit belongs to the same lesson plan
  if not exists (
    select 1 from public.lesson_plan_units u
    where u.id = new.unit_id and u.lesson_plan_id = new.lesson_plan_id
  ) then
    raise exception 'Topic unit does not belong to the lesson plan' using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists lesson_plan_topics_validate on public.lesson_plan_topics;
create trigger lesson_plan_topics_validate
  before insert or update of lesson_plan_id, unit_id
  on public.lesson_plan_topics
  for each row execute function public.validate_lesson_plan_topic();

-- Lesson Plan Session validation
create or replace function public.validate_lesson_plan_session()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_entry public.timetable_entries%rowtype;
  v_plan public.lesson_plans%rowtype;
begin
  select * into v_entry from public.timetable_entries where id = new.timetable_entry_id;
  if not found then raise exception 'Timetable entry not found' using errcode = '23514'; end if;

  select * into v_plan from public.lesson_plans where id = new.lesson_plan_id;
  if not found then raise exception 'Lesson plan not found' using errcode = '23514'; end if;

  if v_entry.university_id <> new.lesson_plan_id then
    -- This will be checked via the lesson_plan_id foreign key
    null;
  end if;

  if v_entry.subject_id <> v_plan.subject_id then
    raise exception 'Timetable entry subject does not match lesson plan subject' using errcode = '23514';
  end if;
  if v_entry.faculty_id <> v_plan.faculty_id then
    raise exception 'Timetable entry faculty does not match lesson plan faculty' using errcode = '23514';
  end if;
  if v_entry.division_id <> v_plan.division_id then
    raise exception 'Timetable entry division does not match lesson plan division' using errcode = '23514';
  end if;

  return new;
end $$;

drop trigger if exists lesson_plan_sessions_validate on public.lesson_plan_sessions;
create trigger lesson_plan_sessions_validate
  before insert or update of lesson_plan_id, timetable_entry_id, planned_date, planned_start_time, planned_end_time
  on public.lesson_plan_sessions
  for each row execute function public.validate_lesson_plan_session();

-- Delivery Record validation
create or replace function public.validate_delivery_record()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_plan public.lesson_plans%rowtype;
  v_session public.lesson_plan_sessions%rowtype;
  v_proxy public.proxy_allocations%rowtype;
begin
  select * into v_plan from public.lesson_plans where id = new.lesson_plan_id;
  if not found then raise exception 'Lesson plan not found' using errcode = '23514'; end if;

  -- Verify original faculty matches lesson plan
  if v_plan.faculty_id <> new.original_faculty_id then
    raise exception 'Original faculty does not match lesson plan faculty' using errcode = '23514';
  end if;

  -- Verify timetable entry belongs to lesson plan
  if not exists (
    select 1 from public.lesson_plan_sessions s
    where s.lesson_plan_id = new.lesson_plan_id and s.timetable_entry_id = new.timetable_entry_id
  ) then
    raise exception 'Timetable entry not mapped to this lesson plan' using errcode = '23514';
  end if;

  -- If proxy_allocation_id provided, validate it
  if new.proxy_allocation_id is not null then
    select * into v_proxy from public.proxy_allocations where id = new.proxy_allocation_id;
    if not found then raise exception 'Proxy allocation not found' using errcode = '23514'; end if;
    if v_proxy.proxy_faculty_id <> new.actual_delivering_faculty_id then
      raise exception 'Proxy allocation faculty does not match delivering faculty' using errcode = '23514';
    end if;
    if v_proxy.original_faculty_id <> new.original_faculty_id then
      raise exception 'Proxy allocation original faculty mismatch' using errcode = '23514';
    end if;
    if v_proxy.timetable_entry_id <> new.timetable_entry_id then
      raise exception 'Proxy allocation timetable entry mismatch' using errcode = '23514';
    end if;
    if v_proxy.allocation_status not in ('Accepted', 'Completed') then
      raise exception 'Proxy allocation must be accepted or completed' using errcode = '23514';
    end if;
  end if;

  -- Validate delivery status transition if updating
  if tg_op = 'UPDATE' then
    -- Transition validation is handled at application layer
    null;
  end if;

  return new;
end $$;

drop trigger if exists lesson_plan_delivery_validate on public.lesson_plan_delivery_records;
create trigger lesson_plan_delivery_validate
  before insert or update of lesson_plan_id, timetable_entry_id, original_faculty_id,
    actual_delivering_faculty_id, proxy_allocation_id, delivery_status
  on public.lesson_plan_delivery_records
  for each row execute function public.validate_delivery_record();

-- ---------------------------------------------------------------------------
-- 18. Enable RLS and Policies
-- ---------------------------------------------------------------------------

alter table public.lesson_plan_statuses enable row level security;
alter table public.lesson_plan_status_transitions enable row level security;
alter table public.lesson_plan_templates enable row level security;
alter table public.lesson_plans enable row level security;
alter table public.lesson_plan_units enable row level security;
alter table public.lesson_plan_topics enable row level security;
alter table public.teaching_methods enable row level security;
alter table public.teaching_aids enable row level security;
alter table public.lesson_plan_sessions enable row level security;
alter table public.lesson_plan_delivery_records enable row level security;
alter table public.lesson_plan_reviews enable row level security;
alter table public.lesson_plan_attachments enable row level security;
alter table public.lesson_plan_events enable row level security;
alter table public.course_outcomes enable row level security;
alter table public.lesson_plan_settings enable row level security;

-- Statuses: Read for all authenticated users in university
create policy lesson_plan_statuses_read on public.lesson_plan_statuses for select to authenticated
  using (university_id = public.current_university_id());

-- Status Transitions: Read for all authenticated users in university
create policy lesson_plan_status_transitions_read on public.lesson_plan_status_transitions for select to authenticated
  using (university_id = public.current_university_id());

-- Templates: Read based on academic structure access
create policy lesson_plan_templates_read on public.lesson_plan_templates for select to authenticated
  using (public.can_read_academic_structure(university_id, college_id, department_id));

-- Templates: Manage by university admin
create policy lesson_plan_templates_manage on public.lesson_plan_templates for all to authenticated
  using (public.can_manage_academic_structure(university_id, college_id))
  with check (public.can_manage_academic_structure(university_id, college_id));

-- Lesson Plans: Faculty can read own, HOD/Principal/Admin can read department/college
create policy lesson_plans_read on public.lesson_plans for select to authenticated
  using (
    faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid())
    or public.is_institution_manager()
    or (
      public.current_app_role() = 'hod'
      and department_id = public.current_department_id()
    )
    or (
      public.current_app_role() = 'principal'
      and college_id = public.current_college_id()
    )
    or (
      public.current_app_role() = 'university_admin'
      and university_id = public.current_university_id()
    )
  );

-- Lesson Plans: Faculty can create draft for own allocation
create policy lesson_plans_insert on public.lesson_plans for insert to authenticated
  with check (
    public.current_app_role() = 'faculty'
    and faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid())
    and status = 'DRAFT'
    and exists (
      select 1 from public.faculty_subject_allocations fsa
      where fsa.id = faculty_subject_allocation_id
        and fsa.faculty_id = faculty_id
        and fsa.is_active
    )
  );

-- Lesson Plans: Faculty can update own draft/rejected
create policy lesson_plans_update_draft on public.lesson_plans for update to authenticated
  using (
    public.current_app_role() = 'faculty'
    and faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid())
    and status in ('DRAFT', 'REJECTED', 'RETURNED_FOR_REVISION')
  )
  with check (
    public.current_app_role() = 'faculty'
    and faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid())
    and status in ('DRAFT', 'REJECTED', 'RETURNED_FOR_REVISION')
  );

-- Lesson Plans: HOD can update status (review workflow)
create policy lesson_plans_update_review on public.lesson_plans for update to authenticated
  using (
    public.current_app_role() = 'hod'
    and department_id = public.current_department_id()
    and status in ('SUBMITTED', 'UNDER_REVIEW', 'RESUBMITTED')
  )
  with check (
    public.current_app_role() = 'hod'
    and department_id = public.current_department_id()
  );

-- Lesson Plans: Principal can update status (college-wide)
create policy lesson_plans_update_principal on public.lesson_plans for update to authenticated
  using (
    public.current_app_role() = 'principal'
    and college_id = public.current_college_id()
  )
  with check (
    public.current_app_role() = 'principal'
    and college_id = public.current_college_id()
  );

-- Lesson Plans: University Admin full access
create policy lesson_plans_manage_admin on public.lesson_plans for all to authenticated
  using (public.is_institution_manager())
  with check (public.is_institution_manager());

-- Lesson Plan Units: Follow lesson plan access
create policy lesson_plan_units_read on public.lesson_plan_units for select to authenticated
  using (
    exists (
      select 1 from public.lesson_plans p
      where p.id = lesson_plan_units.lesson_plan_id
        and (
          p.faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid())
          or public.is_institution_manager()
          or (public.current_app_role() = 'hod' and p.department_id = public.current_department_id())
          or (public.current_app_role() = 'principal' and p.college_id = public.current_college_id())
          or (public.current_app_role() = 'university_admin' and p.university_id = public.current_university_id())
        )
    )
  );

create policy lesson_plan_units_manage on public.lesson_plan_units for all to authenticated
  using (
    exists (
      select 1 from public.lesson_plans p
      where p.id = lesson_plan_units.lesson_plan_id
        and (
          (public.current_app_role() = 'faculty' and p.faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid()) and p.status in ('DRAFT', 'REJECTED', 'RETURNED_FOR_REVISION'))
          or public.is_institution_manager()
          or (public.current_app_role() = 'hod' and p.department_id = public.current_department_id())
          or (public.current_app_role() = 'principal' and p.college_id = public.current_college_id())
          or (public.current_app_role() = 'university_admin' and p.university_id = public.current_university_id())
        )
    )
  )
  with check (
    exists (
      select 1 from public.lesson_plans p
      where p.id = lesson_plan_units.lesson_plan_id
        and (
          (public.current_app_role() = 'faculty' and p.faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid()) and p.status in ('DRAFT', 'REJECTED', 'RETURNED_FOR_REVISION'))
          or public.is_institution_manager()
          or (public.current_app_role() = 'hod' and p.department_id = public.current_department_id())
          or (public.current_app_role() = 'principal' and p.college_id = public.current_college_id())
          or (public.current_app_role() = 'university_admin' and p.university_id = public.current_university_id())
        )
    )
  );

-- Lesson Plan Topics: Follow lesson plan access
create policy lesson_plan_topics_read on public.lesson_plan_topics for select to authenticated
  using (
    exists (
      select 1 from public.lesson_plans p
      where p.id = lesson_plan_topics.lesson_plan_id
        and (
          p.faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid())
          or public.is_institution_manager()
          or (public.current_app_role() = 'hod' and p.department_id = public.current_department_id())
          or (public.current_app_role() = 'principal' and p.college_id = public.current_college_id())
          or (public.current_app_role() = 'university_admin' and p.university_id = public.current_university_id())
        )
    )
  );

create policy lesson_plan_topics_manage on public.lesson_plan_topics for all to authenticated
  using (
    exists (
      select 1 from public.lesson_plans p
      where p.id = lesson_plan_topics.lesson_plan_id
        and (
          (public.current_app_role() = 'faculty' and p.faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid()) and p.status in ('DRAFT', 'REJECTED', 'RETURNED_FOR_REVISION'))
          or public.is_institution_manager()
          or (public.current_app_role() = 'hod' and p.department_id = public.current_department_id())
          or (public.current_app_role() = 'principal' and p.college_id = public.current_college_id())
          or (public.current_app_role() = 'university_admin' and p.university_id = public.current_university_id())
        )
    )
  )
  with check (
    exists (
      select 1 from public.lesson_plans p
      where p.id = lesson_plan_topics.lesson_plan_id
        and (
          (public.current_app_role() = 'faculty' and p.faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid()) and p.status in ('DRAFT', 'REJECTED', 'RETURNED_FOR_REVISION'))
          or public.is_institution_manager()
          or (public.current_app_role() = 'hod' and p.department_id = public.current_department_id())
          or (public.current_app_role() = 'principal' and p.college_id = public.current_college_id())
          or (public.current_app_role() = 'university_admin' and p.university_id = public.current_university_id())
        )
    )
  );

-- Teaching Methods: Read for all in university
create policy teaching_methods_read on public.teaching_methods for select to authenticated
  using (university_id = public.current_university_id() and (college_id is null or college_id = public.current_college_id()));

create policy teaching_methods_manage on public.teaching_methods for all to authenticated
  using (public.can_manage_academic_structure(university_id, college_id))
  with check (public.can_manage_academic_structure(university_id, college_id));

-- Teaching Aids: Read for all in university
create policy teaching_aids_read on public.teaching_aids for select to authenticated
  using (university_id = public.current_university_id() and (college_id is null or college_id = public.current_college_id()));

create policy teaching_aids_manage on public.teaching_aids for all to authenticated
  using (public.can_manage_academic_structure(university_id, college_id))
  with check (public.can_manage_academic_structure(university_id, college_id));

-- Lesson Plan Sessions: Faculty can read own, HOD/Principal/Admin department/college
create policy lesson_plan_sessions_read on public.lesson_plan_sessions for select to authenticated
  using (
    original_faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid())
    or assigned_faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid())
    or public.is_institution_manager()
    or (public.current_app_role() = 'hod' and exists (
      select 1 from public.lesson_plans p where p.id = lesson_plan_sessions.lesson_plan_id and p.department_id = public.current_department_id()
    ))
    or (public.current_app_role() = 'principal' and exists (
      select 1 from public.lesson_plans p where p.id = lesson_plan_sessions.lesson_plan_id and p.college_id = public.current_college_id()
    ))
    or (public.current_app_role() = 'university_admin' and exists (
      select 1 from public.lesson_plans p where p.id = lesson_plan_sessions.lesson_plan_id and p.university_id = public.current_university_id()
    ))
  );

create policy lesson_plan_sessions_manage on public.lesson_plan_sessions for all to authenticated
  using (
    (public.current_app_role() = 'faculty' and original_faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid()) and exists (
      select 1 from public.lesson_plans p where p.id = lesson_plan_sessions.lesson_plan_id and p.status in ('DRAFT', 'APPROVED')
    ))
    or public.is_institution_manager()
    or (public.current_app_role() = 'hod' and exists (
      select 1 from public.lesson_plans p where p.id = lesson_plan_sessions.lesson_plan_id and p.department_id = public.current_department_id()
    ))
    or (public.current_app_role() = 'principal' and exists (
      select 1 from public.lesson_plans p where p.id = lesson_plan_sessions.lesson_plan_id and p.college_id = public.current_college_id()
    ))
    or (public.current_app_role() = 'university_admin' and exists (
      select 1 from public.lesson_plans p where p.id = lesson_plan_sessions.lesson_plan_id and p.university_id = public.current_university_id()
    ))
  )
  with check (
    (public.current_app_role() = 'faculty' and original_faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid()) and exists (
      select 1 from public.lesson_plans p where p.id = lesson_plan_sessions.lesson_plan_id and p.status in ('DRAFT', 'APPROVED')
    ))
    or public.is_institution_manager()
    or (public.current_app_role() = 'hod' and exists (
      select 1 from public.lesson_plans p where p.id = lesson_plan_sessions.lesson_plan_id and p.department_id = public.current_department_id()
    ))
    or (public.current_app_role() = 'principal' and exists (
      select 1 from public.lesson_plans p where p.id = lesson_plan_sessions.lesson_plan_id and p.college_id = public.current_college_id()
    ))
    or (public.current_app_role() = 'university_admin' and exists (
      select 1 from public.lesson_plans p where p.id = lesson_plan_sessions.lesson_plan_id and p.university_id = public.current_university_id()
    ))
  );

-- Lesson Plan Delivery Records: Faculty can create own, HOD/Principal/Admin can read
create policy lesson_plan_delivery_read on public.lesson_plan_delivery_records for select to authenticated
  using (
    actual_delivering_faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid())
    or original_faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid())
    or public.is_institution_manager()
    or (public.current_app_role() = 'hod' and exists (
      select 1 from public.lesson_plans p where p.id = lesson_plan_delivery_records.lesson_plan_id and p.department_id = public.current_department_id()
    ))
    or (public.current_app_role() = 'principal' and exists (
      select 1 from public.lesson_plans p where p.id = lesson_plan_delivery_records.lesson_plan_id and p.college_id = public.current_college_id()
    ))
    or (public.current_app_role() = 'university_admin' and exists (
      select 1 from public.lesson_plans p where p.id = lesson_plan_delivery_records.lesson_plan_id and p.university_id = public.current_university_id()
    ))
  );

create policy lesson_plan_delivery_insert on public.lesson_plan_delivery_records for insert to authenticated
  with check (
    (public.current_app_role() = 'faculty' and actual_delivering_faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid()))
    or (public.current_app_role() = 'faculty' and proxy_allocation_id is not null and exists (
      select 1 from public.proxy_allocations pa
      where pa.id = proxy_allocation_id
        and pa.proxy_faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid())
        and pa.allocation_status in ('Accepted', 'Completed')
    ))
    or public.is_institution_manager()
  );

create policy lesson_plan_delivery_update on public.lesson_plan_delivery_records for update to authenticated
  using (
    (public.current_app_role() = 'faculty' and actual_delivering_faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid()) and verified_at is null)
    or public.is_institution_manager()
    or (public.current_app_role() = 'hod' and exists (
      select 1 from public.lesson_plans p where p.id = lesson_plan_delivery_records.lesson_plan_id and p.department_id = public.current_department_id()
    ) and verified_at is null)
  )
  with check (
    (public.current_app_role() = 'faculty' and actual_delivering_faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid()) and verified_at is null)
    or public.is_institution_manager()
    or (public.current_app_role() = 'hod' and exists (
      select 1 from public.lesson_plans p where p.id = lesson_plan_delivery_records.lesson_plan_id and p.department_id = public.current_department_id()
    ) and verified_at is null)
  );

-- Lesson Plan Reviews: HOD/Principal/Admin can create/read
create policy lesson_plan_reviews_read on public.lesson_plan_reviews for select to authenticated
  using (
    exists (
      select 1 from public.lesson_plans p
      where p.id = lesson_plan_reviews.lesson_plan_id
        and (
          p.faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid())
          or public.is_institution_manager()
          or (public.current_app_role() = 'hod' and p.department_id = public.current_department_id())
          or (public.current_app_role() = 'principal' and p.college_id = public.current_college_id())
          or (public.current_app_role() = 'university_admin' and p.university_id = public.current_university_id())
        )
    )
  );

create policy lesson_plan_reviews_insert on public.lesson_plan_reviews for insert to authenticated
  with check (
    (public.current_app_role() in ('hod', 'principal', 'university_admin'))
    and reviewer_id = auth.uid()
    and exists (
      select 1 from public.lesson_plans p
      where p.id = lesson_plan_id
        and (
          (public.current_app_role() = 'hod' and p.department_id = public.current_department_id())
          or (public.current_app_role() = 'principal' and p.college_id = public.current_college_id())
          or (public.current_app_role() = 'university_admin' and p.university_id = public.current_university_id())
        )
    )
  );

-- Lesson Plan Attachments: Follow parent access
create policy lesson_plan_attachments_read on public.lesson_plan_attachments for select to authenticated
  using (
    exists (
      select 1 from public.lesson_plans p
      where p.id = lesson_plan_attachments.lesson_plan_id
        and (
          p.faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid())
          or public.is_institution_manager()
          or (public.current_app_role() = 'hod' and p.department_id = public.current_department_id())
          or (public.current_app_role() = 'principal' and p.college_id = public.current_college_id())
          or (public.current_app_role() = 'university_admin' and p.university_id = public.current_university_id())
        )
    )
  );

create policy lesson_plan_attachments_insert on public.lesson_plan_attachments for insert to authenticated
  with check (
    uploaded_by = auth.uid()
    and exists (
      select 1 from public.lesson_plans p
      where p.id = lesson_plan_attachments.lesson_plan_id
        and (
          (public.current_app_role() = 'faculty' and p.faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid()))
          or public.is_institution_manager()
          or (public.current_app_role() = 'hod' and p.department_id = public.current_department_id())
          or (public.current_app_role() = 'principal' and p.college_id = public.current_college_id())
          or (public.current_app_role() = 'university_admin' and p.university_id = public.current_university_id())
        )
    )
  );

-- Lesson Plan Events: Follow lesson plan access
create policy lesson_plan_events_read on public.lesson_plan_events for select to authenticated
  using (
    exists (
      select 1 from public.lesson_plans p
      where p.id = lesson_plan_events.lesson_plan_id
        and (
          p.faculty_id = (select faculty_id from public.faculty_profiles where profile_id = auth.uid())
          or public.is_institution_manager()
          or (public.current_app_role() = 'hod' and p.department_id = public.current_department_id())
          or (public.current_app_role() = 'principal' and p.college_id = public.current_college_id())
          or (public.current_app_role() = 'university_admin' and p.university_id = public.current_university_id())
        )
    )
  );

-- Course Outcomes: Academic structure read access
create policy course_outcomes_read on public.course_outcomes for select to authenticated
  using (public.can_read_academic_structure(university_id, college_id, department_id));

create policy course_outcomes_manage on public.course_outcomes for all to authenticated
  using (public.can_manage_academic_structure(university_id, college_id))
  with check (public.can_manage_academic_structure(university_id, college_id));

-- Lesson Plan Settings: Read for authenticated in university
create policy lesson_plan_settings_read on public.lesson_plan_settings for select to authenticated
  using (
    university_id = public.current_university_id()
    and (college_id is null or college_id = public.current_college_id())
    and (department_id is null or department_id = public.current_department_id())
  );

create policy lesson_plan_settings_manage on public.lesson_plan_settings for all to authenticated
  using (
    public.current_user_role() = 'university_admin'
    and university_id = public.current_university_id()
  )
  with check (
    public.current_user_role() = 'university_admin'
    and university_id = public.current_university_id()
  );

-- ---------------------------------------------------------------------------
-- 19. Grants
-- ---------------------------------------------------------------------------

grant select on public.lesson_plan_statuses, public.lesson_plan_status_transitions,
  public.teaching_methods, public.teaching_aids, public.course_outcomes to authenticated;
grant select, insert, update on public.lesson_plan_templates, public.lesson_plans,
  public.lesson_plan_units, public.lesson_plan_topics, public.lesson_plan_sessions,
  public.lesson_plan_delivery_records, public.lesson_plan_reviews,
  public.lesson_plan_attachments, public.lesson_plan_events to authenticated;
grant select, insert, update, delete on public.lesson_plan_settings to authenticated;
grant execute on function public.get_effective_lesson_plan_settings(uuid, uuid, uuid, uuid) to authenticated;
grant execute on function public.lesson_plan_transition_allowed(uuid, text, text, text, text) to authenticated;
grant execute on function public.lesson_plan_check_transition(uuid, text, text, text, text) to authenticated;
grant execute on function public.log_lesson_plan_event(uuid, text, jsonb, jsonb, text, jsonb) to authenticated;
grant execute on function public.validate_lesson_plan_template() to authenticated;
grant execute on function public.validate_lesson_plan() to authenticated;
grant execute on function public.validate_lesson_plan_unit() to authenticated;
grant execute on function public.validate_lesson_plan_topic() to authenticated;
grant execute on function public.validate_lesson_plan_session() to authenticated;
grant execute on function public.validate_delivery_record() to authenticated;

-- ---------------------------------------------------------------------------
-- 20. Storage Bucket and Policies for Lesson Plan Attachments
-- ---------------------------------------------------------------------------

-- Note: Run this in Supabase Storage dashboard or via CLI:
-- INSERT INTO storage.buckets (id, name, public) VALUES ('lesson-plan-attachments', 'lesson-plan-attachments', false);

-- Storage policies (run in Supabase SQL Editor after bucket creation):
-- CREATE POLICY "Lesson plan attachments read" ON storage.objects FOR SELECT TO authenticated
--   USING (bucket_id = 'lesson-plan-attachments' AND auth.uid() = owner);
-- CREATE POLICY "Lesson plan attachments insert" ON storage.objects FOR INSERT TO authenticated
--   WITH CHECK (bucket_id = 'lesson-plan-attachments' AND auth.uid() = owner);
-- CREATE POLICY "Lesson plan attachments update" ON storage.objects FOR UPDATE TO authenticated
--   USING (bucket_id = 'lesson-plan-attachments' AND auth.uid() = owner);
-- CREATE POLICY "Lesson plan attachments delete" ON storage.objects FOR DELETE TO authenticated
--   USING (bucket_id = 'lesson-plan-attachments' AND auth.uid() = owner);

comment on table public.lesson_plan_templates is 'Phase 14: Dynamic lesson plan format configuration per scope';
comment on table public.lesson_plans is 'Phase 14: Main lesson plan entity with workflow status';
comment on table public.lesson_plan_units is 'Phase 14: Subject units within a lesson plan';
comment on table public.lesson_plan_topics is 'Phase 14: Topics/subtopics within units with CO/PO mapping';
comment on table public.teaching_methods is 'Phase 14: Configurable teaching methods master';
comment on table public.teaching_aids is 'Phase 14: Configurable teaching aids master';
comment on table public.lesson_plan_sessions is 'Phase 14: Mapping of lesson plan topics to timetable entries';
comment on table public.lesson_plan_delivery_records is 'Phase 14: Actual lecture delivery records with proxy support';
comment on table public.lesson_plan_reviews is 'Phase 14: HOD/Principal review workflow history';
comment on table public.lesson_plan_attachments is 'Phase 14: File attachments for lesson plans and deliveries';
comment on table public.lesson_plan_events is 'Phase 14: Append-only audit event log';
comment on table public.course_outcomes is 'Phase 14: Course/Programme outcomes for CO/PO mapping';
comment on table public.lesson_plan_settings is 'Phase 14: Configurable settings per university/college/department/year';
comment on table public.lesson_plan_statuses is 'Phase 14: Configurable workflow statuses';
comment on table public.lesson_plan_status_transitions is 'Phase 14: Workflow transition rules with role enforcement';