# Phase 12 — Faculty Leave Management: Testing & Verification Report

_Date: 2026-12-11 · Scope: `supabase/migrations/202612110023_phase12_faculty_leave_management.sql` + SvelteKit leave modules. Phase 13 (proxy) was **not** started._

## 1. Migration executed on scratch PostgreSQL 16 (executed, passed)

The full migration was applied twice to a local PostgreSQL 16 cluster (`/usr/lib/postgresql/16/bin`, scratch data dir under `/tmp/kilo/pgtest`, port 5439) with stub `auth`/`storage` objects that mimic Supabase's `auth.uid()` and role helpers:

- Fresh apply: **0 errors**.
- Idempotent re-run: **0 errors**; `seed_leave_masters` notice `seeded 1 university record(s), failed 0.`; `leave_types` stayed at **12** (CL, SL, EL, PL, ML, OD, MAT, PAT, CO, SPL, LWP, OTH) with **no policies/entitlements seeded**; 46 `%leave%` functions present.

## 2. Functional SQL harness (executed, passed)

A scenario harness (`/tmp/kilo/harness12.sql`) with 2 colleges, 3 departments, University Admin, 2 Principals, 3 HODs and 4 faculty printed **`ALL PHASE 12 SQL CHECKS PASSED`**, covering:

- Preview calculation: full day = 1, half day = 0.5, holiday excluded, weekly-off (Sunday) excluded per default settings.
- Submit with 2-step workflow (HOD → Principal): Principal acting before HOD blocked; wrong-department HOD blocked; rejection without remarks blocked; rejection at step 1 marks step 2 skipped and releases pending reservation.
- Clarification loop: return-for-clarification (remarks required) → applicant resubmits → back to `pending` at the same step.
- Final approval debits the ledger **exactly once**; duplicate approval blocked.
- Overlap rules: complementary first+second half accepted; full-day and repeated first-half overlaps blocked.
- Timetable impact RPC returned the published Monday lecture for the leave span (read-only seam).
- Cancellation of approved leave: request → reject-without-remarks blocked → approve posts reversal entry; original debit preserved, closing balance restored. Direct pending cancellation releases reservation.
- Pending amendment works before any approval and is blocked after an approved step.
- Adjustments: self-decision blocked, HOD request blocked, admin credit +2 and principal debit −1 posted to ledger, duplicate decision blocked.
- Delegation: H1→H2 acted with `delegated_from_user_id` recorded; expired delegation blocked.
- Half-day split across two applications sums correctly (0.5 + 0.5 = 1).
- Missing policy (LWP): approved with Configuration Warning event, **no debit**. Inactive leave type blocked. Encashment blocked where disabled.
- EL monthly accrual credited 2.5; cross-college Principal blocked, own-college Principal approved.
- Append-only enforcement: event update/delete and ledger delete blocked by RLS/rules.

RAISE-parameter and weekday-matching defects found during the first runs were fixed in the migration and the harness re-passed end-to-end.

## 3. SvelteKit verification (executed, passed)

Run in `sveltekit/` on 2026-12-11:

| Command | Result |
| --- | --- |
| `npm run check` | **0 errors**, 37 warnings in 18 files (pre-existing `state_referenced_locally`/a11y warnings in warnings pages, same pattern as earlier phases) |
| `npm run test` | **3 test files passed, 52 tests passed** (includes new `leave-utils.test.ts`: full/half/multi-day calculation, holiday & weekly-off exclusion, session conflicts, notice/emergency rules, balance projection, overlap, month grid) |
| `npm run build` | **succeeded** (`✓ built`, adapter-node output) |
| `npm run lint` | **Not runnable** — the project has no `lint` script and no ESLint/Prettier dependency or config (pre-existing; `svelte-check` is the type/lint gate used here) |

## 4. What was added

- **Migration 023**: 16 leave tables (settings, sequences, types, policies, holidays, weekly-off rules, workflows + steps, applications + day rows, documents, approval steps, balance accounts, immutable ledger, adjustments, delegations, events), deny-by-default RLS, private `faculty-leave-documents` bucket (10 MB, Office/PDF/image/text/ZIP allowlist), `SECURITY DEFINER` RPCs with `SET search_path = ''` and `PUBLIC` revoked, `anon` revoked everywhere, and per-university exception-safe seeding.
- **Server layer**: `sveltekit/src/lib/server/leave.ts` (role-scoped context derived server-side, loaders, actions, masters, 19 report builders) and pure helpers in `sveltekit/src/lib/shared/leave-utils.ts`.
- **Components**: `LeaveTable`, `LeaveCalendar`, `LeaveDetailView`, `LeaveHolidaysManager`, `LeaveReports`, `LeaveAdjustmentsPanel`.
- **Routes**: 25 pages across Faculty (`/faculty/leave/*`), HOD (`/hod/leave/*`), Principal (`/principal/leave/*`) and University Admin (`/admin/leave/*`, replacing the legacy Phase 10 page; the legacy `public.leave_requests` table is untouched), plus `/api/leave/export.csv|xls|pdf` and `/api/leave/documents/signed`. Navigation links added for all roles.

## 5. Limitations (honest)

- **No live Supabase/browser end-to-end run** was performed in this environment: RLS/RPC behaviour was verified on scratch PostgreSQL with Supabase-compatible stubs, and the SvelteKit side by typecheck, unit tests and production build. Storage-object upload/download and signed-URL issuance still need one manual pass on a real Supabase project (bucket policies are created by the migration; the signed-URL API re-checks `leave_document_can_read` server-side).
- Notifications are sent only through the existing in-app `notifications` tables. No email/SMS/WhatsApp/push integration exists or is claimed.
- Timetable impact is a read-only seam for the proxy phase; staffing conflicts are warnings only and never auto-reject leave.
- Document requirement is enforced as a policy flag + warning/event at submit (documents may be uploaded afterwards while pending/clarification); the database remains authoritative over the TypeScript mirrors.
