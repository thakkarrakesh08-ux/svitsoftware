# EduTrack

EduTrack is a college management system with a SvelteKit + TypeScript Phase 1–2 web app, retained React and Flutter clients, an Express API, and Supabase Auth/PostgreSQL.

The active web app provides the University Super Admin foundation; the existing React portal and Flutter app remain available:

- Normalized PostgreSQL schema, constraints, RPCs, immutable attendance records, audit history, and RLS.
- Supabase email/password sign-in and university-admin, Principal, HOD, Faculty, and Student role memberships.
- Multi-university and multi-college data model with scoped role selection and database RLS.
- SvelteKit SSR authentication, protected Super Admin routes, editable university profiles, dynamic college management, private branding uploads, and a live university dashboard.
- A React/Vite web portal with persistent Supabase sessions, protected role-aware navigation, Gujarati/English switching, and live dashboard summaries.
- Department-scoped student master and faculty timetable views.
- Lecture/date-wise attendance entry, roster completeness checks, status counts/filters, submit-and-lock, correction requests and reviews, and attendance reports.
- Faculty attendance, lesson-plan submission/review/completion with audit history, department notifications with read/acknowledgement receipts, and internal class assignments.
- PDF and Excel exports for attendance reports.

Google Classroom OAuth, file uploads beyond student photos/documents and college branding, student assignment submissions/receipts, push notifications, and production deployment automation remain unimplemented. These integrations require server-side OAuth/token storage, student identity mapping, or infrastructure not present in the repository; the app does not simulate them. Warnings, leave, and proxy (substitute faculty) workflows are implemented in the SvelteKit Super Admin app backed by migrations `202612100019_phase10_warnings_leave_proxy.sql`, `202612100020_phase10_warning_management.sql`, and `202612100021_phase10_warning_spec_columns.sql`.

## Architecture

```text
SvelteKit SSR Web / React legacy Web / Flutter Web & Android / Capacitor hosted Android wrapper
  ├─ Supabase Auth (email/password; public anon key only)
  ├─ SvelteKit: SSR session cookies → Postgres with anon key + selected role assignment
  └─ React / Flutter: HTTPS bearer token → Express API → Postgres with caller's JWT
       └─ PostgreSQL RLS + role-scoped database functions
```

The backend and apps do **not** use or contain a Supabase service-role key. Database permissions are authoritative; hiding a UI control is not treated as authorization. See the [initial schema](./supabase/migrations/202612080001_initial_schema.sql), [multi-college migration](./supabase/migrations/202612090007_multicollege_memberships.sql), and [Phase 1 migration](./supabase/migrations/202612090008_phase1_super_admin.sql).

For SvelteKit setup, Super Admin bootstrap, Phase 1–2 capabilities, storage configuration, and verification steps, see the [SvelteKit administration guide](./docs/phase1-sveltekit.md).

## Supabase setup

1. Create a Supabase project and enable **Authentication → Providers → Email**. Disable public sign-ups; provision college users through the Supabase Dashboard or an administrator-controlled process.
2. Apply migrations in order using either:
   - Supabase Dashboard → **SQL Editor**: run migrations `202612080001` through `202612090010` in filename order; or
   - Supabase CLI: link the project and run `supabase db push` (the CLI is not required by this repository; it applies all pending migrations).

   Migrations 002–006 add dashboard attendance summaries, scoped student updates, database-enforced timetable conflict checks, faculty attendance, lesson plans/notifications, and assignments. Migration 007 adds the university/college hierarchy and role memberships, backfills existing users into a Legacy University/College, and keeps existing academic records. Migration 008 adds audit logging and Super Admin safeguards. Migration 009 incrementally adds University/College profiles, tenant-scoped validation, and the private `college-assets` bucket/policies. Migration 010 adds Phase 3 dynamic academic structure masters (departments, programmes, branches, semesters, divisions, subjects, subject mappings), configurable master options, RLS, validation triggers, bulk import, and dashboard live counts. Run each migration once in order.
3. Copy the project URL and **anon/public** key from Project Settings → API. Never use the service-role key in the app or API.
4. Create Auth users in Authentication → Users. For each user, copy the Auth user UUID. Provision a university/college/department and a role membership from the SQL Editor. For a new installation, an example setup is:

   ```sql
   insert into public.universities (name, code)
   values ('Example University', 'EXAMPLE-U')
   returning id;

   insert into public.colleges (university_id, college_name, college_code)
   values ('UNIVERSITY_UUID', 'Example College', 'EXAMPLE-C')
   returning id;

   insert into public.departments
     (university_id, college_id, department_name, department_code)
   values ('UNIVERSITY_UUID', 'COLLEGE_UUID', 'Computer Science', 'CSE')
   returning id;

   -- Create a matching profile for an Auth user, then assign its membership.
   insert into public.profiles (id, full_name, email)
   values ('AUTH_USER_UUID', 'Faculty Name', 'faculty@example.edu');

   insert into public.user_roles
     (user_id, university_id, college_id, department_id, role)
   values
     ('AUTH_USER_UUID', 'UNIVERSITY_UUID', 'COLLEGE_UUID', 'DEPARTMENT_UUID', 'faculty');

   insert into public.faculty (profile_id, employee_number)
   values ('AUTH_USER_UUID', 'EMP-001')
   on conflict (profile_id) do nothing;
   ```

   Supported membership roles are `university_admin`, `principal`, `hod`, `faculty`, and `student`. University admins are scoped to one university; Principals to one college; HODs and Faculty to one department. A user can have multiple role memberships. The app requires choosing one after sign-in, and validates that membership on every API/DB request. For existing accounts, migration 007 preserves legacy role columns for compatibility but creates `user_roles` rows as the authorization source. Provision profiles and memberships only through trusted administrator tooling.
