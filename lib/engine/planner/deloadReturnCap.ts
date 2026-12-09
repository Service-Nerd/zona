// §2 Amendment 4 (DELOAD-SECOND-STEP-01, Coaching Board 2026-12-09) — THE RETURN FROM A DELOAD IS DELIVERED AS §2
// WRITES IT. §2 lets the first week back return to the pre-deload volume, "growth resumes from there the following
// week". The volume curve did that; the delivered weeks did not (the founder's 43 → 28 → 37 → 44, +19%). This pass
// bounds the first `DELOAD_RETURN_CAPPED_WEEKS` loading weeks after a deload by what the runner has delivered:
//   1st week back  ≤ the best loading week so far
//   2nd week back  ≤ that best (or the week before, if higher) × (1 + MAX_WEEKLY_VOLUME_INCREASE_PCT)
//   a §47 peak step-back week ≤ the week before it, wherever it falls (§47; the first cut broke it on 10 plans)
// Only easy runs pay, nearest the long run first on a tie (§7: largest-first added 114 spacing warnings), never below
// the runner's easy floor, so a week may stay above its bound: `INV-PLAN-DELOAD-RETURN-RAMP` is a warning for that.
//
// ⚠️ RUNS BEFORE §9 Am. 4–5's hold: the hold judges its 50% share on the shown week, and trimming after it broke
// `INV-PLAN-HELD-LONG-RUN-BOUNDED` on 60 plans. The hold moves km within a week, so it cannot undo this bound.
// ⚠️ MEASURES FROM THE BEST WEEK, not the week before the deload: that week is sometimes itself a lighter one, and
// measuring from it flipped two plans that built 12–13% to "never builds".
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { DAY_ORDER, type Day } from '@/lib/plan/days'
import { isLongRun } from '@/lib/plan/sessionRole'
import { dur, sessionKmOrZero } from '@/lib/plan/sessionDistance'
import { countsTowardWeek, exactWeeklyKm, sumWeeklyKm } from './deliveredVolume'
import { longRunOf } from './longRunAccess'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { Session, Week } from '@/types/plan'

export function applyDeloadReturnCap(
  weeks: Week[], pace: PaceGuide, minEasyKm: number, peakStepBackWeeks: ReadonlySet<number>,
  hasInjuryHistory: boolean,
): void {
  // ⚠️ NOT FOR AN INJURY HISTORY: §2 Am. 3 and ADR-022's levers already govern that return, and trimming on top of
  // them grew the injury delivered-ramp tail 42 → 56 (`deliveredRampTail.test.ts`, Willy's gate).
  if (hasInjuryHistory) return
  const prec = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
  const grow = 1 + GENERATION_CONFIG.MAX_WEEKLY_VOLUME_INCREASE_PCT / 100
  const capped = GENERATION_CONFIG.DELOAD_RETURN_CAPPED_WEEKS
  let prev: number | null = null
  let best = 0
  let sinceDeload = Infinity
  // The previous loading week's longest easy run: a trim may not take this week's below it by more than
  // EASY_RUN_MAX_DROP_PCT (the published-plan shape gate I6's number).
  let prevLongestEasy = 0
  let floorByWeek = new Map<number, number>()
  for (let i = 0; i < weeks.length; i++) {
    const w = weeks[i]
    if (w.type === 'race' || w.phase === 'taper') break
    if (w.type === 'deload') { sinceDeload = 0; continue }
    sinceDeload++
    const stepBack = peakStepBackWeeks.has(w.n)
    if (prev != null && (sinceDeload <= capped || stepBack)) {
      const ref = Math.max(prev, best)
      let allowed = stepBack ? prev : sinceDeload === 1 ? ref : ref * grow
      // The window may not end in a cliff (`windowFloors`): no trim makes a week-to-week rise steeper than the rise
      // already placed into the window's untrimmed last week, or than §2's 10%. Without it the cap moved the jump a week later (CI's full
      // scorecard: LOADING-WEEK-JUMP-30 +46, beginner marathons 22 → 24 → 26 → 35 where they had been 22 → 30 → 33 → 35).
      if (sinceDeload === 1) floorByWeek = windowFloors(weeks, i, capped, grow, peakStepBackWeeks, pace)
      if (!stepBack) allowed = Math.max(allowed, floorByWeek.get(w.n) ?? 0)
      const next = weeks[i + 1]
      // A week followed by a deload is not trimmed: the deload keeps the cut it was placed with (§3). Trimmed, it read
      // as a shallow deload on CI's full scorecard (DELOAD-SHALLOW +6).
      if (!stepBack && next && next.n === w.n + 1 && next.type === 'deload') allowed = Infinity
      trimEasyRuns(w, allowed, minEasyKm, prec, pace, prevLongestEasy * (1 - GENERATION_CONFIG.EASY_RUN_MAX_DROP_PCT / 100))
    }
    prevLongestEasy = longestEasyKm(w, pace)
    prev = sumWeeklyKm(w.sessions, pace)
    best = Math.max(best, prev)
  }
}

