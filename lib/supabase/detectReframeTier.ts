/**
 * The reframe ladder's FETCH half — the two count queries that say which tier of
 * evidence a runner's post-run reframe can lean on.
 *
 * ⚠️ IT LIVES HERE AND NOT BESIDE THE CLASSIFIER, and the reason is a boundary rather
 * than a filing preference. `ADR027-B7-PURITY-PAID` (2026-12-01) paid down
 * `enginePurityBaseline.json`: `lib/coaching/reframeTier.ts` (now `lib/analysis/`) was one of five engine-directory
 * modules that reach a Supabase client, and the engine is about to become a package
 * (`packages/engine`, ADR-027 B7 step 3). **An engine that fetches has no inputs** — it takes a
 * plan and a tier parameter and returns a plan (ADR-003, CLAUDE.md § *Auth at the Route
 * Boundary*). Who reads the rows is the caller's.
 *
 * 🔴 AND THE OLD FILE'S HEADER SAID *"This is pure tier detection — does not fetch the evidence
 * itself"*, directly above a function that fetches it. True of `classifyReframeTier`, false of
 * this one, and they sat in the same module for six months. **A false sentence beside correct
 * code**: the split is what makes the header's claim true of what it describes.
 *
 * 🔑 THE LADDER IS NOT WRITTEN TWICE ANY MORE. `detectReframeTier` held its own inline copy of
 * the A/B/C thresholds while `classifyReframeTier` — eight lines away, exported, and described as
 * "used in tests" — held the same rule. That is the D-16 class this repo has paid for repeatedly
 * (the tier ladder in three places, the deload cadence in five), and a test asserting the
 * classifier could not catch the fetcher drifting. The fetcher now COUNTS and calls the owner.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { REFRAME_TIER } from '@/lib/coaching/constants'
import {
  classifyReframeTier,
  type ReframeTierCounts,
  type ReframeTierResult,
} from '@/lib/analysis/reframeTier'

/**
 * Counts the evidence this runner has, and asks `classifyReframeTier` which tier it buys.
 *
 * One round-trip per check: two count queries in parallel. Cheap enough to run on every
 * reframe request; results are not cached because the tier can flip mid-week (a new Strava
 * activity links, a new completion is logged).
 */
export async function detectReframeTier(
  supabase: SupabaseClient,
  userId: string,
  now: Date = new Date(),
): Promise<ReframeTierResult> {
  const tierAFrom = new Date(now)
  tierAFrom.setDate(tierAFrom.getDate() - REFRAME_TIER.TIER_A_WINDOW_DAYS)
  const tierBFrom = new Date(now)
  tierBFrom.setDate(tierBFrom.getDate() - REFRAME_TIER.TIER_B_WINDOW_DAYS)

  const [{ count: actCount }, { count: compCount }] = await Promise.all([
    supabase
      .from('strava_activities')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .or('activity_type.eq.Run,sport_type.eq.Run')
      .gte('start_date', tierAFrom.toISOString()),
    supabase
      .from('session_completions')
      .select('week_n', { count: 'exact', head: true })
      .eq('user_id', userId)
      .gte('updated_at', tierBFrom.toISOString()),
  ])

  const counts: ReframeTierCounts = {
    recentActivities: actCount ?? 0,
    recentCompletions: compCount ?? 0,
  }

  return { tier: classifyReframeTier(counts), counts }
}
