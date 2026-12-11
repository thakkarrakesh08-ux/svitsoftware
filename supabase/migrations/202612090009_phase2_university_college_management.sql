alter table public.universities
  add column if not exists logo_path text,
  add column if not exists address_line_1 text,
  add column if not exists address_line_2 text,
  add column if not exists city text,
  add column if not exists state text,
  add column if not exists country text,
  add column if not exists pin_code text,
  add column if not exists official_email text,
  add column if not exists contact_number text,
  add column if not exists website text,
  add column if not exists establishment_date date,
  add column if not exists description text,
  add column if not exists primary_theme_color text not null default '#142B4A',
  add column if not exists secondary_theme_color text not null default '#3D6F9F',
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists updated_by uuid references auth.users(id) on delete set null;

alter table public.colleges
  add column if not exists logo_path text,
  add column if not exists short_name text,
  add column if not exists college_type text,
  add column if not exists affiliation_name text,
  add column if not exists address_line_1 text,
  add column if not exists address_line_2 text,
  add column if not exists city text,
  add column if not exists district text,
  add column if not exists state text,
  add column if not exists country text,
  add column if not exists pin_code text,
  add column if not exists official_email text,
  add column if not exists contact_number text,
  add column if not exists alternate_contact_number text,
  add column if not exists website text,
  add column if not exists primary_theme_color text not null default '#142B4A',
  add column if not exists secondary_theme_color text not null default '#3D6F9F',
  add column if not exists principal_user_id uuid references public.profiles(id) on delete set null,
  add column if not exists establishment_date date,
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists updated_by uuid references auth.users(id) on delete set null;

update public.colleges
set address_line_1 = address
where address_line_1 is null and address is not null;

update public.colleges
set primary_theme_color = theme_color
where primary_theme_color = '#142B4A'
  and theme_color is not null
  and theme_color ~ '^#[0-9A-Fa-f]{6}$'
  and theme_color <> '#142B4A';

create unique index if not exists colleges_university_code_ci_key
  on public.colleges(university_id, upper(btrim(college_code)));
create index if not exists colleges_university_city_idx
  on public.colleges(university_id, city);
create index if not exists colleges_university_created_idx
  on public.colleges(university_id, created_at desc);
create index if not exists colleges_principal_idx
  on public.colleges(university_id, id, principal_user_id);
create index if not exists user_roles_principal_lookup_idx
  on public.user_roles(university_id, college_id, user_id)
  where role = 'principal' and is_active;

do $$
begin
  alter table public.universities
    add constraint universities_profile_name_check check (length(btrim(name)) between 2 and 200),
    add constraint universities_profile_code_check check (code ~ '^[A-Za-z0-9-]{2,32}$'),
    add constraint universities_profile_logo_path_check check (
      logo_path is null or logo_path like 'universities/' || id::text || '/%'
    ),
    add constraint universities_profile_email_check check (
      official_email is null or official_email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'
    ),
    add constraint universities_profile_website_check check (
      website is null or website ~* '^https?://[^[:space:]]+$'
    ),
    add constraint universities_profile_colors_check check (
      primary_theme_color ~ '^#[0-9A-Fa-f]{6}$'
      and secondary_theme_color ~ '^#[0-9A-Fa-f]{6}$'
    );
exception when others then null;
end $$;

do $$
begin
  alter table public.colleges
    add constraint colleges_name_check check (length(btrim(college_name)) between 2 and 160),
    add constraint colleges_code_check check (college_code ~* '^[A-Z0-9-]{2,32}$'),
    add constraint colleges_short_name_check check (
      short_name is null or length(btrim(short_name)) between 1 and 40
    ),
    add constraint colleges_type_check check (
      college_type is null or length(btrim(college_type)) between 1 and 80
    ),
    add constraint colleges_affiliation_check check (
      affiliation_name is null or length(btrim(affiliation_name)) between 1 and 200
    ),
    add constraint colleges_pin_code_check check (
      pin_code is null or pin_code ~ '^[A-Za-z0-9 -]{3,16}$'
    ),
    add constraint colleges_email_check check (
      official_email is null or official_email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'
    ),
    add constraint colleges_website_check check (
      website is null or website ~* '^https?://[^[:space:]]+$'
    ),
    add constraint colleges_logo_path_check check (
      logo_path is null or logo_path like university_id::text || '/' || id::text || '/%'
    ),
    add constraint colleges_colors_check check (
      primary_theme_color ~ '^#[0-9A-Fa-f]{6}$'
      and secondary_theme_color ~ '^#[0-9A-Fa-f]{6}$'
    );
