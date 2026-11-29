// FREE — infrastructure. ADR-027 B4m (ADR027-B4M-RACE-WEEK): the race session and its opening note.
//
// 🔑 A SHARED OWNER, NOT AN EXPORT FROM THE BUILDER. `planner/raceWeek.ts` needs both; `raceOpeningNote`
// keeps a second caller inside `ruleEngine.ts`. Exporting it from the builder would make
// `ruleEngine.ts` import from the module that replaced part of it — the shape B4l declined, and
// `planner/longRunAccess.ts` has been the alternative since B4e. Bodies byte-identical to `cac49acc`.

import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { RACE_OPENING_PREFIX } from '@/lib/plan/goalPaceReach'
import type { Day } from '@/lib/plan/days'
import type { Session } from '@/types/plan'

/**
 * §80 Amendments 1 and 2 — THE ONE OWNER of the race-day opening sentence. `raceSession` writes it and
 * `applyRecalibration` rewrites it, so a confirmed time trial moves the pace it quotes (McMillan, binding).
 *   past the §120 Am. 2 line → the CURRENT race-fitness pace (founder's words)
 *   time target              → goal pace, the pace the plan rehearsed (§80 Am. 1)
 *   finish goal              → Zone 2
 */
export function raceOpeningNote(
  distKm: number, goal: string | null | undefined, goalPace: string | null | undefined, currentRacePace?: string | null,
): string {
  // §80 Amendment 1 (Coaching Board 2026-09-14) — the opening instruction scales
  // with the race, and its effort follows the runner's GOAL.
  //
  // This note used to read "First 5 km at Zone 2." for EVERY distance. On a
  // marathon that is sensible. On a 10K it gives away half the race; on a 5K it
  // instructs the runner not to race their goal race at all. 5 km IS 11.85% of a
  // marathon — the constant was the marathon's opening fraction written out in
  // kilometres and then applied to distances it was never derived for.
  const openingKm = distKm * GENERATION_CONFIG.RACE_OPENING_FRACTION
  // One decimal under 10 km (0.6 km reads as a real instruction; "1 km" does
  // not), whole kilometres above — ADR-015's precision rule for a prescribed
  // distance a runner has to act on mid-race.
  const openingStr = openingKm < 10
    ? `${Math.round(openingKm * 10) / 10} km`
    : `${Math.round(openingKm)} km`
  // A time-targeted runner opens AT GOAL PACE — the pace the whole plan has
  // rehearsed. Opening a sub-50 10K in Zone 2 loses the race in the first
  // kilometre and it cannot be got back. A finish-goal runner opens in Zone 2,
  // because completing the distance is the goal.
  if (goal === 'time_target' && currentRacePace) {
    // §80 Amendment 2 — FIRST, because Amendment 1's reason (below) does not hold for this runner. (RACE-DAY-PACE-WITHHELD-01, Coaching Board 2026-10-27; founder's words). Past the §120 Am. 2
    // line the plan rehearsed no goal pace, so the premise above is false: open at the pace the training supports,
    // held even, and the goal becomes a second-half option. ~76% of recreational marathoners positive-split.
    return `${RACE_OPENING_PREFIX} First ${openingStr} at ${currentRacePace}, the pace your training says you can hold today. If halfway feels controlled, that's where you go after your goal.`
  }
  return goal === 'time_target' && goalPace
    ? `Start slower than feels right. First ${openingStr} at goal pace: ${goalPace}.`
    : `Start slower than feels right. First ${openingStr} at Zone 2.`
}

export function raceSession(
  weekN: number, day: Day, distKm: number, raceName: string | null,
  goal?: string | null, goalPace?: string | null, currentRacePace?: string | null,
): Session {
  const opening = raceOpeningNote(distKm, goal, goalPace, currentRacePace)
  return {
    id: `w${weekN}-${day}`,
    // F6 — "Race — Target Race" is a placeholder leaking into the plan. When no
    // name was given, say the true thing instead of inventing one.
    type: 'race', label: raceName ? `Race — ${raceName}` : `Race day — ${distKm} km`, detail: null,
    distance_km: distKm, primary_metric: 'distance',
    coach_notes: [opening, 'No new shoes, no new food.'],
    ...(goal === 'time_target' && currentRacePace ? { race_opening_pace: currentRacePace } : {}),
  }
}
