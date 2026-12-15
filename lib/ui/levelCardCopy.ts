// WIZARD-HARD-SESSION-OVERLAP-01 (Coaching Board §79 Am. 6 + Design Board, 2026-12-15; words: founder).
// The level card says what the plan will GIVE, never what the runner has DONE, and every claim on it is true of
// the engine: levelCardClaims.test.ts pins each claim to the config and catalogue facts it relies on.
import type { FitnessLevel } from '@/lib/plan/fitnessAssessment'

export const LEVEL_CARD_COPY: Record<FitnessLevel, { label: string; sub: string }> = {
  beginner:     { label: 'Building the base.', sub: "Mostly easy running. A harder session only if you're chasing a time." },
  intermediate: { label: 'Got a base.',        sub: 'Up to two harder sessions a week: tempo, threshold, intervals, hills.' },
  experienced:  { label: 'The full toolkit.',  sub: 'Everything above, plus the toughest interval sets.' },
}

/** The hard-sessions step asks temperament. It must not repeat the level cards' list of session types. */
export const HARD_SESSIONS_SUBTITLE = "Not what you've done. How you are with them."
