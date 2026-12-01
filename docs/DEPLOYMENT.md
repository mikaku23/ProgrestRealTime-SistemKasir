# Setup Supabase, GitHub, and Vercel

Follow this guide in order. Supabase stores only the project-progress data. Keep the MINI POS cashier application's `mini_pos` MySQL/MariaDB database separate.

## A. Create and configure Supabase

1. Open [Supabase](https://supabase.com/dashboard) and create a new project. Save the database password somewhere secure; this dashboard itself does not need that password.
2. Wait until the project is ready.
3. Open **SQL Editor** and create a new query.
4. Copy the complete contents of `supabase/schema.sql` into the editor and run it. The script creates project-tracking tables, policies, update/activity triggers, Realtime publication membership, and the initial members/tasks/settings. It does not create or modify `mini_pos` in MySQL.
5. Verify tables in **Table Editor**: `project_members`, `project_tasks`, `project_settings`, `project_admins`, and `activity_logs`.

### Create the Admin Auth account

Supabase's built-in password sign-in uses an email/password or phone/password pair, so this implementation labels the login field **Admin email**. It does not accept an arbitrary username as the Supabase Auth identifier.

1. Open **Authentication → Users** in Supabase Dashboard.
2. Add the Admin user using the email address and a strong password. Use one trusted Admin account for the project owner/coordinator.
3. Copy the email you used.
4. Open `supabase/admin-allowlist.sql`, replace `admin@example.com` with the exact Admin email, and run it in SQL Editor. It inserts that Auth user's UUID into `public.project_admins`.
5. Run the verification SELECT at the end of the SQL file. It should return the Admin email and user ID.
6. In Auth settings, disable public sign-ups if this project is intended to have only the manually created Admin account. The public progress page does not require a login.

To remove a user's Admin permission, delete only their allow-list row:

```sql
delete from public.project_admins
where user_id = (
  select id from auth.users where lower(email) = lower('admin@example.com')
);
```

This removes project-admin privileges. It does not delete that Auth identity.

## B. Configure the frontend Supabase client

1. Open `assets/js/config.js`.
2. From Supabase Dashboard open **Project Settings → API** (the API keys area). Copy the Project URL and the **Publishable key**. If the project still exposes the legacy `anon` key, that key may be used too.
3. Replace the empty values in `assets/js/config.js`:

```js
window.MINIPOS_TRACKER_CONFIG = {
  SUPABASE_URL: "https://YOUR_PROJECT_REF.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "YOUR_SUPABASE_PUBLISHABLE_OR_LEGACY_ANON_KEY",
  TIMEZONE: "Asia/Jakarta",
  DEMO_MODE: false
};
```

4. Save the file. Do not use the database password, `service_role` key, or secret API key here. The publishable/anon key is intended for browser clients; RLS must remain enabled.

## C. Local test before GitHub

Run this from the project root:

```bash
python -m http.server 5500
```

Open these two routes:

- Public User Portal: `http://localhost:5500/`
- Admin Command Center: `http://localhost:5500/command-center-admin/`

Test in this order:

1. Public page loads live members/tasks and the connection indicator says Realtime connected (or Realtime on).
2. Admin login works with the Auth email/password and the user is present in `project_admins`.
3. Create a temporary task in Admin, for example `TEST - Supabase Realtime`.
4. Keep the public portal open in another tab/device. The new task and activity should appear after the database change event.
5. Change the temporary task status; confirm the CLI/GUI progress percentage changes separately on both portals.
6. Delete the temporary task.
7. Sign out of Admin; re-opening `/command-center-admin/` should show the login screen.

If the public page is still in Demo mode, check `config.js` and make sure `DEMO_MODE` is false. If the page displays a Supabase error, check the URL/key, then verify that `schema.sql` ran successfully. Browser console errors are useful diagnostics.

## D. Push to GitHub

For a new GitHub repository, create an empty repository (do not add a README/license there, because this folder already has its own files), then run from the project root:

```bash
git init
git add .
git commit -m "feat: add MINI POS project progress portals"
git branch -M main
git remote add origin https://github.com/USERNAME/REPOSITORY.git
git push -u origin main
```

Replace `USERNAME/REPOSITORY` with the real repository path.

For an existing repository:

```bash
git add .
git commit -m "chore: configure MINI POS project tracker"
git push
```

Review `git status` before pushing. `assets/js/config.js` contains only a browser publishable/anon key; never commit a Supabase secret/service-role key or database password.

## E. Deploy to Vercel

1. Open [Vercel](https://vercel.com/dashboard) and choose **Add New → Project**.
2. Import the GitHub repository containing this folder.
3. Set **Root Directory** to the project root (the directory containing `index.html` and `vercel.json`).
4. Select **Other** as the framework preset if Vercel asks.
5. No build command or install command is required. This project is static HTML/CSS/JavaScript. Use the project root as the output/static directory according to the Vercel import form.
6. Deploy.
7. Test the deployed routes:
   - User: `https://YOUR-PROJECT.vercel.app/`
   - Admin: `https://YOUR-PROJECT.vercel.app/command-center-admin/`
8. Open the Admin route in a private/incognito window to verify it still requires login.

When you change code or `assets/js/config.js`, commit and push to the connected GitHub branch. Vercel will create a new deployment from the Git commit.

## F. Use the dashboard

- Admin: add/edit tasks, assign a member, choose `CLI` or `GUI`, set module key, priority, acceptance criteria, status, target date, and optional evidence URL.
- User: read progress by overall, CLI, GUI, member, and recent activity. User controls do not provide any write action.
- Status choices: `To do`, `In progress`, `Review`, `Done`.
- The progress metric is an average based on status weights (0%, 50%, 85%, 100%). It does not scan the MINI POS repository, parse commits, run tests, or infer real code completion. Admin must update tasks based on actual team evidence.

## G. Responsive modes and liquid navigation

The selector in the top bar supports `Auto`, `Mobile`, `Tablet`, and `Desktop`. The forced modes use container-width breakpoints (Mobile 430px, Tablet 820px, Desktop 1180px), so they can preview the corresponding layout even when selected from a different device. On a narrow phone, Tablet and Desktop canvases can be scrolled horizontally; they are previews, not physical device viewports. On touch devices, press and hold a navigation icon/label, drag across another menu item, and release to switch pages. The liquid lens follows the finger and the destination icon animates; the menu order remains fixed.

## Security notes

- `command-center-admin` being a difficult-to-guess route is not access control. Supabase Auth and RLS are the actual security boundary.
- Do not place a `service_role` or secret key in frontend JavaScript, HTML, GitHub, or Vercel static assets.
- Keep RLS enabled on all `public` tracking tables. The schema file enables RLS and adds explicit policies/grants.
- Public portal can read the project's task/member/activity data; do not put personal/private notes or passwords in task descriptions.
- The Admin allow-list is separate from the cashier application's single Admin record in MySQL. These two Admin identities are unrelated.
