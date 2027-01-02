// §45 Amendment 5 (LR-STEP-SIZE-01, Coaching Board 2027-01-02): THE SAME LONGEST RUN, REACHED IN SMALLER STEPS.
// §45 caps a step against LAST week's long run, so the engine climbed as fast as it allowed (7, 10.5, 13.5, 18 km) and
// then repeated the top. A step is new load only past the longest run of the last four weeks. A flat cap on that was
// vetoed (2026-12-20: first-marathon peaks fell 26 to 18.5 km), so this never caps: it looks for the gentlest climb that
// still reaches the plan's own longest run, and lowers only the weeks on the way there.
//
// It is one CANDIDATE plan. `spreadClimb` (ruleGeneration.ts) builds it, judges it with the gate beside the plan it
// would replace, and keeps it only if nothing else got worse. The arithmetic below is therefore allowed to be simple.
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { DAY_ORDER, type Day } from '@/lib/plan/days'
import { isDeloadWeekObject } from '@/lib/plan/deloadCadence'
import { dur, sessionKmSelfPaced, weekEasyMinPerKm } from '@/lib/plan/sessionDistance'
import { sessionFloorsFor } from '@/lib/plan/sessionFloors'
import { isLongRun, isShakeout } from '@/lib/plan/sessionRole'
import { weekdayBudgetFor } from '@/lib/plan/weekdayOverrunNote'
import { computeLongRunHrs, longRunOf } from './longRunAccess'
import { countsTowardWeek, sumWeeklyKm } from './deliveredVolume'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { GeneratorInput, Session, Week } from '@/types/plan'

const EPS = 1e-9

/** What a candidate asks for. `usedPct` is written back: the growth it settled on, or null when none was found. */
export interface ClimbRequest {
  fromPct: number
  /** `shift`: the kilometres go to that week's easy runs. `drop`: they leave the week. */
  mode: 'shift' | 'drop'
  usedPct: number | null
  /** Climbs already built and turned down, so a retry never builds one twice. Added to here. */
  tried?: string[]
}

const kmOf = (s: Session | undefined): number => (s ? sessionKmSelfPaced(s) ?? 0 : 0)
const longKmByWeek = (weeks: Week[]): number[] => weeks.map(w => kmOf(longRunOf(w)?.session))

/** The week as the runner gets it, before `weekly_km` rounds it to a whole kilometre. */
const deliveredKm = (w: Week): number => {
  const sessions = Object.values(w.sessions ?? {}).filter((s): s is Session => countsTowardWeek(s))
  const easy = weekEasyMinPerKm(sessions)
  return sessions.reduce((t, s) => t + (sessionKmSelfPaced(s, easy) ?? 0), 0)
}

/** A week whose long run is part of the climb: not a recovery week, a §47 step-back, the taper or the race. */
const climbs = (w: Week): boolean =>
  w.type !== 'race' && w.phase !== 'taper' && !isDeloadWeekObject(w) && !w.peak_stepback

/** The longest run of the last `LONG_RUN_CLIMB_WINDOW_WEEKS` weeks, the runner's own longest recent run counting
 *  while the window still reaches back before week 1. */
export function recentLongestKm(longs: readonly number[], i: number, longestRecentKm: number | null | undefined): number {
  const n = GENERATION_CONFIG.LONG_RUN_CLIMB_WINDOW_WEEKS
  return Math.max(i < n ? longestRecentKm ?? 0 : 0, ...longs.slice(Math.max(0, i - n), i))
}

/** Percent past the recent longest run, or 0 when the step is free (`LONG_RUN_CLIMB_FREE_STEP_KM` or less). */
const stepPct = (km: number, recent: number): number =>
  recent > 0 && km - recent > GENERATION_CONFIG.LONG_RUN_CLIMB_FREE_STEP_KM + EPS ? (km / recent - 1) * 100 : 0

const worstStepPct = (weeks: Week[], longs: number[], longestRecentKm: number | null | undefined): number =>
  Math.max(0, ...weeks.map((w, i) => (climbs(w) ? stepPct(longs[i], recentLongestKm(longs, i, longestRecentKm)) : 0)))

