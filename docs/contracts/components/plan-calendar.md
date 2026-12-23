# Contract — PlanCalendar Component

**Authority**: This document defines the prop interface and rendering contract for `components/training/PlanCalendar.tsx`. Any change to props or session tap shape must update this document in the same commit.

**Component:** `components/training/PlanCalendar.tsx`

---

## Prop Interface

```typescript
interface Props {
  weeks: Week[]
  allOverrides: { week_n: number; original_day: string; new_day: string }[]
  allCompletions: Record<number, Record<string, any>>   // keyed by week number, then day
  onOverrideChange: (overrides: { week_n: number; original_day: string; new_day: string }[]) => void
  onSessionTap: (session: SessionTapPayload, weekN: number) => void

> 🔴 **`weekTheme` WAS A THIRD ARGUMENT AND IT WENT (WEEKTHEME-PROP-DEAD-01,
> 2026-10-09).** `week.theme` was derived here and in `TodayScreen`, carried through
> `onSessionTap` → `onOpenSession` → `DashboardClient`, and handed to
> `SessionPopupInner` as a prop that **destructured it and never read it**. 15
> references across 5 files, terminating in nothing.
>
> ⚠️ It was left in place when `WEEK-THEME-DEAD-01` deleted `PlanCoachingCard`
> earlier the same day, deliberately: that was a 98-line deletion and this is a
> signature change, and bundling them would have widened a clean removal into a
> refactor. **Inert, not harmful** — unlike `PlanCoachingCard`, which rendered the
> theme as raw prose and was one JSX line from showing 11 runners a `{{token}}`.
>
> `week.theme` still has exactly one reachable render: `TodayScreen`'s
> maintenance-transition line, which `COACH-INTRO-TOKEN-01` routed through
> `renderPlanProse`.

  // Corrected 2026-09-18: these four were on the component and NOT in this
  // contract. Found by hand during a docs audit, because the audit script
  // checks API routes against docs/contracts/api only and never looks at
  // docs/contracts/components.
  overridesReady?: boolean                          // false while overrides are still loading
  units?: DistanceUnits                             // 'km' | 'mi' — INV-PREF-001
  preferredMetric?: SessionMetric                   // distance vs duration (ADR-015)
  sessionMetricOverrides?: SessionMetricOverrides   // per-session metric override
  // STRENGTH-APP-01 (C), 2026-10-16. Absent on the marketing phone still, which then renders
  // exactly as before. A no-run day with strength is a normal row; a run day gets one
  // quiet "Strength" text mark, never a second row. STRENGTH-PLAN-GLYPH-01 (2026-10-17): both
  // carry the dumbbell Glyph (the row title "Full body" never says strength). Run rows carry none.
  strength?: PlanStrength | null                    // { sessionsByDate, completions, onOpen }
  // PLAN-NOTE-HEAVIER-WEEK-PLACEMENT-01 + PLAN-NOTE-MULTIWEEK-RAMP-01 (2026-12-07). REQUIRED, so every
  // caller answers it: the app passes plan.meta, the marketing phone its demo meta, strength-preview null.
  // Read ONLY through loadResidualWeekScope(meta, n); null marks no week.
  planMeta: Pick<Plan['meta'], 'load_residual_weeks'> | null
}
```

**Week guidance line + heavier mark (`ui-patterns.md` § 10g).** A stamped week renders a muted
` · heavier` suffix on its card and strip header (replacing ` · peak`), and its `WeekCard` one line in
that week's scope (`data-week-line="heavier"`). An unstamped week with `tune_up_callout` renders
`TUNE_UP_LINE` verbatim, whatever sentence was stored (`data-week-line="tune-up"`). At most one line;
heavier wins. Never on race or maintenance weeks, never on a strip. Week roots carry
`data-week-card={n}` / `data-week-strip={n}` for the markup test.

**Any free day is a move target (`MOVE-ANY-FREE-DAY-01`, Design Board 2026-11-30; supersedes
`REORDER-BLOCKED-DAY-01`).** While a move is staged, `moveDayRole()` in
`components/training/PlanCalendar.logic.ts` is the single owner of what each day row is, and it takes
**only occupancy and offerability**: `move` / `swap` / `none`. There is no day-identity input, so a
day cannot be singled out by which day of the week it is.

