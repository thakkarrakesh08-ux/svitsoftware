-- Run this in Supabase Dashboard > SQL Editor after seed_admin.sql.
-- Provisions an active university_admin role assignment for your account.

insert into public.user_roles (
  user_id, university_id, college_id, department_id, role, is_active
)
select
  '83a85674-ed18-4401-b52f-4b9530061a71'::uuid,
  u.id,
  null,
  null,
  'university_admin',
  true
from public.universities u
where u.code = 'LEGACY'
on conflict (user_id, university_id, college_id, department_id, role)
do update set is_active = true;

-- Verify
select ur.id, ur.role, ur.university_id, u.name as university_name,
       ur.college_id, ur.department_id, ur.is_active
from public.user_roles ur
join public.universities u on u.id = ur.university_id
where ur.user_id = '83a85674-ed18-4401-b52f-4b9530061a71'::uuid
  and ur.is_active;
