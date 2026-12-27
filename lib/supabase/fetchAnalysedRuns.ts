import type { SupabaseClient } from '@supabase/supabase-js'
import type { AnalysedRunRow } from '@/lib/analysis/prescribedCohortShare'

/**
 * COHORT-IN-ZONE-WRONG-BAND-01: what each analysed run was meant to be, and its share of that session's zones.
 *
 * Not filtered on `superseded_at`, on purpose: the caller joins on the RUN, and a run done on an earlier plan is still
 * one of "your last similar runs". Zone share is a discipline field, which §71 Am. 1 lets cross a race boundary.
 * A failed read returns no rows, so the figure is left off rather than guessed.
 */
export async function fetchAnalysedRuns(supabase: SupabaseClient, userId: string): Promise<AnalysedRunRow[]> {
  const { data, error } = await supabase
    .from('run_analysis')
    .select('strava_activity_id, apple_health_uuid, session_type, hr_in_zone_pct, hr_pct_z1, hr_pct_z2, hr_pct_z3, hr_pct_z4_5')
    .eq('user_id', userId)
    .not('session_type', 'is', null)
  if (error) console.warn('[fetchAnalysedRuns] read failed', error.message)
  return error || !data ? [] : (data as AnalysedRunRow[])
}
