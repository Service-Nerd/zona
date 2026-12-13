// FREE — engine. §89 Am. 2 (ACHILLES-QUALITY-ONSET-01, Coaching Board 2026-11-20): the first quality week of a tendon
// history pays with the long run's growth, not the easy runs.
//
// Two halves, and this file owns the second. The week loop caps the onset week's long run while the week is SIZED, so
// its easy runs are sized against the held long run (`buildPlan.ts`, `tendonOnsetLongCapKm`); that is what keeps them
// from shrinking. But later passes reshape long runs (§45's progression cap, §47's alternation, the §9 step-backs),
// so the last loading week's long run the loop held to can be cut afterwards: measured on cohortGrid every 13th row
// with achilles + shin splints, 349 of 6,382 plans then grew the long run at onset. This pass runs after those passes
// and holds the rule on the plan the runner receives. The re-anchor that follows lives with V1's trimmer
// (`reanchorAfterTendonOnset`).

import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { isQualitySession } from '@/lib/plan/sessionRole'
import { sessionKmOrZero, dur } from '@/lib/plan/sessionDistance'
import { sumWeeklyKm } from '@/lib/engine/planner/deliveredVolume'
import { computeLongRunHrs, longRunOf, longRunSessionOf } from '@/lib/engine/planner/longRunAccess'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { SessionFloors } from '@/lib/plan/sessionFloors'
import type { Week } from '@/types/plan'
import type { RuleAdjustment } from '@/types/plan'

const isDeload = (w: Week) => w.type === 'deload' || w.badge === 'deload'

/**
 * Holds the first non-deload quality week's long run at the last loading week's, and keeps its easy runs inside
 * §9's ratio to that long run, in km and in minutes. Returns the onset week's `n` and whether anything was cut, or
 * null when the plan has no onset week with a loading week before it. Called only for a `hasTendonOnsetHistory`
 * runner.
 *
 * ⚠️ A PEAK-phase onset week is left to §47. Its alternation already decides which peak long runs step back, and
 * holding one to the week before turns a step-back and a peak into two peak-level runs in a row (measured: 12 sweep
 * findings and 7 wider-corpus plans, every one a beginner whose first quality session lands in the peak). The check
 * skips the same weeks.
 */
export function holdTendonOnsetLongRun(
  weeks: Week[], pace: PaceGuide, floors: SessionFloors,
): { week: number; held: boolean } | null {
  const i = weeks.findIndex(w => w.n >= 1 && w.type !== 'race' && !isDeload(w)
    && Object.values(w.sessions).some(s => !!s && isQualitySession(s)))
  if (i <= 0) return null
  let j = i - 1
  while (j >= 0 && (isDeload(weeks[j]) || weeks[j].type === 'race')) j--
  if (j < 0 || weeks[j].n < 1) return null
  const onset = weeks[i], prevLong = longRunSessionOf(weeks[j]), lr = longRunOf(onset)
  const unheld = { week: onset.n, held: false }
  if (onset.phase === 'peak' || !prevLong || !lr) return unheld
  const capKm = sessionKmOrZero(prevLong, pace.minPerKmEasy)
  if (sessionKmOrZero(lr.session, pace.minPerKmEasy) <= capKm + 0.01) return unheld

  if (lr.session.distance_km != null) {
    lr.session.distance_km = capKm
    lr.session.duration_mins = dur(capKm, pace.minPerKmEasy)
  } else if (prevLong.duration_mins != null) {
    lr.session.duration_mins = prevLong.duration_mins
  }
  // The last loading week's easy runs sat under the same §9 ceiling, so this cannot take them below that week's.
  capEasyUnderLongRun(onset, lr.day, capKm, pace, floors)
  return { week: onset.n, held: true }
}

/** §9 (and its minutes form, Am. 2): no easy run in this week longer than its cut long run allows. Re-sums the week. */
function capEasyUnderLongRun(w: Week, longDay: string, longKm: number, pace: PaceGuide, floors: SessionFloors): void {
  const ratio = GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY
  const precision = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
  const easyMaxKm = Math.floor(longKm / ratio / precision) * precision
  const longMins = w.sessions[longDay as keyof Week['sessions']]?.duration_mins
  for (const [d, s] of Object.entries(w.sessions)) {
    if (!s || s.type !== 'easy' || d === longDay) continue
    if (s.distance_km != null && s.distance_km > easyMaxKm) {
      s.distance_km = Math.max(easyMaxKm, floors.easy)
      s.duration_mins = dur(s.distance_km, pace.minPerKmEasy)
    } else if (s.distance_km == null && s.duration_mins != null && longMins != null && s.duration_mins > longMins / ratio) {
      s.duration_mins = Math.floor(longMins / ratio)
    }
  }
  w.weekly_km = sumWeeklyKm(w.sessions, pace)
  w.long_run_hrs = computeLongRunHrs(w.sessions, pace)
}

/**
 * Willy's condition on §89 Am. 2: the re-anchor carries through the next deload, so the week after that deload may not
 * come back above the week before it. The re-anchor trims easy runs; where they are already at their floor (a 3-run,
 * minutes-built week), the long run's rebound is the overshoot, so it is cut back, never below the pre-deload week's
 * long run. Measured before this existed: 669 of 5,054 wider-corpus plans gained a bounceback warn.
 */
export function boundTendonComebackLongRun(
  weeks: Week[], onsetWeek: number, pace: PaceGuide, adjustments: RuleAdjustment[], floors: SessionFloors,
): boolean {
  const i = weeks.findIndex(w => w.n === onsetWeek)
  if (i < 0) return false
  let d = i + 1
  while (d < weeks.length && !isDeload(weeks[d])) {
    if (weeks[d].type === 'race' || weeks[d].phase === 'taper') return false
    d++
  }
  const pre = weeks[d - 1], back = weeks[d + 1]
  if (!back || d - 1 < i || isDeload(back) || back.type === 'race' || back.phase === 'taper') return false
  const excess = back.weekly_km - pre.weekly_km
  if (!(excess > 0)) return false
  const lr = longRunOf(back), preLong = longRunSessionOf(pre)
  if (!lr || !preLong) return false
  const precision = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
  const km = sessionKmOrZero(lr.session, pace.minPerKmEasy)
  const floorKm = sessionKmOrZero(preLong, pace.minPerKmEasy)
  const target = Math.max(floorKm, Math.floor((km - excess) / precision) * precision)
  if (target >= km - 0.01) return false
  const before = back.weekly_km
  if (lr.session.distance_km != null) {
    lr.session.distance_km = target
    lr.session.duration_mins = dur(target, pace.minPerKmEasy)
  } else if (lr.session.duration_mins != null) {
    lr.session.duration_mins = Math.max(preLong.duration_mins ?? 0, Math.floor(target * pace.minPerKmEasy))
  }
  capEasyUnderLongRun(back, lr.day, target, pace, floors)
  adjustments.push({
    rule:           'tendon-onset-comeback-long',
    violation:      `Week ${back.n} came back from the deload at ${before} km, above the ${pre.weekly_km} km week ${pre.n} before it, after §89 Am. 2 held the first quality week.`,
    resolution:     `Long run cut back to ${target} km (never below week ${pre.n}'s); week now ${back.weekly_km} km.`,
    weeks_affected: [back.n],
  })
  return true
}