5. Add classes and subjects tied to a department:

   ```sql
   insert into public.classes (department_id, name, semester, division)
   values ('DEPARTMENT_UUID', 'BSc Computer Science', 1, 'A')
   returning id;

   insert into public.subjects (department_id, code, name)
   values ('DEPARTMENT_UUID', 'CS101', 'Introduction to Computing')
   returning id;
   ```

   Add student records in the app (University Admin/Principal/HOD) or SQL Editor. Link student Auth accounts to `students.profile_id` and assign a matching `student` membership for student self-service. Once users, classes, subjects, and faculty are provisioned, authorized administrators can add timetable entries in EduTrack.

## Run the API

Requires Node.js 20 or later.

```bash
npm install
test -f backend/.env || cp backend/.env.example backend/.env
```

Edit `backend/.env` and set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `PORT` (optional), and the comma-separated allowed browser origins in `CORS_ORIGINS`. The key is the **anon/public** key. Start the API:

```bash
npm run dev
```

Verify the process with `curl http://localhost:4000/health`. API routes are under `/api` and require `Authorization: Bearer <Supabase access token>`.
`GET /` returns an EduTrack API running message; set `PORT=4000` in `backend/.env` if you want to open it at `http://localhost:4000/`.

Key endpoints:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/me` | Authenticated profile and role |
| GET | `/api/dashboard/summary` | Role-scoped live dashboard metrics |
| GET | `/api/classes`, `/api/subjects`, `/api/faculty` | RLS-scoped setup data |
| GET / POST | `/api/students` | List a class roster / add a student |
| PATCH | `/api/students/:id` | Update a student or deactivate the record |
| GET / POST | `/api/timetable` | View or add timetable lectures |
| PATCH / DELETE | `/api/timetable/:id` | Update or remove an unused timetable lecture |
| PATCH | `/api/faculty/:id` | Update faculty employee number within RLS scope |
| GET / POST | `/api/faculty-attendance` | Read role-scoped faculty attendance / mark own record |
| GET / POST / PATCH | `/api/lesson-plans` | Draft, submit, and update faculty lesson plans |
| POST | `/api/lesson-plans/:id/submit`, `/complete` | Submit a plan or complete an approved plan |
| PATCH | `/api/lesson-plans/:id/review` | HOD/Principal/Admin approval or rejection |
| GET | `/api/lesson-plans/:id/audit` | Read scoped lesson-plan workflow history |
| GET / POST | `/api/notifications` | List notifications and send scoped announcements |
| GET | `/api/notifications/unread-count` | Count unread receipts for the current user |
| PATCH | `/api/notifications/:id/receipt` | Mark a notification read or acknowledged |
| GET / POST / PATCH | `/api/assignments` | Create and manage class assignments |
| POST | `/api/attendance/submit` | Submit a complete roster; locks the lecture/date |
| GET | `/api/attendance/sessions` | View submitted sessions; accepts `from`, `to`, `timetable_id` |
| GET | `/api/attendance/sessions/:id/records` | View locked attendance records |
| POST | `/api/attendance/corrections` | Faculty correction request |
| GET / PATCH | `/api/attendance/corrections` | List/review requests (HOD/Principal/Admin decision) |
| GET | `/api/attendance/audit` | Read approved correction history (HOD/Principal/Admin) |
| GET | `/api/attendance/reports` | Student, faculty, subject, and monthly aggregates; accepts `from`, `to`, `class_id` |

Attendance submission is a single database transaction. A unique timetable/date constraint prevents duplicate sessions; the RPC checks the assigned faculty and the exact active class roster. Only the correction-review RPC can modify a submitted status, and approval writes the original and new status to the audit table.

## Run SvelteKit Web

Requires Node.js 20.19 or later.

See the [SvelteKit administration guide](./docs/phase1-sveltekit.md) for trusted Super Admin provisioning, Supabase Auth configuration, Phase 2 routes, and Storage setup. Copy `sveltekit/.env.example` to `sveltekit/.env`, set `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_ANON_KEY`, and `PUBLIC_SITE_URL`, then run:

```bash
npm run dev:frontend
```

Open `http://localhost:5173` for the web app. Port `4000` is the API only; opening its root URL returns the `EduTrack API is running.` status message. The SvelteKit dev server listens on port `5173` and binds to all interfaces for workspace/container previews. Only the Supabase anon/public key belongs in `PUBLIC_` variables. The SvelteKit server verifies sessions and role assignments and uses PostgreSQL RLS for tenant isolation.

## Phase 3: Dynamic Academic Structure Management

Phase 3 adds a fully dynamic academic structure master for every college under the university, managed by the University Super Admin through the SvelteKit web app. Nothing is hardcoded: departments, programmes, branches, semesters, divisions, subjects, subject mappings, and configurable master options are all tenant-scoped master records.

### Database (incremental migration)

Apply `supabase/migrations/202612090010_phase3_academic_structure.sql` after migrations 001 through 009. It:

