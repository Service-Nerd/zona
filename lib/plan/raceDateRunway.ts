// SHORT-RUNWAY-HANDLING-01 (Design Board 2026-12-11) — what the wizard can honestly say about a race date
// at the moment it is picked, when the only other answer it holds is the distance.
//
// It composes the engine's own owners and holds no rule of its own:
// - `calcPlanLength` is the owner of how many weeks the plan has and where it starts (§76).
// - §44's `PREP_TIME_THRESHOLDS[...].block`, counted the way `validatePrepTime` counts it
//   (`weeksBetweenLocal(planStart, raceDate)`), is the owner of "too close to build at all".
//
// ⚠️ TWO WEEK COUNTS, ONE WEEK APART. The plan's length counts race week; §44 does not. Measured
// 2026-12-11 over 7,155 generated plans: `weeksBetweenLocal` read one short of `plan.weeks.length`
// in 4,587 of them. So the runner is shown the plan's count, and the refusal is phrased as a DATE,
// never as "needs N weeks", which would sit beside a different N.
//
// ⚠️ THE LENGTH IS RETURNED ONLY WHEN THE PLAN STARTS NEXT MONDAY. When the race is further out than
// the plan's cap, the plan starts later and a foundation week can be composed in front of it, so
// the count measured one over in 1,973 of 7,156 such plans. Where it fits, it matched in 5,428 of
// 5,428. The wizard then shows the race day alone, as it did before.
//
// Not covered: a returner's §44 block is two weeks later (`PREP_TIME_RETURNING_RUNNER_SHIFT_WEEKS`),
// and returning status is asked after this step, so a returner can still be refused at the end.

import { GENERATION_CONFIG, raceDistanceKey } from './generationConfig'
import { addDays, calcPlanLength, formatDate, nextMonday, parseDateLocal, planWeekCap, weeksBetweenLocal } from './length'

export type RaceDateRunway =
  | { kind: 'past' }
  | { kind: 'too_close'; earliestRaceIso: string }
  | { kind: 'plan'; weeks: number; startIso: string }
  | { kind: 'unstated' }

export function raceDateRunway(distanceKm: number, raceDateIso: string, today: Date): RaceDateRunway {
  if (!(distanceKm > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(raceDateIso)) return { kind: 'unstated' }
  // ⚠️ THE SERVER'S CALENDAR, NOT THE RUNNER'S. `runEngine` takes `nextMonday()` on a UTC host, so a
  // browser counting from its own date would disagree for the hours either side of midnight UTC
  // (code review). Today is read as the UTC calendar date so both sides name the same Monday.
  const utcToday = new Date(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
  if (raceDateIso < formatDate(utcToday)) return { kind: 'past' }
  const start = nextMonday(utcToday)
  const startIso = formatDate(start)
  const block = GENERATION_CONFIG.PREP_TIME_THRESHOLDS[raceDistanceKey(distanceKm)].block
  if (weeksBetweenLocal(startIso, raceDateIso) < block) {
    return { kind: 'too_close', earliestRaceIso: formatDate(addDays(parseDateLocal(startIso), block * 7)) }
  }
  const length = calcPlanLength(distanceKm, raceDateIso, startIso)
  if (length.weeksAvailable > planWeekCap(distanceKm)) return { kind: 'unstated' }
  return { kind: 'plan', weeks: length.totalWeeks, startIso: length.planStartIso }
}

/** The two outcomes the wizard refuses to continue past (Continue and submit both read this). */
export function raceDateRefused(r: RaceDateRunway): boolean {
  return r.kind === 'past' || r.kind === 'too_close'
}
