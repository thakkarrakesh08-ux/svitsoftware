# Phase 16 — Notifications & Communication Management: Testing & Verification Report

_Date: 2026-12-12 · Scope: `supabase/migrations/202612120027_phase16_notifications_communications.sql` + SvelteKit notification modules. Phase 17 was **not** started. No duplicate notification/reminder systems were created — Phases 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 15 integrate through the single emit path (`emit_notification_event`) and exception-safe source bridges._

## 1. Migration executed on scratch PostgreSQL 16 (executed, passed)

The full migration was applied to a fresh local PostgreSQL 16 database (`p16test` on the scratch cluster in `/tmp/kilo/p16pg`, socket `/tmp/kilo`, port 54416) on top of Supabase-compatible stubs (`/tmp/kilo/p16_stubs.sql`: `auth.uid()`, `storage.buckets/objects`, prerequisite Phase 1–15 tables):

- Fresh apply and **idempotent re-apply both exit 0** (`ON_ERROR_STOP=1`).
- 17 new `notification%` tables created; `public.notifications` extended (university/college/user/event/announcement/category links, priority, action URL, read/acknowledge/archive state, expiry, partial unique `dedupe_key`); private `notification-attachments` bucket (10 MB) created.
- Seeds verified: **14 categories**, **51 system event types** (university `null`), en/gu templates for 14 events × (`in_app` + `email`), **9 settings** per university (`default_preferences` `{in_app:true,email:true,sms:false,push:true}`, timezone `Asia/Kolkata`, languages `["en","gu"]`). Per-university seeding runs for existing universities and via trigger on new-university insert (`seed_notification_masters(uuid)`).

## 2. Functional SQL smoke harness (executed, passed)

Scenario harness (`/tmp/kilo/p16_smoke.sql`, `ON_ERROR_STOP=1`, exit 0) covering:

- **Emit + templates:** `emit_notification_event` created the notification with English template rendering and delivery jobs per effective channel (no SMS job under default preferences); duplicate `dedupe_key` suppressed.
- **Scope enforcement:** cross-college emit rejected (`42501`); faculty emits only to self; student emit rejected.
- **Preferences & mandatory override:** channel opt-out suppressed delivery; mandatory `SECURITY_ALERT` / `EMERGENCY` bypassed opt-out and quiet hours on in-app/email/push.
- **Quiet hours:** non-mandatory event during HOD quiet hours deferred (`scheduled_at` = quiet-hours end), not dropped.
- **Announcements:** HOD announcement (department scope) started `pending_approval`; creator self-approval rejected; Principal approval + publish fanned out to recipients with acknowledgement required; scheduled publishing path verified.
- **Messaging matrix:** `notif_can_communicate` allowed/rejected pairs per role matrix (admin↔any in-university; principal→faculty same college; hod→faculty same department; faculty↔faculty denied; student→staff denied under default `students_can_message_staff=false`); pairwise conversation + message + 30/min rate limit verified.
- **Read/acknowledge separation:** mark-read sets `is_read`/`read_at`; acknowledge sets `acknowledged_at` only and never marks read.
- **Source bridges:** attendance submission → HOD notification; warning event generic (no confidential details in payload); lesson-plan event → HOD; academic-calendar exam event → faculty; legacy `notifications` insert (Phases 11–13 shape, `event_id IS NULL`) bridged to delivery jobs.
- **Worker:** `claim_notification_delivery_jobs` (`FOR UPDATE SKIP LOCKED`, stale-`processing` reclaim after 15 min) claimed jobs; `complete_notification_delivery_job` applied exponential backoff `power(2, attempt-1)` capped 60 min, enforced `max_delivery_attempts=3` (→ `failed`), and wrote append-only `notification_delivery_logs` rows.
- **RLS isolation:** cross-university/cross-college reads denied; recipient sees own notifications only.
- **Dashboard:** `notif_dashboard_summary` returned university totals and per-college breakdown filtered by college.

## 3. SvelteKit verification (executed, passed with pre-existing failures noted)

Run in `sveltekit/` on 2026-12-12:

| Command | Result |
| --- | --- |
| `npx vitest run src/lib/shared/notification-utils.test.ts` | **28 passed** (safe templating incl. missing-variable handling, quiet hours via `Intl`, retry backoff, mandatory override, communication matrix, announcement transitions, contact/SMS validation, dedupe keys, pagination, push subscription shape, Zod schemas) |
| `npm test --workspace=edutrack-sveltekit` | **120 passed, 2 failed** (122 total: 92 baseline passes + 28 new Phase 16 tests) — both failures are pre-existing in `src/lib/shared/proxy-utils.test.ts` (`validateAllocationForm` return type), unchanged from before Phase 16 |
| `npm test` (root → `edutrack-api`) | **12 passed, 0 failed** |
| `npm run check` (workspace `edutrack-sveltekit`) | **43 errors, all pre-existing** (lesson-plans/proxy files from earlier phases); **0 errors in any Phase 16 file**. A `{{variables}}` placeholder mistakenly parsed as a Svelte expression in `AdminNotifications.svelte` was fixed to an expression attribute; new-code warnings are the codebase-wide `state_referenced_locally` pattern (201 total vs 186 baseline) |
| `npm run build --workspace=edutrack-sveltekit` | **succeeded** (`✓ built in 11.76s`, adapter-node output) |
| `npm run lint` | **Not runnable** — the project has no `lint` script (pre-existing; `svelte-check` is the type/lint gate used here) |

