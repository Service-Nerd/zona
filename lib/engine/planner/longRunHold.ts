// §9 Amendment 4 (LONGRUN-SEED-01, Coaching Board 2026-12-08, second sitting) — the runner's
// demonstrated long run is held in base and build loading weeks (Am. 5, LONGRUN-HOLD-BUILD-01), and
// that week's easy runs pay for it.
//
// ⚠️ A FINAL PASS OVER THE FINISHED WEEKS, NOT A CONSTRUCTION RULE, AND THAT IS THE RULING'S OWN
// CONDITION. Sized inside `computeWeekDistances`, the longer run fed every cross-week pass after it
// (§45's progression cap, the deload long-run raise, §4's repeat ceiling), so weeks the hold never
// touched moved in both directions: a build week rose 64 → 77 km, the published sub-4 marathon page
// gained an I3 "peaks before its peak phase" finding, and 8 of 600 plans put their longest run in
// base. Here the hold moves kilometres between sessions of ONE week, so every other week is
// byte-identical to the plan without it and the held week delivers the same total.
import { GENERATION_CONFIG, raceDistanceKey } from '@/lib/plan/generationConfig'
import { sessionFloorsFor } from '@/lib/plan/sessionFloors'
import { isLongRun } from '@/lib/plan/sessionRole'
import { weekdayBudgetFor } from '@/lib/plan/weekdayOverrunNote'
import { applyLongRunCap } from './longRunCaps'
import { longRunTimeCapMins } from '@/lib/plan/longRunTimeCap'
import { computeLongRunHrs, longRunOf, longRunSessionOf } from './longRunAccess'
import { sumWeeklyKm } from './deliveredVolume'
import { DAY_ORDER, type Day } from '@/lib/plan/days'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { GeneratorInput, Session, Week } from '@/types/plan'

/**
 * Who may keep their demonstrated long run. Plan-level and decided once: a half or marathon (not an
 * ultra), distance-anchored, no injury history (§9 Am. 3, §12), not §29 fresh from a layoff, and a
 * demonstrated long run that exceeds §9's base share of the declared week by at least one §45 absolute
 * step. A smaller gap closes within a week or two on its own.
 */
export function holdsDemonstratedLongRun(
  input: GeneratorInput, metric: 'distance' | 'duration', isFreshReturn: boolean,
): boolean {
  return metric === 'distance' && !isFreshReturn && HOLD_DISTANCES.has(raceDistanceKey(input.race_distance_km))
    && (input.injury_history ?? []).length === 0
    && typeof input.longest_recent_run_km === 'number' && input.longest_recent_run_km > 0
    && demonstratedLongRunGapKm(input) >= GENERATION_CONFIG.LONG_RUN_PROGRESSION_CAP_ABS_KM
}

/** A donor's minutes before the hold shortened it, for readers that ask what the weekday cap did
 *  (§40c's shortfall note). Kept off the plan: it is construction state, not prescription. */
const beforeHold = new WeakMap<Session, number>()
export const minsBeforeHold = (s: Session): number | undefined => beforeHold.get(s)

/** A session keeps its own pace: its minutes scale with its kilometres. */
function resize(s: Session, km: number, pace: PaceGuide): void {
  const minsPerKm = s.duration_mins != null && s.distance_km ? s.duration_mins / s.distance_km : pace.minPerKmEasy
  s.distance_km = km
  s.duration_mins = Math.round(km * minsPerKm)
}

/** The race buckets §9 Am. 4 covers, through the one owner of "which distance is this". */
export const HOLD_DISTANCES: ReadonlySet<string> = new Set(['HM', 'MARATHON'])

/** The gap the hold needs, shared with INV-PLAN-HELD-LONG-RUN-BOUNDED so the two cannot drift. */
export function demonstratedLongRunGapKm(input: GeneratorInput): number {
  return input.longest_recent_run_km - input.current_weekly_km * GENERATION_CONFIG.LONG_RUN_PCT_OF_WEEKLY_VOLUME.base / 100
}

