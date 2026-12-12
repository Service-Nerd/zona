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
// FOUNDATION-AT-DATE-STEP-01 (Design Board 2026-12-12) — A RACE BEYOND THE PLAN'S CAP. The plan then starts
// later than next Monday, and `composePlanWithFoundation` may put foundation weeks in front of it. The 12-11
// build stated nothing here because the count measured one over in 1,973 of 7,156 such plans: the foundation
// weeks were missing from it. They are now counted by their own owners (`classifyGap`,
// `plannedFoundationWeeks`): a gap the engine fills by itself is folded into the stated length, and a gap that
// is the runner's choice is returned as `long`, for the wizard to ask (`FOUNDATION_DECISIONS`).
//
// Not covered: a returner's §44 block is two weeks later (`PREP_TIME_RETURNING_RUNNER_SHIFT_WEEKS`),
// and returning status is asked after this step, so a returner can still be refused at the end.

import { GENERATION_CONFIG, raceDistanceKey } from './generationConfig'
import { addDays, calcPlanLength, formatDate, nextMonday, parseDateLocal, planWeekCap, weeksBetweenLocal } from './length'
import { classifyGap, gapDays, plannedFoundationWeeks } from './foundationBlock'

/** The two answers the wizard offers for a choice gap. The engine also accepts `start_now`, which builds the
 *  same plan as `skip`, so it is not offered. */
export const FOUNDATION_DECISIONS = ['add', 'skip'] as const
export type FoundationDecision = typeof FOUNDATION_DECISIONS[number]

export type RaceDateRunway =
  | { kind: 'past' }
  | { kind: 'too_close'; earliestRaceIso: string }
  | { kind: 'plan'; weeks: number; startIso: string }
  /** The main plan starts more than four weeks out and the runner chooses whether foundation weeks go first. */
  | { kind: 'long'; mainWeeks: number; mainStartIso: string; weeksToStart: number; foundationWeeks: number; foundationStartIso: string }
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
  // 🔴 NO EARLY RETURN FOR A RACE INSIDE THE CAP (FOUNDATION-AT-DATE-STEP-01, found by `check:clock`): on a
  // MONDAY, next Monday is 7 days away, `classifyGap` reads that as 'auto' and the engine prepends a foundation week
  // starting today, so the plan is one week longer than `calcPlanLength` says. The fold-in below covers it.
  const todayIso = formatDate(utcToday)
  const gap = gapDays(todayIso, length.planStartIso)
  if (classifyGap(gap) === 'choice') {
    const fw = plannedFoundationWeeks(todayIso, length.planStartIso, 'add')
    return {
      kind: 'long', mainWeeks: length.totalWeeks, mainStartIso: length.planStartIso,
      weeksToStart: Math.floor(gap / 7), foundationWeeks: fw,
      foundationStartIso: formatDate(addDays(parseDateLocal(length.planStartIso), -7 * fw)),
    }
  }
  // A gap the engine fills on its own (including next Monday seen from a Monday): its weeks are part of the plan.
  const auto = plannedFoundationWeeks(todayIso, length.planStartIso)
  return { kind: 'plan', weeks: length.totalWeeks + auto, startIso: formatDate(addDays(parseDateLocal(length.planStartIso), -7 * auto)) }
}

/** The two outcomes the wizard refuses to continue past (Continue and submit both read this). */
export function raceDateRefused(r: RaceDateRunway): boolean {
  return r.kind === 'past' || r.kind === 'too_close'
}

/** FOUNDATION-AT-DATE-STEP-01 — a choice gap needs an answer before the wizard continues. */
export function foundationChoiceNeeded(r: RaceDateRunway): boolean {
  return r.kind === 'long'
}
