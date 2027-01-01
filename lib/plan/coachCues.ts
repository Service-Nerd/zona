// FREE — infrastructure. §24c's Zone 2 ceiling cue, its one wording, and the test for it (WIZARD-PAID-INPUTS-TIER-01).
// Two forms: a plan with no heart-rate zones has its cue rewritten by `stripZonesWithoutAMax` (ZONE-TEXT-NO-ZONES-01), and
// `overdoBrake.test.ts` holds the second form to what that rewrite produces.

export const Z2_CEILING_CUE = 'Zone 2 ceiling: if HR starts climbing, back off to a walk for 30 seconds before resuming.'
export const Z2_CEILING_CUE_NO_ZONES = 'Easy only: if your breathing climbs, back off to a walk for 30 seconds before resuming.'

export const isZ2CeilingCue = (note: string | null | undefined): boolean => note === Z2_CEILING_CUE || note === Z2_CEILING_CUE_NO_ZONES

/** Second in the card: after the session's own line, ahead of anything appended later. Never a fourth note. */
export function withZ2CeilingCue(notes: readonly (string | undefined)[] | null | undefined): [string, string?, string?] {
  const own = (notes ?? []).filter((n): n is string => !!n && !isZ2CeilingCue(n))
  return [...own.slice(0, 1), Z2_CEILING_CUE, ...own.slice(1, 2)] as [string, string?, string?]
}

/** §40c: a runner who likes hard sessions and has an injury history. Never "the standard amount": a knee, shin or
 *  Achilles history can mean fewer. */
export const LOVE_WITH_INJURY_NOTE = 'You like the hard sessions. With your injury history, the plan does not add more of them.'
