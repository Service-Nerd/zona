/**
 * Reframe data-source ladder — which tier of evidence the post-run reframe can
 * lean on for a given runner.
 *
 * Tier A — full history:  >= TIER_A_MIN_ACTIVITIES analysed runs in the last
 *                          TIER_A_WINDOW_DAYS. Cohort + trend + drift evidence
 *                          available.
 * Tier B — plan + RPE:    >= TIER_B_MIN_COMPLETIONS logged in the last
 *                          TIER_B_WINDOW_DAYS but insufficient activity history.
 *                          RPE pattern + completion rate available.
 * Tier C — minimum:        Anything below Tier B. Structural anchors only —
 *                          phase position, total sessions logged.
 *
 * Architectural rule: the reframe MUST work at every tier. Lower tiers do not
 * fail — they degrade gracefully. See docs/canonical/brand.md § Reframe Voice.
 *
 * 🔴 THIS HEADER USED TO SAY *"This is pure tier detection — does not fetch the
 * evidence itself"* WHILE THE FILE'S FIRST EXPORT FETCHED IT, from two Supabase
 * tables, for six months. The sentence was true of `classifyReframeTier` and
 * false of `detectReframeTier`, which sat eight lines below it. The fetcher left
 * for `lib/supabase/detectReframeTier.ts` under `ADR027-B7-PURITY-PAID`
 * (2026-12-01), so the claim is now true of everything in this file: it is the
 * LADDER, and the counts arrive already fetched.
 */

import { REFRAME_TIER } from '@/lib/coaching/constants'

export type ReframeTier = 'A' | 'B' | 'C'

export interface ReframeTierCounts {
  /** Analysed runs in the Tier A window. Source-mixed (HealthKit + Strava). */
  recentActivities: number
  /** Logged session_completions in the Tier B window. */
  recentCompletions: number
}

export interface ReframeTierResult {
  tier: ReframeTier
  counts: ReframeTierCounts
}

/**
 * THE LADDER, and the single owner of it.
 *
 * ⚠️ IT WAS WRITTEN TWICE. `detectReframeTier` carried its own inline copy of these
 * two thresholds while this function — exported, tested, and described as "used in
 * tests" — held the same rule; a test asserting this one could not catch that one
 * drifting (the D-16 class: the subscription tier ladder existed in three places,
 * the deload cadence in five). The fetcher now counts and calls this.
 */
export function classifyReframeTier(counts: ReframeTierCounts): ReframeTier {
  if (counts.recentActivities >= REFRAME_TIER.TIER_A_MIN_ACTIVITIES) return 'A'
  if (counts.recentCompletions >= REFRAME_TIER.TIER_B_MIN_COMPLETIONS) return 'B'
  return 'C'
}
