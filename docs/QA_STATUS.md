# QA Status — MINI POS Project Pulse V4.2

## Revision scope
- Replaced the native device `<select>` with a custom accessible liquid-glass picker shared by the User and Admin portals.
- Added tap-to-open, 250 ms press-and-hold to open, hold-and-drag selection, keyboard navigation (Arrow keys / Enter / Escape), selected state, and outside-click dismissal.
- Replaced the opaque/milky mobile dock fill with a near-transparent water-glass surface and a separate active liquid lens.
- Added a ResizeObserver so the active navigation lens stays centered while the simulated viewport canvas changes width.
- Consolidated typography to DM Sans across both portals and improved small-screen supporting text size.
- Added shared press feedback on theme controls, picker trigger/options and liquid buttons.
- Supabase credentials, Auth, RLS, schema, task seed, and Realtime subscriptions are unchanged.

## Automated browser verification
Chromium / Playwright checks passed for:
- User Portal and Admin workspace render with the shared view picker.
- Picker opens with tap; menu remains inside the reference 462 px viewport.
- Auto / Mobile / Tablet / Desktop mode selection updates the preview and button label.
- 250 ms hold opens the picker; holding and dragging to Desktop selects it on release.
- Keyboard opens the picker and selects a mode.
- Light / Dark theme toggle changes the active theme.
- Mobile dock active lens is 48 px and centered on the active icon within 1.5 px on both axes after switching between viewport modes.
- No horizontal document overflow at 320, 390, 430, and 462 px mobile widths.
- Responsive stage sizing checked at 768 px tablet and 1366 px desktop widths.
- Admin workspace picker opens after the authenticated app shell is shown in the browser fixture.
- No browser JavaScript exceptions during the tested flows.

## Static verification
- `node --check` passed for `shared.js`, `public.js`, `admin.js`, and `demo-data.js`.
- HTML IDs and picker ARIA targets are unique and resolve on each portal page.
- Chromium loaded the combined CSS without stylesheet parse errors.
- No native `#viewMode` selector remains in either portal.
- Cache-busting query strings updated for changed CSS/JS entry points.

## Not covered
- Physical Android/iOS devices and GPU-specific blur performance.
- Authentication against the owner's live Supabase project, because credentials are intentionally not included in this package.
- Deployment smoke test on the user's Vercel domain.

CSS `backdrop-filter` and fluid-style animations are visual approximations; performance and exact rendering can vary by device/browser. The app respects `prefers-reduced-motion`.
