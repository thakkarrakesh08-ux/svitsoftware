# EduTrack SvelteKit web app

The root repository's [Phase 1 guide](../docs/phase1-sveltekit.md) covers Supabase setup, the trusted Super Admin bootstrap, environment configuration, local run instructions, and the verification checklist.

From the repository root:

```bash
npm install
cp sveltekit/.env.example sveltekit/.env
npm run dev:frontend
```

Only the Supabase project URL, anon/public key, and public application URL are needed. Do not configure a service-role key in this application.