- Extends `departments` and `subjects` with tenant, audit, contact, and HOD fields without recreating them.
- Adds `programmes`, `branches`, `semesters`, `divisions`, `branch_subjects`, and `academic_master_options`.
- Adds composite foreign keys `(id, college_id, university_id)` so every child record is bound to its college and university.
- Adds case-insensitive unique code indexes within scope, non-negative intake/credits/hours checks, positive capacity checks, and effective-dated non-overlapping subject-mapping validation.
- Adds RLS policies and tenant-scoped helper functions (`can_manage_academic_structure`, `can_read_academic_structure`, `can_read_academic_branch`) so Super Admin manages all, Principal reads their college, HOD reads their department, and Faculty/Students read only permitted structures.
- Adds the transaction-safe `import_academic_rows(text, jsonb)` RPC (all-or-nothing, Super Admin only) and extends `university_dashboard_summary()` with `total_departments`, `total_programmes`, `total_branches`, `total_semesters`, `total_divisions`, and `total_subjects`.

### SvelteKit routes

All routes require an active University Super Admin membership:

| Route | Purpose |
|---|---|
| `/admin/academic-structure` | College structure tree explorer and master shortcuts |
| `/admin/departments`, `new`, `[id]/edit` | Departments list, create, edit |
| `/admin/programmes`, `new`, `[id]/edit` | Programmes list, create, edit |
| `/admin/branches`, `new`, `[id]/edit` | Branches list, create, edit |
| `/admin/semesters`, `new`, `[id]/edit` | Semesters list, create, edit |
| `/admin/divisions`, `new`, `[id]/edit` | Divisions list, create, edit |
| `/admin/subjects`, `new`, `[id]/edit` | Subjects list, create, edit |
| `/admin/subject-mapping`, `new`, `[id]/edit` | Branch–semester subject mappings |
| `/admin/academic-structure/import` | CSV/Excel preview and transaction-safe import |
| `/admin/academic-structure/export.csv`, `export.xls` | Academic structure report exports |
| `/admin/reports/academic-structure` | College/department/branch/semester/subject reports |

Features:
- Dependent cascading dropdowns (University → College → Department → Programme → Branch → Academic Year → Semester → Division → Subject), validated server-side.
- Expandable/collapsible academic structure tree with active/inactive status and edit links.
- Bulk import with downloadable templates, row-wise preview, duplicate detection, row-wise errors, transaction-safe import, and import summary.
- Soft deactivation only; referenced historical records are never deleted.
- HOD mapping validation: an active HOD membership in the same college and department.

### Dashboard

The Super Admin dashboard (`/dashboard`) shows live RLS-scoped counts for departments, programmes, branches, semesters, divisions, and subjects, plus academic-structure shortcut links to each master list and the structure explorer.

## Phase 10: Warning Management

Phase 10 adds a complete warning lifecycle management system across HOD, Principal, Student, Faculty, and University Admin roles in the SvelteKit web app. Warnings are tenant-scoped and track issuance, acknowledgement, replies, escalations, and history.

### Database (incremental migrations)

Apply `supabase/migrations/202612100019_phase10_warnings_leave_proxy.sql`, `202612100020_phase10_warning_management.sql`, and `202612100021_phase10_warning_spec_columns.sql` after migrations 001 through 010. They create the warning tables (`warnings`, `warning_recipients`, `warning_replies`, `warning_reply_documents`, `warning_events`, `warning_escalations`, `warning_suggestions`, `warning_severity_levels`, `warning_categories`, `warning_templates`, `warning_settings`, `warning_escalation_rules`, `warning_sequences`), add spec columns (`warning_number`, `respond_by`, `action_deadline`, `delivery_status`, `delivered_at`, `reply_type`, `old_status`, `new_status`, `escalated_to`, `recipient_type`), and add security-definer RPCs and immutability triggers.

### SvelteKit routes

**HOD** (`/hod/warnings/*`) — issue warnings, manage recipients, view pending/replied/escalated warnings, escalate/resolve/cancel/archive, review suggestions, export letters/CSV/XLS/PDF.

**Principal** (`/principal/warnings`) — university-wide warning dashboard with status filters and stats.

**Student** (`/student/warnings`, `/student/warnings/[id]`) — view warnings issued to them, acknowledge, submit replies with supporting documents, download signed document URLs.

**Faculty** (`/faculty/warnings`, `/faculty/warnings/[id]`) — same recipient workflow as students.

**University Admin** (`/admin/warnings/*`, `/admin/warnings/categories`, `/admin/warnings/severities`, `/admin/warnings/templates`, `/admin/warnings/settings`, `/admin/warnings/escalation-rules`) — issue warnings, manage dynamic masters (categories, severity levels, templates, settings, escalation rules), export registers.

### Features
- Auto-generated sequential warning numbers (`W-YYYY-LEXXXXX`).
- Multi-recipient support (students and faculty per warning).
- Per-recipient status tracking (pending → viewed → acknowledged → replied → resolved).
- Reply workflow with document uploads and signed download URLs.
- Escalation to HOD/Principal/University Admin with audit trail.
- Suggestion workflow with HOD review (approve/reject).
- PDF warning letters with college logo and Gujarati/English support.
- CSV, Excel, and PDF export of warning registers.
- Dynamic master settings: categories, severity levels, templates, notification settings, escalation rules.

## Phase 11: Faculty Assignment Management

