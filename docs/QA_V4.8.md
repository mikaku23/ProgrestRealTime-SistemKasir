# QA V4.8 — Mobile Dock Motion Hotfix

## Scope
Correct the mobile bottom navigation lens only. The starting point is the V4.7 corrected project, preserving its Admin login header and unclipped select popovers.

## Root cause
The V4.7 final CSS override assigned the lens target coordinates to `left` and `top`, while its mobile drag rule also applied `translate3d(--lens-x, --lens-y)`. During a drag, the same offset was therefore applied twice. This caused the lens to overshoot or appear detached from the target tab.

## Fix
- Mobile dock lens origin is fixed at `left: 0; top: 0`.
- `--lens-x` and `--lens-y` are applied once through `translate3d`.
- Drag glide: 132ms cubic-bezier(.2,.72,.24,1).
- Normal activation settle: 205ms cubic-bezier(.22,.74,.24,1).
- Resize/initial placement remains instant.
- Mobile drag no longer applies cross-stretch deformation or scales the source item.
- Desktop/tablet rail logic is untouched.

## Static checks
- JavaScript syntax: checked with Node `--check` for every project JS file.
- CSS: parsed with tinycss2; no parser errors in the modified stylesheet.
- HTML: parsed; no duplicate IDs in User/Admin pages.
- ZIP integrity: tested with `unzip -t`.
- Patch content: limited to the shared mobile nav stylesheet and two HTML cache-bust references plus instructions/QA.

## Browser test limitation
A live Chromium interaction run was attempted, but the execution environment blocked both local HTTP and `file://` navigation (`ERR_BLOCKED_BY_ADMINISTRATOR`). Therefore, pointer/touch behavior has not been claimed as browser-verified in this run. The CSS coordinate conflict was identified directly from the active V4.7 cascade and corrected explicitly.
