-- Avoid querying user_roles directly from its own RLS policy.
create or replace function public.can_manage_user_role_assignment(
  p_target_role_code text,
  p_target_university_id uuid,
  p_target_college_id uuid,
  p_target_department_id uuid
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
      and (
        (
          actor_role.role_code = 'university_admin'
          and actor_ur.university_id = p_target_university_id
          and actor_ur.college_id is null
        )
        or (
          actor_role.role_code = 'principal'
          and actor_ur.university_id = p_target_university_id
          and actor_ur.college_id = p_target_college_id
          and p_target_role_code in ('hod', 'faculty', 'student')
        )
        or (
          actor_role.role_code = 'hod'
          and actor_ur.university_id = p_target_university_id
          and actor_ur.college_id = p_target_college_id
          and actor_ur.department_id = p_target_department_id
          and p_target_role_code in ('faculty', 'student')
        )
      )
  );
$$;

revoke all on function public.can_manage_user_role_assignment(text, uuid, uuid, uuid)
  from public, anon;
grant execute on function public.can_manage_user_role_assignment(text, uuid, uuid, uuid)
  to authenticated;

drop policy if exists user_roles_manage_scope on public.user_roles;
create policy user_roles_manage_scope on public.user_roles
  for all to authenticated
  using (
    public.can_manage_user_role_assignment(
      role::text, university_id, college_id, department_id
    )
  )
  with check (
    public.can_manage_user_role_assignment(
      role::text, university_id, college_id, department_id
    )
  );
