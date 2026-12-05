// ADR-027 B4z (`ADR027-B4Z-GENERATE-LADDER`): THE WALL CLOCK, and the three public defaults that read it.
// `lib/engine` reads no clock (ARCH-ENG-005), so its versions of these take `now` as a required argument and the
// default lives here, read in ONE place. §10's staleness ramp measures how long ago the runner actually RAN, which
// is a fact about the wall clock, not about a plan's `today` override (B4w, B4x). `ruleEngine.ts` re-exports the
// three wrappers; `ruleGeneration.ts` reads `wallClock` for a generation's `now`.
import type { GeneratorInput, Plan, BenchmarkInput } from '@/types/plan'
import { type ResolvedLevels } from './fitnessAssessment'
import { vdotFor as vdotForAt, derivedLevelsFor as derivedLevelsForAt } from './runnerPace'
import { applyRecalibration as applyRecalibrationAt } from '@/lib/engine/planner/recalibration'

export const wallClock = (): Date => new Date()
export function vdotFor(input: Pick<GeneratorInput, 'benchmark'>, now: Date = wallClock()) {
  return vdotForAt(input, now)
}
export function derivedLevelsFor(input: GeneratorInput, now: Date = wallClock()): ResolvedLevels {
  return derivedLevelsForAt(input, now)
}
/** Apply a new benchmark to every session from `fromWeekN`, at the wall clock. L3 does the work. ⚠️ No production caller
 *  since ADR027-B4B-ADAPT: recalibrate-zones raises `benchmark_recorded` and passes its own `now`. Tests and
 *  `scripts/recalibration-sizing-residual.ts` still use this. */
export function applyRecalibration(plan: Plan, benchmark: BenchmarkInput, fromWeekN: number): Plan {
  return applyRecalibrationAt(plan, benchmark, fromWeekN, wallClock())
}
