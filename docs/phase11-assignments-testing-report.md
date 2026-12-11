# Phase 11: Faculty Assignment Management — Implementation & Testing Report

## Scope delivered

- **Migration:** `supabase/migrations/202612100022_phase11_assignment_management.sql`
  - Masters: `assignment_categories`, `assignment_priorities`, `assignment_statuses`, `assignment_types`, `assignment_settings`, `assignment_sequences`. Legacy class-assignment tables from migration 006 are untouched.
  - Core: `faculty_assignments`, `assignment_recipients`, `assignment_submissions`, `assignment_submission_documents`, `assignment_reviews`, `assignment_events`, `assignment_comments`, `assignment_reminders`, `assignment_escalations`, `assignment_due_extensions`.
  - Seeded per university (verified on a fresh database): 19 categories, 5 priorities (`low/normal/high/urgent/critical`), 17 statuses, 5 types (`individual`, `group`, `department_wide`, `college_wide`, `university_wide`), 1 university-level settings row. Seeding runs from a `universities` insert trigger.
  - All state transitions are `SECURITY DEFINER` RPCs (`upsert_assignment_draft`, `publish_assignment`, `acknowledge_assignment`, `start_assignment_work`, `update_assignment_progress`, `validate_assignment_documents`, `save_assignment_submission`, `review_assignment_submission`, `extend_assignment_due_date`, `cancel_assignment`, `reopen_assignment_recipient`, `update_assignment_instructions`, `add_assignment_comment`, `send_assignment_reminder`, `escalate_assignment`, `resolve_assignment_escalation`, `refresh_assignment_overdue`, `generate_assignment_warning_suggestions`, `upsert_assignment_settings`, plus scope/resolve helpers). Scope is derived only from `user_roles` via `current_university_id()/current_college_id()/current_department_id()/current_user_role()`; browser-supplied college/department IDs are never trusted.
  - Publishing is atomic: one independent recipient row per eligible user; if any recipient is out of scope/ineligible, the whole publish fails and nothing is created.
  - Effective status is derived server-side at read time and by `refresh_assignment_overdue` (registered in `pg_cron` every 15 minutes): open recipients past their (possibly extended) due date, and returned work past its revision deadline, are `overdue`; cancelled assignments and valid submitted work never count as overdue.
  - Notifications fan out through the existing `notifications`/`notification_receipts` tables. Private storage bucket `assignment-documents` with path `{assignment_id}/{recipient_id}/{user_id}/{file}` and signed-URL helpers (`assignment_document_can_read` / `assignment_document_can_upload`).
  - Warning suggestions created from overdue work are reviewable suggestions only; this phase never writes to `warnings`.
- **SvelteKit server layer:** `sveltekit/src/lib/server/assignments.ts` (context, refresh, masters, settings, eligible recipients, list/monitor/detail/history/report loaders, signed URLs, form actions, CSV/XLS/PDF export helpers, inert Phase 17 Google Classroom seam reporting `not_connected`).
- **Shared logic + tests:** `sveltekit/src/lib/shared/assignment-utils.ts` and `assignment-utils.test.ts` (14 tests: lifecycle labels, effective-status derivation, overdue math, stats/completion rules, upload validation, reminder parsing, type-permission matrix).
- **Components:** `AssignmentForm`, `AssignmentDetail`, `MonitorTable`, `SettingsForm`, `MastersManager` under `sveltekit/src/lib/components/assignments/`.
- **Routes:** HOD (`list/new/[id]/[id]/edit/[id]/recipients/[id]/monitor/monitor/review/pending-review/overdue/history/settings`), Principal (`list/new/[id]/[id]/edit/monitor/settings`), Faculty (`list/[id]` with acknowledge/start/progress/draft/submit/comment actions), University Admin (`[id]`, `reports`, `settings`, `categories/priorities/statuses/types`, plus a Phase 11 panel on the legacy `/admin/assignments` page), and APIs (`/api/assignments/export.csv|xls|pdf`, `/api/assignments/documents/signed`).
- **Navigation:** Assignments/Monitor/settings links added for HOD and Principal, My Assignments for Faculty, Work Reports/Assignment Settings for University Admin.

## Flow fixes applied during final validation

