-- Avoid querying roles from its own RLS policy.
create or replace function public.can_manage_roles_in_university(
  p_university_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles actor_ur
    join public.roles actor_role on actor_role.id = actor_ur.role_id
      and actor_role.is_active
    where actor_ur.user_id = (select auth.uid())
      and actor_ur.is_active
      and (actor_ur.expires_at is null or actor_ur.expires_at > now())
      and actor_role.role_code = 'university_admin'
      and actor_ur.university_id = p_university_id
  );
$$;

revoke all on function public.can_manage_roles_in_university(uuid)
  from public, anon;
grant execute on function public.can_manage_roles_in_university(uuid)
  to authenticated;

drop policy if exists roles_manage_university_admin on public.roles;
create policy roles_manage_university_admin on public.roles
  for all to authenticated
  using (public.can_manage_roles_in_university(university_id))
  with check (public.can_manage_roles_in_university(university_id));
