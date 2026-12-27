import type { SupabaseClient } from '@supabase/supabase-js'
import type { AnalysedRunRow, ArchivedPlan, RunLink } from '@/lib/analysis/typedRuns'

/**
 * COHORT-IN-ZONE-WRONG-BAND-01: which session each analysed run was linked to, and its share of that session's zones.
 *
 * Not filtered on `superseded_at`, on purpose: the caller joins on the RUN, and a run done on an earlier plan is still
 * one of "your last similar runs". Zone share is a discipline field, which §71 Am. 1 lets cross a race boundary.
 * A failed read is null, not "no analyses": without them the plan alone would name every run.
 */
export async function fetchAnalysedRuns(supabase: SupabaseClient, userId: string): Promise<AnalysedRunRow[] | null> {
  const { data, error } = await supabase
    .from('run_analysis')
    .select('strava_activity_id, apple_health_uuid, session_type, week_n, session_day, created_at, superseded_at, hr_in_zone_pct, hr_pct_z1, hr_pct_z2, hr_pct_z3, hr_pct_z4_5')
    .eq('user_id', userId)
  if (error) console.warn('[fetchAnalysedRuns] read failed', error.message)
  return error || !data ? null : (data as AnalysedRunRow[])
}

/** Every run linked to a session by a completion: a free-tier run has no analysis. Unfiltered for the same reason. */
export async function fetchCompletedRuns(supabase: SupabaseClient, userId: string): Promise<RunLink[]> {
  const { data, error } = await supabase
    .from('session_completions')
    .select('strava_activity_id, apple_health_uuid, week_n, session_day, created_at, superseded_at')
    .eq('user_id', userId)
  if (error) console.warn('[fetchCompletedRuns] read failed', error.message)
  return error || !data ? [] : (data as RunLink[])
}

/** The runner's replaced plans, which is where a superseded row's `week_n` still means something. */
export async function fetchArchivedPlans(supabase: SupabaseClient, userId: string): Promise<ArchivedPlan[]> {
  const { data, error } = await supabase.from('plan_archive').select('archived_at, plan_json').eq('user_id', userId)
  if (error) console.warn('[fetchArchivedPlans] read failed', error.message)
  return error || !data ? [] : (data as ArchivedPlan[])
}