🔴 **WHY THE FOURTH ROLE WAS REMOVED.** `REORDER-BLOCKED-DAY-01` made an empty day inert when it
appeared in `days_cannot_train`, read as a constraint the runner had declared. **It is not one.**
Both producers derive that field as the COMPLEMENT of the days they tapped as running days
(`GeneratePlanScreen:1166` from `week.restShort`; `modifyPlan.ts:386` as
`DAY_ORDER.filter(d => !days.includes(d))`), and the wizard asks one question — *"Which days do you
run?"* — having replaced the old days-off step. 📐 **Measured 2026-11-30: of 37 live plans carrying
the field, 35 have `cannot.length + days_available === 7`** — the exact complement, no independent
information. **Whether a runner meant "can't" rather than "don't" was never collected.**

⚠️ **The component no longer receives the field at all**, and `planCalendar.logic.test.ts` asserts
that: a control must not treat a habit as a prohibition. **The ENGINE still uses it for placement**
(§18, `INV-PLAN-NO-SESSIONS-ON-BLOCKED-DAYS`), which is correct and untouched.

⚠️ **§77 survives structurally rather than by a guard.** An OCCUPIED day keeps its swap, so a race
on a non-running day behaves as it always did; all 9 live occupied instances are races.

⚠️ **And the removed state enforced nothing.** `handleMove` writes `session_overrides` directly and
posts `/api/adjust-plan` as `void`; the invariant runs on generated plans and never sees an override.
The UI was performing an enforcement that did not exist.

Gate: `components/training/planCalendar.logic.test.ts` — **8 arms, 3 mutations falsified** (`MOVE-ANY-FREE-DAY-01`, 2026-11-30). ⚠️ It was 16 and 7 under `REORDER-BLOCKED-DAY-01`; the blocked-day arms went with the concept, and **one of the three mutations caught a hollow arm of mine** — a regression check whose population was a literal written in the test.

**Moving a session — one gesture, and it is TAP.** Tap the `↕` handle, the week enters move
mode, tap a day, and an inline confirmation row names source, destination and swap before
anything is written.

⚠️ **The confirmation step is not optional polish.** The 2026-06-26 incident root cause was
a runner who did not realise the tap-to-move he had executed *was* a move; the override and
the AI summary that followed corrupted his taper. `pendingMove` stages between target-tap
and write, and nothing reaches `onMove`/`onSwap` without a confirm.

⚠️ **A hold-and-drag prototype existed here between 2026-09-22 and the same day** (`moveMode`,
`onMoveTelemetry`, `onMovePhase`, `/move-preview`) and was **removed after the founder ruled
we are not doing it.** Do not re-add a drag path behind a default-off prop: an unreachable
path is not a spare tyre. What it cost and what it taught is in `design-rulings.md` § 6l.

**Units (INV-PREF-001).** Every distance this component renders resolves through
`lib/format.ts` with `units` — the prescribed session distance, the week header
total (`sumRoundedDistance`), and, since PREF-SWEEP-01 (2026-09-18), the linked
**Strava activity distance** on a completed day, which previously hardcoded `km`
and so showed km to a miles runner.

### SessionTapPayload (passed to onSessionTap)

```typescript
{
  ...session            // the WHOLE planned session first (TODAY-SESSION-HOW-WHY-01): a hand-picked list here and on Today
                        // dropped the run-walk instruction, the overrun note and the race-pace finish. Never list fields again.
  key: string           // original day key (e.g. 'mon') — respects overrides
  day: string           // display label (e.g. 'Mon')
  title: string         // session.label
  detail: string        // session.detail ?? ''
  type: string          // session.type
  date: string          // formatted date (e.g. "5 Jan")
  rawDate: string       // ISO date string
  today: boolean
  completion: Completion | undefined
  isPast: boolean
  isFuture: boolean
  // Structured session fields, all from the spread, so SessionScreen renders
  // identically regardless of whether it was opened from Today or Plan.
  // catalogue_id/derived_set/label are what catalogueRowFor()/mainSetDescription()
  // need to resolve real main-set instructions — without them the detail screen
  // falls back to a generic "Quality main set." placeholder (D-08 bug, fixed
  // 2026-09-03; see lib/plan/sessionDetailPayload.test.ts for the regression test).
  label?: string
  catalogue_id?: string
  derived_set?: DerivedSet   // from types/plan.ts (moved from lib/plan/resolveMainSet.ts by ADR027-B7-PACKAGE-BOUNDARY)
  zone?: string
  distance_km?: number
  duration_mins?: number
  primary_metric?: 'distance' | 'duration'
  hr_target?: string
  pace_target?: string
  rpe_target?: number
  coach_notes?: [string, string?, string?]
}
```

