# `ManualRunModal` — contract

**Component:** `components/dashboard/ManualRunModal.tsx`

The hand-logging sheet: a run the runner types in rather than one that arrived from HealthKit or
Strava. **4 importers.**

⚠️ **Written 2026-11-15 (`CONTRACT-COVERAGE-03`, highest reach first).**

🔴 **THE NAME IS A MISNOMER AND IT READS AS A DOCTRINE VIOLATION.** This is not a modal. Its
whole body is wrapped in `<Sheet onClose={requestUnmount} maxHeightVh={90} ariaLabel="Log a
run">` — a slide-up sheet with the mirrored bottom nav bar `ui-patterns.md` requires. CLAUDE.md
§ UI Principles says *"No popups — modals only for destructive confirmations (delete, disconnect),
never for information"*, so anyone grepping `components/` for `Modal` finds a name that
contradicts the rule and an implementation that honours it. **The name is kept** because
`DASHBOARD-SCREEN-EXTRACT-02` lifted this file verbatim out of `DashboardClient.tsx` and its
consumers carry the same word (`showManualModal`, `manualAccumulate`); renaming is a separate
commit so the move stays a move. Recorded here rather than left as a trap.

## Prop interface

```typescript
interface ManualRunModalProps {
  weekN: number
  sessionKey: string | null
  preferredUnits: 'km' | 'mi'
  onClose: () => void
  onSaved: () => void
  sessionName?: string
  plannedSession?: ReflectSession
  plannedDistanceKm?: number
  plannedDurationMins?: number
  loggedDistanceKm?: number
  isEdit?: boolean
  accumulate?: boolean
  existingTotalKm?: number
  existingEffortCount?: number
  offPlan?: boolean
  sessionDate?: string | Date | null
}
```

⚠️ Declared inline; the name above is the contract's, for the prop-for-prop gate.

## Three logging modes, and they are not variants of one form

| Mode | Set by | What the entered distance means |
|---|---|---|
| first log | neither `isEdit` nor `accumulate` | pre-filled from `plannedDistanceKm`, raw |
| correct a log | `isEdit` + `loggedDistanceKm` | pre-filled from the stored km, converted to the runner's unit |
| another effort | `accumulate` + `existingTotalKm` | starts at **zero** and is ADDED to the total (`DS-07` Part B) |

`existingEffortCount` defaults to 1 and counts efforts already on the session.

## Invariants

1. 🔴 **`sessionDate` IS WHEN THE RUN HAPPENED, NOT WHEN IT WAS TYPED** (`LOAD-DEDUPE-MANUAL-01`).
   The ingest call used to stamp `new Date().toISOString()`, so a Monday run logged on Wednesday
   was recorded as a Wednesday run — and everything reading `start_date` inherited that:
   `bucketLoadByPlanWeek` could file it in the wrong PLAN WEEK, and the §58 cohort and the pace
   trend ordered it wrongly. Measured on production: two 7.5 km logs entered in one sitting for
   `week_1 mon` and `week_1 wed` carried the same timestamp, which is what made them look like
   one duplicated run. ⚠️ **Optional, and it falls back to now, deliberately** (Today passes midday of a PAST rest day the runner is looking at, `offPlanLogDate`) — an off-plan log
   genuinely has no session date, and a caller that cannot supply one must still be able to log.
2. 🔴 **`offPlan` WRITES THE ACTIVITY ROW ONLY — no completion, no scoring** (`LOG-OFFPLAN-02`).
   That is not a shortcut: an off-plan run has no prescription to be scored against.
   `session_completions` is keyed `(user_id, week_n, session_day)` — a plan coordinate — so a run
   with no session day had no slot at all, and the save path's `sessionKey ?? todayKey` bound
   every manual log to a prescribed day whether or not one was meant. On a rest day
   `showSessionHero` is false, so **no control rendered at all: 4 of 7 days on a 3-day plan.**
   `LOG-OFFPLAN-01`'s owner reads this shape as `offPlanKm`, so the run reaches actual load and
   shadow load and never the auto-trimming ratio.
   🔴 **Its `manualUuid` is minted ONCE PER OPENING of the sheet, not per save** (`DATA-DUPLICATE-RUN-01`,
   2026-12-22). Save re-enables after a failed response, and a save that stored the row but reported
   failure, then retried, wrote the run twice under two keys (measured: one 5 km log, 8 s apart). One key
   per opening makes the retry an upsert. Still unique per RUN: a second run is a second opening.
