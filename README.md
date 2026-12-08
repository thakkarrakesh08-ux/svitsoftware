# EduTrack

EduTrack is a Flutter (Android and Web) college management client with an Express API and Supabase Auth/PostgreSQL. This repository started as a README-only checkout; there was no existing attendance source to reuse.

The current implementation completes the foundations for **Phases 1–3**:

- Normalized PostgreSQL schema, constraints, RPCs, immutable attendance records, audit history, and RLS.
- Supabase email/password sign-in and role-based dashboards for Admin, Principal, HOD, and Faculty.
- Department-scoped student master and faculty timetable views.
- Lecture/date-wise attendance entry, roster completeness checks, status counts/filters, submit-and-lock, correction requests and reviews, and attendance reports.

Later phases (lesson plans, leave/proxy workflows, assignments/Classroom, warnings, push notifications, exports, and production deployment automation) are not implemented yet.

## Architecture

```text
Flutter Web / Android
  ├─ Supabase Auth (email/password; public anon key only)
  └─ HTTPS bearer token → Express API
       ├─ validates token with Supabase Auth getUser()
       └─ queries Postgres with the caller's JWT and anon key
            └─ PostgreSQL RLS + security-definer attendance RPCs
```

The backend and Flutter app do **not** use or contain a Supabase service-role key. Database permissions are authoritative; hiding a UI control is not treated as authorization. See [the migration](./supabase/migrations/202612080001_initial_schema.sql) for role policies and attendance enforcement.

## Supabase setup

1. Create a Supabase project and enable **Authentication → Providers → Email**. Disable public sign-ups; provision college users through the Supabase Dashboard or an administrator-controlled process.
2. Apply the migration using either:
   - Supabase Dashboard → **SQL Editor**: paste and run `supabase/migrations/202612080001_initial_schema.sql`; or
   - Supabase CLI: link the project and run `supabase db push` (the CLI is not required by this repository).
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
| GET | `/api/classes`, `/api/subjects`, `/api/faculty` | RLS-scoped setup data |
| GET / POST | `/api/students` | List a class roster / add a student |
| GET / POST | `/api/timetable` | View or add timetable lectures |
| POST | `/api/attendance/submit` | Submit a complete roster; locks the lecture/date |
| GET | `/api/attendance/sessions` | View submitted sessions; accepts `from`, `to`, `timetable_id` |
| GET | `/api/attendance/sessions/:id/records` | View locked attendance records |
| POST | `/api/attendance/corrections` | Faculty correction request |
| GET / PATCH | `/api/attendance/corrections` | List/review requests (HOD/Principal/Admin decision) |
| GET | `/api/attendance/audit` | Read approved correction history (HOD/Principal/Admin) |
| GET | `/api/attendance/reports` | Student, faculty, subject, and monthly aggregates; accepts `from`, `to`, `class_id` |

Attendance submission is a single database transaction. A unique timetable/date constraint prevents duplicate sessions; the RPC checks the assigned faculty and the exact active class roster. Only the correction-review RPC can modify a submitted status, and approval writes the original and new status to the audit table.

## Run Flutter

Requires a current stable Flutter SDK with Android and/or Chrome tooling enabled.

```bash
cd flutter_app
flutter pub get
flutter run -d chrome \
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
```

The backend tests cover request validation and authorization boundaries that can run without a project. A real Supabase project and provisioned role accounts are required to exercise database RLS, migrations, sign-in, and end-to-end workflows. Flutter/Dart and Supabase credentials were not present in the initial development environment, so Flutter builds and live-provider role tests must be run after following the setup steps above.

## Current scope and known boundaries

- The Supabase migration contains no demo users or fake attendance.
- User/profile provisioning and initial department/class/subject setup are administrator-operated through Supabase; the client does not expose self-signup or role changes.
- Attendance reports honor the caller's row-level scope. Late counts as attended in the displayed student percentage; On Leave is excluded from that percentage's denominator.
- Faculty can see students only for classes with an assigned timetable entry. HOD sees their own department; Principal/Admin have institution-wide access.
- Push notifications, attachments, Google Classroom, leave/proxy, lesson plans, warnings, and PDF/Excel export remain later-phase work.