---

## Rendering Contract

### Section labels (MICRO-LABEL-DRIFT-01, 2026-09-29)

The `Past / Now / Next / Later` group headings use the **shared** `SectionLabel`
(`components/shared/SectionLabel.tsx`), with its `right` slot for the trailing value.

🔴 **They used to be `PlanSectionLabel`, a local function in this file, at 11px/700/0.12em.**
It existed for one reason: `SectionLabel` was itself a local function inside
`DashboardClient` and **could not be imported**. Two section labels, two type values, one
cause. Fourth recorded instance of that trap in this codebase.

⚠️ **Visible delta, named rather than absorbed:** those four labels moved **11px → 12px**
and **0.12em → 0.1em**, and the trailing value moved to the eyebrow role
(10px/700/0.08em). That is the convergence the ruling asked for, not an accident.
**11px is not a level** — every 11px micro-label resolves to one of the three roles.

⚠️ **FOUR EYEBROW LABELS IN THIS FILE STILL HAND-TYPED THE CANONICAL VALUES UNTIL
2026-10-02** (`MICRO-LABEL-HANDROLL-01`). The values were right, so nothing rendered
differently and the register above could not see them — it only counts a literal whose values
are WRONG. They now spread `MICRO_LABELS.eyebrow`, and a new arm forbids a canonical literal.


- Past weeks are collapsed behind a "Load N past weeks" control, with a "Hide past weeks" twin once
  shown. **Both render through `Button variant="secondary" fullWidth`** since `BUTTON-MIGRATION-02`
  batch 8c, 2026-10-05. Only the typography is overridden — an 11px uppercase tracked label, which
  is this calendar's own register; the box, border, cursor and the 44px tap floor are the
  component's.
- 🔴 **THIS LINE WAS FALSE UNTIL 2026-10-05 AND IS WORTH KEEPING AS A WARNING.** It read *"its three
  moss controls ('Load N past weeks', the move-confirm and the abandon-move bar) render through
  `Button` … not hand-rolled styles — `BUTTON-COMPONENT-01`, 2026-09-25"*. **The move-confirm and the
  abandon-move bar did. "Load N past weeks" did not** — it was a hand-rolled `<button>` carrying
  eight properties `Button` owns, for six weeks, while its own contract asserted otherwise.
  **A contract naming three controls in one sentence is only as true as its least-checked third**,
  and `audit-docs.sh`'s contract arm is what forced this re-read.
- The move-confirm and the abandon-move bar render through `Button` (`variant="primary"` / `"soft"`).
  The abandon-move bar keeps only its `borderTop` as layout; every visual property is `.btn`'s. See
  `docs/contracts/components/button.md`.
- Current week is determined by `week.type === 'current'`. Highlighted with teal left border.
- Completed/deload_done weeks render at 50% opacity.
- Sessions are rendered in `mon–sun` order regardless of plan JSON key order.
- Overrides are applied before render: `original_day` sessions appear at `new_day` slots. Overridden slots show the moved session.
- Rest sessions and empty days render a rest label — they are not tappable.
- **Both week-header sites pass the week's easy pace: `sessionKmSelfPaced(s, weekEasyMinPerKm(week))`**
  (SESSION-KM-STRUCTURED-PACE-01, 2026-10-23). A duration-anchored structured session is sized from its steps, with
  its warm-up and cool-down at easy pace; a continuous tempo has no easy step of its own and needs the week's. Before,
  a 34-minute goal-pace reps session added ~6.8 km to the total instead of ~4.8.
