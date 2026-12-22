// ENGINE-DB-REACH-STRUCTURAL-01 (2026-12-04) — the one database read out of `weeklyActualLoad`.
//
// 🔴 WHY IT MOVED. `lib/coaching/weeklyActualLoad.ts` is LOG-OFFPLAN-01's single owner of "how far
// did this runner actually run in plan week N", and it mixed **one async Supabase read** with
// **nine pure exports the engine consumes** (`dedupeRuns`, `isRun`, `bucketLoadByPlanWeek`,
// `priorWeeks`, `EMPTY_LOAD`, `isInsidePlanWeek`, `activityKey`, `WeeklyLoad`, `ActivityLogRow`).
// So the engine's own `adjustmentEngine` imported the module for `priorWeeks` and dragged a
// table-reading function along with it — the engine never CALLED it, but it travelled with the
// engine, which is what `ADR027-B7-ENGINE-INDEX` recorded as its one declared closure limit.
//
// 🔑 THE SPLIT LINE IS THE SAME ONE THE THREE MODULES IN `ADR027-B7-PURITY-PAID` GOT: the fetch is
// the CALLER's, the analysis is the engine's. `adjust-plan`'s own comment had said so for months
// (*"`fetchWeeklyLoad` is the exception and is I/O, not engine: the FETCH is the caller's"*) — the
// boundary was documented and the file layout disagreed with it.
//
// ⚠️ The body below is the original's, moved verbatim. It was extracted from the file rather than
// retyped, because retyping a move is how a move changes behaviour (`ENGINE-TIER-GATE-PLACEMENT-01`
// lost a docblock's Option-A semantics that way the day before).

import type { Plan } from '@/types/plan'
import { activityKey, bucketLoadByPlanWeek, type ActivityLogRow, type WeeklyLoad } from '@/lib/engine'

/**
 * Fetch + bucket in one call, so no route re-implements either half.
 *
 * ⚠️ `linkedKeys` is built from `run_analysis` AND `session_completions`, both
 * filtered to the LIVE plan (`superseded_at is null`), matching every other
 * query in these routes (PLAN-WEEK-COLLISION-01). Two tables because a MANUAL
 * log writes a completion and never reaches `run_analysis` — production carries
 * 207 completions with no activity id at all — so `run_analysis` alone would
 * report a hand-logged prescribed run as off-plan.
 *
 * Reads only. `strava_activities` writes stay behind the single ingestion
 * gateway (INV-DATA-008); this never writes.
 */
export async function fetchWeeklyLoad(
  supabase: { from: (t: string) => any },
  userId:   string,
  plan:     Pick<Plan, 'weeks'>,
): Promise<Map<number, WeeklyLoad>> {
  if (!plan?.weeks?.length) return new Map()

  const first = plan.weeks[0] as { date?: string }
  const last  = plan.weeks[plan.weeks.length - 1] as { date?: string }
  if (!first?.date || !last?.date) return new Map()
  const from = new Date(`${String(first.date).slice(0, 10)}T00:00:00`)
  const to   = new Date(`${String(last.date).slice(0, 10)}T00:00:00`)
  to.setDate(to.getDate() + 7)

  const [actsRes, raRes, compRes] = await Promise.all([
    supabase.from('strava_activities')
      .select('start_date, distance_m, reported_distance_m, activity_type, sport_type, strava_activity_id, apple_health_uuid, manual_uuid, elapsed_time_s, moving_time_s')
      .eq('user_id', userId)
      .gte('start_date', from.toISOString())
      .lt('start_date', to.toISOString()),
    supabase.from('run_analysis')
      .select('strava_activity_id, apple_health_uuid')
      .eq('user_id', userId).is('superseded_at', null),
    supabase.from('session_completions')
      .select('strava_activity_id, apple_health_uuid')
      .eq('user_id', userId).is('superseded_at', null),
  ])

  // ⚠️ A query error is NOT an empty week. Returning an empty map here would
  // report every run as absent and read as "the runner did nothing" — the §68
  // Am.1 failure exactly, where a destructured-away error made the feature
  // silently apply to nobody for four months. Surface it.
  const err = actsRes?.error ?? raRes?.error ?? compRes?.error
  if (err) throw new Error(`fetchWeeklyLoad: ${err.message ?? String(err)}`)

  const linkedKeys = new Set<string>()
  for (const r of [...(raRes?.data ?? []), ...(compRes?.data ?? [])]) {
    const k = activityKey(r); if (k) linkedKeys.add(k)
  }
  return bucketLoadByPlanWeek(plan, (actsRes?.data ?? []) as ActivityLogRow[], linkedKeys)
}