Phase 11 adds faculty work assignments with a full lifecycle — draft, publish to individual/group/department/college/university recipients, per-recipient acknowledgement, progress, document submission, HOD/Principal review, return-for-revision and resubmission, reminders, escalations, due-date extensions, monitoring, and reports — across HOD, Principal, Faculty, and University Admin roles in the SvelteKit web app. Scope is always derived server-side from `user_roles` (`current_university_id()` / `current_college_id()` / `current_department_id()`); the browser never supplies the authoritative college or department. The legacy class-assignment page at `/admin/assignments` is unchanged and now also links to the Phase 11 faculty-work panel.

### Database (incremental migration)

Apply `supabase/migrations/202612100022_phase11_assignment_management.sql` after migrations 001–021. It creates the masters (`assignment_categories`, `assignment_priorities`, `assignment_statuses`, `assignment_types`, `assignment_settings`, `assignment_sequences`), the core tables (`faculty_assignments`, `assignment_recipients`, `assignment_submissions`, `assignment_submission_documents`, `assignment_reviews`, `assignment_events`, `assignment_comments`, `assignment_reminders`, `assignment_escalations`, `assignment_due_extensions`), privacy-preserving RLS, a private `assignment-documents` storage bucket with signed-URL access, notification fan-out through the existing `notifications` tables, a `pg_cron` overdue refresh (every 15 minutes), and `SECURITY DEFINER` RPCs for every state transition (draft upsert, publish, acknowledge, progress, submission, review, extend, cancel, reopen, instructions update, comment, remind, escalate/resolve, overdue refresh, warning suggestions, settings upsert). Publishing is atomic: if any recipient is invalid for the caller's scope or assignment type, nothing is created. Overdue suggestions only create reviewable warning *suggestions* — they never issue warnings directly. See [docs/phase11-assignments-testing-report.md](./docs/phase11-assignments-testing-report.md) for the verification record.

### SvelteKit routes

**HOD** (`/hod/assignments/*`) — create/edit drafts (individual, group, department-wide), publish, monitor per-assignment and department-wide, review queue and pending-review, overdue list, recipient lists, append-only history, read-only effective settings.

**Principal** (`/principal/assignments/*`) — college-scoped create/edit drafts (individual, department-wide, college-wide), monitor, department-wise and HOD-wise completion rollups, overdue-by-faculty, college settings overrides.

**Faculty** (`/faculty/assignments`, `/faculty/assignments/[id]`) — my assignments with acknowledge, start work, progress updates, draft autosave, versioned submissions with documents, comments, and full per-recipient history.

**University Admin** (`/admin/assignments/[id]`, `/admin/assignments/reports`, `/admin/assignments/settings`, `/admin/assignments/categories|priorities|statuses|types`) — university-wide detail, reports (by assignment/department/college/faculty), university-level settings with per-college overrides selected via `?collegeId=`, and dynamic master CRUD.

**APIs** (`/api/assignments/export.csv|xls|pdf`, `/api/assignments/documents/signed`) — scoped CSV/Excel/PDF exports and authorized signed document URLs.

### Features
- Draft → publish → per-recipient lifecycle (`assigned → acknowledged → in_progress → submitted/late_submitted → under_review → approved/rejected/returned_for_revision → resubmitted`), with group recipients tracked independently.
- Server-derived effective status: open work past its (possibly extended) due date is `overdue`; returned work past its revision deadline is `overdue`; cancelled and valid submitted work never count as overdue.
- Versioned submissions with per-assignment file-type/size/version limits validated server-side, private-bucket uploads, and signed download URLs.
- Review with approve/return/reject, optional marks, revision deadlines and counts; due-date extensions and instruction updates are authorized, recorded, and notified.
- Reminders (idempotent per recipient/day) and escalations with resolution tracking; append-only event history and shared/private comments.
- Monitoring dashboards and exports (CSV/XLS/PDF) for HOD, Principal, and University Admin, all scoped server-side.
- Google Classroom integration is intentionally inert (`not_connected`, Phase 17 seam); no fake connection state is presented.

## Phase 12: Faculty Leave Management & Approval Workflow

Phase 12 adds complete faculty leave management — dynamic leave types, per-college policies and entitlements, holidays and weekly-off rules, multi-step approvals (HOD → Principal → University Admin, configurable per college/department/leave type/duration), half-day sessions, emergency leave, clarification loops, pending amendments, approved-leave cancellation with ledger reversal, approver delegation, an append-only balance ledger with request-and-approve manual adjustments, department staffing conflict warnings, read-only timetable impact, private documents, audit history, calendars, and 19 role-scoped reports with CSV/Excel/PDF/Print exports — across Faculty, HOD, Principal, and University Admin roles in the SvelteKit web app. Nothing about entitlements is hardcoded: the seeded types (CL, SL, EL, PL, ML, OD, MAT, PAT, CO, SPL, LWP, OTH) carry **no policies**, so each college defines its own entitlements in Leave Policies. The legacy Phase 10 `public.leave_requests` table is untouched; `/admin/leave` now serves the Phase 12 dashboard.

### Database (incremental migration)