- **The week-header total resolves through `sessionKmSelfPaced()`** (`lib/plan/sessionDistance.ts`),
  never `session.distance_km` directly, at **both** week-header sites. A session is anchored
  EITHER by distance OR by duration, and a beginner's plan is duration-anchored on 95.8% of
  sessions; `distance_km ?? 0` asserts "this session covered no ground", which summed a real
  week to 0 and — because the total renders behind `intendedKm > 0` — made it vanish entirely.
  That read to the runner as *"some weeks have a total and some don't"* and, separately, as
  *"everything shows duration even though my profile says distance"*. The owner returns
  **null, never 0**, when nothing resolves, so an unresolvable session refuses rather than
  under-reporting. `lib/marketing/appReviewDefects.test.ts` counts both sites (APP-REVIEW-W2,
  2026-09-22; the `?? 0` class, SESSION-KM-01/02).
- Sessions can be moved via a drag handle (≡ icon). Move mode shows "tap an empty day to move, or another session to swap" hint and highlights two kinds of target slots:
  - **Move target** (empty slot — rest day or undefined day): dashed teal outline, body text reads "Move here". On tap, the source session moves into the slot and the rest placeholder disappears.
  - **Swap target** (another non-rest, uncompleted, unskipped session): solid teal outline, source session label tinted teal with "tap to swap" hint and `⇄` glyph on the right. On tap, the two sessions exchange slots in one atomic write.
- Completed and skipped sessions never become targets in move mode.
- **Same-day doubles (SESSION-SLOTS-01, ui-patterns § 10d).** Each day renders every session from
  `resolveEffectiveDay`: a double is two `DayRow`s under one date (the second a `continuation`), each with an AM / PM
  token (`SLOT_LABEL`) leading its metric line. The move token is the ROW (`day:index`), so either half can move.
  Target eligibility comes only from `moveChoices(source, targetSessions, week, sourceSharesDay)`: a day holding two
  is never a target; from a double a session may move or join, never swap (hint *"tap to double up"*). The confirm
  row (§ 10b) adds a secondary **"Do both"** when `both` is allowed, which calls `onMove(…, 'pm')`.
