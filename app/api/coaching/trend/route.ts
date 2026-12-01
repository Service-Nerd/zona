/**
 * GET /api/coaching/trend
 *
 * Multi-month trend backend (AI-DEPTH-03). Returns a sparse series of
 * same-effort runs over time at a given anchor distance. Powers:
 *   - POST-RUN-REFRAME-01 Tier A reframe enrichment (internal call inline)
 *   - Coach screen TrendCard (AI-DEPTH-03)
 *
 * Auth: paid/trial only — uses the same `activity_intelligence` gate as the
 * rest of the run-history surface.
 *
 * Query params:
 *   session_type   — e.g. 'easy', 'long', 'tempo'. Required.
 *   distance_km    — anchor distance (cohort matches ±15%). Required.
 *   window_months  — lookback window. Defaults to TREND_SERIES.DEFAULT_WINDOW_MONTHS.
 *   include_gloss  — 'true' to append a model-written gloss sentence when the
 *                    trend is live and hrIsTrending. Haiku call. Default false.
 *
 * Returns:
 *   { trend: TrendSeries, readiness, easyCostMoment, gloss?: string }  — live trend (gloss only when requested + signal present);
 *                                            easyCostMoment: true only in the week the easy HR first fell past the floor
 *   { trend: null }                          — not enough data to claim a trend
 */

import { getUserFromRequest } from '@/lib/supabase/getUserFromRequest'
import { enforceAiRateLimit } from '@/lib/ai/guardAiRequest'
import { NextRequest, NextResponse } from 'next/server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { getUserTier } from '@/lib/trial'
import { isFeatureAllowed } from '@/lib/plan/canUseFeature'
import { fetchRunHistory } from '@/lib/supabase/fetchRunHistory'
import { buildHrTrendSeries, trendReadiness } from '@/lib/coaching/runHistory'
import { COHORT_SIMILARITY, TREND_SERIES } from '@/lib/coaching/constants'
import { easyCostFellThisWeek } from '@/lib/coaching/moments'
import { buildAerobicTrendPrompt } from '@/lib/ai/prompts/aerobicTrend'
import { ANTHROPIC_MODEL } from '@/lib/ai/models'
import { callAnthropic } from '@/lib/ai/callAnthropic'
import { getUserDisplayPrefs } from '@/lib/userPrefs'

// OPS-FN-DURATION-01 (2026-11-08) — this route can reach the model, so it states its own
// ceiling instead of inheriting a platform default that has changed twice (60 s Hobby /
// 90 s Pro → 300 s on all plans, conditional on Fluid compute, which cannot be verified
// from the dev machine). 300 is the MAXIMUM on Hobby and the DEFAULT on Pro, so it is valid
// on either, and an in-code value overrides vercel.json, the dashboard and the Fluid
// defaults. It is a ceiling, not a reservation — Vercel bills active CPU.
//
// The literal is deliberate: Next.js route segment config must be statically analysable, so
// it cannot read AI_LIMITS.ROUTE_MAX_DURATION_SECONDS. `aiRouteMaxDuration.test.ts` is the
// link — it fails if this number and that constant ever disagree, and if any route in
// callAnthropic's import closure has no maxDuration at all.
export const maxDuration = 300

export async function GET(req: NextRequest) {
  const user = await getUserFromRequest(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const tier = await getUserTier(user.id)
  if (!isFeatureAllowed('activity_intelligence', tier)) {
    return NextResponse.json({ error: 'Subscription required' }, { status: 403 })
  }

  const limited = await enforceAiRateLimit(user.id, 'coaching-trend')
  if (limited) return limited

  const sessionType   = req.nextUrl.searchParams.get('session_type')
  const distanceKmStr = req.nextUrl.searchParams.get('distance_km')
  const windowStr     = req.nextUrl.searchParams.get('window_months')
  const includeGloss  = req.nextUrl.searchParams.get('include_gloss') === 'true'

  if (!sessionType || !distanceKmStr) {
    return NextResponse.json({ error: 'session_type and distance_km required' }, { status: 422 })
  }
  const distanceKm = Number(distanceKmStr)
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
    return NextResponse.json({ error: 'distance_km must be a positive number' }, { status: 422 })
  }
  const windowMonths = windowStr
    ? Math.max(1, Math.min(24, Math.round(Number(windowStr))))
    : TREND_SERIES.DEFAULT_WINDOW_MONTHS

  const service = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )

  const history = await fetchRunHistory(
    service,
    user.id,
    Math.max(windowMonths * 31, COHORT_SIMILARITY.WINDOW_DAYS_DEFAULT),
  )

  const trend = buildHrTrendSeries(history, { sessionType, distanceKm }, windowMonths)
  // COACH-TREND-PENDING-01: how close the runner is, from the same cohort, so a waiting card can say "4 of 6".
  const readiness = trendReadiness(history, { distanceKm }, windowMonths)
  // COACH-SEEN-MOMENTS-01 (§131): the easy-cost moment is shown only in the week it is first earned. No stored state:
  // the same series built without the last 7 days of runs must NOT have qualified.
  const weekAgoCutoff = new Date(Date.now() - 7 * 86_400_000)
  const trendWeekAgo = buildHrTrendSeries(history.filter(r => r.startDate < weekAgoCutoff), { sessionType, distanceKm }, windowMonths)
  const easyCostMoment = easyCostFellThisWeek(trend, trendWeekAgo)

  // ── AI gloss — optional, only when signal is present ────────────────────
  // Haiku call: ~500ms, ≤2 sentences. Silently skipped when:
  //   - `include_gloss` is not set
  //   - trend is null (no data)
  //   - hrIsTrending is false (no meaningful HR delta to interpret)
  //   - the Anthropic call fails (ADR-006 hybrid: return trend without gloss)
  let gloss: string | undefined
  if (includeGloss && trend?.hrIsTrending) {
    const first  = trend.buckets[0]
    const last   = trend.buckets[trend.buckets.length - 1]
    // FMT-01 — render pace/distance in the reader's unit (INV-PREF-001).
    const { units: displayUnits } = await getUserDisplayPrefs(service, user.id)
    const prompt = buildAerobicTrendPrompt({
      units:            displayUnits,
      earlierMonth:     first.shortLabel,
      nowMonth:         last.shortLabel,
      earlierHr:        first.avgHr ?? 0,
      nowHr:            last.avgHr ?? 0,
      hrDeltaBpm:       trend.hrDeltaBpm ?? 0,
      anchorDistanceKm: trend.distanceKm,
      avgPaceSecPerKm:  last.avgPaceSecPerKm,
    })

    try {
      const aiRes = await callAnthropic({
        surface:   'trend',
        model:     ANTHROPIC_MODEL,
        maxTokens: 120,
        messages:  [{ role: 'user', content: prompt }],
        userId:    user.id,
      })
      if (aiRes.ok) {
        gloss = aiRes.text.trim() || undefined
      }
    } catch {
      // Silent fallback per ADR-006 — return trend without gloss
    }
  }

  return NextResponse.json({ trend, readiness, easyCostMoment, ...(gloss ? { gloss } : {}) })
}
