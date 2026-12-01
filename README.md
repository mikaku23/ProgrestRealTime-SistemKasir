# MINI POS Project Pulse — V4.2 Clear Glass

Project progress dashboard for the **MINI POS Point of Sale Management System**. It contains two separate portals:

- **Public User Portal:** `/` — read-only progress, CLI/GUI tracks, members, task status, and activity.
- **Admin Command Center:** `/command-center-admin/` — email/password login, task/member/settings management, and activity review.

The portals are hosted as static files on Vercel. Supabase stores **project-tracking data only**. It does not replace the MINI POS application's MySQL/MariaDB database (`mini_pos`).

## Architecture kept from the MINI POS source documents

The original cashier app remains:

```text
CLI (Bash terminal) ─────────────┐
                                ├── Shared Bash business logic ── MySQL/MariaDB (mini_pos)
Web GUI (HTML/CSS/JS)            │
  └── Apache CGI /cgi-bin/api.cgi┘
```

The dashboard tracks the two delivery tracks separately:

- **CLI / Shell:** Bash business functions, CLI menus, input validation, DB behaviour, and terminal tests.
- **GUI / Web:** CGI API route, router registration, HTML/CSS/JavaScript pages, integration, and browser tests.

The Web GUI of the cashier app still calls the same Bash business logic via Apache CGI. Vercel only hosts this tracker; it is not a replacement runtime for Bash CGI.

## Team ownership seeded from the uploaded project documents

| Member | Primary ownership |
|---|---|
| Haliq | Core, Admin authentication, Transactions, Dashboard, shared UI/API router, Apache CGI integration |
| Bahram | Products / Manajemen Barang |
| Rafis | Inventory / Pengelolaan Stok |
| Hasan | History / Riwayat Transaksi |
| Haikal | Reports / Laporan Penjualan |

The seed contains 36 checklist tasks: 18 CLI and 18 GUI. Existing baseline implementations are marked **Review**, not Done, where the source snapshot says code exists but the full definition-of-done and runtime verification are still required. Placeholder modules are seeded as **To do**. Admins may edit every seeded task.

## Folder structure

```text
mini-pos-project-control/
├── index.html                       # public, read-only User portal
├── command-center-admin/
│   └── index.html                   # separate Admin login + command center
├── assets/
│   ├── css/
│   │   ├── liquid.css               # base glass visual system
│   │   └── refined-liquid.css       # clear light/dark themes, mobile dock and low-latency nav
│   └── js/
│       ├── config.js                # Supabase URL + publishable key
│       ├── shared.js                # Supabase client, progress, realtime, liquid nav
│       ├── demo-data.js             # local demo preview only
│       ├── public.js                # public portal rendering
│       └── admin.js                 # admin auth and CRUD
├── supabase/
│   ├── schema.sql                   # tables, RLS, triggers, realtime, seed data
│   └── admin-allowlist.sql          # allow an existing Auth user to be Admin
├── docs/
│   ├── PROJECT_BASELINE.md          # source-derived scope and baseline
│   └── DEPLOYMENT.md                # deployment checklist
├── vercel.json
└── .gitignore
```

## Quick start

1. Create a Supabase project.
2. Run `supabase/schema.sql` in Supabase SQL Editor.
3. Create one Auth user with an email and password; then run `supabase/admin-allowlist.sql` after replacing `admin@example.com` with that user's email.
4. Copy the Project URL and **Publishable key** (or legacy `anon` key) into `assets/js/config.js`; set `DEMO_MODE: false`.
5. Serve the folder locally, push it to GitHub, and import the repository into Vercel.

Full step-by-step instructions are in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Local preview

From this folder:

```bash
python -m http.server 5500
```

Open:

- User: `http://localhost:5500/`
- Admin: `http://localhost:5500/command-center-admin/`

With empty Supabase config, the User portal uses demo data and clearly shows Demo mode. Admin login will not work until Supabase is configured.

## Admin authentication and security

Supabase Auth in this implementation uses **email + password** with `signInWithPassword`. Supabase's built-in password sign-in accepts email or phone, not an arbitrary username. The Admin must also exist in `public.project_admins`; a successful Auth login alone is insufficient.

The browser may contain the Supabase publishable key (or legacy `anon` key), because public reads are protected by RLS and admin writes are protected by allow-list checks and policies. **Never put the `service_role` or secret key in this project, in Git, or in browser JavaScript.**

- `anon`: can read active members, tasks, project settings, and activity logs.
- authenticated non-admin: cannot mutate project data.
- authenticated allow-listed Admin: can manage members/tasks/settings.
- activity logs are read-only to clients and are inserted by a database trigger.

The Admin URL is a separate route, not a security boundary by itself. Security comes from Supabase Auth and RLS.

## Progress calculation

Progress is an estimate derived from task statuses, not a scan of Git commits or execution of the Bash project:

- To do = 0%
- In progress = 50%
- Review = 85%
- Done = 100%

Track/member/overall percentages are averages of the relevant checklist tasks. The source documents require tests and runtime verification before a task is marked Done. Admin should only move a task to Review or Done when evidence supports it; the optional Evidence URL can point to a commit, PR, test report, or screenshot.

## Liquid navigation

The navigation supports click/tap and press-hold-drag to switch pages; dragging does not reorder menu items. The glass lens uses a short, frame-throttled transition so it follows a drag without repeatedly running expensive blur effects. The theme switch offers Clear Light (default) and Dark Navy, with an animated sun/moon glyph exchange and a saved preference. The theme toggle and viewport selector are grouped as one display-control capsule. On narrow screens the bottom dock uses compact labels; its active liquid lens is centered on the icon glyph (not the combined icon+label button), and the content scroll area remains above the dock. The viewport selector supports Auto, Mobile, Tablet, and Desktop; Desktop mode on a phone uses a wide canvas that can be scrolled horizontally.

## Notes

- No framework/build step is required; this is static HTML, CSS, and JavaScript.
- Supabase Realtime watches `project_members`, `project_tasks`, `project_settings`, and `activity_logs`.
- If the public portal shows an error after configuration, check the Supabase Project URL/key, SQL execution, RLS grants/policies, and browser console.
- If Admin login succeeds but access is denied, confirm that the same Auth user's ID is in `public.project_admins`.
- Never mark implementation complete based only on `bash -n`; use the project's definition-of-done and test the actual Apache CGI runtime on Linux/Ubuntu.


## V4.2 — Unified Clear Liquid Experience

- Custom glass device picker with Auto/Mobile/Tablet/Desktop options, keyboard access, press-and-hold open, and hold-drag selection.
- Clearer bottom navigation dock with a transparent water-glass surface instead of an opaque white panel.
- Unified DM Sans typography across the public and admin portals.
- Cohesive liquid feedback for buttons, cards, menu options, and navigation controls.
- Supabase schema, RLS, authentication, and CLI/GUI project task structure are unchanged.