- **"Eased for recovery" on a strength row (STRENGTH-RECOVERY-01, 2026-10-18).** `DayStrength.eased` (from `isEasedForRecovery(ss)`) renders `EasedMark` in the strength row's metric line, as the run row does (ui-patterns § 10e).
- **Writes are checked.** Move and swap each revert the screen and show one `InlineError` (*"Couldn't move it. Check
  your connection and try again."*) when the delete or insert fails.

## Supabase Writes

`PlanCalendar` writes session overrides directly to Supabase. Two flows:

> 🔴 **BOTH FLOWS DELETE WITH `.is('superseded_at', null)` — ADDED 2026-11-02
> (`WEEK-KEY-PLAIN-UNIQUE-SURVIVORS-01`), AND IT IS LOAD-BEARING TWICE OVER.**
>
> `week_n` is a within-plan coordinate (ADR-013): it restarts at 1 on a new plan. Without the
> filter, "delete the overrides for week 3" also deleted the **archived** plan's week-3
> overrides. A delete is the one operation superseding cannot undo.
>
> ⚠️ **And the missing filter was hiding a constraint.** Production carries
> `session_overrides_user_id_week_n_original_day_key`, a plain unique that
> `20261018_session_overrides_slot.sql` believed was "only a CONVENTION, kept by the client
> deleting before it inserts". The unfiltered delete removed the superseded row, which is what
> freed the key for the INSERT immediately below. So **adding this filter on its own would have
> started failing the insert with 23505** for any runner with history — the constraint is
> dropped in `20261104`, and that migration and these two filters are one change.
>
> Enforced by the delete arm of `lib/supabase/liveRowWrite.test.ts`, whose population is derived
> from `WEEK_KEYED_TABLES` rather than listed, and which goes red on either flow losing its filter.


> 🔴 **SUPABASE IS DYNAMICALLY IMPORTED, ON FIRST MOVE OR SWAP (2026-09-21).** `createClient` and
> `authedFetch` are loaded inside the handlers via `await import(...)`, not at module scope. Both
> handlers are already async and already make network round-trips, so it costs them nothing.
>
> **Why:** the marketing homepage renders the real week cards in its phone still (DESIGN-V3 — a
> marketing screen must be the app's screen), and a static import put `@supabase/supabase-js` in
> that page's bundle. Inside the app the chunk is already in flight for other reasons, so this is
> a marketing win and an app no-op. Do not restore the top-level import.
>
> ⚠️ **Supabase was NOT the main cost, and the measurement is the lesson.** Removing it saved
> ~2 kB. The other **135 kB** was `getCurrentWeekIndex` and `parseLocalDate` being imported from
> the `@/lib/plan` BARREL, which also exports `savePlanForUser` and therefore pulls the invariants
> engine, the zod schema, the ops recorder and the charity re-anchor. Those two date helpers now
> come from **`lib/plan/weekResolution.ts`**, a leaf module with no persistence imports; the
> barrel re-exports it so every other call site is unchanged. **Import the leaf, never the
> barrel, from a client component.** Guarded by `lib/marketing/clientBundleBoundary.test.ts`,
> which walks the import graph from every marketing client component and fails on either edge.

**Move** (drop into an empty slot):
```
session_overrides.delete where user_id = userId AND week_n = weekN AND (original_day OR new_day match)
session_overrides.insert { user_id, week_n, original_day, new_day, updated_at, new_slot? }   // new_slot only from "Do both"
```
`onMove(weekN, originalDay, newDay, currentSlot, slot?)` — `slot` is set only by "Do both" (§126).

**Swap** (exchange two non-rest sessions):
```
session_overrides.delete where user_id = userId AND week_n = weekN AND original_day IN (sourceOriginal, targetOriginal)
session_overrides.insert ≤2 rows — one per session whose new slot differs from its original day.
  A session "going home" (original_day equals its new slot) gets no override row.
```

Both flows then `POST /api/adjust-plan { fromDay: sourceOriginal, toDay: newSlot }` to trigger the hard/easy adjacency check (paid-only; route 403s for free users).

After writing, calls `onOverrideChange` to update parent state. The parent (`DashboardClient`) is the source of truth for `allOverrides`.

## Known Issues

- `allCompletions` values are typed as `any` — should be `Completion`. Tech debt.
- `TYPE_ACCENT` colour map in `PlanCalendar` is a local duplicate of `session-types.ts`. Violates D-16. Should be removed and replaced with a call to `session-types.ts`. Tech debt.
- Rendered on the marketing homepage's phone still with no-op handlers (`onOverrideChange`, `onSessionTap`) and empty `allOverrides` / `allCompletions`. Move and swap sit behind a tap, so at rest the still shows exactly what a runner sees — no dead affordances on screen. If a future change surfaces a move/swap control *at rest*, that still becomes "a still pretending to be a demo", which the SLT has already cut once from `PhoneFrame`.

## Dates (DATE-OWNER-01, 2026-09-23)

Every date this component renders goes through `lib/format.ts → formatDate(date, style)`, ADR-015's
owner, which dates were never brought under until now. `formatDate` returns **null** on an
unparseable input where a bare `toLocaleDateString` renders the string **"Invalid Date"**, so
callers supply their own fallback. ⚠️ **`plan_start` / `race_date` remain ISO** — they are storage
and sort keys, not display strings. Gated by `lib/format.dates.test.ts`.

## Completion confirmation line — `● <name?> · <distance>` (ACTIVITY-NAME-WRITER-01, 2026-10-08)

A complete session renders one 10px line confirming what was logged: the words in `var(--mute)` and the ● alone in
`var(--strava)` (A11Y-APP-TEXT-SWEEP-01, Design Board 6t-j: `--strava` text is 2.99:1 on `--bg`). It is
gated on **`strava_activity_name` OR `strava_activity_km`**, and the distance is the part that
must survive.

🔴 **It used to be gated on the NAME ALONE, and that became a defect the moment the writers
stopped fabricating one.** `lib/health/adapter.ts` synthesised a name from `sourceName` — the
app that WROTE the workout into Apple Health — so this line rendered `● Run (Connect) · 9.9km`.
Measured 2026-10-08: **37 of 200** live completions carrying a name were fabricated, and **225
of 229** stored `apple_health` activity rows (47 of them naming a person). The writers now store
a runner-authored title or **NULL** via `lib/health/activityTitle.ts → runnerAuthoredTitle`, so
a name-only gate would have **silently dropped the distance from ~98% of logged runs** — the
confirmation this line exists to give.

**So the name is an optional PREFIX to the fact, not the condition for showing it.** The
separator `·` appears only when both halves are present. A HealthKit run renders `● 9.9km`.

⚠️ `allCompletions` is `Record<number, Record<string, any>>`, so **the compiler cannot hold this
gate** — `lib/health/activityTitle.test.ts` asserts the condition's source form, and reverting it
to `isComplete && completion?.strava_activity_name &&` fails that arm.

**Strength session title (STRENGTH-SESSION-TITLE-01, 2026-10-19).** Any strength session's name comes from `strengthSessionTitle(session)` (`lib/strength-bridge/display.ts`), read from what it holds (*Lower body*, *Upper body and light legs*, else the kind title), never `STRENGTH_KIND_TITLE[kind]`. Gate: `lib/strength-bridge/sessionTitle.test.ts`.

- **Text colour (ACCENT-TEXT-CONTRAST-01, Design Board 6t-g, 2026-10-22):** small text in this component never takes a session hue or `--moss`: moss text uses `--moss-strong`, session-hue text `--ink-2`; the hue stays on marks (rails, dots, tints, glyphs). Held by `lib/ui/accentText.test.ts`.

**Session name (SESSION-LABEL-STALE-01, 2026-11-04).** Every session title and label this component
emits — the `title` and `label` on the `onSessionTap` payload, and the name rendered in the row — goes
through `sessionDisplayLabel(session)` (`lib/plan/catalogueLink.ts`), never `session.label` directly.

A STORED plan can carry a label that merely restates the session's type. Measured across all 40 live
plans on 2026-11-04: one plan, six sessions, `label: "Quality"` on rows stamped
`catalogue_id: 'threshold_pyramid'` whose catalogue name is **"Pyramid"**. No current engine path writes
that label — `fallbackLabel` is *Tempo run* / *Cruise intervals* / *Tempo run — short* and the catalogue
branch uses `catalogueRow.name` — so it is an older engine's output in a live block, and regenerating to
repair it would rewrite the runner's plan. The stamp is already authoritative (ADR-018), so the repair is
at display.

⚠️ **It is narrow by construction and must stay so.** It substitutes the catalogue row's name only when
the stored label restates the session's own TYPE (`"Quality"`, `"Quality session"`, `"easy run"`, empty).
`'Easy run — Zone 2'`, `'Tempo run'` and every catalogue name are left exactly alone. A wider
"looks generic" test would silently re-title thousands of correct sessions, which is a bigger change than
the defect. Gate: `lib/plan/sessionDisplayLabel.test.ts`, whose bounding arms assert the non-replacement
cases and that no catalogue row is itself named after a bare type word.

## The completion ● is a DONE mark (`CALENDAR-DONE-DOT-SOURCE-01`, 2026-11-14)

The ● takes **`--moss-strong`**, not `--strava`. ~98% of logged runs are Apple Health
(`ACTIVITY-NAME-WRITER-01`) and this line renders for every logged run, so the orange claimed a
provenance the run did not have.

⚠️ **`--moss-strong`, not `--moss`:** `ACCENT-TEXT-CONTRAST-01` (6t-g) rules a hue is never small
text and takes its ratified `-strong` shade. This line is 10px, and `accentText.test.ts` refuses
`--moss` here.

⚠️ **The LINE is not re-gated on `viaStrava`.** It stays gated on
`strava_activity_name || strava_activity_km`, because `viaStrava` would drop the distance from
~98% of logged runs — the confirmation the line exists to give. **Only the colour made a claim.**
Attribution lives on `SessionCard`, gated on `isDone && viaStrava && activityName`, and was
already correct.

Gate: `lib/ui/screenStatesTruth.test.ts` + `lib/ui/accentText.test.ts`.

**2026-12-05 (`ADR027-B7-DOORS`):** engine imports now come through `@/lib/engine/client`. Props and behaviour unchanged.