const WEEKDAYS: ReadonlySet<Day> = new Set<Day>(['mon', 'tue', 'wed', 'thu', 'fri'])
/** A mon–fri day's budget in minutes, or null. `weekdayBudgetFor` falls back to `max_weekday_mins` for
 *  ANY day, and the weekday cap trims only mon–fri, so the weekend is asked here, not there. */
const weekdayCapMins = (input: GeneratorInput, d: Day): number | null =>
  WEEKDAYS.has(d) ? weekdayBudgetFor(input, d)?.cap ?? null : null

const isDeload = (w: Week) => w.type === 'deload' || w.badge === 'deload'

/**
 * Raise each base or build loading week's long run (`LONG_RUN_HOLD_PHASES`) toward the demonstrated run, paid for by that week's easy runs.
 * The held run is the smallest of: the demonstrated run; `LONG_RUN_HOLD_MAX_SHARE_PCT` of the week;
 * the longest run the plan reaches in build or peak (so base never becomes the plan's longest phase);
 * §9/§40's absolute cap; and the long run plus what the easy runs can give above their floor.
 */
export function applyDemonstratedLongRunHold(weeks: Week[], input: GeneratorInput, pace: PaceGuide): void {
  const longest = input.longest_recent_run_km
  const prec = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
  const floorEasy = sessionFloorsFor(longest).easy
  const laterPeak = Math.max(0, ...weeks
    .filter(w => (w.phase === 'build' || w.phase === 'peak') && !isDeload(w))
    .map(w => longRunSessionOf(w)?.distance_km ?? 0))
  const absCap = applyLongRunCap(longest, pace.minPerKmEasy, input)

  const lrKm = (w: Week | undefined) => {
    return (w && longRunSessionOf(w)?.distance_km) ?? null
  }
  // §9 Am. 5: build weeks are held only until the plan's OWN long run first reaches the demonstrated
  // run. After that a shorter build week is the engine's deliberate step-back (§9), not a dip (code review).
  let caughtUp = false
  weeks.forEach((w, i) => {
    const own = lrKm(w)
    if (w.n >= 1 && !isDeload(w) && own != null && own >= longest - 1e-9) caughtUp = true
    if (w.n < 1 || !GENERATION_CONFIG.LONG_RUN_HOLD_PHASES.includes(w.phase ?? 'base') || isDeload(w) || w.type === 'race') return
    if (caughtUp && w.phase !== 'base') return
    const entries = Object.entries(w.sessions) as [Day, Session | undefined][]
    const found = longRunOf(w)
    const lr = found?.session
    if (!lr || lr.distance_km == null || lr.distance_km >= longest) return
    // A long run on a weekday is not held: lengthening it can cross §81's overrun tolerance, which
    // reclassifies the whole plan (maintenance + a note), a change outside the held week.
    if (WEEKDAYS.has(found!.day)) return

    // Donors: plain easy runs. A weekday run already over its day's budget is left alone, because the
    // weekday cap trims it later and a shorter run would escape that trim, growing the week.
    const overBudget = (d: Day, s: Session) => {
      const cap = weekdayCapMins(input, d)
      return cap != null && (s.duration_mins ?? 0) > cap
    }
    // Ties go to the run nearest the long run, so the week's second-largest session moves AWAY from
    // it (§7's 48 h between the two largest sessions).
    const dayOf = new Map(entries.filter(([, s]) => !!s).map(([d, s]) => [s!, d]))
    const gapToLong = (s: Session) => {
      const a = DAY_ORDER.indexOf(dayOf.get(s)!), b = DAY_ORDER.indexOf(found!.day)
      return Math.min(Math.abs(a - b), 7 - Math.abs(a - b))
    }
    const donors = entries
      .filter(([d, s]) => !!s && s !== lr && s.type === 'easy' && !isLongRun(s) && s.distance_km != null && !overBudget(d, s))
      .map(([, s]) => s!)
    // The share is of the week the runner will SEE: the weekday cap runs after this pass and trims the
    // over-budget runs, so a run sized against the untrimmed total could finish above 50% (code review).
    const trimmedAway = entries.reduce((t, [d, s]) => {
      if (!s || s.type !== 'easy' || isLongRun(s) || s.distance_km == null || !overBudget(d, s)) return t
      const keepKm = Math.max(floorEasy, weekdayCapMins(input, d)! / (s.duration_mins! / s.distance_km))
      return t + Math.max(0, s.distance_km - keepKm)
    }, 0)
    const shownWeekKm = w.weekly_km - trimmedAway
    const room = donors.reduce((t, s) => t + Math.max(0, s.distance_km! - floorEasy), 0)
    // §9/§40's cap is in MINUTES, and the run keeps its own pace (slower than the easy pace
    // `applyLongRunCap` prices at): measured, a 32 km hold came out 211 min against a 210-min cap.
    const ownMinsPerKm = lr.duration_mins != null ? lr.duration_mins / lr.distance_km : pace.minPerKmEasy
    const timeCapKm = (longRunTimeCapMins(input) - 0.5) / ownMinsPerKm
    const target = Math.floor(Math.min(
      longest, shownWeekKm * GENERATION_CONFIG.LONG_RUN_HOLD_MAX_SHARE_PCT / 100,
      laterPeak, absCap, timeCapKm, lr.distance_km + room, progressionCeiling(weeks[i - 1], weeks[i - 2]),
    ) / prec) * prec
    let give = target - lr.distance_km
    if (give < prec) return

    // Take from the longest easy run first, one rounding step at a time, never below the floor.
    let taken = 0
    const undo: [Session, Session['distance_km'], Session['duration_mins']][] = []
    while (taken + prec <= give + 1e-9) {
      const e = donors.filter(s => s.distance_km! - prec >= floorEasy - 1e-9)
        .sort((a, b) => b.distance_km! - a.distance_km! || gapToLong(a) - gapToLong(b))[0]
      if (!e) break
      if (!beforeHold.has(e)) beforeHold.set(e, e.duration_mins ?? 0)
      undo.push([e, e.distance_km, e.duration_mins])
      resize(e, Math.round((e.distance_km! - prec) * 10) / 10, pace)
      taken += prec
    }
    give = taken
    // A deload whose own long run is longer than the run actually held is left as the plan built it:
    // stamping the week would put a held run below the deload after it, which §3 forbids, and the gate's
    // finding would move §95's deload placement for the whole plan (measured: 8 cohortGrid plans).
    // Checked against what the donors actually gave, not the target (code review).
    const next = weeks[i + 1]
    const blocked = next && isDeload(next) && (lrKm(next) ?? 0) > lr.distance_km + give + 1e-9
    if (give < prec || blocked) {
      for (const [e, km, mins] of undo.reverse()) { e.distance_km = km; e.duration_mins = mins; beforeHold.delete(e) }
      return
    }
    resize(lr, Math.round((lr.distance_km + give) * 10) / 10, pace)
    lr.long_run_held = true
    w.weekly_km = sumWeeklyKm(w.sessions, pace)
    w.long_run_hrs = computeLongRunHrs(w.sessions, pace)
  })

  /** §45 from the week before, as INV-PLAN-LR-PROGRESSION-CAP reads it: +max(20%, the absolute step)
   *  over the previous long run, or back to the run before a step-back. Weeks are walked in order, so
   *  a held previous week is read at its held size. No previous week: no bound (foundation weeks are
   *  composed on after generation, ADR-020, so none exists here). */
  function progressionCeiling(prev: Week | undefined, before: Week | undefined): number {
    const a = lrKm(prev)
    if (!prev || a == null) return Infinity
    const b = lrKm(before)
    const step = Math.max(a * GENERATION_CONFIG.LONG_RUN_PROGRESSION_CAP_PCT / 100,
      Math.min(GENERATION_CONFIG.LONG_RUN_PROGRESSION_CAP_ABS_KM, a * GENERATION_CONFIG.LONG_RUN_ABS_STEP_MAX_PCT_OF_LR / 100))
    const stepBack = isDeload(prev) || (b != null && a < b - 0.01)
    const back = stepBack && b != null ? b * (1 + GENERATION_CONFIG.LONG_RUN_DELOAD_STEP_BACK_TOLERANCE_PCT / 100) : 0
    return Math.max(a + step, back)
  }
}