const nearPeak = (weeks: Week[], longs: number[], longest: number): number =>
  weeks.filter((w, i) => climbs(w) && longs[i] >= longest * GENERATION_CONFIG.PEAK_LR_ALTERNATION_THRESHOLD_PCT / 100 - EPS).length

/** What two plans are compared on. `objections` are the three week-to-week shapes a coach objects to. */
export interface ClimbShape { worstPct: number; longestKm: number; nearPeak: number; biggestWeekKm: number; objections: number[]
  /** By week number: how far a recovery week sits below the loading week before it, in %. */
  recoveryCuts: Map<number, number>
  /** By week number, for weeks that rise past §2's cap: the week's rise, and the rise of everything but the long run. */
  steepWeeks: Map<number, { week: number; rest: number }>
}

export function climbShape(plan: { weeks: Week[] }, input: GeneratorInput): ClimbShape {
  const weeks = plan.weeks.filter(w => w.n >= 1)
  const longs = longKmByWeek(weeks)
  const longestKm = Math.max(0, ...longs.filter((_, i) => weeks[i].type !== 'race'))
  const objections = [0, 0, 0]
  const recoveryCuts = new Map<number, number>()
  const steepWeeks = new Map<number, { week: number; rest: number }>()
  for (let i = 1; i < weeks.length; i++) {
    const a = weeks[i - 1], b = weeks[i]
    const aLight = isDeloadWeekObject(a), bLight = isDeloadWeekObject(b)
    if (b.type === 'race' || a.weekly_km <= 0) continue
    if (!bLight && b.phase !== 'taper') {
      // After a §47 step-back the rise is read from the larger of the two weeks before (§94 Am. 7). The return from a
      // recovery week counts too: steep by design, and never steeper. Its other runs are read against the loading week
      // before the recovery week, because that is the size they are coming back to.
      const c = a.peak_stepback && i >= 2 && deliveredKm(weeks[i - 2]) > deliveredKm(a) ? i - 2 : i - 1
      const r = aLight && i >= 2 ? i - 2 : c
      const was = deliveredKm(weeks[c]), km = deliveredKm(b), pct = (x: number, y: number) => (y > 0 ? (x / y - 1) * 100 : 0)
      if (km - was > GENERATION_CONFIG.DELIVERED_ABSOLUTE_FLOOR_KM && pct(km, was) > GENERATION_CONFIG.MAX_WEEKLY_VOLUME_INCREASE_PCT)
        steepWeeks.set(b.n, { week: pct(km, was), rest: pct(km - longs[i], deliveredKm(weeks[r]) - longs[r]) })
    }
    if (aLight) continue
    if (bLight) { recoveryCuts.set(b.n, (1 - deliveredKm(b) / deliveredKm(a)) * 100); if (b.weekly_km >= a.weekly_km * GENERATION_CONFIG.LONG_RUN_CLIMB_SHALLOW_RECOVERY_PCT / 100) objections[2]++; continue }
    if (longs[i - 1] > 0 && longs[i] - longs[i - 1] > GENERATION_CONFIG.LONG_RUN_PROGRESSION_CAP_ABS_KM + 0.01) objections[0]++
    if (b.weekly_km > a.weekly_km * (1 + GENERATION_CONFIG.LONG_RUN_CLIMB_WEEK_JUMP_PCT / 100)) objections[1]++
  }
  return {
    worstPct: worstStepPct(weeks, longs, input.longest_recent_run_km), longestKm, nearPeak: nearPeak(weeks, longs, longestKm),
    biggestWeekKm: Math.max(0, ...weeks.filter(w => w.type !== 'race').map(w => deliveredKm(w))),
    objections, recoveryCuts, steepWeeks,
  }
}

