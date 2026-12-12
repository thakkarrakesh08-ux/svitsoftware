-- Phase 18: Dashboard & Analytics tables
create table if not exists public.dashboard_widgets (
  id uuid primary key default gen_random_uuid(),
  university_id uuid references public.universities(id) on delete cascade,
  widget_code text not null,
  widget_name text not null,
  widget_description text,
  widget_category text,
  data_source text,
  default_chart_type text,
  supported_roles text[],
  configuration_schema jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.dashboard_layouts (
  id uuid primary key default gen_random_uuid(),
  university_id uuid references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  department_id uuid references public.departments(id) on delete cascade,
  role_code text,
  user_id uuid references auth.users(id) on delete cascade,
  layout_name text,
  layout_configuration jsonb,
  is_default boolean not null default false,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.dashboard_widget_preferences (
  id uuid primary key default gen_random_uuid(),
  layout_id uuid not null references public.dashboard_layouts(id) on delete cascade,
  widget_id uuid not null references public.dashboard_widgets(id) on delete cascade,
  display_order int not null default 0,
  widget_size text,
  is_visible boolean not null default true,
  filter_configuration jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.dashboard_metric_snapshots (
  id uuid primary key default gen_random_uuid(),
  university_id uuid references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  department_id uuid references public.departments(id) on delete cascade,
  metric_code text not null,
  metric_value numeric,
  dimension_data jsonb,
  snapshot_date date not null,
  academic_year_id uuid references public.academic_years(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.report_definitions (
  id uuid primary key default gen_random_uuid(),
  university_id uuid references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  report_name text not null,
  report_code text not null,
  category text,
  data_source text,
  field_configuration jsonb,
  filter_configuration jsonb,
  sort_configuration jsonb,
  group_configuration jsonb,
  access_scope text,
  created_by uuid references auth.users(id),
  is_shared boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.report_execution_logs (
  id uuid primary key default gen_random_uuid(),
  report_definition_id uuid references public.report_definitions(id) on delete cascade,
  executed_by uuid references auth.users(id),
  execution_status text,
  started_at timestamptz,
  completed_at timestamptz,
  record_count int,
  output_format text,
  file_storage_path text,
  error_message text,
  created_at timestamptz not null default now()
);
create table if not exists public.scheduled_reports (
  id uuid primary key default gen_random_uuid(),
  university_id uuid references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  report_definition_id uuid references public.report_definitions(id) on delete cascade,
  schedule_name text not null,
  frequency text,
  schedule_configuration jsonb,
  timezone text,
  next_run_at timestamptz,
  last_run_at timestamptz,
  status text not null default 'active',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.scheduled_report_recipients (
  id uuid primary key default gen_random_uuid(),
  scheduled_report_id uuid not null references public.scheduled_reports(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  delivery_channel text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.report_access_logs (
  id uuid primary key default gen_random_uuid(),
  report_definition_id uuid references public.report_definitions(id) on delete cascade,
  user_id uuid references auth.users(id),
  action_type text,
  executed_at timestamptz not null default now(),
  metadata jsonb
);
create index if not exists idx_dashboard_layouts_user on public.dashboard_layouts(user_id);
create index if not exists idx_dashboard_metric_snapshots_scope on public.dashboard_metric_snapshots(university_id, college_id, department_id, snapshot_date);
create index if not exists idx_report_definitions_univ on public.report_definitions(university_id);
create index if not exists idx_scheduled_reports_next on public.scheduled_reports(next_run_at);
