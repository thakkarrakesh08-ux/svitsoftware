-- Backup script before department deletion
-- Run this BEFORE running safe_delete_department.sql
-- Creates backup tables with timestamped copies of the data you're about to modify.

-- ============================================
-- STEP 1: Create backup of the department(s) you plan to delete
-- ============================================
CREATE TABLE IF NOT EXISTS public.department_backup_20261215 AS
SELECT *
FROM public.departments
WHERE id = '325eb8f1-26b2-43c3-84c5-7f4b8a392ff1'
  AND college_id = '4b0a718c-4a87-41e1-aa49-2452270a6767'
  AND university_id = 'ebde62e2-fecf-4875-86ce-2e08362d8e46';

-- ============================================
-- STEP 2: Create backup of all user_roles referencing that department
-- ============================================
CREATE TABLE IF NOT EXISTS public.user_roles_backup_20261215 AS
SELECT *
FROM public.user_roles
WHERE department_id = '325eb8f1-26b2-43c3-84c5-7f4b8a392ff1'
  AND college_id = '4b0a718c-4a87-41e1-aa49-2452270a6767'
  AND university_id = 'ebde62e2-fecf-4875-86ce-2e08362d8e46';

-- ============================================
-- STEP 3: Verify backups were created
-- ============================================
SELECT 'department_backup_20261215' AS table_name, count(*) AS row_count
FROM public.department_backup_20261215
UNION ALL
SELECT 'user_roles_backup_20261215', count(*)
FROM public.user_roles_backup_20261215;

-- ============================================
-- How to restore if something goes wrong:
-- ============================================
-- Restore department:
-- INSERT INTO public.departments SELECT * FROM public.department_backup_20261215;
--
-- Restore user_roles:
-- INSERT INTO public.user_roles SELECT * FROM public.user_roles_backup_20261215;
--
-- Or use pg_dump for full database backup (run in your terminal, not SQL Editor):
-- pg_dump --dbname="postgresql://postgres:<password>@<host>:5432/postgres" \
--   --schema=public \
--   --file=edutrack_backup_$(date +%Y%m%d_%H%M%S).sql