3. **The write goes through the single ingestion gateway.** `/api/health/ingest` with
   `source: 'manual'` for the activity row, `upsertCompletion` (`lib/supabase/completions.ts`
   since `ADR027-B7-PURITY-PAID`, 2026-12-01) for the completion. Direct
   `.insert()` on `strava_activities` from here would be an `INV-DATA-008` violation (ADR-011).
4. **`preferredUnits` is a prop, not a hook** — settings are fetched once at `DashboardClient`
   level (CLAUDE.md § Global State Pattern). The stored value is always km; the conversion is at
   the boundary, both directions.
5. **`onSaved` is required, `onClose` is required**, and they are different events: a save must
   refresh the parent, a dismissal must not.
6. **No hardcoded colour, no hardcoded font.** `getSessionColor(session)` resolves the accent —
   never `SESSION_COLORS[type]`, which cannot produce `--s-long`.
7. 🔴 **A caller passes the key of the session the runner CHOSE, never "today's or nothing"**
   (`MANUAL-LOG-SAME-DATE-01`, 2026-12-22). A null `sessionKey` falls back to today's day key while
   `sessionDate` stays the chosen day's, so the log completes the wrong session. Today passed
   `today ? key : null` after its button opened to past days: 9 logs, 4 runners. Held by
   `lib/coaching/manualLogKey.test.ts`.
8. 🔴 **A session log's `manualUuid` is `legacyManualSessionUuid(weekN, key)`, unscoped on purpose**
   (`MANUAL-UUID-PLAN-SCOPE-01`, 2026-12-22): ingest stores it under the current plan's week date, so a new
   plan's week 1 Wednesday no longer overwrites the last plan's (3 rows, 1 runner). Held by
   `lib/health/manualSessionUuid.test.ts`.
9. 🔴 **The average heart rate is held as typed and read once, on save** (`MANUAL-HR-CLAMP-01`, 2026-12-26).
   Blank is no reading; outside 60 to 240 shows an error and stops the save. Never clamp while typing.
   Held by `lib/health/typedAvgHr.test.ts`.

## Pattern

`ui-patterns.md` § Sheet. Rulings: `DS-07`, `LOG-OFFPLAN-01`/`-02`, `LOAD-DEDUPE-MANUAL-01`,
`DASHBOARD-SCREEN-EXTRACT-02`.

## The fatigue row is not this component's (`FATIGUE-CHIP-DUPLICATE-01`, 2026-11-16)

The *"Body state"* row is `<FatigueChips />` (`components/shared/FatigueChips.tsx`). This component
used to hold one of the **four** scales the same four tags were rendered in; it was one of the two
that were coaching-legal, and its 16px side padding is the value the shared control adopted, because
it is the one that keeps all four pills on a single line at 375pt.

⚠️ **The caller owns the side effects, never the control.** `onChange` emits the tag (or `null`);
`saveReflect` and the reflect response stay here. Contract:
`docs/contracts/components/fatigue-chips.md`.

> 2026-12-05 `ADR027-B7-ANALYSIS-OUT`: import paths only (`lib/coaching/*` analysis modules now live in `lib/analysis/` or `lib/ui/`). No prop, state or behaviour change.

## TODAY-ONE-TAP-EFFORT-01 (2026-12-10)

No prop change. `saveReflect` writes through `saveSessionEffort` (`lib/supabase/sessionEffort.ts`). The copy it
replaced tested `sessionType === 'long'`, a type the engine never emits, so a long run rated 8+ here never asked the
plan to adjust; the owner uses `isLongRun` on `{ type, label }`.

> 2026-12-14 `CTA-STANDARD-01`: no prop change. The reflect close (*Done* / *Skip for now*) is sentence case at the § 38 label size; it was uppercase 12px.

## `plannedSession` replaces `sessionType` (`REFRAME-DRIFT-FAST-FINISH-01`, 2026-12-31)

The planned session whole. The raw `type` calls a long run easy, so a long run logged here was told *"easy days are where most people quietly wreck
their week"*, drawn in the easy colour, and could not be told from one planned with a faster finish. Absent for an off-plan run.