Apply `supabase/migrations/202612110023_phase12_faculty_leave_management.sql` after migrations 001–022. It creates `leave_settings`, `leave_sequences`, `leave_types`, `leave_policies`, `leave_holidays`, `leave_weekly_off_rules`, `leave_approval_workflows` (+ steps), `leave_applications` (+ day-wise calculation rows), `leave_documents`, `leave_approval_steps`, `leave_balance_accounts`, immutable `leave_balance_transactions`, `leave_balance_adjustments`, `leave_delegations`, and append-only `leave_events`, with deny-by-default RLS on every table, a private `faculty-leave-documents` storage bucket (signed URLs only after server authorization), in-app notifications through the existing notification tables, and `SECURITY DEFINER` RPCs (`SET search_path = ''`, `PUBLIC` revoked) for preview/submit, approval, clarification, cancellation, amendment, balance ensure/ledger, adjustments, delegations, master upserts, timetable impact, and keyword-seeded masters per new university (12 types, university settings, `DEFAULT_HOD_PRINCIPAL` workflow — no entitlements). Approving debits the ledger exactly once (row lock + idempotency guard); cancellation posts a reversal entry — original ledger rows are never edited. A missing policy is a Configuration Warning (application allowed, no debit), never a fabricated entitlement. See [docs/phase12-faculty-leave-testing-report.md](./docs/phase12-faculty-leave-testing-report.md) for the verification record.

### SvelteKit routes

**Faculty** (`/faculty/leave`, `/faculty/leave/apply`, `/faculty/leave/[id]`, `/faculty/leave/balance`, `/faculty/leave/history`, `/faculty/leave/calendar`) — own dashboard with balance snapshot, server-side calculation preview before submit, clarification replies, pending amendments, document uploads, pending cancellation, and approved-cancellation requests.

**HOD** (`/hod/leave`, `/hod/leave/pending`, `/hod/leave/[id]`, `/hod/leave/calendar`, `/hod/leave/history`, `/hod/leave/department-availability`) — department-scoped queue with approve/reject/clarification at the HOD step, cancellation decisions, month calendar, audit history, and a date-range availability matrix.

**Principal** (`/principal/leave`, `/principal/leave/[id]`, `/principal/leave/calendar`, `/principal/leave/holidays`, `/principal/leave/reports`) — college-scoped approvals and cancellations, balance-adjustment requests/decisions for own college, college holidays + weekly-off rules (with CSV import), calendar, and all 19 reports.

**University Admin** (`/admin/leave`, `/admin/leave/[id]`, `/admin/leave/types`, `/admin/leave/policies`, `/admin/leave/holidays`, `/admin/leave/workflows`, `/admin/leave/settings`, `/admin/leave/reports`, `/admin/leave/history`) — university-wide dashboard with per-college/per-type aggregates, adjustment approvals, approver delegations, and dynamic master CRUD for types, policies (annual/monthly/manual accrual), holidays, workflows, and university/college settings.

**APIs** (`/api/leave/export.csv|xls|pdf`, `/api/leave/documents/signed`) — role-scoped report exports and authorized signed document URLs (re-checked via `leave_document_can_read`).

### Features & boundaries
- Server-side day calculation honours college settings: holidays/weekly-offs counted or excluded, half-day sessions with configurable names, emergency bypass of notice/past-date rules, overlap and balance checks (pending reservation optional).
- Multi-step approval with remarks mandatory for reject/clarification, self-approval blocked, delegation honoured with the original approver recorded, and types with `requires_approval = false` auto-approved with an immediate single ledger debit.
- Balance integrity: credits post as ledger entries, approval debits exactly once, cancellation reversals restore balance without touching history, manual adjustments need a separate approver (requester cannot self-decide), and events/ledger rows are append-only (update/delete blocked by RLS).
- Department staffing overlaps and published-timetable lecture impact are shown to approvers as warnings/read-only seam — no proxy allocation happens in Phase 12 (Phase 13). Notifications use the existing in-app system only; no email/SMS/WhatsApp/push is claimed.

## Phase 15: Academic Calendar & Reminders

Phase 15 adds a university-wide academic calendar with categorized events, recurrence with per-occurrence exceptions, approval workflow, holidays and working-day rules, materialized reminders over in-app/email/SMS/push channels, private attachments, timetable-conflict warnings, integrations with assignments/lesson plans/leave/proxy deadlines, and 18 role-scoped reports with CSV/Excel/PDF exports — across University Admin, Principal, HOD, Faculty, and Student roles in the SvelteKit web app. Scope is always derived server-side from `user_roles` (`cal_actor_roles()` / membership helpers); the browser never supplies the authoritative university, college, or department. One row represents an event series: `college_id null` means university-wide, multi-college events link through `academic_calendar_event_colleges`, and edited occurrences are child rows (`parent_event_id + occurrence_date`). Reminders are materialized rows with a unique `dedupe_key`, so rescheduling and re-running are idempotent. External channels fail honestly when no provider is configured — nothing is ever marked sent without a real delivery. See [docs/phase15-academic-calendar-testing-report.md](./docs/phase15-academic-calendar-testing-report.md) for the verification record.

### Database (incremental migration)

