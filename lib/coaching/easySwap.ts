// SWAP-TO-EASY-KEEPS-SESSION-01 — the one owner of "this hard session becomes an easy run" on the reshape path.
//
// Three builders in `planAdjustment.ts` did it by spreading the hard session and changing `type`, so the runner was told
// "Easy day instead" over "Threshold intervals", its pace and its steps. The run is BUILT here, never spread: only the
// slot's id and the unit it is measured in survive, so a field added to `Session` later cannot leak in.
//
// Nothing is chosen here. The targets are the runner's own, read off their nearest easy run. The size is §90 Am. 1's:
// hold the DURATION, not the distance, and keep the long run the longest by §9's ratio. An easy run is not exempt from
// the weekday limit the way the session it replaces was (§81), so the same cap generation uses is applied.
import { isLongRun, isShakeout } from '@/lib/plan/sessionRole'
import { dur, paceBandMidpointMinPerKm, sessionKmSelfPaced } from '@/lib/plan/sessionDistance'
import { minPerKmOf } from '@/lib/plan/scaleSessionAnchors'
import { sessionFloorsFor } from '@/lib/plan/sessionFloors'
import { DAY_ORDER } from '@/lib/plan/days'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { applyWeekdayMinsCap } from '@/lib/engine/planner/weekdayCap'
import type { Plan, Session } from '@/types/plan'

const isPlainEasy = (s: Session | null | undefined): s is Session =>
  !!s && s.type === 'easy' && !isLongRun(s) && !isShakeout(s) && !s.walk_run_level && minPerKmOf(s) != null

/** The easy run whose targets a swapped session takes: this week's, else the nearest week's, a later week first (a
 *  recalibration re-prices forward). A plan with no easy run at all falls back to a long run with no faster finish. */
export function easyReferenceFor(week: readonly Session[], weekN: number, plan: Pick<Plan, 'weeks'> | null): Session | null {
  const byDistance = (plan?.weeks ?? []).slice()
    .sort((a, b) => Math.abs(a.n - weekN) - Math.abs(b.n - weekN) || b.n - a.n)
    .map(w => Object.values(w.sessions ?? {}) as Session[])
  const pools = [week, ...byDistance]
  const find = (is: (s: Session) => boolean) => { for (const p of pools) { const s = p.find(x => !!x && is(x)); if (s) return s } return null }
  return find(isPlainEasy) ?? find(s => isLongRun(s) && !s.lr_segment_pace && minPerKmOf(s) != null)
}

export function swapToEasy(
  session: Session,
  dayIdx: number,
  week: readonly Session[],
  weekN: number,
  notes: Session['coach_notes'],
  plan: Pick<Plan, 'weeks' | 'meta'> | null,
): Session {
  const ref = easyReferenceFor(week, weekN, plan)
  // The printed pace first: a load trim cuts a run's distance and leaves its minutes, so dividing them reads too slow.
  const pace = ref ? paceBandMidpointMinPerKm(ref.pace_target) ?? minPerKmOf(ref) : null
  const step = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
  const floorTo = (km: number) => Math.floor(km / step + 1e-9) * step

  let km = session.distance_km ?? null
  let mins = session.duration_mins ?? null
  let metric = session.primary_metric
  if (pace != null) {
    const longKm = Math.max(0, ...week.filter(s => !!s && isLongRun(s)).map(s => sessionKmSelfPaced(s, pace) ?? 0))
    const ceilingKm = longKm > 0 ? floorTo(longKm / GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY) : Infinity
    const wantMins = mins ?? (km != null ? km * pace : null)
    if (wantMins != null) {
      const floorKm = sessionFloorsFor(plan?.meta?.generator_input?.longest_recent_run_km).easy
      // Rounded down: a tired runner's easy run is never longer than the session it replaces.
      const sized = Math.min(floorTo(wantMins / pace), ceilingKm)
      if (sized < floorKm && ceilingKm >= floorKm) {
        // Under the plan's shortest easy distance it is a run by time. Raising it to that distance instead gave a slow
        // runner up to 15 minutes more than the session it replaced.
        mins = Math.round(wantMins); km = null; metric = 'duration'
      } else if (sized > 0) { mins = dur(sized, pace); if (km != null) km = sized }
    }
  }

  const easy: Session = {
    ...(session.id != null && { id: session.id }),
    type: 'easy',
    label: ref?.zone && ref.hr_target ? 'Easy run — Zone 2' : 'Easy run',
    detail: null,
    ...(km != null && { distance_km: km }),
    ...(mins != null && { duration_mins: mins }),
    ...(metric != null && { primary_metric: metric }),
    // The zone and its number travel together or not at all (§14 Am. 2).
    ...(ref?.zone && ref.hr_target && { zone: ref.zone, hr_target: ref.hr_target }),
    ...(ref?.pace_target && { pace_target: ref.pace_target }),
    // §117: on a run-walk plan every easy run carries its walk breaks.
    ...(ref?.run_walk_strategy && { run_walk_strategy: ref.run_walk_strategy }),
    rpe_target: ref?.rpe_target ?? 4,
    // The label and note are the engine's own words, so an enriched plan must not credit them to the coach (AI-PROVENANCE-01).
    enrichment_reverted: true,
    ...(notes && { coach_notes: notes }),
  }
  const limits = plan?.meta?.generator_input
  if (limits) applyWeekdayMinsCap({ [DAY_ORDER[dayIdx]]: easy }, limits)
  return easy
}