/** True when `next` climbs more gently than `now` and gives up nothing the runner had. */
export function gentlerClimb(now: ClimbShape, next: ClimbShape): boolean {
  return next.worstPct <= now.worstPct - GENERATION_CONFIG.LONG_RUN_CLIMB_MIN_GAIN_PCT
    && next.longestKm >= now.longestKm - 0.01
    && next.nearPeak >= Math.min(GENERATION_CONFIG.LONG_RUN_CLIMB_NEAR_PEAK_RUNS, now.nearPeak)
    && Math.abs(next.biggestWeekKm - now.biggestWeekKm) <= 0.01
    && next.objections.every((n, k) => n <= now.objections[k])
    && Array.from(now.recoveryCuts).every(([n, cut]) => (next.recoveryCuts.get(n) ?? 0) >= cut - GENERATION_CONFIG.LONG_RUN_CLIMB_RECOVERY_SLACK_PCT)
    // A week already rising past §2's cap may not rise faster, nor may its other runs come to rise past that cap.
    && Array.from(next.steepWeeks).every(([n, r]) => {
      const was = now.steepWeeks.get(n)
      return !!was && r.week <= was.week + 0.1 && r.rest <= Math.max(was.rest, GENERATION_CONFIG.MAX_WEEKLY_VOLUME_INCREASE_PCT) + 0.1
    })
}

const isWeekend = (d: Day) => d === 'sat' || d === 'sun'

/** Lowers the long runs on the way up, in place. Returns each week's long run as it was (by week number), or null when
 *  nothing moved. */
