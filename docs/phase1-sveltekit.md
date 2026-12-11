# University Super Admin: Phases 1 and 2

Phase 1 adds a SvelteKit 3 + TypeScript web application in `sveltekit/`. It is the default web app. The existing React portal remains available as a legacy client, and the Flutter app and Express API are preserved.

The SvelteKit server uses Supabase SSR cookies and the Supabase anon key. It verifies the user with Supabase Auth, validates an active `university_admin` membership on every protected load/action, and passes the selected membership ID to PostgreSQL for RLS scope. It never uses a service-role key.

## Supabase setup

1. Create a Supabase project. Enable the Email provider and disable public sign-ups in Authentication settings.
2. Apply the migrations in order, through `202612090009_phase2_university_college_management.sql`. Migration 008 depends on the multi-college schema in migration 007; migration 009 adds the university profile and dynamic college-management fields, validation, private storage bucket and policies.
   - In the Supabase Dashboard SQL Editor, run the contents of each unapplied migration in filename order.
   - With the Supabase CLI, link the project and run `supabase db push`.
3. Optionally run `supabase/seed.sql` in the SQL Editor for a clearly labelled Demo University with 10 sample colleges. The seed creates no users, departments, faculty, students, or attendance. Skip it for a production tenant.
4. In Authentication → URL Configuration, set the Site URL to the application origin and allow the recovery callback, for example `http://localhost:5173/auth/confirm`. Add the production callback URL when deploying.
5. In Authentication → Providers → Email, configure password login and recovery email delivery. The app supports Supabase PKCE `code` callbacks and recovery `token_hash` callbacks.

### Trusted first Super Admin bootstrap

There is deliberately no public registration or in-app role assignment. Create the first account only through this trusted procedure:

1. In Supabase Authentication → Users, select **Add user** and create the administrator using a verified email and a strong temporary password. Copy the Auth user's UUID.
2. In the SQL Editor, running as the trusted project owner, choose the intended university's UUID. Use `DEMO-UNIVERSITY` only for a demo installation:

   ```sql
   select id, name, code
   from public.universities
   order by name;
   ```

   For a new non-demo university that is not already present, create it through the trusted SQL Editor first:

   ```sql
   insert into public.universities (name, code)
   values ('Example University', 'EXAMPLE-U')
   returning id;
   ```

3. Replace the two UUID placeholders and run this trusted provisioning SQL:

   ```sql
   insert into public.profiles (id, full_name, email)
   values ('AUTH_USER_UUID', 'University Administrator', 'admin@example.edu')
   on conflict (id) do update
     set full_name = excluded.full_name,
         email = excluded.email;

   insert into public.user_roles
     (user_id, university_id, college_id, department_id, role)
   values
     ('AUTH_USER_UUID', 'UNIVERSITY_UUID', null, null, 'university_admin');
   ```

   The provisioning step must be run by a trusted database administrator, not through the app or as the new user. Migration 008 removes client write access to `user_roles` and rejects authenticated self-assignment of `university_admin`.
4. Send the user their password-reset link or require a password change through the app's **Forgot your password?** workflow. Never put passwords in SQL or source control.

## Local setup and run

Requires Node.js 20.19+.

```bash
npm install
cp sveltekit/.env.example sveltekit/.env
```

Set `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_ANON_KEY`, and `PUBLIC_SITE_URL` in `sveltekit/.env`. `PUBLIC_SITE_URL` is required for password-reset links. In production, set the Node adapter's `ORIGIN` to the canonical HTTPS origin so secure cookies and same-origin checks use the public origin. Use only the anon/public key; never put a `service_role` key in any `PUBLIC_` variable, frontend file, or source control.

Run the SvelteKit web app:

```bash
npm run dev:frontend
```

Open `http://localhost:5173`. The Phase 1 web app queries Supabase directly through SSR-authenticated clients and RLS; it does not require the Express API to run. The API remains available for the existing Flutter and legacy React clients with `npm run dev`.

The default `npm run dev:frontend` and `npm run build` target SvelteKit. The retained React portal can be started separately with `npm run dev:react-frontend`.

For a Node deployment, build with `npm run build`, then run the adapter output with the public origin configured:

