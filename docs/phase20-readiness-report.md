# Phase 20 Production Readiness Report

## Status

**Not production-ready. Do not enable production access.** This report records a source inventory and local checks only. It does not certify deployed migrations, live RLS, provider delivery, backups, Android release signing, or University acceptance.

## Work completed in this pass

- Added a public-only PWA cache for the offline information page, manifest, and application icons. Navigation responses, API responses, authentication state, and private ERP data are never cached.
- Added 192px and 512px PWA icons, a missing favicon, an offline fallback page, same-origin validation for notification click destinations, and a user-controlled update prompt for waiting service workers.
- Added standard response headers for MIME sniffing, framing, referrer policy, and camera/microphone/location permissions. A Content Security Policy still needs integration testing before it can safely be enabled.
- Added a Capacitor 9 Android wrapper configured for a hosted HTTPS SvelteKit origin. The existing Flutter application remains untouched. The generated wrapper contains no Supabase credentials; Android backup is disabled and the repository ignores signing keys and Firebase configuration.
- Added a pull-request/push CI gate for checks, tests, builds, and npm dependency audit. It does not deploy to staging or production.
- Corrected two proxy helper test inputs: `cover` and `short` were five characters even though the tested validation threshold is five or more.

## Local verification

| Check | Result |
|---|---|
| Backend tests | Passed: 12 tests |
| SvelteKit tests | Passed: 168 tests in 9 files |
| SvelteKit production build | Passed; compiler reports existing accessibility and reactivity warnings |
| `npm run check` | **Failed:** 214 errors and 230 warnings across 57 files |
| `npm audit --audit-level=high` | Passed: 0 vulnerabilities reported |
| PWA manifest, worker syntax, icon references | Passed local validation |
| Capacitor config validation | HTTPS origin accepted; HTTP origin rejected |
| Capacitor Android project generation | Scaffold generated successfully |
| Android APK/AAB build | **Not run:** Android SDK/`ANDROID_HOME` and `adb` are unavailable |

The type-check failures include stale `$app/stores` imports, invalid or incomplete page data types, and other errors in existing screens and server code. The current CI type-check job will correctly fail until those are fixed. The successful production build does not waive these errors.

## Phase 1–19 verification matrix

Migration files establish that source exists; they do not prove that migrations were applied or that behavior works against an authenticated Supabase project. All modules below remain **unverified** for production.

| Phase | Module / source evidence | Status and pending verification |
|---|---|---|
| 1 | Initial schema and SvelteKit foundation (`202612080001_initial_schema.sql`) | Unverified: role workflows, auth configuration, and live database setup |
| 2 | University/college management (`202612090009_phase2_university_college_management.sql`) | Unverified: tenant boundaries and admin operations against live roles |
| 3 | Academic structure (`202612090010_phase3_academic_structure.sql`) | Unverified: relational integrity, CRUD permissions, and imports/exports |
| 4 | User roles and permissions (`202612090011_phase4_user_role_permission.sql`) | Unverified: role matrix, escalation protection, and RLS behavior |
| 5 | Student management (`202612090012_phase5_student_management.sql`) | Unverified: student privacy and document access |
| 6 | Faculty management (`202612100015_phase6_faculty_management.sql`) | Unverified: faculty scope, provisioning, and document access |
| 7 | Timetable management (`202612100016_phase7_timetable_management.sql`) | Unverified: schedule integrity and role-specific access |
| 8 | Attendance (`202612100017_phase8_attendance_management.sql`) | Unverified: authorized submission, reporting, and duplicate handling |
| 9 | Attendance correction (`202612100018_phase9_attendance_correction.sql`) | Unverified: approval workflow and cross-college isolation |
| 10 | Warnings (`202612100019`–`021` phase 10 migrations) | Unverified: create, acknowledge, reply, escalation, and private attachments |
| 11 | Assignments (`202612100022_phase11_assignment_management.sql`) | Unverified: assignment and submission workflows, uploads, and exports |
| 12 | Faculty leave (`202612110023_phase12_faculty_leave_management.sql`) | Unverified: balances, approvals, and document access |
| 13 | Proxy management (`202612110024_phase13_faculty_proxy_management.sql`) | Unverified: allocation, acceptance, and timetable conflict behavior |
| 14 | Lesson plans (`202612110025_phase14_lesson_plan_management.sql`) | Unverified: submission, approval, delivery, and recent uncommitted changes |
| 15 | Academic calendar/reminders (`202612120026_phase15_academic_calendar_reminders.sql`) | Existing test report found; live scheduling and delivery still unverified |
| 16 | Notifications/communications (`202612120027_phase16_notifications_communications.sql`) | Existing test report found; real provider delivery and device lifecycle still unverified |
| 17 | Google Classroom (`202612120028_phase17_google_classroom_integration.sql`) | Unverified: live OAuth, sync, encryption configuration, and authorization. A reported notification-event `ON CONFLICT` target mismatch was corrected in the migration. |
| 18 | Dashboards/analytics (`202612120029_phase18_dashboards_analytics.sql`) | Unverified: actual data correctness, query plans, and access scope |
| 19 | Dynamic settings (`202612120030_phase19_settings.sql`) | Unverified: migration application, tenant isolation, and settings enforcement |

