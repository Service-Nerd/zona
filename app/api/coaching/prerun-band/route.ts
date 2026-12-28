/**
 * GET /api/coaching/prerun-band
 *
 * R25 Cut #2 — Today screen pre-run band.
 * Returns stats for the runner's past runs of the same role and a similar distance, so the Today screen can show
 * "your last N similar [type] runs averaged X bpm · Y% in zone" before the user heads out (§58). No HR axis: the run
 * hasn't happened.
 *
 * Auth: paid/trial — activity_intelligence gate.
 *
 * Query params:
 *   session_type  — today's ROLE from `coachingSessionType` ('long' for a long run, never the raw 'easy'). Required.
 *                   Only past runs known to have the same role count.
 *   distance_km   — today's planned distance. Required. Cohort matches ±15%.
 *
 * Returns:
 *   { cohort: CohortSummary & { avgInZonePct, inZoneRuns } }  — when ≥ MIN_COHORT_SIZE similar runs exist. avgInZonePct
 *                                is null when fewer than that many can say; inZoneRuns is how many it covers
 *   { cohort: null }           — not enough data
 */

import { getUserFromRequest } from '@/lib/supabase/getUserFromRequest'
import { NextRequest, NextResponse } from 'next/server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { getUserTier } from '@/lib/trial'
import { isFeatureAllowed } from '@/lib/featureAccess'
import { fetchRunHistory } from '@/lib/supabase/fetchRunHistory'
import { fetchAnalysedRuns, fetchArchivedPlans, fetchCompletedRuns } from '@/lib/supabase/fetchAnalysedRuns'
import { runsNearDistance, summariseCohort, withinCohortWindow } from '@/lib/analysis/runHistory'
import { typedRuns } from '@/lib/analysis/typedRuns'
import { readPlanJson } from '@/lib/planRead'
import { prescribedInZone } from '@/lib/analysis/prescribedCohortShare'
import { COHORT_SIMILARITY } from '@/lib/engine'

export async function GET(req: NextRequest) {
  const user = await getUserFromRequest(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const tier = await getUserTier(user.id)
  if (!isFeatureAllowed('activity_intelligence', tier)) {
    return NextResponse.json({ error: 'Subscription required' }, { status: 403 })
  }

  const sessionType   = req.nextUrl.searchParams.get('session_type')
  const distanceKmStr = req.nextUrl.searchParams.get('distance_km')

  if (!sessionType || !distanceKmStr) {
    return NextResponse.json({ error: 'session_type and distance_km required' }, { status: 422 })
  }
  const distanceKm = Number(distanceKmStr)
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
    return NextResponse.json({ error: 'distance_km must be a positive number' }, { status: 422 })
  }

  const service = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )

  const now = new Date()
  const history = await fetchRunHistory(service, user.id, COHORT_SIMILARITY.WINDOW_DAYS_DEFAULT)
  // A hand log has no device id. It never counts here (`typedRuns`), so it must not shorten the window either.
  const deviceRuns = history.filter(r => r.keys.length > 0)
  const near = runsNearDistance(withinCohortWindow(deviceRuns, now), distanceKm)
  if (near.length < COHORT_SIMILARITY.MIN_COHORT_SIZE) return NextResponse.json({ cohort: null })

  const [analysed, completed, live, archived] = await Promise.all([
    fetchAnalysedRuns(service, user.id),
    fetchCompletedRuns(service, user.id),
    readPlanJson(service, user.id),
    fetchArchivedPlans(service, user.id),
  ])
  if (!analysed) return NextResponse.json({ cohort: null })
  if (live.error) console.warn('[prerun-band] plan read failed', live.error)

  const similar = typedRuns(near, analysed, completed, { live: live.plan, archived }).filter(t => t.role === sessionType)
  if (similar.length < COHORT_SIMILARITY.MIN_COHORT_SIZE) return NextResponse.json({ cohort: null })

  const cohort = summariseCohort(similar.map(t => t.run))
  const inZone = prescribedInZone(similar)
  return NextResponse.json({
    cohort: cohort && { ...cohort, avgInZonePct: inZone?.pct ?? null, inZoneRuns: inZone?.runs ?? 0 },
  })
}
