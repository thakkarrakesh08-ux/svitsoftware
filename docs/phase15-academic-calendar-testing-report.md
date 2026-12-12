# Phase 15 — Academic Calendar & Reminders: Testing & Verification Report

_Date: 2026-12-12 · Scope: `supabase/migrations/202612120026_phase15_academic_calendar_reminders.sql` + SvelteKit calendar modules. Phase 16 was **not** started._

## 1. Migration executed on scratch PostgreSQL 16 (executed, passed)

The full migration was applied to a fresh local PostgreSQL 16 database (`p15test` on the scratch cluster in `/tmp/kilo/pgtest`, socket `/tmp/kilo`, port 54399) on top of Supabase-compatible stubs (`auth.uid()`, `storage.buckets/objects`, Phase 1–14 prerequisite tables):

- Fresh apply: **0 errors** (`APPLIED`); 23 `calendar%` RLS policies present; private bucket `academic-calendar-attachments` created.
- The monthly-recurrence anchor fix (series `start_date` anchor, so Jan 31 → Feb 28 → Mar 31) was applied after the first smoke run and the migration + smoke suite re-passed end-to-end on the fresh database.

## 2. Functional SQL smoke harness (executed, passed)

Scenario harness (`/tmp/kilo/p15_smoke.sql`, `ON_ERROR_STOP=1`, exit 0) covering:

- Seed masters: **37 categories** seeded per university.
- Exam event: 45 reminders materialized; re-running scheduling after reschedule is idempotent (dedupe key).
- Approvals: Principal-created official event starts `pending`, University Admin approval publishes it; HOD acting on another department's event is rejected; Faculty official-event creation is rejected while personal events are allowed; Student creation is rejected (`Students cannot create official calendar events`).
- Weekly recurrence: 87 reminders across occurrences; `this_only` edit creates exception `Room Transferred` on 2027-01-11; `following` split truncates the parent at 2027-02-14 and starts the new series 2027-02-15.
- Working days: holiday 2027-01-20 non-working, Saturday override 2027-01-23 working, Sunday 2027-01-24 non-working, Monday 2027-01-25 working.
- Timetable conflicts: published Phase 7 entries overlapping the weekly series reported (1 conflict).
- Source reminders: assignment-deadline scheduling produced 4 live scheduled reminders.
- Worker processing: in-app reminder delivered (`sent`); email with no provider configured recorded `provider not configured`, retried to `failed` with `retries=2` — never marked sent.
- RLS visibility: Student sees 1 event (`Internal Exam 1`); Faculty sees 5 (own personal + college/department-visible published events, incl. the new-series occurrence); Faculty reminder rows are own-only (147 rows, 1 distinct recipient).

## 3. SvelteKit verification (executed, passed with pre-existing failures noted)

Run in `sveltekit/` on 2026-12-12:

| Command | Result |
| --- | --- |
| `npx vitest run src/lib/shared/calendar-utils.test.ts` | **20 passed** (recurrence incl. monthly anchor, reminder-time computation, working-day resolution, overlap, month grid, timezone formatting) |
| `npm test` | **92 passed, 2 failed** — both failures are pre-existing in `src/lib/shared/proxy-utils.test.ts` (`validateAllocationForm` return type), unchanged from before Phase 15 |
| `npm run check` | **43 errors, all pre-existing** (lesson-plans/proxy files from earlier phases); **0 errors in any Phase 15 file**. Remaining calendar warnings are the codebase-wide `state_referenced_locally` pattern |
| `npm run build` | **succeeded** (`✓ built in 8.92s`, adapter-node output) |
| `npm run lint` | **Not runnable** — the project has no `lint` script (pre-existing; `svelte-check` is the type/lint gate used here) |

A syntax defect (`});` closing a `return { … }` object in `loadCalendarPage`) and nullable `category_id`/`event_status` map lookups found by `svelte-check` were fixed; the `CalendarPageShell`/`CalendarView` dialog accessibility warning was addressed with `tabindex="-1"` + Escape-to-close.

## 4. What was added

- **Migration 026**: 14 calendar tables (categories, events, event colleges, recipients, attachments, approvals, revisions, log, holidays, working days, reminder rules, reminders, deliveries, settings), deny-by-default RLS with `cal_event_visible`/`cal_has_scope` helpers, private `academic-calendar-attachments` bucket, `SECURITY DEFINER` RPCs with `SET search_path = ''` and `PUBLIC` revoked for event CRUD/approvals/recurrence edits, holidays/working days, reminder scheduling + worker processing (`process_due_academic_calendar_reminders`), personal reminders, and Phase 11/12/13/14 source-reminder scheduling. `public.cal_schedule_event_reminders(uuid)` is granted to `authenticated`.
- **Shared layer**: `src/lib/shared/calendar-utils.ts` (recurrence expansion, working-day resolution, reminder times, overlaps, grids) + 20 unit tests; `src/lib/shared/calendar-schemas.ts` (Zod validation for events, holidays, working days, categories, rules).
- **Server layer**: `src/lib/server/academic-calendar.ts` — role-scoped context, loaders, form actions, approval/recurrence handling, holiday CSV import preview, integrations (assignments, lesson plans, leave, proxy), 18 report builders, and the PDF report builder.
- **Components**: `CalendarView`, `EventForm`, `CalendarPageShell`, `EventsList`, `EventDetail`, `HolidaysPage`, `SettingsPage`, `RemindersPage`, `ReportsPage` under `src/lib/components/calendar/`.
- **Routes**: per-role calendar pages under `/{admin,principal,hod,faculty,student}/academic-calendar/` (HOD/Principal/Admin also `holidays`, `settings`, `reports`; create/edit gated by role), unified `/{role}/reminders/` aliases, APIs `/api/calendar/export.{csv,xls,pdf}` and `POST /api/calendar/reminders/process` (worker secret + server-only service-role key via `process.env`; unset → honest `503`). Sidebar gained an `ACADEMIC CALENDAR` section in `src/routes/(app)/+layout.svelte`.

## 5. Limitations (honest)

- **No live Supabase application was performed**: no direct production database connection string was available in this environment, so migration 026 was verified on scratch PostgreSQL with Supabase-compatible stubs only. Apply it to the real project, then run one manual pass for bucket upload/download and signed URLs (the server re-checks event visibility before signing).
- **External delivery providers are not bundled**: email/SMS/push reminders fail with `provider not configured` and retry to `failed`; only in-app delivery completes. Configure a provider in the worker and set `CALENDAR_WORKER_SECRET` + `SUPABASE_SERVICE_ROLE_KEY` (server-only, see `sveltekit/.env.example`), then schedule `POST /api/calendar/reminders/process` with any external cron.
- Timetable conflicts are warnings computed read-only from published Phase 7 entries; events never overwrite timetable rows.
- The two pre-existing `proxy-utils.test.ts` failures and 43 pre-existing `svelte-check` errors (lesson-plans/proxy) were left untouched.
