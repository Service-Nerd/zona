// FREE — infrastructure. ADR-027 B4m (ADR027-B4M-RACE-WEEK): race week, as L3's own builder.
//
// 🔑 THE FIRST SEAM OUT OF `buildWeekSessions`, CHOSEN ON A MEASUREMENT. That function is 1,124 lines (1,250 before B4m took race week out; read after the commit)
// in nine seams, none of them a function — they are inline blocks over 26 parameters and 146 shared
// locals. The architecture pass measured each seam's CLOSURE SURFACE (parameters + earlier locals it
// reads), because the parameter list is the risk rather than the line count: preamble 6 · §114 11 ·
// types 15 · TT+strides 16 · volume 17 · long run 22 · easy 24 · **quality 43**. This is the
// preamble's race-week branch, which RETURNS EARLY — so it is a genuine function of its inputs
// rather than a slice of a pipeline, and it was the only seam of the nine that already was one.
//
// 🔴 BYTE-IDENTITY IS NO LONGER THE PROOF, AND THAT IS NEW FOR THIS PHASE. B4a–B4l each moved a WHOLE
// FUNCTION, so the body could be diffed against the previous commit and shown identical — true for
// every input, not for 6,210 cases. A seam becomes a function with a parameter list, so its body
// changes by construction. The statements here are unchanged apart from the substitutions below, and
// the load-bearing evidence is `verify:parity` — the same grid that this week proved blind to a
// Monday race, to §5's onset and to V3 entirely. Weigh it accordingly.
//
// ⚠️ THREE DECLARED SUBSTITUTIONS.
//   · `DAY_INDEX[d]` → `DAY_ORDER.indexOf(d)`, forced: ARCH-ENG-001 forbids importing from the engine
//     this replaces, and copying the table would add another encoding (`DAY-ORDER-COPIES-01`). The
//     equivalence is asserted in `raceEveProtection.test.ts`, which reads both encodings off disk.
//   · `blocked` and `distKey` were CALLER LOCALS, recomputed here from `input` through the owners
//     `days.normaliseDays` and `raceDistanceKey`. 🔴 THE FIRST CUT TOOK `blockedDays` AS AN INJECTED
//     FUNCTION — a RUNTIME dependency on `ruleEngine.ts`, which ARCH-ENG-001 forbids and which the
//     import-reading arm cannot see, because a parameter is not an import. Code review caught it.
//     `blockedDays` is a one-line wrapper over `normaliseDays`, already imported here. ⚠️ My closure-surface measurement said 6 and MISSED `distKey`: I profiled
//     the preamble INCLUDING its declarations and then extracted only the branch, so a local that was
//     "inside" the seam became "earlier" once the seam shrank. `tsc` named all five gaps at once.

