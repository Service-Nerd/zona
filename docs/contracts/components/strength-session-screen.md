# Contract — StrengthSessionScreen

**Component:** `components/dashboard/StrengthSessionScreen.tsx`

One strength session's full brief (STRENGTH-ENGINE-01 Phase 2, Design Board `STRENGTH-APP-01` D). Pattern:
`ui-patterns.md` § Strength session screen. Rendered by `DashboardClient` for `screen === 'strength-session'`.

## Prop Interface

```typescript
interface StrengthSessionScreenProps {
  session: StrengthSession          // from the strength plan (packages/strength)
  dayLabel: string                  // e.g. "Thu" (formatDate weekday-only)
  weekN: number | null              // the run week the session sits in
  status: StrengthCompletion | null // 'done' | 'skipped' | null
  canLog: boolean                   // the day itself or after it, as on a run
  onBack: () => void                // back to Today or Plan, whichever opened it
  onSetStatus: (status: StrengthCompletion | null) => Promise<boolean>  // null = undo; false → inline error
  note?: string | null              // STRENGTH-NOTE-01: this week's AI note; null renders nothing. Rendered at the BOTTOM, after the parts and before the actions (STRENGTH-SESSION-TOP-01, 2026-10-29)
  lifts?: { suggestions, today, units, onLog? }   // STRENGTH-PROGRESSION-01: per main lift; absent = no logging
  onExerciseOpen?: (exerciseId: string) => void   // STRENGTH-ROW-OPEN-01: first open of each row per visit; the demand measure
  deloadWeek?: boolean                           // PHASE-ON-TODAY-01: the strength week's phase is 'deload' → STRENGTH_DELOAD_LINE under the tiles
  onStart?: () => void                            // STRENGTH-GUIDED-SESSION-01: open the guided session; passed on the day only (not for a mobility session)
  noLegs?: { beside: 'quality' | 'long' | null; swap?: legs_day_suggestion | null }  // S3 Am.3 (PARTS-01): hardRunBeside(run plan, overrides, date) + the plan's swap; shown only when lostItsHeavyLegs(session)
}
```

## Rendering contract

- `ScreenHeader`: title `STRENGTH_KIND_TITLE[kind]`, sub *"Strength · day · Week N"*, back arrow.
- **In parts (STRENGTH-SESSION-PARTS-01, 2026-10-29).** Tiles **Duration · Parts · Effort** (*"2 in the tank"*, 14/700
  on one line, its column `auto`); a mobility session keeps Duration · Exercises and no effort. One `StepSection` per
  part from `sessionParts(session)`: *Warm-up*, *Part N · Superset / Main lift / Accessory / Core / Jumps*, *Cool-down*;
  the header says `partHeader` (rounds · rest · the part's own effort only when it differs). A row: name 14/600, dose
  15/800 (`partDose`: *"10 each side"*, *"2 × 10"* when its sets differ from the rounds); **no support line**; **cues
  only when opened**. A superset's rows are joined by the `link` glyph and *"then straight into"*. Under the tiles:
  `STRENGTH_NEW_LIFTS_LINE` once when **every** loaded main lift is new (else the new rows say it), and the no-legs
  line (`noLegsLine`) on a session that lost its heavy legs; the swap day only on the day it replaces.
- **No zone, pace, RPE or media placeholder.** Actions in a STICKY bar at the foot of the screen (see below): Mark complete (primary), Skip
  (secondary); once logged a `StatusBadge` and Undo. A failed save shows `InlineError`.
- Every string from `lib/strength-bridge/display.ts`. Check: `components/dashboard/strengthScreens.markup.test.ts`.

## Recovery ease (STRENGTH-RECOVERY-01, 2026-10-18)

An eased session (`session.eased_for === 'recovery'`, applied on read by `applyRecoveryEases`) shows `EasedMark` above the tiles, the record the run's session screen carries (ui-patterns § 10e). The blocks shown are the eased ones: nothing to toggle back. Gate: `components/shared/easedMark.markup.test.ts`.

## Lift log (STRENGTH-PROGRESSION-01, Design Board 2026-10-18)

Main lifts only. The collapsed row adds one 12px `--ink-2` suggestion line (`liftSuggestionLine`); the opened row adds a
weight `TextField` (decimal keypad, kg / lb from `weightUnit`) on a loaded lift and three `Chip`s *Easy / About right /
Hard*; the chip tap saves through `lifts.onLog`, which is passed only when `canLog`. *Logged* after a save; a failed
save is one `InlineError`. The row is a container whose header button toggles it (a field cannot sit inside a
button). Gate: `components/dashboard/strengthLiftLog.markup.test.ts`.

**Strength session title (STRENGTH-SESSION-TITLE-01, 2026-10-19).** Any strength session's name comes from `strengthSessionTitle(session)` (`lib/strength-bridge/display.ts`), read from what it holds (*Lower body*, *Upper body and light legs*, else the kind title), never `STRENGTH_KIND_TITLE[kind]`. Gate: `lib/strength-bridge/sessionTitle.test.ts`.

**Step numerals (A11Y-APP-TEXT-SWEEP-01, Design Board 6t-j, 2026-10-22).** Retired by STRENGTH-SESSION-PARTS-01: the part number now carries the order (*Part 2 · Superset*), so the row has no italic numeral.

## Actions with a guided session (STRENGTH-GUIDED-SESSION-01, 2026-10-29)

With `onStart`: **Start session** (the one primary), **Log it as done** (secondary), **Skip** (quiet).
Without it (another day, a mobility session): Mark complete (primary), Skip (secondary), as before.

### The action bar is STICKY (STRENGTH-GUIDED-DEVICE-01, Design Board 2026-11-04)

`data-strength-actions` carries `position: sticky; bottom: calc(var(--nav-h) + env(safe-area-inset-bottom, 0px))`.

**Why:** this screen renders one card per part, so the length above the actions is the runner's data, not a design
decision. The founder's own session had **nine** parts; `Start session` sat below all nine plus the week's note and
**he scrolled past without seeing it**. A sticky bar fixes it for any part count.

⚠️ **A header tick was asked for and NOT taken** — it puts an uncancellable state change beside the back arrow, and
it would have fixed nine cards rather than N. ⚠️ `bottom` is `var(--nav-h)`, not 0, because the tab bar owns the last
60px. ⚠️ `STICKY-SCROLLER-01`: no ancestor between the bar and the root may gain `overflow`, or it silently pins to
that instead. The note keeps its place ABOVE the bar, so `STRENGTH-SESSION-TOP-01` is unchanged. Gate:
`components/dashboard/strengthGuided.markup.test.ts` § the overview starts it.

**Module path (`ADR027-B7-PRESENTATION-OUT`, 2026-12-01).** The engine-directory import this component relied on was repointed, with no behavioural change: the presentation and copy set moved to `lib/ui/` (ADR-027 B7 step 1), because `packages/engine` will be a function of its inputs and a module whose only job is a display string is not part of that. Each moved file's own header already said *"Pure, no I/O"*.