Apply `supabase/migrations/202612120026_phase15_academic_calendar_reminders.sql` after migrations 001–025. It creates `academic_calendar_categories`, `academic_calendar_events`, `academic_calendar_event_colleges`, `academic_calendar_event_recipients`, `academic_calendar_event_attachments`, `academic_calendar_event_approvals`, `academic_calendar_event_revisions`, `academic_calendar_events_log`, `academic_calendar_holidays`, `academic_calendar_working_days`, `academic_calendar_reminder_rules`, `academic_calendar_reminders`, `academic_calendar_reminder_deliveries`, and `academic_calendar_settings`, with deny-by-default RLS on every table, a private `academic-calendar-attachments` storage bucket (signed URLs only after a server visibility check), per-university seeding of 37 event categories and default reminder rules/settings, and `SECURITY DEFINER` RPCs (`SET search_path = ''`, `PUBLIC` revoked) for event create/update/cancel, approvals, recurrence edits (`this_only` / `following` / `all`), holidays and working days, reminder scheduling/processing, and source reminders from assignments, lesson plans, leave, and proxy records. Approvals: admin-created events need no approval; Principal/HOD official events start `pending` (University Admin approves Principal/HOD events, Principal approves HOD events); Faculty may create personal events only (when enabled); Students cannot create official events. A separate `academic_calendar_working_days` table is used because the Phase 3 `working_days` table is bound to timetable configurations.

### SvelteKit routes

**University Admin / Principal** (`/{admin,principal}/academic-calendar`, `.../events`, `.../events/new`, `.../events/[id]`, `.../events/[id]/edit`, `.../holidays`, `.../settings`, `.../reports`) — full management, approvals, categories/settings/reminder rules, holidays with CSV import preview, and all 18 reports.

**HOD** (`/hod/academic-calendar*`) — department-scoped events, create/edit with Principal approval, holidays view.

**Faculty** (`/faculty/academic-calendar*`, `.../events/new` personal only) and **Student** (`/student/academic-calendar*`, read-only) — scoped calendar, event lists/details, and personal reminders.

**Reminders** (`/{role}/reminders`) — unified per-role reminder inbox (read/acknowledge/snooze/cancel) for every role.

**APIs** (`/api/calendar/export.csv|xls|pdf`, `POST /api/calendar/reminders/process`) — role-scoped exports, and the reminder worker endpoint (header `x-calendar-worker-secret`, server-only `SUPABASE_SERVICE_ROLE_KEY`). Schedule it with any external cron (e.g. every minute); when `CALENDAR_WORKER_SECRET` or the service-role key is unset it returns `503` honestly instead of faking delivery. See `sveltekit/.env.example`.

### Features & boundaries

- Recurrence (daily/weekly/monthly/yearly/custom weekdays) expands in shared TypeScript/SQL mirrors bounded by end date, `until`, count, and a 500-occurrence cap; `this_only` creates a single-occurrence exception and `following` splits the series.
- Working-day resolution honours weekly-off settings, dated overrides, and approved holidays; timetable conflicts against published Phase 7 entries are shown as warnings on event detail, never silent overwrites.
- Reminder rules (before/on start, submission deadlines, lesson-plan due dates, leave joins, proxy allocations) materialize per-recipient rows; the worker RPC claims due reminders, records append-only delivery attempts with retries, and marks unconfigured email/SMS/push providers `failed` with `provider not configured`.
- Attachments live in the private bucket under `{university_id}/{uploader_user_id}/{event_id}/…`; reads require an attachment row plus a visible event.
- No real email/SMS/push provider is bundled: configure a provider in the worker or keep delivery in-app only. No provider connection state is faked in the UI.

## Phase 16: Notifications & Communication Management

Phase 16 adds a centralized Notifications & Communication system that integrates Phases 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, and 15 through a single notification service — no duplicate notification/reminder systems were created. It provides a notification center (unread/archived, search, filters, read/acknowledge/archive), a header bell with live unread count, per-user channel preferences with quiet hours, role-scoped announcements with approval workflow and scheduled publishing, role-matrix internal messaging with private attachments, admin management (categories, templates, events, settings, delivery monitoring), a communication dashboard, and CSV/Excel/PDF reports — across University Admin, Principal, HOD, Faculty, and Student roles in the SvelteKit web app. Scope is always derived server-side from the selected role assignment (`user_roles` / membership helpers via `getPortalContext()`); the browser never supplies the authoritative university, college, department, branch, semester, or division. The existing `public.notifications` table and legacy `notification_receipts` flow (Phases 11–13) are extended, not replaced: all new events write a `notifications` row linked by `notification_event_id`, and legacy inserts bridge into delivery jobs only when they carry no event id. External channels fail honestly when no provider is configured — nothing is ever marked sent without a real delivery. See [docs/phase16-notifications-communications-testing-report.md](./docs/phase16-notifications-communications-testing-report.md) for the verification record.

### Database (incremental migration)