exception when others then null;
end $$;

create or replace function public.set_phase2_actor_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'colleges' then
    if tg_op = 'INSERT' then
      new.created_by := (select auth.uid());
      new.updated_by := (select auth.uid());
    else
      new.created_by := old.created_by;
      new.updated_by := (select auth.uid());
      if new.primary_theme_color is distinct from old.primary_theme_color then
        new.theme_color := new.primary_theme_color;
      elsif new.theme_color is distinct from old.theme_color then
        new.primary_theme_color := new.theme_color;
      end if;
    end if;
  else
    if tg_op = 'INSERT' then
      new.created_by := (select auth.uid());
      new.updated_by := (select auth.uid());
    else
      new.created_by := old.created_by;
      new.updated_by := (select auth.uid());
    end if;
  end if;
  return new;
end
$$;

drop trigger if exists colleges_set_phase2_actor_fields on public.colleges;
create trigger colleges_set_phase2_actor_fields
  before insert or update on public.colleges
  for each row execute function public.set_phase2_actor_fields();

drop trigger if exists universities_set_phase2_actor_fields on public.universities;
create trigger universities_set_phase2_actor_fields
  before insert or update on public.universities
  for each row execute function public.set_phase2_actor_fields();

create or replace function public.validate_college_principal()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.college_code := upper(btrim(new.college_code));
  if new.principal_user_id is not null and not exists (
    select 1
    from public.user_roles ur
    join public.profiles p on p.id = ur.user_id and p.is_active
    where ur.user_id = new.principal_user_id
      and ur.university_id = new.university_id
      and ur.college_id = new.id
      and ur.role = 'principal'::public.user_role_type
      and ur.is_active
  ) then
    raise exception 'Principal must have an active Principal membership in this college and university'
      using errcode = '23514';
  end if;
  return new;
end
$$;

drop trigger if exists colleges_validate_principal on public.colleges;
create trigger colleges_validate_principal
  before insert or update of university_id, college_code, principal_user_id on public.colleges
  for each row execute function public.validate_college_principal();

create or replace function public.clear_invalid_college_principal()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  principal_membership_removed boolean := false;
begin
  if old.role = 'principal'::public.user_role_type and old.is_active then
    if tg_op = 'DELETE' then
      principal_membership_removed := true;
    else
      principal_membership_removed := (
        new.is_active is distinct from true
        or new.role is distinct from 'principal'::public.user_role_type
        or new.user_id is distinct from old.user_id
        or new.university_id is distinct from old.university_id
        or new.college_id is distinct from old.college_id
      );
    end if;
    if principal_membership_removed then
      if not exists (
        select 1
        from public.user_roles ur
        where ur.user_id = old.user_id
          and ur.university_id = old.university_id
          and ur.college_id = old.college_id
          and ur.role = 'principal'::public.user_role_type
          and ur.is_active
          and (tg_op = 'DELETE' or ur.id <> old.id)
      ) then
        update public.colleges
        set principal_user_id = null
        where university_id = old.university_id
          and id = old.college_id
          and principal_user_id = old.user_id;
      end if;
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$$;

drop trigger if exists user_roles_clear_invalid_principal on public.user_roles;
create trigger user_roles_clear_invalid_principal
  after update of user_id, university_id, college_id, role, is_active or delete on public.user_roles
  for each row execute function public.clear_invalid_college_principal();

create or replace function public.clear_inactive_profile_principal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.is_active and not new.is_active then
    update public.colleges
    set principal_user_id = null
    where principal_user_id = new.id;
  end if;
  return new;
end
$$;

