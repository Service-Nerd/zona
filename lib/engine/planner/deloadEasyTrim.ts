// §3 Amendment 3 (DELOAD-LR-CUT-YIELD-01, Coaching Board 2027-01-01) — WHERE A RECOVERY WEEK'S CUT COMES FROM.
// §3 asks the week to drop; §3 Am. 1 bounds how hard the long run may be cut; neither said which yields when the easy
// runs did not shrink, so 40% of recovery weeks cut the long run harder than the week. The easy runs yield:
//   target = the long run's own cut, held between RECOVERY_WEEK_MAX_VOLUME_PCT (the least a recovery week reduces)
//            and §3's 70% (`deloadVolumeFraction`; 85% for a §12-capped injury) of the week before.
// Largest easy run first, nearest the long run on a tie (§7), never below the runner's easy floor, and never past §52's
// share. The long run is never touched.
//
// ⚠️ RUNS AFTER every pass that sets a long run (§3 Am. 1's raise, §9 Am. 4's hold), never before §3 Am. 1's raise. Before it, the raise reads a smaller week, so the recovery
// long run is shorter and the climb back runs out of weeks: 84 of 13,248 plans lost peak volume and 62 long run.
// ⚠️ NOT TO THE FLOOR: the 2026-10-06 sitting refused that (long-run share 36% → 56%). Here the share stays within a
// point, because the trim stops where the week's cut meets the long run's.
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { DAY_ORDER, type Day } from '@/lib/plan/days'
import { isLongRun } from '@/lib/plan/sessionRole'
import { dur, sessionKmOrZero } from '@/lib/plan/sessionDistance'
import { deloadVolumeFraction } from '@/lib/plan/deloadCadence'
import { countsTowardWeek, exactWeeklyKm, sumWeeklyKm } from './deliveredVolume'
import { longRunOf } from './longRunAccess'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { Session, Week } from '@/types/plan'

export function applyDeloadEasyTrim(
  weeks: Week[], pace: PaceGuide, minEasyKm: number, volumeCappedInjury: boolean,
  // §45 Am. 5: the long runs before the climb was spread, by week number. A smaller long run the week before must not
  // make the recovery week's cut smaller, so the cut is measured from the larger of the two.
  longBeforeSpread?: Map<number, number> | null,
): void {
  const prec = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
  const maxShare = GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY / 100
  const least = GENERATION_CONFIG.RECOVERY_WEEK_MAX_VOLUME_PCT / 100
  const most = deloadVolumeFraction(volumeCappedInjury)
  const kmOf = (s: Session) => sessionKmOrZero(s, pace.minPerKmEasy)
  for (let i = 1; i < weeks.length; i++) {
    const w = weeks[i], prev = weeks[i - 1]
    if (w.type !== 'deload' || prev.type === 'deload' || prev.type === 'race' || prev.n < 1) continue
    const before = exactWeeklyKm(prev.sessions, pace)
    if (before <= 0) continue
    const long = longRunOf(w), prevLong = longRunOf(prev)
    const prevLongKm = prevLong ? Math.max(kmOf(prevLong.session), longBeforeSpread?.get(prev.n) ?? 0) : 0
    const longFraction = long && prevLongKm > 0 ? kmOf(long.session) / prevLongKm : most
    const targetKm = before * Math.max(most, Math.min(least, longFraction))

    const gapToLong = (d: Day): number => {
      if (!long) return 0
      const g = Math.abs(DAY_ORDER.indexOf(d) - DAY_ORDER.indexOf(long.day))
      return Math.min(g, DAY_ORDER.length - g)
    }
    const easies = (Object.entries(w.sessions) as [Day, Session | undefined][])
      .filter((e): e is [Day, Session] => !!e[1] && e[1].type === 'easy' && !isLongRun(e[1]))
    while (exactWeeklyKm(w.sessions, pace) - prec >= targetKm - 1e-9) {
      const pick = easies.filter(([, s]) => kmOf(s) - prec >= minEasyKm - 1e-9)
        .sort(([da, a], [db, b]) => kmOf(b) - kmOf(a) || gapToLong(da) - gapToLong(db))[0]
      if (!pick) break
      const s = pick[1]
      const was = { km: s.distance_km, mins: s.duration_mins }
      const next = kmOf(s) - prec
      // A session is anchored by distance or by minutes; trim the anchor it has (SESSION-KM-01).
      if (s.distance_km != null) s.distance_km = next
      s.duration_mins = dur(next, pace.minPerKmEasy)
      const largest = Math.max(0, ...Object.values(w.sessions).map(x => (countsTowardWeek(x) ? kmOf(x!) : 0)))
      const weekKm = Math.min(sumWeeklyKm(w.sessions, pace), exactWeeklyKm(w.sessions, pace))
      if (largest > weekKm * maxShare + 1e-9) { s.distance_km = was.km; s.duration_mins = was.mins; break }
    }
    w.weekly_km = sumWeeklyKm(w.sessions, pace)
  }
}