export function spreadLongRunClimb(weeks: Week[], pace: PaceGuide, input: GeneratorInput, req: ClimbRequest): Map<number, number> | null {
  req.usedPct = null
  const C = GENERATION_CONFIG
  const prec = C.DISTANCE_ROUNDING_PRECISION_KM
  const plan = weeks.filter(w => w.n >= 1)
  const own = longKmByWeek(plan)
  const inClimb = plan.map((w, i) => climbs(w) && own[i] > 0)
  const longest = Math.max(0, ...own.filter((_, i) => inClimb[i]))
  if (longest <= 0) return null
  const minLong = sessionFloorsFor(input.longest_recent_run_km).long

  const easiesOf = (w: Week, longDay: Day) => (Object.entries(w.sessions) as [Day, Session | undefined][])
    .filter((e): e is [Day, Session] => !!e[1] && e[0] !== longDay && e[1].type === 'easy' && !isLongRun(e[1]) && !isShakeout(e[1]))
  const gap = (a: Day, b: Day) => { const g = Math.abs(DAY_ORDER.indexOf(a) - DAY_ORDER.indexOf(b)); return Math.min(g, DAY_ORDER.length - g) }
  /** The most an easy run may grow to beside a long run of `longKm`: §9's ratio, the weekday limit, and §7 (a run
   *  next to the long run stays smaller than the largest run away from it). */
  const easyMaxKm = (w: Week, d: Day, longDay: Day, longKm: number): number => {
    const cap = isWeekend(d) ? null : weekdayBudgetFor(input, d)?.cap
    const away = Math.max(0, ...(Object.entries(w.sessions) as [Day, Session | undefined][])
      .filter(([x, s]) => countsTowardWeek(s) && x !== longDay && gap(x, longDay) >= 2).map(([, s]) => kmOf(s)))
    return Math.min(longKm / C.LONG_RUN_MIN_RATIO_VS_EASY, cap == null ? Infinity : cap / pace.minPerKmEasy,
      gap(d, longDay) < 2 ? away - prec : Infinity)
  }
  const room = (w: Week, longKm: number): number => {
    const day = longRunOf(w)!.day
    return easiesOf(w, day).reduce((t, [d, s]) =>
      t + Math.max(0, Math.floor((easyMaxKm(w, d, day, longKm) - kmOf(s)) / prec + EPS) * prec), 0)
  }
  // How far each week's long run may come down: never below the recovery week after it, and in `shift` only as far as
  // its easy runs can take the kilometres.
  const lowest = own.map((km, i) => {
    if (!inClimb[i]) return km
    const next = plan[i + 1]
    // A recovery week, or a planned step-back (§9 Am. 6, §47: a shorter run than the week before), stays a step down.
    const stepsDown = !!next && next.type !== 'race' && (isDeloadWeekObject(next) || own[i + 1] < km - 0.01)
    const floor = Math.max(minLong, stepsDown ? own[i + 1] * 100 / C.LONG_RUN_CLIMB_BEFORE_RECOVERY_PCT : 0)
    let x = km
    while (x - prec >= floor - EPS && (req.mode === 'drop' || room(plan[i], x - prec) >= km - (x - prec) - EPS)) x -= prec
    return x
  })

  /** The long runs when no step passes `pct`, or null when that would leave a step §45 itself refuses. */
  const climbAt = (pct: number): number[] | null => {
    const to = [...own]
    for (let i = 0; i < plan.length; i++) {
      if (!inClimb[i]) continue
      const recent = recentLongestKm(to, i, input.longest_recent_run_km)
      if (recent <= 0) continue
      let most = Math.max(recent * (1 + pct / 100), recent + C.LONG_RUN_CLIMB_FREE_STEP_KM)
      const a = to[i - 1] ?? 0, b = to[i - 2] ?? 0
      const moved = i > 0 && (a !== own[i - 1] || (i > 1 && b !== own[i - 2]))
      // §45 from the lowered week before, read as its own check reads it.
      const s45 = moved && a > 0
        ? Math.max(a + Math.max(a * C.LONG_RUN_PROGRESSION_CAP_PCT / 100,
          Math.min(C.LONG_RUN_PROGRESSION_CAP_ABS_KM, a * C.LONG_RUN_ABS_STEP_MAX_PCT_OF_LR / 100)),
        b > 0 && (isDeloadWeekObject(plan[i - 1]) || a < b - 0.01) ? b : 0)
        : Infinity
      most = Math.min(most, s45)
      if (to[i] > most + EPS) to[i] = Math.max(Math.floor(most / prec + EPS) * prec, lowest[i])
      if (to[i] > s45 + 0.01) return null
    }
    return to
  }

  const now = worstStepPct(plan, own, input.longest_recent_run_km)
  const keepNear = Math.min(C.LONG_RUN_CLIMB_NEAR_PEAK_RUNS, nearPeak(plan, own, longest))
  let to: number[] | null = null
  for (let pct = req.fromPct; pct < now; pct++) {
    const t = climbAt(pct)
    if (!t || Math.max(...t.filter((_, i) => inClimb[i])) < longest - 0.01 || nearPeak(plan, t, longest) < keepNear) continue
    // Too small a gain at this growth is not the end: a week that cannot come down is helped by steeper ones before it.
    if (worstStepPct(plan, t, input.longest_recent_run_km) > now - C.LONG_RUN_CLIMB_MIN_GAIN_PCT) continue
    if (req.tried?.includes(t.join())) continue
    req.tried?.push(t.join())
    to = t; req.usedPct = pct
    break
  }
  if (!to) return null

  plan.forEach((w, i) => {
    let give = own[i] - to![i]
    if (!inClimb[i] || give < prec - EPS) return
    const { day, session: long } = longRunOf(w)!
    // On the anchor the session has (SESSION-KM-01); a race-pace segment is re-priced by the caller.
    if (long.distance_km != null) { long.distance_km = to![i]; long.duration_mins = dur(to![i], pace.minPerKmEasy) }
    else long.duration_mins = Math.round((long.duration_mins ?? 0) * to![i] / own[i])
    // §24b and §24d write the kilometres of a faster finish into the note.
    long.coach_notes = long.coach_notes?.map(n => n?.replace(/(\d+)(% \(≈)[\d.]+(?= km\))/g,
      (_, p, mid) => p + mid + Math.round(to![i] * Number(p) / 10) / 10)) as Session['coach_notes']
    while (req.mode === 'shift' && give > prec / 2) {
      // Smallest first, and on a tie the one farthest from the long run (§7).
      const pick = easiesOf(w, day).filter(([d, s]) => kmOf(s) + prec <= easyMaxKm(w, d, day, to![i]) + EPS)
        .sort(([da, a], [db, b]) => kmOf(a) - kmOf(b) || gap(db, day) - gap(da, day))[0]
      if (!pick) break
      const s = pick[1], km = kmOf(s)
      if (s.distance_km != null) { s.distance_km += prec; s.duration_mins = dur(s.distance_km, pace.minPerKmEasy) }
      else s.duration_mins = Math.round((s.duration_mins ?? 0) * (km + prec) / km)
      give -= prec
    }
    w.weekly_km = sumWeeklyKm(w.sessions, pace)
    w.long_run_hrs = computeLongRunHrs(w.sessions, pace)
  })
  return new Map(plan.map((w, i) => [w.n, own[i]]))
}