## Security and operations blockers

- No authenticated role accounts or isolated staging database were used. College A/B, Department A/B, and student privacy tests remain pending.
- PostgreSQL RLS, RPC authorization, Storage bucket policies, signed URL expiry, and migration state require verification against the actual Supabase project.
- No complete Content Security Policy is configured. Review SvelteKit inline scripts, Supabase connections, OAuth, and push requirements before rollout.
- No verified backup schedule, Storage backup, restore test, RPO, or RTO. University Administration must approve the recovery targets and retention period against the actual Supabase plan.
- No production domain, hosting provider, OAuth provider configuration, FCM project, monitoring account, or authorized deployment credentials were supplied. No production deployment or notification delivery is claimed.
- Performance targets, Core Web Vitals, and real-device/tablet accessibility have not been measured.
- Offline mode is deliberately limited to public static resources and an informational fallback. Offline attendance and private draft synchronization are not enabled.
- PWA installation/update behavior has not been tested in supported browsers. The update prompt is implemented, but dynamic University branding in the manifest is not.
- The hosted Capacitor wrapper requires the final HTTPS web origin. Android login, deep links, push notifications, download/share behavior, and device testing remain pending.
- Android release signing, Play Store metadata, test accounts, admin/user manuals, migration rollback procedures, staging deployment, and production approval are pending.

## Android build and release preparation

The Android project is at `sveltekit/android/`. It currently uses the suggested placeholder application ID `com.university.erp`; obtain the University-approved reverse-domain ID before release. If changing it, update `CAPACITOR_APP_ID` and the generated Android Gradle namespace/application ID and URL scheme consistently before publishing.

1. Install the Android Studio SDK and platform tools; configure `ANDROID_HOME`/`ANDROID_SDK_ROOT` and accept the required SDK licenses.
2. Deploy the SvelteKit server to an HTTPS staging origin and configure its Supabase/Auth redirect URLs.
3. In `sveltekit/.env`, set `CAPACITOR_SERVER_URL` to that HTTPS origin. The Capacitor config accepts only an origin, without credentials or a path.
4. From `sveltekit/`, run `npm run cap:sync:android`, then `npm run cap:open:android`.
5. In Android Studio, build/run a debug APK on an emulator and physical Android device; exercise sign-in, role navigation, session expiry, file access, and notification navigation.
6. Configure release signing with a University-owned keystore stored outside Git and backed up securely. Do not commit the keystore, passwords, `keystore.properties`, or `google-services.json`.
7. After an approved signing configuration, generate a release APK or AAB in Android Studio/Gradle. Expected Gradle tasks are `assembleRelease` and `bundleRelease`; output paths are under `android/app/build/outputs/`. No release artifact has been generated or signed in this pass.

The wrapper loads the hosted SvelteKit application and therefore requires network access. The bundled setup page is not a functional offline ERP. Native FCM is not configured; web push remains a separate provider/configuration requirement.

## CI/CD boundary

`.github/workflows/ci.yml` runs type-check, tests, build, and dependency-audit jobs on pushes and pull requests. It has no deploy credentials and performs no database migration. Migration linting, authenticated integration tests, staging deployment/smoke tests, production approval, and rollback automation must be added after a staging environment and authorized secrets exist.

**Go-live requires resolution of the type-check failures, green CI, live RLS/isolation tests, a tested backup restore, successful Android/device acceptance, monitoring, and written University Administration approval.**
