/**
 * ADR-027 B4b (ARCH-ENG-012) — `adapt(event)`: THE SECOND ENTRY. `runEngine` is how a plan is born; this
 * is how one changes. A caller names what happened and gets back what the engine decided, and never edits
 * plan JSON itself.
 *
 * ⚠️ BEHAVIOUR UNCHANGED, BY CONSTRUCTION. Each event calls the function its route already called, with the
 * same arguments. The plan surgery that used to sit in the route (clone the plan, find the week by `week.n`,
 * splice the days in, stamp `recalibrations_applied`) moved here unchanged. `adapt.test.ts` holds each event
 * against a direct call of the function it wraps.
 *
 * ⚠️ IT DOES NOT SAVE, AND IT REFUSES ONCE. Verification is the writer's: `savePlanForUser` runs the gate
 * (`validateSavedPlan` → `gateViolations`) on every write; refusing on the gate in production is ARCH-ENG-017. The
 * one refusal is `benchmark_recorded`'s `benchmark_unusable` (BENCHMARK-STAMP-NO-REPRICE-01, 2026-12-18): a
 * benchmark with no usable VDOT re-prices nothing, so it is not stamped as applied. That event's arm is therefore
 * the one exception to "unchanged, by construction" above.
 *
 * 🔑 THE EVENT NAMES FOLLOW ARCH-ENG-012 WHERE ONE FITS, AND TWO DO NOT. `readiness_low`, `benchmark_recorded`,
 * `taper_due` and `race_result` are its words. `adjustment_check` is the adjust-plan pass, which reads run
 * analyses, completions, RPE, skips and reorders TOGETHER: it is the composite of `run_analysed`,
 * `fatigue_reported` and `session_skipped`, and splitting it is the trigger catalogue's work (ARCH-ENG-018).
 * `proposal_answered` is a runner confirming or reverting a proposed change, which ARCH-ENG-012's list
 * (runner DATA events) does not name. Both are recorded in ADR-027 § Build status.
 *
 * No I/O, no tier, and no clock read of its own (ARCH-ENG-005). The three dispatched functions that would read one
 * (`runAdjustmentEngine`, `computeTaperRecalibration`, `applyRecalibration`) are handed `now` by the event, so each
 * route reads the clock once and passes it. ⚠️ Measured by their DIRECT reads only (grep, 2026-12-05); a read further
 * down their call graphs is not ruled out here, and `determinism.test.ts` is the gate for that.
 */
import type { Plan, BenchmarkInput, RaceResult } from '@/types/plan'
import { runAdjustmentEngine, settleReshapedWeek, unsettleReshapedWeek, weekBefore, weekWordsAreEngines, type AdjustmentRequest, type AdjustmentOutcome } from '@/lib/coaching/adjustmentEngine'
import { checkAdjustmentTriggers, type AdjustmentCheckInput, type ProposedAdjustment } from '@/lib/coaching/planAdjustment'
import { laterLongRunsOf, longRunDayPassed, writeLaterLongRuns } from '@/lib/coaching/laterLongRuns'
import { applyAdjustmentDays } from '@/lib/coaching/applyAdjustmentDays'
import { restDayGone, type WeekSince } from '@/lib/coaching/restDayGone'
import { computeTaperRecalibration, type TaperRecalibrationResult } from '@/lib/plan/taperRecalibration'
import { computePostRaceReshape, type ReshapeOutput } from '@/lib/coaching/postRaceReshape'
import { findWeekByN } from '@/lib/plan/weekResolution'
import { applyRecalibration, benchmarkRepricable } from './planner/recalibration'

export type AdaptEvent =
  /** adjust-plan: the trigger stack, §69 magnitude and the prospective plan (ADJUST-ENGINE-ENTRY-01). */
  | { kind: 'adjustment_check'; request: AdjustmentRequest & { now: string } }
  /** pre-session-readiness: today's recovery signals → a proposal, or none. */
  | { kind: 'readiness_low'; input: AdjustmentCheckInput }
  /** confirm-/revert-adjustment: apply `to` over `from` on week `weekN`, only on the days that differ. */
  | { kind: 'proposal_answered'; plan: Plan; weekN: number; from: unknown; to: unknown; triggerType: string; now: string; triggerDetail?: unknown; answer: 'confirmed' | 'declined' | 'undone'
      /** Read on a confirm. Absent: nothing answered or moved, and `now`'s UTC date. */
      since?: WeekSince }
  /** recalibrate-zones: a time trial re-prices the weeks from `fromWeekN` (ADR-014). */
  | { kind: 'benchmark_recorded'; plan: Plan; benchmark: BenchmarkInput; fromWeekN: number; recalibrationWeekN: number | null; now: Date }
  /** recalibrate-taper: the taper re-scaled to the peak the runner actually ran. */
  | { kind: 'taper_due'; plan: Plan; weeklyActuals: Map<number, number>; currentWeekN: number; now: Date }
  /** post-race-reshape: the weeks after a race reshaped by its result. */
  | { kind: 'race_result'; plan: Plan; result: RaceResult; raceWeekN: number }