Defects found by `svelte-check` during verification and fixed: generated-route import depths (per-file `../` counts for admin/notification/message/announcement pages), one Svelte brace-in-attribute parse error, the student-context field mapping (`college_id → collegeId`, `department_id → departmentId`), and the `web-push` dynamic-import typing (`never` → declared library interface).

## 4. What was added

- **Migration 027** (`202612120027_phase16_notifications_communications.sql`, ~2,888 lines): 17 new tables listed in README §Phase 16, extended `public.notifications`, deny-by-default RLS, private attachments bucket, `SECURITY DEFINER` RPCs for emit/resolution/templates/preferences/quiet-hours/mandatory-override, announcements, messaging, push subscriptions, delivery worker claiming/completion, dashboard summary, exception-safe bridges for attendance/warnings/lesson plans/calendar/legacy inserts, and seed masters (14 categories, 51 event types, en/gu templates, 9 settings).
- **Shared layer:** `src/lib/shared/notification-utils.ts` (channels/priorities, safe `{{var}}` templating, quiet hours, retry backoff, dedupe, validation, communication matrix, announcement transitions) + `notification-schemas.ts` (Zod) + 28 unit tests in `notification-utils.test.ts`.
- **Server layer:** `src/lib/server/notifications.ts` — portal-context derivation (never browser-supplied scope), notification-center/preferences/announcement/message/admin loaders and actions, `emitNotificationEvent` wrapper, dashboard + CSV/Excel/PDF report builders, and server-only providers (`sendViaResend`/`sendViaSendGrid`/`sendViaSmtp`/`sendSms`/`sendPush`) behind `processNotificationJobs`.
- **Components:** `NotificationBell`, `NotificationCenter`, `NotificationSettings`, `AnnouncementList`, `AnnouncementForm`, `AnnouncementDetail`, `MessagesPage`, `ConversationView`, `NewMessagePage`, `CommsDashboard`, `ReportsPage`, `AdminNotifications` under `src/lib/components/notifications/`. Header bell + `COMMUNICATION` nav section integrated in `src/routes/(app)/+layout.svelte`.
- **Routes:** `/notifications` (+`unread`/`archived`/`settings`/`dashboard`), `/messages` (+`new`/`[conversationId]`), per-role `/{admin,principal,hod,faculty,student}/announcements` (create/detail gated by role), `/admin/notifications/{categories,templates,settings,delivery,events}`, `/{admin,principal,hod}/notifications/reports`, and `/api/notifications/{bell,action,estimate,people,push/subscribe,push/revoke,push/vapid-public-key,export.csv,export.xls,export.pdf,worker}`. The worker endpoint requires header `x-notification-worker-secret` matching `NOTIFICATION_WORKER_SECRET` (timing-safe compare, server-only service-role key, batch clamped 1–500; unset → honest `503`).
- **PWA:** `sveltekit/static/sw.js` (push display + `notificationclick` deep-linking) and `sveltekit/static/manifest.webmanifest`, registered from `src/app.html`.

## 5. Limitations (honest)

- **No live Supabase application was performed:** no production database connection string or credentials were available in this environment, so migration 027 was verified on scratch PostgreSQL 16 with Supabase-compatible stubs only. Apply it to the real project, then run one manual pass for bucket upload/download and signed URLs (the server re-checks notification/conversation visibility before signing).
- **No live Email/SMS/Push credentials exist in this environment, and the `web-push` (and `nodemailer`) packages are not installed** — `npm install` has no network access here. Both are loaded via dynamic variable-specifier imports so the build succeeds and in-app delivery works without them. At deploy time run `npm install web-push @types/web-push nodemailer` and configure the env in `sveltekit/.env.example` (`RESEND_API_KEY`/`SENDGRID_API_KEY`/`EMAIL_FROM`/`SENDGRID_FROM` or `SMTP_HOST`/`SMTP_PORT`/`SMTP_SECURE`/`SMTP_USER`/`SMTP_PASS`; `SMS_PROVIDER_URL`/`SMS_PROVIDER_API_KEY`/`SMS_SENDER_ID`; `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_SUBJECT`; `NOTIFICATION_WORKER_SECRET` + `SUPABASE_SERVICE_ROLE_KEY`). Until then, external-channel jobs fail honestly as `provider not configured` and retry to `failed` — never a false `sent`.
- Scheduled announcement publishing (`notif_publish_due_announcements()`) and delivery processing require an external cron hitting `POST /api/notifications/worker` (worker also publishes due announcements); no in-process scheduler is bundled.
- Legacy broadcast `notifications` rows from Phases 11–13 (no single `user_id`) remain legacy-only by design and are not retroactively fanned out; new legacy inserts with `recipient_id` bridge automatically. Bridge `RAISE WARNING` logging means a bridge failure is visible in database logs but never rolls back the source transaction.
- The two pre-existing `proxy-utils.test.ts` failures and 43 pre-existing `svelte-check` errors (lesson-plans/proxy) were left untouched.
