// WIZARD-HARD-SESSION-OVERLAP-01 (Coaching Board §79 Am. 6 + Design Board, 2026-12-15; words: founder).
// The level card says what the plan will GIVE, never what the runner has DONE, and every claim on it is true of
// the engine for the distance the runner already picked: levelCardClaims.test.ts pins each named family to the
// catalogue rows that distance can reach, so a catalogue change that makes a line false fails the build.
import type { FitnessLevel } from '@/lib/plan/fitnessAssessment'
import { raceDistanceKey, type RaceDistanceKey } from '@/lib/plan/generationConfig'

/** The harder-session families the intermediate line names, per distance (founder, 2026-12-15). */
export const INTERMEDIATE_FAMILIES: Record<RaceDistanceKey, readonly string[]> = {
  '5K':       ['tempo', 'threshold', 'intervals', 'hills'],
  '10K':      ['tempo', 'threshold', 'intervals', 'hills'],
  HM:         ['tempo', 'threshold', 'race pace'],
  MARATHON:   ['tempo', 'threshold', 'race pace'],
  '50K':      ['tempo', 'threshold', 'hill hikes', 'race pace'],
  '100K':     ['tempo', 'threshold', 'hill hikes', 'race pace'],
}

export function levelCardCopy(distanceKm: number | null): Record<FitnessLevel, { label: string; sub: string }> {
  // Before a distance is known (never, in the step order) fall back to the families every distance shares.
  const families = distanceKm == null ? ['tempo', 'threshold'] : INTERMEDIATE_FAMILIES[raceDistanceKey(distanceKm)]
  return {
    beginner:     { label: 'Building the base.', sub: "Mostly easy running. A harder session only if you're chasing a time." },
    intermediate: { label: 'Got a base.',        sub: `Up to two harder sessions a week: ${families.join(', ')}.` },
    experienced:  { label: 'The full toolkit.',  sub: "Everything above, and hard sessions can start sooner if you've been doing them." },
  }
}

/** The hard-sessions step asks temperament. It must not repeat the level cards' list of session types. */
export const HARD_SESSIONS_SUBTITLE = "Not what you've done. How you are with them."
