-- Phase 19: Dynamic settings tables
create table if not exists public.system_setting_definitions (
  id uuid primary key default gen_random_uuid(),
  setting_code text not null unique,
  setting_name text not null,
  description text,
  category text,
  data_type text,
  default_value text,
  validation_schema jsonb,
  allowed_values jsonb,
  allowed_scopes text[],
  is_sensitive boolean not null default false,
  is_security_critical boolean not null default false,
  is_editable boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.system_setting_values (
  id uuid primary key default gen_random_uuid(),
  university_id uuid references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  department_id uuid references public.departments(id) on delete cascade,
  role_code text,
  user_id uuid references auth.users(id) on delete cascade,
  setting_definition_id uuid not null references public.system_setting_definitions(id) on delete cascade,
  setting_value text,
  effective_from timestamptz,
  effective_to timestamptz,
  status text not null default 'published',
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.university_branding (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  logo_path text,
  seal_path text,
  favicon_path text,
  theme_configuration jsonb,
  letterhead_configuration jsonb,
  footer_configuration jsonb,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
create table if not exists public.college_branding (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  college_id uuid not null references public.colleges(id) on delete cascade,
  logo_path text,
  header_logo_path text,
  seal_path text,
  favicon_path text,
  theme_configuration jsonb,
  login_configuration jsonb,
  letterhead_configuration jsonb,
  footer_configuration jsonb,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
create table if not exists public.configuration_change_logs (
  id uuid primary key default gen_random_uuid(),
  university_id uuid references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  setting_code text,
  old_value text,
  new_value text,
  change_reason text,
  changed_by uuid references auth.users(id),
  changed_at timestamptz not null default now(),
  source_module text,
  effective_from timestamptz
);
create table if not exists public.configuration_versions (
  id uuid primary key default gen_random_uuid(),
  configuration_type text,
  university_id uuid references public.universities(id) on delete cascade,
  college_id uuid references public.colleges(id) on delete cascade,
  version_number int not null default 1,
  configuration_snapshot jsonb,
  status text not null default 'draft',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  published_at timestamptz
);
create index if not exists idx_setting_values_def on public.system_setting_values(setting_definition_id);
create index if not exists idx_college_branding_college on public.college_branding(college_id);