1. **Principal draft editing:** `createAndMaybePublish` redirects saved drafts to `{basePath}/{id}/edit`, but no principal edit route existed. Added `/principal/assignments/[id]/edit` (page + server actions mirroring the HOD edit flow, principal-scoped). Edit pages now also surface `?error=`/`?success=` messages (`formError`/`successMessage`) in `AssignmentForm`, so publish failures from a draft edit are visible instead of silently landing on the form.
2. **Principal HOD rollup:** the dashboard previously aliased `hodReport = deptReport`. `loadMonitorRows` now resolves `hod_name` per recipient department from active HOD `user_roles` (plus profile names), and the principal dashboard groups by it in a distinct HOD-wise completion table.
3. **Admin settings college selection:** the college picker read `?collegeId=` but ignored it (`void collegeId`). `loadEffectiveSettings(ctx, collegeIdOverride?)` now honors the override and returns `selectedCollegeId`; the picker reloads with the chosen college, stays selected even when the college has no row yet (effective values fall back to the university row), and the save redirect preserves `?collegeId=`.

## Verification

### SQL functional harness (scratch PostgreSQL 16, `/tmp/run11.sql`)

All Phase 11 migrations applied on a scratch cluster (socket `/tmp`, port 5433, shim `authenticated`/`anon`/`service_role` roles). The harness exercises the RPCs end-to-end under simulated `auth.uid()`/role GUCs and ends with `ALL PHASE 11 SQL CHECKS PASSED` (exit 0, re-run during final validation). Scenarios covered:

- Individual lifecycle: draft → publish → acknowledge → start/progress → submit → review approve.
- Group assignment recipients tracked fully independently.
- Return-for-revision → resubmit creates a new version; revision limits enforced.
- Department-wide and college-wide publish resolve recipients server-side.
- Atomic publish failure when a recipient is out of scope (nothing created).
- Overdue derivation, escalation + resolution, due-date extension (with audit event).
- Late-submission rules against per-assignment policy; `.exe` upload rejected.
- Reminder de-duplication per recipient.
- Cancellation preserves recipient/history rows.
- Append-only `assignment_events`.
- Overdue warning *suggestions* generated without creating any `warnings` rows.
- Server-side scope forcing: a principal's bogus college input is overridden to their own college (also verified for `upsert_assignment_settings`: university row `max_submission_versions=5`; principal input for a foreign college still wrote their own-college row).

### RLS harness (scratch, `/tmp/rls11.sql`)

Run under the real `authenticated` role:

- `PASS RLS faculty sees only own recipients` — faculty sees 0 recipients belonging to other users.
- HOD department scoping initially flagged 2 assignments outside the HOD's department. Investigation showed both are college-wide assignments created by the principal for which the HOD is a legitimate **recipient** (`recipient=t`, `creator_is_hod=f`) — intended access via `assignment_can_read`, not a leak. The harness assertion was corrected to exclude creator/recipient access and re-run: `PASS RLS hod sees only own department assignments` (exit 0).

### SvelteKit gates (from `sveltekit/`)

| Gate | Result |
| --- | --- |
| `npm run check` | 0 errors, 35 warnings in 17 files (pre-Phase-11 baseline was 0 errors / 31 warnings / 16 files; the +4 warnings are non-blocking `state_referenced_locally` initial-value captures in `AssignmentForm`) |
| `npm run test` | 2 test files, 35 tests passed (includes the 14 Phase 11 `assignment-utils` tests) |
| `npm run build` | Passing; server manifest includes `/principal/assignments/[id]/edit` |
| `npm run lint` | Not available: no lint script or ESLint/Prettier configuration exists in this repo (pre-existing, all workspaces). `svelte-check` is the typecheck gate; no linter was introduced by this phase. |

## Known boundaries / not exercised here

- No live Supabase project (PostgREST/Auth/Storage HTTP layer) is available in this environment, so browser end-to-end flows, real sign-in, and signed-URL downloads against Storage were validated at the SQL/policy and build level only. After applying migration 022 in Supabase, smoke-test: create a draft as HOD, publish to a faculty recipient, acknowledge/submit as faculty, approve as HOD, and confirm the in-app notification arrives.
- The `pg_cron` job `refresh-assignment-overdue` (every 15 minutes) is registered by the migration; the refresh RPC itself is exercised directly by the harness. On projects without `pg_cron` enabled, overdue still derives correctly at read time in the app.
- Google Classroom remains disconnected (`enabled: false`, `status: 'not_connected'`) pending Phase 17 OAuth/token-store work; no fake connection state is presented.
