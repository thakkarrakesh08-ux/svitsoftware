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

Google Classroom OAuth, file uploads, student assignment submissions/receipts, leave/proxy workflows, push notifications, and production deployment automation remain unimplemented. These integrations require server-side OAuth/token storage, student identity mapping, or infrastructure not present in the repository; the app does not simulate them.

## Architecture

```text
SvelteKit SSR Web / React legacy Web / Flutter Web & Android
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
   - Supabase Dashboard → **SQL Editor**: run migrations `202612080001` through `202612090009` in filename order; or
   - Supabase CLI: link the project and run `supabase db push` (the CLI is not required by this repository; it applies all pending migrations).

   Migrations 002–006 add dashboard attendance summaries, scoped student updates, database-enforced timetable conflict checks, faculty attendance, lesson plans/notifications, and assignments. Migration 007 adds the university/college hierarchy and role memberships, backfills existing users into a Legacy University/College, and keeps existing academic records. Migration 008 adds audit logging and Super Admin safeguards. Migration 009 incrementally adds University/College profiles, tenant-scoped validation, and the private `college-assets` bucket/policies. Run each migration once in order.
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

Open `http://localhost:5173`. Only the Supabase anon/public key belongs in `PUBLIC_` variables. The SvelteKit server verifies sessions and role assignments and uses PostgreSQL RLS for tenant isolation.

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
- Google Classroom, coursework attachment uploads, student assignment submissions/receipts, leave/proxy workflows, push notifications, warning management, and production deployment automation remain unimplemented. Private University/College branding logos are supported through the `college-assets` bucket.
