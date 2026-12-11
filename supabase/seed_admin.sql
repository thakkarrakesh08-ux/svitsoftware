-- Run this in Supabase Dashboard > SQL Editor to make your account an admin.
-- STEP 1: Sign up at http://localhost:5173/login with thakkarrakesh08@gmail.com
-- STEP 2: Go to Supabase Dashboard > Authentication > Users and copy your ID (UUID)
-- STEP 3: Replace '<YOUR-USER-ID>' below with that UUID, then run this file.

insert into public.profiles (id, full_name, role, is_active)
values (
  '83a85674-ed18-4401-b52f-4b9530061a71',
  'Admin',
  'admin',
  true
)
on conflict (id) do update set role = 'admin', is_active = true;

-- Verify
select id, full_name, role, is_active from public.profiles where id = '83a85674-ed18-4401-b52f-4b9530061a71';
