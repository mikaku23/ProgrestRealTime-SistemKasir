# QA status — V4.1 Clear Glass refinement

This report records source checks and headless Chromium browser checks for the visual/navigation refinement. It does not claim that a live Supabase project, deployed Vercel site, or physical Android/iOS/tablet device has been tested.

## V4.1 checks performed for this patch

- JavaScript syntax: `node --check` for every file in `assets/js/`.
- HTML structure: duplicate-ID scan on both User and Admin pages; theme/display controls remain in the topbar and both routes reference the same shared stylesheet/scripts.
- CSS syntax: parsed both `assets/css/liquid.css` and `assets/css/refined-liquid.css` with PostCSS; no parser errors.
- Navigation geometry: the mobile dock calculates its active lens from the `.nav-icon` bounding box and centers a 42–48 px liquid lens on that glyph. Tablet/desktop navigation continues to use the full navigation-item bounds.
- Theme control: the theme icon now receives an exchange animation on click; the user preference remains stored in localStorage. The viewport selector and theme toggle are grouped in a single display-control capsule.
- Light-mode contrast: foreground colors for headings, body copy, metadata, navigation, and controls were darkened for improved legibility on the clear glass surfaces.
- Resource/configuration checks: both HTML routes and all referenced local CSS/JS files exist; the client config contains no Supabase secret or `service_role` key.

## Browser/device verification status

The V4.1 patch was not freshly verified in a completed browser-rendering session in this build environment. The earlier V4 QA notes describe the prior package; they should not be interpreted as a new device test of these V4.1 changes. Re-check the icon centering, theme glyph animation, and topbar control spacing in Android Chrome after replacing the files. Physical Android/iOS/tablet testing is still required.

## Still requires your Supabase/Vercel setup

- Execute `supabase/schema.sql` in Supabase SQL Editor and verify tables, policies, triggers, and Realtime publication.
- Create the Admin Auth user and add that user's UUID to `public.project_admins` using `supabase/admin-allowlist.sql`.
- Add the Project URL and browser-safe Publishable/legacy anon key to `assets/js/config.js`, then set `DEMO_MODE: false`.
- Test Admin sign-in, RLS denial for non-admin writes, task CRUD, activity logging, and Realtime updates using two browser sessions.
- Deploy on Vercel and manually inspect Auto/Mobile/Tablet/Desktop previews on real Android/iOS/tablet devices. Check touch drag on the target phone because browser pointer emulation cannot replace device testing.

## Progress-data interpretation

Initial task statuses are a best-effort baseline derived from the uploaded project context and role documents. They are not an automated scan of the MINI POS source repository. Admin should update a task only after verifying its evidence (commit, test, screenshot, or runtime result).
