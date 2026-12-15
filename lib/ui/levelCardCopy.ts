// WIZARD-HARD-SESSION-OVERLAP-01 (Coaching Board §79 Am. 6 + Design Board, 2026-12-15; words: founder).
// The level card says what the plan will GIVE, never what the runner has DONE, and every claim on it is true of
// the engine for the distance the runner already picked: levelCardClaims.test.ts pins each named family to the
// catalogue rows that distance can reach, so a catalogue change that makes a line false fails the build.
import { raceDistanceKey, type FitnessLevel, type HardSessionRelationship } from '@/lib/engine/client'

type RaceDistanceKey = ReturnType<typeof raceDistanceKey>

/** The harder-session families the intermediate line names, per distance (founder, 2026-12-15). Copy, one phrase per
 *  distance: these are words a runner reads, not a session-type classifier (that is `sessionRole.ts`). */
export const INTERMEDIATE_FAMILIES: Record<RaceDistanceKey, string> = {
  '5K':       'tempo, threshold, intervals, hills',
  '10K':      'tempo, threshold, intervals, hills',
  HM:         'tempo, threshold, race pace',
  MARATHON:   'tempo, threshold, race pace',
  '50K':      'tempo, threshold, hill hikes, race pace',
  '100K':     'tempo, threshold, hill hikes, race pace',
}

export function levelCardCopy(distanceKm: number | null): Record<FitnessLevel, { label: string; sub: string }> {
  // Before a distance is known (never, in the step order) fall back to the families every distance shares.
  const families = distanceKm == null ? 'tempo, threshold' : INTERMEDIATE_FAMILIES[raceDistanceKey(distanceKm)]
  return {
    beginner:     { label: 'Building the base.', sub: "Mostly easy running. A harder session only if you're chasing a time." },
    intermediate: { label: 'Got a base.',        sub: `One harder session a week: ${families}.` },
    experienced:  { label: 'The full toolkit.',  sub: "Everything above, and hard sessions can start sooner if you've been doing them." },
  }
}

/** The hard-sessions step asks temperament. It must not repeat the level cards' list of session types. */
export const HARD_SESSIONS_SUBTITLE = "Not what you've done. How you are with them."

/** "You and hard sessions." cards (WIZARD-HARD-SESSION-CARD-CLAIMS-01, Coaching Board 2026-12-15, words: founder).
 *  Each says what the plan does with the answer, never more: `avoid` caps at one a week (§110) and never opens week 1;
 *  `love` adds no hard sessions (§79 keys the count off structure). Pinned by levelCardClaims.test.ts. */
export const HARD_SESSION_COPY: Record<HardSessionRelationship, { label: string; sub: string }> = {
  avoid:   { label: 'Avoid them.',      sub: 'Keep it mostly easy. One harder session a week at most, and not straight away.' },
  neutral: { label: 'Fine either way.', sub: 'Structure as the plan needs. No strong preference.' },
  love:    { label: 'Bring it on.',     sub: 'I like working hard. The plan still builds up to it.' },
  overdo:  { label: 'I overdo it.',     sub: "Rein me in. I know I'll push too hard if I can." },
}