/** §2 Am. 4's no-cliff floors, read before any week in the window is trimmed. The window is the run of consecutive
 *  loading weeks from index `i`, at most `capped + 1` long, ending early at a deload, the race, the taper or a §47
 *  step-back. Its last week is either the first uncapped week or the week before a deload, neither of which is
 *  trimmed. A trimmed week may not sit so low that a week-to-week rise inside the window becomes steeper than the
 *  rise already placed into the anchor, or than `grow` (§2's 10%). The first week back's rise from `ref` crosses the deload
 *  and is the one §2 Am. 4 bounds. Empty for a window of one week. */
export function windowFloors(
  weeks: readonly Week[], i: number, capped: number, grow: number,
  stepBacks: ReadonlySet<number>, pace: PaceGuide,
): Map<number, number> {
  const out = new Map<number, number>()
  const span: Week[] = []
  for (let k = i; k < weeks.length && span.length < capped + 1; k++) {
    const w = weeks[k]
    if (w.type === 'deload' || w.type === 'race' || w.phase === 'taper' || stepBacks.has(w.n)) break
    if (span.length && w.n !== span[span.length - 1].n + 1) break
    span.push(w)
  }
  // The anchor must be a week this pass never trims: the first uncapped week, or the week before a deload. A span cut
  // short by the taper, the race, a step-back or a gap ends on a capped week that is trimmed later, so it has none.
  const after = weeks[i + span.length]
  const anchored = span.length === capped + 1
    || (!!after && after.type === 'deload' && after.n === span[span.length - 1].n + 1)
  if (span.length < 2 || !anchored) return out
  const km = span.map(w => sumWeeklyKm(w.sessions, pace))
  if (km.some(x => x <= 0)) return out
  // The rise INTO the anchor is the one already placed that no trim here touches; the earlier rises are the ones
  // this pass exists to bound, so they may not loosen it.
  const last = km.length - 1
  const step = Math.max(grow, km[last] / km[last - 1])
  for (let k = 0; k < last; k++) out.set(span[k].n, km[last] / Math.pow(step, last - k))
  return out
}

// I6 measures every easy run, minutes-anchored included, so this does too.
const longestEasyKm = (w: Week, pace: PaceGuide): number => Math.max(0, ...Object.values(w.sessions)
  .filter((s): s is Session => !!s && s.type === 'easy' && !isLongRun(s))
  .map(s => sessionKmOrZero(s, pace.minPerKmEasy)))

const easyKmRuns = (w: Week): [Day, Session][] => (Object.entries(w.sessions) as [Day, Session | undefined][])
  .filter((e): e is [Day, Session] => !!e[1] && e[1].type === 'easy' && !isLongRun(e[1]) && e[1].distance_km != null)

function trimEasyRuns(
  w: Week, allowedKm: number, minEasyKm: number, prec: number, pace: PaceGuide, minLongestEasyKm: number,
): void {
  let over = sumWeeklyKm(w.sessions, pace) - allowedKm
  if (over <= prec / 2) return
  const entries = Object.entries(w.sessions) as [Day, Session | undefined][]
  const longDay = longRunOf(w)?.day
  const gapToLong = (d: Day): number => {
    if (!longDay) return 0
    const g = Math.abs(DAY_ORDER.indexOf(d) - DAY_ORDER.indexOf(longDay))
    return Math.min(g, DAY_ORDER.length - g)
  }
  const easies = easyKmRuns(w)
  // §52: never trim a week until one session is more than LONG_RUN_MAX_PCT_OF_WEEKLY of it. Without this the
  // envelope's BINGE-WEEK objection rose 0 → 2.3% at 10K and 0.6 → 3.9% at the marathon.
  // Judged on the smaller of the week as stored (`sumWeeklyKm` rounds to whole km, which most checkers read) and its
  // exact sum, so neither reading crosses the line: the step that would is undone and the trim ends.
  const maxShare = GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY / 100
  // Every session priced as the checkers price it, so a long run set in minutes counts (ultra, beginners).
  const largest = () => Math.max(0, ...entries.map(([, s]) => (countsTowardWeek(s) ? sessionKmOrZero(s, pace.minPerKmEasy) : 0)))
  while (over > prec / 2) {
    const room = easies.filter(([, s]) => {
      if (s.distance_km! - prec < minEasyKm - 1e-9) return false
      s.distance_km = s.distance_km! - prec
      const ok = longestEasyKm(w, pace) >= minLongestEasyKm - 0.01
      s.distance_km = s.distance_km + prec
      return ok
    })
    if (!room.length) break
    const [, s] = room.sort(([da, a], [db, b]) => b.distance_km! - a.distance_km! || gapToLong(da) - gapToLong(db))[0]
    s.distance_km = s.distance_km! - prec
    if (largest() > Math.min(sumWeeklyKm(w.sessions, pace), exactWeeklyKm(w.sessions, pace)) * maxShare + 1e-9) { s.distance_km = s.distance_km + prec; break }
    s.duration_mins = dur(s.distance_km, pace.minPerKmEasy)
    over -= prec
  }
  w.weekly_km = sumWeeklyKm(w.sessions, pace)
}