import { raceDistanceKey, GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { DAY_ORDER, firstAvailableDay, normaliseDays, type Day } from '@/lib/plan/days'
import { roundDistance } from '@/lib/plan/sessionDistance'
import { parseDateLocal } from '@/lib/plan/length'
import { applyWeekdayMinsCap } from '@/lib/engine/planner/weekdayCap'
import { weekdayBudgetFor } from '@/lib/plan/weekdayOverrunNote'
import { easySession, shakeoutSession } from './easySessionBuild'
import { raceSession } from './raceSessionBuild'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { ZoneTargets } from '@/lib/plan/zones'
import type { GeneratorInput, Session } from '@/types/plan'

/**
 * CoachingPrinciples §77 / §30 / §39 Am. 1 — the whole of race week.
 *
 * The race sits on the ACTUAL weekday of `race_date` and deliberately ignores
 * `days_cannot_train`: a race is an external fixed event, not a training
 * session. Every other session in the week does respect it.
 */
export function buildRaceWeekSessions(
  weekN: number,
  input: GeneratorInput,
  zones: ZoneTargets,
  pace: PaceGuide,
  goalPace: string | null | undefined,
): Partial<Record<Day, Session>> {
  const blocked = normaliseDays(input.days_cannot_train)
  const distKey = raceDistanceKey(input.race_distance_km)
  const sessions: Partial<Record<Day, Session>> = {}
  const raceName = input.race_name ?? null
  // CoachingPrinciples §77 — the race sits on the ACTUAL weekday of race_date.
  // It deliberately ignores `days_cannot_train`: the race is an external fixed
  // event, not a training session, and a runner who cannot train on Wednesdays
  // can still race on one. Every other session in this block does respect it.
  const raceDay = DAY_ORDER[(parseDateLocal(input.race_date).getDay() + 6) % 7]
  const raceDayIdx = DAY_ORDER.indexOf(raceDay)
  // §77 — nothing in race week may fall after the race.
  const beforeRace = (d: Day): boolean => DAY_ORDER.indexOf(d) < raceDayIdx
  // §39 Amendment 1 — how many days before the race does this day sit?
  // Same vocabulary §77 uses for shakeout spacing, so the protected window
  // generalises to any race weekday rather than naming Saturday.
  const daysBeforeRace = (d: Day): number => raceDayIdx - DAY_ORDER.indexOf(d)
  // A withheld goal is never the race-day opening (§80 Am. 2): with no trained race pace to open at, Zone 2.
  sessions[raceDay] = raceSession(weekN, raceDay, input.race_distance_km, raceName, input.goal,
    pace.goalWithheld && !pace.currentRacePaceStr ? null : goalPace, pace.currentRacePaceStr)

  // CoachingPrinciples §30 — race-week shakeouts capped at
  // RACE_WEEK_SHAKEOUT_MAX_MINS. The first shakeout carries a stride note
  // to preserve neuromuscular sharpness with no fatigue cost.
  const capMins = GENERATION_CONFIG.RACE_WEEK_SHAKEOUT_MAX_MINS
  const enforceCap = (s: Session): Session => {
    if (s.duration_mins != null && s.duration_mins > capMins) {
      const ratio = capMins / s.duration_mins
      s.duration_mins = capMins
      if (s.distance_km != null) s.distance_km = roundDistance(s.distance_km * ratio)
    }
    return s
  }

  // §77 — shakeouts are spaced in days BEFORE the race, so the placement
  // generalises to any race weekday. Offsets landing outside race week (a race
  // early in the week) or on a blocked day are skipped, never relocated to
  // after the race — the preceding taper week carries that load instead.
  const shakeoutDays: Day[] = []
  for (const daysBefore of GENERATION_CONFIG.RACE_WEEK_SHAKEOUT_DAYS_BEFORE_RACE) {
    const idx = raceDayIdx - daysBefore
    if (idx < 0) continue                    // before race week began
    const d = DAY_ORDER[idx]
    if (blocked.has(d) || shakeoutDays.includes(d)) continue
    shakeoutDays.push(d)
  }

  // §77 / §30 (CD-7) — an early-week race (Tue/Wed) leaves no room for the
  // [5,3]-days-before shakeouts inside race week, so the loop above places
  // none and the runner gets days of complete rest with no neuromuscular
  // priming — exactly what §30 warns against. Fallback: place ONE short
  // pre-race shakeout with strides on the nearest AVAILABLE day before the
  // race that still sits in race week (respects blocked days). A Monday race
  // genuinely has no earlier in-week day, so this correctly does nothing there
  // (the preceding week would carry it — a separate cross-week change).
  if (shakeoutDays.length === 0) {
    for (let idx = raceDayIdx - 1; idx >= 0; idx--) {
      const d = DAY_ORDER[idx]
      if (blocked.has(d)) continue
      shakeoutDays.push(d)
      break
    }
  }

  const [shakeout1, shakeout2] = shakeoutDays

  if (shakeout1) {
    const s = enforceCap(shakeoutSession(weekN, shakeout1, zones, pace, 0))
    const e0 = s.coach_notes?.[0]
    const strideNote = '4×100m strides at 5K effort, full recovery between.'
    s.coach_notes = e0 ? [e0, strideNote] : [strideNote]
    sessions[shakeout1] = s
  }

  if (shakeout2 && input.days_available >= 3) {
    sessions[shakeout2] = enforceCap(shakeoutSession(weekN, shakeout2, zones, pace, 1))
  }

  // CoachingPrinciples §39 — race-week mid-week easy for HM/marathon.
  // 8 km of total non-race volume is too deep a taper; add one slightly
  // longer easy run on a remaining available day.
  const raceWeekEasyKm = (GENERATION_CONFIG.RACE_WEEK_EASY_KM as Record<string, number>)[distKey]
  // §39's own scope is TIME-TARGETED plans; the engine used to check only the day count, so every
  // finish-goal HM/marathon carried it (3,880 corpus plans). §39 Am. 2 (RACE-WEEK-EASY-PLACE-01).
  if (raceWeekEasyKm != null && input.days_available >= 4 && input.goal === 'time_target') {
    const used: Day[] = [raceDay]
    if (shakeout1) used.push(shakeout1)
    if (sessions[shakeout2 as Day]) used.push(shakeout2 as Day)
    // §39 Amendment 1 (Coaching Board 2026-09-14) — THAT SEPARATE QUESTION IS
    // NOW ANSWERED, and the answer was no.
    //
    // This preference order began with 'sat'. For a Sunday race — nearly every
    // real race — Saturday is the day before the gun, so §39's run landed on
    // race eve in **81 of 81 plans on the measured grid (100%)**, mean 54 min,
    // worst case 9 km / 72 min the day before a BEGINNER's first marathon.
    //
    // §39 is titled "Race-week MID-WEEK easy run" and §77 calls it "the §39
    // mid-week easy" — the constitution said mid-week in two places while the
    // engine said Saturday. §26 independently forbids scheduling a
    // fatigue-adding session in race week.
    //
    // Earliest, not latest: §39's job is aerobic preservation, which any day
    // serves equally. The only axis that varies is proximity to the race, and
    // on that axis earlier is strictly better.
    const easyDay = firstAvailableDay(
      (['mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as Day[])
        .filter(beforeRace)
        // `> N`, not `>= N`: RACE_EVE_PROTECTED_DAYS = 1 means the day 1 before
        // the race is protected, so the run must sit at least 2 days out. The
        // first cut wrote `> N - 1`, which is a no-op on top of `beforeRace`
        // and left 'sat' reachable whenever every earlier day was blocked or
        // already used. The property sweep caught it — the reorder alone had
        // hidden it on the measurement grid.
        .filter(d => daysBeforeRace(d) > GENERATION_CONFIG.RACE_EVE_PROTECTED_DAYS),
      blocked, used,
    )
    if (easyDay) {
      sessions[easyDay] = easySession(weekN, easyDay, raceWeekEasyKm, 'distance', zones, pace,
        'Race-week easy', 4,
        ['Conversational. Keep the legs moving without adding fatigue.'])
      runEasyBeforeShakeouts(sessions, weekN, easyDay,
        [shakeout1, sessions[shakeout2 as Day] ? shakeout2 : undefined], input)
    }
  }

  // Life-first (INV-PLAN-MAX-WEEKDAY-MINS). This branch returns early and so
  // never reached the shared cap pass at the end of the function — a runner
  // with a 30-minute weekday limit got a 35-minute weekday shakeout
  // (RACE_WEEK_SHAKEOUT_MAX_MINS). §30's intent is a short, sharp, low-fatigue
  // shakeout, so shortening it further to honour the runner's stated limit
  // costs the session nothing; the stride note is set on the object and rides
  // along unchanged. The race itself is exempt inside the helper.
  applyWeekdayMinsCap(sessions, input, /* isRaceWeek */ true)

  return sessions
}

/**
 * §39 Amendment 2 (Coaching Board 2026-12-08, RACE-WEEK-EASY-PLACE-01) — the mid-week run comes
 * before the shakeouts.
 *
 * Amendment 1 puts §39's run on the earliest legal day that §30's shakeouts left free. Whenever that
 * day falls after a shakeout the run is re-seated first. Blocked days are one way there (no
 * Mon/Wed/Sat before a Sunday race: shakeouts Tue and Thu, the run Fri, two days out after the
 * "pre-race shakeout"); a Saturday or Thursday race is another, with no blocked days at all
 * (Saturday: Mon shakeout, Tue run, Wed shakeout becomes Mon run, Tue, Wed shakeouts). This re-seats the same three sessions on the same three days in the order a
 * coach writes them: the run first, then the stride shakeout, then the minimal one. No day changes
 * hands with the runner's choices and none moves closer than Amendment 1 already allowed, because
 * the set of days is unchanged. A session's `id` carries its day, so it is rewritten with it.
 */
function runEasyBeforeShakeouts(
  sessions: Partial<Record<Day, Session>>,
  weekN: number,
  easyDay: Day,
  shakeoutDays: readonly (Day | undefined)[],
  input: GeneratorInput,
): void {
  const shakeouts = shakeoutDays.filter((d): d is Day => d != null && sessions[d] != null)
  const days = [easyDay, ...shakeouts].sort((a, b) => DAY_ORDER.indexOf(a) - DAY_ORDER.indexOf(b))
  if (days[0] === easyDay) return
  // Never trade the run's length for its order (code review, 2026-12-08): the weekday cap runs after this, so a
  // re-seat onto a day with a tighter budget than the one Amendment 1 chose would cut §39's run to shakeout size
  // while a roomier day carried a 3 km shakeout. Weekend days carry no weekday budget.
  const budget = (d: Day) => (d === 'sat' || d === 'sun' ? Infinity : weekdayBudgetFor(input, d)?.cap ?? Infinity)
  if (budget(days[0]) < budget(easyDay)) return
  // In §30's order (stride shakeout first): `shakeoutDays` is index-aligned with the offsets.
  const moving = [sessions[easyDay]!, ...shakeouts.map(d => sessions[d]!)]
  for (const d of days) delete sessions[d]
  days.forEach((d, i) => { sessions[d] = { ...moving[i], id: `w${weekN}-${d}` } })
}