export type ProposalAnsweredOutcome =
  | { ok: true; plan: Plan }
  /** `week_not_found`: the plan no longer carries `week.n === weekN` (ADJUST-WEEK-COORD-01).
   *  `malformed`: `from` or `to` is not a seven-day array (READINESS-WRONG-DAY-01). */
  | { ok: false; reason: 'week_not_found' | 'malformed' | 'long_run_done' | 'rest_day_gone' }

/** `benchmark_unusable`: the benchmark implies no usable VDOT (an unparseable time, or a 30-minute trial whose
 *  distance gives a VDOT ≤ 0), so `applyRecalibration` re-priced nothing. Refused rather than stamped, or the
 *  "your time trial is in" prompt would never fire again for a trial that changed no pace
 *  (BENCHMARK-STAMP-NO-REPRICE-01). */
export type BenchmarkRecordedOutcome =
  | { ok: true; plan: Plan }
  | { ok: false; reason: 'benchmark_unusable' }

export interface AdaptOutcomes {
  adjustment_check: AdjustmentOutcome
  readiness_low: ProposedAdjustment | null
  proposal_answered: ProposalAnsweredOutcome
  benchmark_recorded: BenchmarkRecordedOutcome
  taper_due: TaperRecalibrationResult
  race_result: ReshapeOutput | null
}

export type AdaptKind = AdaptEvent['kind']

export function adapt<E extends AdaptEvent>(event: E): AdaptOutcomes[E['kind']]
export function adapt(event: AdaptEvent): AdaptOutcomes[AdaptKind] {
  switch (event.kind) {
    case 'adjustment_check':
      return runAdjustmentEngine(event.request)
    case 'readiness_low':
      return checkAdjustmentTriggers(event.input)
    case 'proposal_answered': {
      // A deep copy: the caller's plan is the stored row, and an unapplied change must leave it untouched.
      const plan = JSON.parse(JSON.stringify(event.plan)) as Plan
      const week = findWeekByN(plan.weeks, event.weekN)
      if (!week) return { ok: false, reason: 'week_not_found' }
      const before = weekBefore(week)
      const engineWords = event.answer !== 'confirmed' && weekWordsAreEngines(plan, event.weekN)
      const daysBefore = JSON.stringify(week.sessions)
      // A run already done, or whose day has gone, cannot become the rest day: confirming late would delete it (§112 Am. 6).
      if (event.answer === 'confirmed' && restDayGone(week, event, event.since ?? { today: event.now.slice(0, 10) })) return { ok: false, reason: 'rest_day_gone' }
      const applied = applyAdjustmentDays(week, event.from, event.to)
      if (!applied.ok) return { ok: false, reason: applied.reason }
      // A decline that changed the days is an undo: the confirm saved the plan but not its own status, so the row stayed pending.
      const undo = event.answer === 'undone' || (event.answer === 'declined' && JSON.stringify(week.sessions) !== daysBefore)
      const later = laterLongRunsOf(event.triggerDetail)
      // Once this week's long run day has gone, holding later ones back rests on a cut that never happened. Refused, not half applied.
      if (event.answer === 'confirmed' && later.length && longRunDayPassed(week, event.now)) return { ok: false, reason: 'long_run_done' }
      if (undo || event.answer === 'confirmed') writeLaterLongRuns(plan, later, undo ? 'undo' : 'apply', event.now)
      // The same follow-up the check ran on the prospective plan, so what is saved is what passed it.
      if (event.answer === 'confirmed') settleReshapedWeek(plan, event.weekN, event.triggerType, event.now, before)
      if (undo) unsettleReshapedWeek(plan, event.weekN, event.triggerType, event.now, before, engineWords)
      return { ok: true, plan }
    }
    case 'benchmark_recorded': {
      if (!benchmarkRepricable(event.benchmark)) return { ok: false, reason: 'benchmark_unusable' }
      const repriced = applyRecalibration(event.plan, event.benchmark, event.fromWeekN, event.now)
      // ↑ A benchmark with no usable VDOT re-prices nothing, so nothing is stamped and nothing should be saved
      // (BENCHMARK-STAMP-NO-REPRICE-01). Asked of the same predicate `applyRecalibration` guards on, not inferred
      // from it returning its input, so a future no-op path there cannot be misreported as an unusable result.
      // Copy if it ever comes back unchanged, so the stamp below never mutates the caller's stored plan.
      const plan = repriced === event.plan ? structuredClone(repriced) : repriced
      // PV2-H — record the recalibration week so the "your time trial is in" prompt fires once
      // (`nextRecalibrationDue` reads `meta.recalibrations_applied`).
      if (event.recalibrationWeekN != null) {
        const done = new Set(plan.meta.recalibrations_applied ?? [])
        done.add(event.recalibrationWeekN)
        plan.meta.recalibrations_applied = Array.from(done).sort((a, b) => a - b)
      }
      return { ok: true, plan }
    }
    case 'taper_due':
      return computeTaperRecalibration({ weeklyActuals: event.weeklyActuals, plan: event.plan, currentWeekN: event.currentWeekN, now: event.now })
    case 'race_result':
      return computePostRaceReshape(event.plan, event.result, event.raceWeekN)
  }
}
