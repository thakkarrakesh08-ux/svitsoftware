-- Safe department deletion script
-- Resolves FK constraint: user_roles_department_scope_fkey
-- Run in Supabase SQL Editor. Replace the placeholder UUIDs with your actual values.

-- ============================================
-- STEP 1: Find user_roles referencing the department
-- ============================================
SELECT
    ur.id,
    ur.user_id,
    p.full_name,
    ur.role,
    ur.university_id,
    ur.college_id,
    ur.department_id,
    ur.is_active
FROM public.user_roles ur
LEFT JOIN public.profiles p ON p.id = ur.user_id
WHERE ur.department_id = '325eb8f1-26b2-43c3-84c5-7f4b8a392ff1'
  AND ur.college_id = '4b0a718c-4a87-41e1-aa49-2452270a6767'
  AND ur.university_id = 'ebde62e2-fecf-4875-86ce-2e08362d8e46'
ORDER BY ur.role, p.full_name;

-- ============================================
-- STEP 2A: Option A — Delete the dependent user_roles (users lose this role)
-- ============================================
-- DELETE FROM public.user_roles
-- WHERE department_id = '325eb8f1-26b2-43c3-84c5-7f4b8a392ff1'
--   AND college_id = '4b0a718c-4a87-41e1-aa49-2452270a6767'
--   AND university_id = 'ebde62e2-fecf-4875-86ce-2e08362d8e46'
-- RETURNING id, user_id, role, department_id;

-- ============================================
-- STEP 2B: Option B — Reassign to a different department (recommended)
-- ============================================
-- UPDATE public.user_roles
-- SET department_id = '<new-department-uuid>'
-- WHERE department_id = '325eb8f1-26b2-43c3-84c5-7f4b8a392ff1'
--   AND college_id = '4b0a718c-4a87-41e1-aa49-2452270a6767'
--   AND university_id = 'ebde62e2-fecf-4875-86ce-2e08362d8e46'
-- RETURNING id, user_id, role, department_id;

-- ============================================
-- STEP 3: Delete the department (only after STEP 2)
-- ============================================
-- DELETE FROM public.departments
-- WHERE id = '325eb8f1-26b2-43c3-84c5-7f4b8a392ff1'
--   AND college_id = '4b0a718c-4a87-41e1-aa49-2452270a6767'
--   AND university_id = 'ebde62e2-fecf-4875-86ce-2e08362d8e46'
-- RETURNING id, department_name, department_code, college_id, university_id;

-- ============================================
-- ALTERNATIVE: Soft-deactivate instead of delete (safer)
-- ============================================
-- UPDATE public.departments
-- SET is_active = false
-- WHERE id = '325eb8f1-26b2-43c3-84c5-7f4b8a392ff1'
--   AND college_id = '4b0a718c-4a87-41e1-aa49-2452270a6767'
--   AND university_id = 'ebde62e2-fecf-4875-86ce-2e08362d8e46'
-- RETURNING id, department_name, is_active;