drop trigger if exists profiles_clear_inactive_principal on public.profiles;
create trigger profiles_clear_inactive_principal
  after update of is_active on public.profiles
  for each row execute function public.clear_inactive_profile_principal();

create or replace function public.prevent_audit_log_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Audit history is immutable'
    using errcode = '42501';
end
$$;

drop trigger if exists audit_logs_immutable on public.audit_logs;
create trigger audit_logs_immutable
  before update or delete on public.audit_logs
  for each row execute function public.prevent_audit_log_mutation();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'college-assets',
  'college-assets',
  false,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists college_assets_read_scope on storage.objects;
create policy college_assets_read_scope on storage.objects
  for select to authenticated
  using (
    bucket_id = 'college-assets'
    and (
      (
        split_part(name, '/', 1) = 'universities'
        and split_part(name, '/', 2) = public.current_university_id()::text
      )
      or exists (
        select 1
        from public.colleges c
        where c.id::text = split_part(name, '/', 2)
          and c.university_id::text = split_part(name, '/', 1)
          and (
            (public.current_user_role() = 'university_admin'
             and c.university_id = public.current_university_id())
            or c.id = public.current_college_id()
          )
      )
    )
  );

drop policy if exists college_assets_admin_insert on storage.objects;
create policy college_assets_admin_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'college-assets'
    and public.current_user_role() = 'university_admin'
    and (
      (
        split_part(name, '/', 1) = 'universities'
        and split_part(name, '/', 2) = public.current_university_id()::text
      )
      or (
        split_part(name, '/', 1) = public.current_university_id()::text
        and split_part(name, '/', 2) ~* '^[0-9a-f-]{36}$'
      )
    )
  );

drop policy if exists college_assets_admin_update on storage.objects;
create policy college_assets_admin_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'college-assets'
    and public.current_user_role() = 'university_admin'
    and (
      (
        split_part(name, '/', 1) = 'universities'
        and split_part(name, '/', 2) = public.current_university_id()::text
      )
      or (
        split_part(name, '/', 1) = public.current_university_id()::text
        and split_part(name, '/', 2) ~* '^[0-9a-f-]{36}$'
      )
    )
  )
  with check (
    bucket_id = 'college-assets'
    and public.current_user_role() = 'university_admin'
    and (
      (
        split_part(name, '/', 1) = 'universities'
        and split_part(name, '/', 2) = public.current_university_id()::text
      )
      or (
        split_part(name, '/', 1) = public.current_university_id()::text
        and split_part(name, '/', 2) ~* '^[0-9a-f-]{36}$'
      )
    )
  );

drop policy if exists college_assets_admin_delete on storage.objects;
create policy college_assets_admin_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'college-assets'
    and public.current_user_role() = 'university_admin'
    and (
      (
        split_part(name, '/', 1) = 'universities'
        and split_part(name, '/', 2) = public.current_university_id()::text
      )
      or (
        split_part(name, '/', 1) = public.current_university_id()::text
        and split_part(name, '/', 2) ~* '^[0-9a-f-]{36}$'
      )
    )
  );

alter table public.universities disable row level security;
alter table public.universities enable row level security;
alter table public.colleges disable row level security;
alter table public.colleges enable row level security;
alter table public.audit_logs disable row level security;
alter table public.audit_logs enable row level security;

revoke delete on public.colleges from public, anon, authenticated;
revoke delete on public.universities from public, anon, authenticated;
revoke all on public.audit_logs from public, anon, authenticated;
grant select on public.audit_logs to authenticated;

revoke all on function public.set_phase2_actor_fields() from public;
revoke all on function public.validate_college_principal() from public;
revoke all on function public.clear_invalid_college_principal() from public;
revoke all on function public.clear_inactive_profile_principal() from public;
revoke all on function public.prevent_audit_log_mutation() from public;

comment on table public.audit_logs is
  'Append-only tenant-scoped audit history. Phase 2 relies on the existing empty-search_path, restricted execute privilege audit trigger from migration 008.';
comment on function public.clear_inactive_profile_principal() is
  'SECURITY DEFINER only clears college principal references when a profile is deactivated; empty search_path, schema-qualified table reference, and no caller EXECUTE grant.';
