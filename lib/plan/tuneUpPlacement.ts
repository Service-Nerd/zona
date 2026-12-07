// §32 Amendment 1 (Coaching Board 2026-11-20, TUNE-UP-CALLOUT-INERT-01 follow-up) — the tune-up is never offered on a
// week the ramp checks warn. It moves to the latest non-deload build week that is clear of every warned week and of a
// placed §78 time trial (§32 Am. 2), or it is not offered.
//
// Read from the checks' own verdict (`RAMP_RESIDUAL_CODES`), the way `reconcileLoadResidualNote` reads it. Run inside
// each generation candidate before anything judges it (`buildRulePlanOnce`), so the §95/§98 search never counts a
// callout the plan will not ship with, and again after `composePlanWithFoundation`, whose verdict is the runner's.

import type { Plan, Week } from '@/types/plan'
import type { Violation } from './invariants'
import { RAMP_RESIDUAL_CODES } from './loadResidualNote'
import { GENERATION_CONFIG } from './generationConfig'
import { isTimeTrial } from './sessionRole'
import { TUNE_UP_LINE } from '@/lib/engine/explain/weekLines'

/** The weeks a §32 callout may not sit on: every week a ramp check warns. */
export function rampWarnedWeeks(violations: readonly Violation[]): Set<number> {
  return new Set(violations.filter(v => RAMP_RESIDUAL_CODES.includes(v.code) && v.week > 0).map(v => v.week))
}

const isDeload = (w: Week) => w.type === 'deload' || (w as { badge?: string }).badge === 'deload'

/** The main-plan weeks carrying a placed §78 time trial. */
const trialWeeks = (weeks: readonly Week[]) =>
  weeks.filter(w => w.n >= 1 && w.type !== 'race' && Object.values(w.sessions ?? {}).some(s => !!s && isTimeTrial(s))).map(w => w.n)

/** Does week n's card offer the tune-up? Its stored callout, unless that week is stamped heavier (either stamp) or sits
 *  within `TUNE_UP_MIN_WEEKS_FROM_TIME_TRIAL` of a placed time trial. A plan stored before §32 Am. 1 / Am. 2 can carry
 *  a callout on such a week; the card follows the amendments, never the stored field (code review, 2026-12-07).
 *  ⚠️ It reads `load_residual_week` as well as the accessor, deliberately: that single field is how a plan stored before
 *  MULTIWEEK names its warned week. It marks no heavier week there (one accessor, live-plan policy), but the
 *  TUNE-UP-CALLOUT-INERT-01 ruling forbids the offer on it all the same. Such a plan offers no tune-up elsewhere until
 *  a reshape re-judges it (`applyAdjustmentToPlan` re-places the offer from its own verdict). */
export function tuneUpOfferedOn(
  weeks: readonly Week[],
  meta: Pick<Plan['meta'], 'load_residual_weeks' | 'load_residual_week'> | null,
  n: number,
): boolean {
  const w = weeks.find(x => x.n === n)
  if (!w?.tune_up_callout) return false
  if (meta?.load_residual_week === n || (meta?.load_residual_weeks ?? []).some(x => x.week === n)) return false
  const gap = GENERATION_CONFIG.TUNE_UP_MIN_WEEKS_FROM_TIME_TRIAL
  return !trialWeeks(weeks).some(t => Math.abs(t - n) < gap)
}

/** Move (or drop) the plan's tune-up callout so it sits on no warned week. A plan without one is left alone: §32's
 *  length and build-phase gates were the generator's, and this only ever narrows where the offer can go. */
export function placeTuneUpClearOfRamp(plan: Plan, violations: readonly Violation[]): void {
  const warned = rampWarnedWeeks(violations)
  // Every callout, not the first: the verifier's arm flags each one on a warned week (code review, 2026-12-07).
  const on = plan.weeks.filter(w => !!w.tune_up_callout && warned.has(w.n))
  if (!on.length) return
  for (const w of on) delete w.tune_up_callout
  if (plan.weeks.some(w => !!w.tune_up_callout)) return   // a clear one remains: the offer is still made
  const gap = GENERATION_CONFIG.TUNE_UP_MIN_WEEKS_FROM_TIME_TRIAL
  const trials = trialWeeks(plan.weeks)
  const clear = plan.weeks
    .filter(w => w.n >= 1 && w.phase === 'build' && !isDeload(w) && !warned.has(w.n) && !trials.some(t => Math.abs(t - w.n) < gap))
    .sort((a, b) => b.n - a.n)[0]
  if (clear) clear.tune_up_callout = TUNE_UP_LINE
}
