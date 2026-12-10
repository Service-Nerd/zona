// §6 Amendment 3 (COACH-READ-1027-FOLLOWUPS-01 claim 6, Coaching Board 2026-11-20, option `drop`) — an easy run does
// not grow inside the taper.
//
// The §24/§35/§80 long-run floors release at taper and the excess was re-spread to the easy runs, or a day left the week
// and one run absorbed it: measured on the board's prototype, 10.2% of cohort plans and 23.2% of injury × masters plans
// had a taper easy run longer than the week before's largest. Each taper week's easy runs are capped at the previous
// week's largest easy run (km); the trimmed distance LEAVES the week (the taper gets deeper, never longer elsewhere).
// Quality, the long run and every shakeout are untouched (§30 owns them, including a race-eve shakeout that falls in
// the last taper week when the race is on a Monday: 11.6% of sweep plans fired on exactly that until 2026-12-10).
//
// ⚠️ RUNS AFTER `applyTaperDeliveredDepth`: that pass sizes the delivered cut, and this one only ever removes km, so §6
// Am. 2's delivered ceiling cannot be breached by it (prototype: `INV-PLAN-TAPER-DELIVERED-DEPTH` 0 → 0).
import { isLongRun, isShakeout } from '@/lib/plan/sessionRole'
import { sessionKmOrZero, dur } from '@/lib/plan/sessionDistance'
import { sumWeeklyKm } from '@/lib/engine/planner/deliveredVolume'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { Day } from '@/lib/plan/days'
import type { Session, Week } from '@/types/plan'

const isEasyRun = (s: Session | undefined): s is Session =>
  !!s && !isLongRun(s) && !isShakeout(s) && (s.type === 'easy' || s.type === 'recovery')

export function applyTaperEasyCap(weeks: Week[], pace: PaceGuide, easyFloorKm: number): void {
  const precision = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
  const taper = weeks.filter(w => w.n > 0 && w.phase === 'taper' && w.type !== 'race').sort((a, b) => a.n - b.n)
  for (const w of taper) {
    const prev = weeks.find(x => x.n === w.n - 1)
    if (!prev) continue
    const capKm = Math.max(0, ...Object.values(prev.sessions).filter(isEasyRun).map(s => sessionKmOrZero(s, pace.minPerKmEasy)))
    if (!(capKm > 0)) continue
    // Never below §9's easy-run floor: after a small week the cap would otherwise cut a run under it (the first cut
    // did, 67 sweep findings). Where the floor binds, the run stays at the floor and §6 Am. 3 yields to §9.
    const limit = Math.max(capKm, easyFloorKm)
    const newKm = Math.max(Math.floor(capKm / precision + 1e-9) * precision, easyFloorKm)
    let changed = false
    for (const [day, s] of Object.entries(w.sessions) as [Day, Session | undefined][]) {
      if (!isEasyRun(s) || sessionKmOrZero(s, pace.minPerKmEasy) <= limit + 1e-6) continue
      // Written on the axis the session already uses (§79/§80): a duration-anchored run stays duration-anchored.
      w.sessions[day] = s.distance_km != null
        ? { ...s, distance_km: newKm, duration_mins: dur(newKm, pace.minPerKmEasy) }
        : { ...s, duration_mins: dur(newKm, pace.minPerKmEasy) }
      changed = true
    }
    if (changed) w.weekly_km = sumWeeklyKm(w.sessions, pace)
  }
}
