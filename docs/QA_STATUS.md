# QA status

This is a static-source QA report for the generated tracker package. It does not claim that a live Supabase project, deployed Vercel site, or physical Android/iOS/tablet device has been tested.

## Checks performed

- JavaScript syntax: `node --check` for every file in `assets/js/`.
- HTML structure: duplicate-ID scan and verification that IDs referenced from JavaScript exist in the corresponding page.
- CSS syntax: recursive parse of `assets/css/liquid.css`, including nested media/container rules.
- Static route smoke test: local HTTP server returned HTTP 200 for the public portal, Admin portal, CSS, JS, Supabase SQL, and deployment guide.
- Seed structure: schema contains 36 initial tasks (18 CLI and 18 GUI), with five project members and separate module/track fields.
- Frontend secret scan: no Supabase `service_role` or secret key value is included in client configuration.

## Still requires your Supabase/Vercel setup

- Execute `supabase/schema.sql` in the Supabase SQL Editor and verify the tables/policies/triggers in the project.
- Create the Admin Auth user and add that user's UUID to `public.project_admins` using `supabase/admin-allowlist.sql`.
- Add the Project URL and browser-safe Publishable/legacy anon key to `assets/js/config.js`, then set `DEMO_MODE: false`.
- Test Admin sign-in, RLS denial for non-admin writes, task CRUD, activity logging, and Realtime updates using two browser sessions.
- Deploy on Vercel and manually inspect the Auto/Mobile/Tablet/Desktop previews on real screens. Headless visual browser capture was not completed in this environment.

## Progress-data interpretation

The initial statuses are a best-effort baseline derived from the uploaded project context and role documents. They are not an automated scan of the MINI POS source repository. Admin should update each task only after verifying its evidence (commit, test, screenshot, or runtime result).