```bash
ORIGIN=https://your-domain.example HOST=0.0.0.0 PORT=3000 node sveltekit/build
```

Provide the three `PUBLIC_` variables to the production process as well.

## Phase 1 and 2 functionality

- Server-side email/password sign-in, session refresh, logout, recovery, and password reset.
- Protected dashboard and university profile pages with server-side Super Admin checks. The university profile supports editing contact information, branding, active status, and an append-only profile audit history.
- Live, tenant-scoped totals for colleges, departments, faculty, and students; active/inactive college counts; college overview; and recent notifications.
- Dynamic college listing, search, city/status filters, sorting, pagination, CSV export, view, create, edit, activate, and deactivate actions. College codes are unique case-insensitively within a university; deactivation preserves records.
- College contact/location details, private image logos, per-college theme colors, and optional mapping to an existing active Principal membership in the same college.
- Audit history for college and university profile changes, including actor, timestamp, and before/after snapshots.
- Protected routes: `/admin/colleges`, `/admin/colleges/new`, `/admin/colleges/[id]`, `/admin/colleges/[id]/edit`, and `/admin/colleges/export.csv`. `/colleges` redirects to the managed listing.
- The private `college-assets` Supabase Storage bucket is created by migration 009. Logo uploads accept verified PNG/JPEG/WebP content up to 5 MiB. Server routes issue short-lived signed URLs; do not make this bucket public.
- Immutable database audit records for university, college, department, role-assignment, and academic-year changes.
- All sidebar modules are functional: Dashboard, University, Colleges, Academic Structure masters, Users & Roles (`/admin/users`), Students (`/admin/students`), Faculty (`/admin/faculty`), Attendance (`/admin/attendance`), Warnings (`/admin/warnings`), Assignments (`/admin/assignments`), Leave (`/admin/leave`), Proxy (`/admin/proxy`), and Settings (`/settings`).

## Verification checklist

Run the repository checks:

```bash
npm install
npm run check
npm test
npm run build
```

Then verify with provisioned Supabase accounts:

- Signed-out requests to `/dashboard` and `/colleges` redirect to sign-in.
- A signed-in account without an active `university_admin` assignment receives the access-unavailable page.
- College create, edit, activate, and deactivate actions persist; changed rows appear in `audit_logs`.
- University and college profile edits persist, logo uploads accept real PNG/JPEG/WebP files up to 5 MiB and reject invalid content, and private logos display through signed URLs.
- Duplicate college codes are rejected regardless of case; search, status/city filters, sorting, pagination, and CSV export reflect database records.
- Principal choices include only active Principal role memberships in the same university and college; invalid or cross-tenant selections are rejected.
- A non-admin cannot create or edit colleges; storage object policies and database RLS block cross-university access.
- Dashboard values change when database data changes; empty datasets show zero/empty states instead of demo statistics.
- A Super Admin cannot read or modify another university's colleges or audit logs.
- The client cannot insert, update, or delete `user_roles`; public signup is disabled.
- Password recovery completes through the configured Supabase email callback.

## Limitations

- Live migrations, storage RLS behavior, email delivery, and end-to-end authentication require a configured Supabase project and cannot be verified with repository-only checks.
- Demo seed data is optional and contains only a demo university and 10 colleges.
- College portal sign-in and theme application for non-admin Principal/Faculty/Student sessions are not implemented yet; `loadCollegeTheme()` provides the tenant-scoped server helper for that future portal.
- Phase 2 does not implement department, branch, academic structure, user/role administration, student/faculty management, attendance, warnings, assignments, leave, proxy, reports, or settings workflows. Those modules are implemented in later phases: Phase 3 academic structure, Phase 4 users/roles/permissions (migration 011), Phase 5 students (012), Phase 6 faculty (015), Phase 7 timetable (016), Phase 8 attendance settings/statuses (017), Phase 9 corrections (018), and Phase 10 warnings/leave/proxy plus scoped write policies for the Phase 6–9 masters (019). Apply migrations 011–019 in order for the corresponding modules to load data; module pages report a clear “apply migration …” message when a required table is missing.
- The dashboard's faculty and student totals are based on existing active faculty memberships and student records respectively. Empty source tables correctly produce zero.
