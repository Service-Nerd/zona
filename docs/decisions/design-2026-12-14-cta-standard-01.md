# Design Board — CTA-STANDARD-01 (2026-12-14)

**Input.** Founder, on a device, the unlinked race's link picker: runs, the manual-entry row, *Back* and *Just mark it done* were indistinguishable. Asked for one standard across every screen.

**Measured.** `app/` + `components/`, previews excluded: 169 `<Button>` (primary 67, secondary 44, ghost 43, quiet 13, soft 4, destructive 3); 14 forced uppercase via `MICRO_LABELS` or `textTransform`; six choice components (CardSelect 13, Chip 17, SegmentedControl 11, RunStatCard 2, DayGridSelector 2, FatigueChips 4). `CardSelect` and `RunStatCard` render unselected as `--card` plus a 1px edge: the `secondary` button's look. The two Backs differ: header `onBack` leaves the session, the bottom one returns to `detail`.

**Ruling.** SHIP WITH AMENDMENT, see `design-rulings.md` 2026-12-14. The root defect is on the CHOICE side, so the choice gets the cue; actions keep their surfaces (`GHOST-AFFORDANCE-01`).

**Lost, recorded.** Collins: ghost text links for the picker's two actions.

**Not settled.** How it feels in the hand. The ring at 320pt is measured in the build, not here.

**Built 2026-12-14.** Founder chose option C for the run cards (Today's dashed *Not linked yet* look). Corrections on measurement: 9 uppercase action buttons, not 14 (five were headings inside compound buttons); the picker was the only paired row that departed; its actions are stacked (the 2:1 row wrapped at 375); the skip view's Back stays. Verified in the browser at 375 and 320 (`/today-actions-preview`, `/wizard-preview`): every label one line, no overflow, every tile title clears its ring. Not seen on a device.