Apply `supabase/migrations/202612120027_phase16_notifications_communications.sql` after migrations 001–026. It creates `notification_categories`, `notification_templates`, `notification_event_types`, `notification_settings`, `notification_events`, `notification_recipients`, `notification_delivery_jobs`, `notification_delivery_logs`, `notification_preferences`, `notification_announcements`, `notification_announcement_recipients`, `notification_attachments`, `notification_conversations`, `notification_conversation_members`, `notification_messages`, `notification_message_attachments`, `notification_push_subscriptions`, and `notification_audit_logs`; extends `public.notifications` with university/college/user/event/announcement/category links, priority, action URL, read/acknowledge/archive state, expiry, and a partial unique `dedupe_key`; and creates a private `notification-attachments` storage bucket (10 MB, `{university_id}/{user_id}/…` paths, signed URLs only after a visibility re-check). Deny-by-default RLS applies to every new table. `SECURITY DEFINER` RPCs (with `SET search_path = ''` and `PUBLIC` revoked on internal functions) cover the central emit path (`emit_notification_event(jsonb)` public; `notif_emit_internal(...)` revoked/internal), recipient resolution by college/department/branch/semester/division/roles/users, safe `{{variable}}` template rendering (SQL and TypeScript mirrors — payload values are data, never executed), preference/opt-out and quiet-hours deferral with a mandatory-event override (`SECURITY_ALERT`, `EMERGENCY`/`SYSTEM_ALERT` categories, in-app/email/push channels always delivered), read/acknowledge separation (acknowledging never marks a notification read), announcements (create/approve/schedule/publish/cancel, creator cannot self-approve), the communication role matrix (`notif_can_communicate`), push subscription registration, and delivery-job claiming with `FOR UPDATE SKIP LOCKED`, exponential backoff capped at 60 minutes, and a default 3-attempt ceiling. Exception-safe bridges (guarded per-source so a bridge failure can never roll back the source transaction) emit events for attendance submissions/corrections, generic warnings (no confidential details), lesson plans, academic-calendar events, and legacy `notifications` inserts. Seeding inserts 14 categories, 51 system event types, English/Gujarati templates, and 9 per-university settings (including `Asia/Kolkata` timezone and `en`/`gu` languages) for every university, via an insert trigger and `seed_notification_masters(uuid)`.

### SvelteKit routes

**Notification center** (`/notifications`, `/notifications/unread`, `/notifications/archived`, `/notifications/settings`, `/notifications/dashboard`) — all roles; search/filter, read, acknowledge, archive, channel preferences, quiet hours, push opt-in, and the communication dashboard. The header bell (in the app layout, polling every 60s) links here.

**Announcements** (`/{admin,principal,hod}/announcements`, `.../new`, `.../[id]`; `/faculty/announcements`, `/student/announcements` read-only) — dynamic recipient targeting with live estimate, approval workflow (`draft → pending_approval → approved → scheduled → published`, plus `cancelled`), attachments, and per-recipient acknowledgement.

**Messages** (`/messages`, `/messages/new`, `/messages/[conversationId]`) — all roles, validated against the communication matrix (University Admin ↔ anyone in the university; Principal → Admin/HOD/Faculty in-college and Students only when enabled; HOD → Faculty in-department and Students only when enabled; Faculty → HOD/Principal/Admin per scope, never other Faculty/Students by default; Students → staff only when `students_can_message_staff=true`). Groups are limited to Admin/Principal/HOD creators. Sends are rate-limited (30/min) and support private attachments.

**Admin** (`/admin/notifications/categories`, `.../templates`, `.../settings`, `.../delivery`, `.../events`; `/admin/notifications/reports`, mirrored for Principal/HOD at `/{principal,hod}/notifications/reports`) — category/template/event registry management, settings (incl. mandatory overrides, announcement approval routing, retry ceilings), delivery-job monitoring with manual retry/cancel, and role-scoped reports.

**APIs** (`/api/notifications/bell`, `.../action`, `.../estimate`, `.../people`, `.../push/subscribe|revoke|vapid-public-key`, `.../export.csv|xls|pdf`, `POST .../worker`) — bell polling, bulk actions, recipient estimate/people search, push subscription management, role-scoped exports, and the delivery worker endpoint (header `x-notification-worker-secret` matching `NOTIFICATION_WORKER_SECRET`, server-only `SUPABASE_SERVICE_ROLE_KEY`, timing-safe compare, batch size clamped 1–500). Schedule the worker with any external cron (e.g. every minute); when the secret or service-role key is unset it returns `503` honestly. PWA: `sveltekit/static/sw.js` handles push and same-origin notification navigation, caches only public static assets, provides an offline information page and a user-controlled update prompt, and never caches authenticated responses. See `sveltekit/.env.example` for provider configuration.

### Features & boundaries

- **One emit path:** internal modules call `emit_notification_event` (faculty may emit only to themselves; students are rejected). Priority `critical`, mandatory event types, and mandatory category/channel settings bypass preferences and quiet hours; everything else honours per-category/channel opt-outs and defers during quiet hours to the quiet-hours end. Duplicate suppression uses the partial unique `dedupe_key`.
- **Templates:** `{{variable}}` substitution is a safe string replace in both layers (missing variables render as `{{variable}}` unchanged and are logged in the event payload); no `eval`, template engines, or SQL built from payload values.
- **Providers are server-only and honest:** email tries Resend, then SendGrid, then SMTP; SMS posts to a generic configured webhook; push uses Web Push with VAPID keys. Unconfigured channels record `provider not configured` and retry with backoff to `failed` — never a false `sent`. Web Push additionally requires the `web-push` package (SMTP requires `nodemailer`) installed at deploy time; both are loaded dynamically so the app builds and runs in-app-only without them.
- Legacy broadcast rows from Phases 11–13 (no single `user_id`) remain legacy-only and are not retroactively fanned out; new legacy inserts with a `recipient_id` bridge automatically.
- Announcements publish on schedule via `notif_publish_due_announcements()` (call from the same worker cron); action URLs use a `{base}` token replaced per recipient role.

## Run React Web (legacy portal)

Requires Node.js 20 or later and the backend environment described above. Copy `frontend/.env.example` to `frontend/.env`, then set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to the same project URL and public anon key used by the backend. Keep `VITE_API_URL=/api`; Vite proxies these requests to `http://localhost:4000`. Never put a service-role key in the frontend.

