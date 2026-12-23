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
  deloadWeek?: boolean                           // PHASE-ON-TODAY-01: the strength week's phase is 'deload' → STRENGTH_DELOAD_LINE under the card
  onStart?: () => void                            // STRENGTH-GUIDED-SESSION-01: open the guided session; passed on the day only (not for a mobility session)
  noLegs?: { beside: 'quality' | 'long' | null; swap?: legs_day_suggestion | null }  // S3 Am.3 (PARTS-01): hardRunBeside(run plan, overrides, date) + the plan's swap; shown only when lostItsHeavyLegs(session)
}
```

## Rendering contract

- **Header:** `SessionHeader` with `mark="dumbbell"`, `--s-strength`: title `strengthSessionTitle(session)`, eyebrow *day · Week N*, chip *Strength*.
- **Card (STRENGTH-SESSION-V2-01, 2026-12-23):** *Effort* over `effortHeadline` (*"Leave 2 in the tank"*), `RoundsBar` (one mark per
  round, grouped by part; labels are *Part N* up to five parts, numbers past that), then duration and `sessionShapeLine`. No
  effort line when nothing reps-based carries one. A mobility session shows duration and exercises only.
- Under the card, each only when true: `EasedMark`, the after-run line, the deload line, `STRENGTH_NEW_LIFTS_LINE` (when
  **every** loaded main lift is new, else the new rows say it), and `noLegsLine` (the swap day only on the day it replaces).
- **Training parts:** one `StepSection` per part from `sessionParts(session)`, titled `partTitle`; *N×* then `partRepeatLine` (how the
  round runs, its rest, the part's own effort only when it differs). A superset's rows carry a bracket, drawn a row at a
  time so an opened row stretches it. A row: name 14/600, dose 15/800 with *each side* quiet (`partDoseSplit`); cues only when opened.
- **Warm-up and cool-down:** folded to one button (`partFoldLine`), closed on arrival. Never folded on a mobility session.
- **No zone, pace, RPE or media placeholder.** Actions in a STICKY bar at the foot of the screen (see below); *Skip this session* ends the
  page, above it; once logged a `StatusBadge` and Undo. A failed save shows `InlineError`.
- Every string from `lib/strength-bridge/display.ts`. Check: `components/dashboard/strengthScreens.markup.test.ts`.

## Recovery ease (STRENGTH-RECOVERY-01, 2026-10-18)

An eased session (`session.eased_for === 'recovery'`, applied on read by `applyRecoveryEases`) shows `EasedMark` under the card, the record the run's session screen carries (ui-patterns § 10e). The blocks shown are the eased ones: nothing to toggle back. Gate: `components/shared/easedMark.markup.test.ts`.

## Lift log (STRENGTH-PROGRESSION-01, Design Board 2026-10-18)

Main lifts only. The collapsed row adds one 12px `--ink-2` suggestion line (`liftSuggestionLine`); the opened row adds a
weight `TextField` (decimal keypad, kg / lb from `weightUnit`) on a loaded lift and three `Chip`s *Easy / About right /
Hard*; the chip tap saves through `lifts.onLog`, which is passed only when `canLog`. *Logged* after a save; a failed
save is one `InlineError`. The row is a container whose header button toggles it (a field cannot sit inside a
button). Gate: `components/dashboard/strengthLiftLog.markup.test.ts`.

**Strength session title (STRENGTH-SESSION-TITLE-01, 2026-10-19).** Any strength session's name comes from `strengthSessionTitle(session)` (`lib/strength-bridge/display.ts`), read from what it holds (*Lower body*, *Upper body and light legs*, else the kind title), never `STRENGTH_KIND_TITLE[kind]`. Gate: `lib/strength-bridge/sessionTitle.test.ts`.

**Step numerals (A11Y-APP-TEXT-SWEEP-01, Design Board 6t-j, 2026-10-22).** Retired by STRENGTH-SESSION-PARTS-01: the part number now carries the order (*Part 2 · Superset*), so the row has no italic numeral.

## Actions with a guided session (STRENGTH-GUIDED-SESSION-01, 2026-10-29)

With `onStart`: one row, **Start session** (the one primary) and **Log as done** (secondary).
Without it (another day, a mobility session): **Mark complete** alone. *Skip this session* (quiet) sits at the end of the page in both.

### The action bar is STICKY (STRENGTH-GUIDED-DEVICE-01, Design Board 2026-11-04)

`data-strength-actions` carries `position: sticky; bottom: 0; margin-top: auto`, and a ground element that covers
`navReservePx(useNavHeight())` below it. The scroller already reserves the nav, so adding its height here counts it twice.
The root is `calc(100dvh - reserve)` tall, so a session shorter than the screen still rests the bar at the foot; `100%`
resolves to nothing under `PullToRefresh`'s unsized wrapper.

**Why:** this screen renders one card per part, so the length above the actions is the runner's data, not a design
decision. The founder's own session had **nine** parts; `Start session` sat below all nine plus the week's note and
**he scrolled past without seeing it**. A sticky bar fixes it for any part count.

⚠️ **A header tick was asked for and NOT taken** — it puts an uncancellable state change beside the back arrow, and
it would have fixed nine cards rather than N. ⚠️ `STICKY-SCROLLER-01`: no ancestor between the bar and the root may gain `overflow`, or it silently pins to
that instead. The note keeps its place ABOVE the bar, so `STRENGTH-SESSION-TOP-01` is unchanged. Gate:
`components/dashboard/strengthGuided.markup.test.ts` § the overview starts it.

**Module path (`ADR027-B7-PRESENTATION-OUT`, 2026-12-01).** The engine-directory import this component relied on was repointed, with no behavioural change: the presentation and copy set moved to `lib/ui/` (ADR-027 B7 step 1), because `packages/engine` will be a function of its inputs and a module whose only job is a display string is not part of that. Each moved file's own header already said *"Pure, no I/O"*.
