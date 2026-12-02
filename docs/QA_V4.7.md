# MINI POS Project Pulse V4.7 — Focused QA

## Scope

This corrective release addresses only:

1. Admin login header positioning.
2. Admin custom select clipping in Tasks, Add Task, Add Member, filters, and Settings.
3. Mobile bottom-dock drag animation regression. Mobile dock returns to the V4.4 direct-glide behavior with a shorter easing transition; desktop/tablet navigation morph remains unchanged.

## Browser checks performed

Chromium headless, mobile viewport 390 × 844, with the actual User and Admin HTML/CSS/JS loaded into a controlled browser document.

| Check | Result |
|---|---|
| Admin theme toggle remains absolute at top-right | PASS |
| Admin back link remains absolute at top-left | PASS |
| Login card remains below the top controls | PASS |
| Mobile bottom dock drag does not activate cross-stretch morph | PASS |
| Mobile dock can change active item through held drag | PASS |
| Tasks member/status filter popovers remain within viewport | PASS |
| Task status select inside clipped task card opens above clipping ancestor | PASS |
| Task owner select in Add Task dialog displays all test options | PASS |
| Add Member module select displays all 5 options and stays within viewport | PASS |
| Settings project-status select opens and stays within viewport | PASS |
| Popover menus use fixed positioning / browser top layer | PASS |
| JavaScript syntax checks (`shared.js`, `admin.js`, `public.js`, `demo-data.js`) | PASS |

The Add Task owner-select browser test used six synthetic options (placeholder plus five project members) to verify that the full option list renders and remains inside the mobile viewport. The Add Member module test verified all five module options.

## Technical notes

- The login theme toggle and back link are explicitly positioned by selectors scoped to `.auth-screen`; shared liquid-control styling can no longer move them into normal grid flow.
- Custom select menus use `popover="manual"` and `showPopover()` when supported. This puts them in the browser top layer, outside `overflow:hidden` and stacking contexts. If the API is unavailable, the menu is temporarily portalled to `document.body` and positioned using fixed viewport coordinates.
- The legacy fallback CSS uses explicit `right:auto` and `bottom:auto`; it does not use an `inset:auto` shorthand that would override the calculated inline `top` and `left`.
- The horizontal mobile dock skips the V4.5 cross-stretch deformation. The vertical tablet/desktop rail retains its existing fluid morph.
- No Supabase schema, seed, RLS, Auth configuration, or `config.js` is changed by this patch.

## Not covered

- Physical Android/iOS device testing.
- Live Supabase account/database testing.
- Production Vercel deployment testing.

The browser checks above are automated Chromium checks, not a claim of physical-device or production verification.