Start the backend and legacy web client in separate terminals from the repository root:

```bash
npm run dev
npm run dev:react-frontend
```

Open `http://localhost:5173`. Sign-in requires a real Supabase Auth account with an active `profiles` row; the portal does not use demo credentials. Implemented pages read live data from the authenticated backend and rely on Supabase RLS for department boundaries.

The current profiles schema does not map student records to Supabase Auth users, so student submission/read receipts cannot be represented honestly yet. Google Classroom remains disconnected until server-side OAuth credentials and a secure token store are configured; no fake connection or Classroom-native read receipt is presented. Attachments also require a storage bucket and policies.

## Run Flutter

Requires a current stable Flutter SDK with Android and/or Chrome tooling enabled.

```bash
cd flutter_app
flutter pub get
flutter run -d chrome --web-port 5174 \
  --dart-define=SUPABASE_URL=https://YOUR_PROJECT.supabase.co \
  --dart-define=SUPABASE_ANON_KEY=YOUR_ANON_KEY \
  --dart-define=EDUTRACK_API_URL=http://localhost:4000
```

On Android emulator, use the host machine address reachable from the emulator instead of `localhost` for `EDUTRACK_API_URL` (commonly `http://10.0.2.2:4000`). A physical device needs a reachable HTTPS/API address. Use HTTPS for deployed environments. Dart defines are client-visible; put only the Supabase anon key there, never a service-role key.

### Android APK

From `flutter_app/`:

```bash
flutter build apk --release \
  --dart-define=SUPABASE_URL=https://YOUR_PROJECT.supabase.co \
  --dart-define=SUPABASE_ANON_KEY=YOUR_ANON_KEY \
  --dart-define=EDUTRACK_API_URL=https://YOUR_API_HOST
```

The APK is written to `build/app/outputs/flutter-apk/app-release.apk`.

### Flutter Web deployment

```bash
flutter build web --release \
  --dart-define=SUPABASE_URL=https://YOUR_PROJECT.supabase.co \
  --dart-define=SUPABASE_ANON_KEY=YOUR_ANON_KEY \
  --dart-define=EDUTRACK_API_URL=https://YOUR_API_HOST
```

Deploy `flutter_app/build/web/` to a static host with SPA fallback enabled. Add the deployed web origin to the backend's `CORS_ORIGINS`.

## Backend deployment

Deploy the `backend/` directory to a Node.js 20+ host. Install with `npm ci`, start with `npm start`, and configure `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `PORT`, and `CORS_ORIGINS` as platform environment variables. Put the API behind HTTPS and restrict origins to the deployed app. No Supabase service-role credential is needed.

## Validation

```bash
npm install
npm run check
npm test
npm run build
npm audit
```

The backend tests cover request validation and authorization boundaries that can run without a project. A real Supabase project and provisioned role accounts are required to exercise database RLS, migrations, sign-in, and end-to-end workflows. Flutter/Dart and Supabase credentials were not present in the initial development environment, so Flutter builds and live-provider role tests must be run after following the setup steps above.

## Current scope and known boundaries

- The Supabase migration contains no demo users or fake attendance.
- The SvelteKit Phase 1–2 dashboard, university profile, and college management are live-data only. See the [SvelteKit administration guide](./docs/phase1-sveltekit.md) for implementation scope and verification checklist.
- User/profile provisioning and initial department/class/subject setup are administrator-operated through Supabase; the client does not expose self-signup or role changes.
- Attendance reports honor the caller's row-level scope. Late counts as attended in the displayed student percentage; On Leave is excluded from that percentage's denominator.
- Faculty can see students only for classes with an assigned timetable entry. HOD sees their own department; Principal/Admin have institution-wide access.
- Google Classroom, student assignment submissions/receipts, proxy workflows (Phase 13 seam — Phase 12 leave only shows timetable impact read-only), and production deployment automation remain unimplemented (faculty assignment document uploads are implemented by Phase 11; faculty leave management by Phase 12; academic calendar & reminders by Phase 15 — reminder email/SMS/push delivery stays `provider not configured` until a real provider and the `CALENDAR_WORKER_SECRET`/`SUPABASE_SERVICE_ROLE_KEY` worker env are configured; centralized notifications & communication by Phase 16 — web push is implemented end-to-end (service worker, subscriptions, VAPID) but delivery stays `provider not configured` until `web-push`, VAPID keys, and the `NOTIFICATION_WORKER_SECRET`/`SUPABASE_SERVICE_ROLE_KEY` worker env are configured). Private University/College branding logos are supported through the `college-assets` bucket.

## Phase 20 readiness

The current source inventory, verification results, phase-by-phase status matrix, Android setup, and production blockers are documented in the [Phase 20 readiness report](./docs/phase20-readiness-report.md). The repository is **not production-ready**: `npm run check` currently reports 214 errors and 230 warnings, and live RLS, backup restoration, role isolation, provider delivery, and University acceptance remain unverified. The new GitHub Actions workflow is a CI gate only; it does not deploy or apply database migrations.

The Capacitor Android wrapper loads the hosted SvelteKit application and is separate from the retained Flutter app. Set `CAPACITOR_SERVER_URL` to the approved HTTPS origin before syncing it. An Android project scaffold exists, but no APK/AAB has been built or signed; release requires Android SDK setup, institution-approved signing, device acceptance, and approval.
