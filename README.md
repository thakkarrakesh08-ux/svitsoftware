# EduTrack

EduTrack is a college management system with Flutter (Android and Web) and React (Web) clients, an Express API, and Supabase Auth/PostgreSQL.

The repository now includes a React web portal alongside the existing Flutter app, with implementation spanning the requested phases where the current schema and configuration support it:

- Normalized PostgreSQL schema, constraints, RPCs, immutable attendance records, audit history, and RLS.
- Supabase email/password sign-in and role-based dashboards for Admin, Principal, HOD, and Faculty.
- A React/Vite web portal with persistent Supabase sessions, protected role-aware navigation, Gujarati/English switching, and live dashboard summaries.
- Department-scoped student master and faculty timetable views.
- Lecture/date-wise attendance entry, roster completeness checks, status counts/filters, submit-and-lock, correction requests and reviews, and attendance reports.
- Faculty attendance, lesson-plan submission/review/completion with audit history, department notifications with read/acknowledgement receipts, and internal class assignments.
- PDF and Excel exports for attendance reports.

Google Classroom OAuth, file uploads, student assignment submissions/receipts, leave/proxy workflows, push notifications, and production deployment automation remain unimplemented. These integrations require server-side OAuth/token storage, student identity mapping, or infrastructure not present in the repository; the app does not simulate them.

## Architecture

```text
React Web / Flutter Web / Android
  ├─ Supabase Auth (email/password; public anon key only)
  └─ HTTPS bearer token → Express API
       ├─ validates token with Supabase Auth getUser()
       └─ queries Postgres with the caller's JWT and anon key
            └─ PostgreSQL RLS + security-definer attendance RPCs
```

The backend and Flutter app do **not** use or contain a Supabase service-role key. Database permissions are authoritative; hiding a UI control is not treated as authorization. See [the migration](./supabase/migrations/202612080001_initial_schema.sql) for role policies and attendance enforcement.

## Supabase setup

1. Create a Supabase project and enable **Authentication → Providers → Email**. Disable public sign-ups; provision college users through the Supabase Dashboard or an administrator-controlled process.
2. Apply migrations in order using either:
   - Supabase Dashboard → **SQL Editor**: run migrations `202612080001` through `202612080006` in filename order; or
   - Supabase CLI: link the project and run `supabase db push` (the CLI is not required by this repository; it applies all pending migrations).

   Migrations 002–006 are additive. They add dashboard attendance summaries, scoped student updates, database-enforced timetable conflict checks, faculty attendance, lesson plans/notifications, and assignments. Report PDF/Excel exports run in the web client and do not require a separate migration.
3. Copy the project URL and **anon/public** key from Project Settings → API. Never use the service-role key in the app or API.
4. Create Auth users in Authentication → Users. For each user, copy the Auth user UUID. Add a department (skip for a college-wide Principal/Admin) and a profile from SQL Editor. Example provisioning statements:

   ```sql
   insert into public.departments (name, code)
   values ('Computer Science', 'CSE')
   returning id;

   -- Replace the UUID with the returned department id and the user UUID with
   -- the ID of a user created in Supabase Auth.
   insert into public.profiles (id, full_name, role, department_id)
   values ('AUTH_USER_UUID', 'Faculty Name', 'faculty', 'DEPARTMENT_UUID');

   insert into public.faculty (profile_id, employee_number)
   values ('AUTH_USER_UUID', 'EMP-001');
   ```

   Supported roles are `admin`, `principal`, `hod`, and `faculty`. HOD and Faculty profiles require a department. For an Admin or Principal, set `department_id` to `NULL`. Treat profile provisioning as a trusted administrative action; clients cannot create or promote profiles.
5. Add the initial classes and subjects using the SQL Editor. For example:

   ```sql
   insert into public.classes (department_id, name, semester, division)
   values ('DEPARTMENT_UUID', 'BSc Computer Science', 1, 'A')
   returning id;

   insert into public.subjects (department_id, code, name)
   values ('DEPARTMENT_UUID', 'CS101', 'Introduction to Computing')
   returning id;
   ```

   Add student records in the app (Admin/HOD) or with the SQL Editor. Once users, classes, subjects, and faculty are provisioned, an Admin/HOD can add timetable entries in EduTrack.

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

## Run React Web

Requires Node.js 20 or later and the backend environment described above. Copy `frontend/.env.example` to `frontend/.env`, then set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to the same project URL and public anon key used by the backend. Keep `VITE_API_URL=/api`; Vite proxies these requests to `http://localhost:4000`. Never put a service-role key in the frontend.

Start the backend and web client in separate terminals from the repository root:

```bash
npm run dev
npm run dev:frontend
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
- User/profile provisioning and initial department/class/subject setup are administrator-operated through Supabase; the client does not expose self-signup or role changes.
- Attendance reports honor the caller's row-level scope. Late counts as attended in the displayed student percentage; On Leave is excluded from that percentage's denominator.
- Faculty can see students only for classes with an assigned timetable entry. HOD sees their own department; Principal/Admin have institution-wide access.
- Google Classroom, file uploads/storage, student assignment submissions/receipts, leave/proxy workflows, push notifications, warning management, and production deployment automation remain unimplemented.
