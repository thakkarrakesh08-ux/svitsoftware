-- Keep users with temporary passwords from using any role-scoped database access.
alter table public.profiles
  add column if not exists pending_user_role_id uuid
    references public.user_roles(id) on delete set null;

create or replace function public.current_role_assignment_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(
    coalesce(current_setting('request.headers', true), '{}')::jsonb ->> 'x-edutrack-role-id',
    ''
  )::uuid
  where coalesce(
    (select auth.jwt() -> 'app_metadata' ->> 'must_change_password'),
    'false'
  ) <> 'true'
$$;

create or replace function public.complete_user_password_setup(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pending_role_id uuid;
  v_must_change_password boolean;
  v_updated_role_id uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;

  select p.pending_user_role_id, p.must_change_password
    into v_pending_role_id, v_must_change_password
  from public.profiles p
  where p.id = p_user_id
  for update;

  if not found then
    raise exception 'Profile not found';
  end if;

  if v_pending_role_id is null then
    if v_must_change_password then
      raise exception 'Pending role assignment not found';
    end if;
    return;
  end if;

  update public.user_roles
  set is_active = true
  where id = v_pending_role_id
    and user_id = p_user_id
  returning id into v_updated_role_id;

  if v_updated_role_id is null then
    raise exception 'Pending role assignment not found';
  end if;

  update public.profiles
  set must_change_password = false,
      account_status = 'active',
      pending_user_role_id = null
  where id = p_user_id;
end
$$;

revoke all on function public.complete_user_password_setup(uuid) from public, anon, authenticated;
grant execute on function public.complete_user_password_setup(uuid) to service_role;
