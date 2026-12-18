import { getUserFromRequest } from '@/lib/supabase/getUserFromRequest'
import { NextRequest, NextResponse } from 'next/server'
import type { BenchmarkInput, Plan } from '@/types/plan'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { getUserTier } from '@/lib/trial'
import { isFeatureAllowed } from '@/lib/featureAccess'
import { fetchPlanWithVersion, savePlanForUser } from '@/lib/plan'
import { getCurrentWeek, adapt, assertPlausibleBenchmark, InputFieldError, localIsoDate } from '@/lib/engine'
import { trialRunDate } from '@/lib/analysis/recalibrationPrompt'

/** BENCHMARK-STAMP-NO-REPRICE-01 — shown by Update Paces as-is (`data.error`). No em dash: a runner reads it. */
const BENCHMARK_UNUSABLE_COPY = 'We could not work out a pace from that result, so nothing changed. Check the time and distance.'

export async function POST(req: NextRequest) {
  try {
    // RECALIBRATE-ZONES-COOKIE-CLIENT-01 (2026-09-25) — SERVICE CLIENT, NOT THE
    // COOKIE CLIENT, and the reason is already written down twice on this route.
    //
    // This endpoint authenticates off the BEARER token (`getUserFromRequest`).
    // `AUTH-BEARER-MISSING-01` (2026-09-18) fixed the CLIENT half of that —
    // `authedFetch` attaches the token because "cookie sync is unreliable on
    // native", and a bare fetch 401'd every paid recalibration. **The SERVER half
    // of the same sentence was never fixed.** The route took the bearer and then
    // read the plan with a cookie-bound client, which on native hits RLS with no
    // session and returns nothing — so a runner who HAS a plan was told
    // "No plan found." We fixed the symptom that had been reported and left the
    // one nobody had hit yet.
    //
    // Confirmed live 2026-09-25: a trial user with exactly one row in `plans` and
    // a NULL `user_settings.plan_json` could not recalibrate at all.
    //
    // `post-race-reshape` carries this fix and this explanation verbatim, and
    // `maintenance-block` and `recalibrate-hr` both use the service client. This
    // was the last plan-fetching route on the cookie client.
    const supabase = createServiceClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    )
    const user = await getUserFromRequest(req)
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const tier = await getUserTier(user.id)
    if (!isFeatureAllowed('dynamic_reshape_r20', tier)) {
      return NextResponse.json({ error: 'Subscription required' }, { status: 403 })
    }

    const { benchmark, recalibration_week_n }: { benchmark: BenchmarkInput; recalibration_week_n?: number } = await req.json()
    if (!benchmark?.type || !benchmark?.distance_km || !benchmark?.time) {
      return NextResponse.json({ error: 'Invalid benchmark input.' }, { status: 422 })
    }

    // BENCHMARK-IMPOSSIBLE-01 (§55, 2026-10-16) — the same gate plan generation runs.
    // A recalibration rewrites every forward pace, so an impossible benchmark here
    // does exactly the damage it does at generation. Answered in the shape the
    // generate route uses for every §55 refusal.
    try {
      assertPlausibleBenchmark(benchmark)
    } catch (e) {
      if (e instanceof InputFieldError) {
        return NextResponse.json({ error: e.message, field: e.field, value: e.value, range: e.range }, { status: 422 })
      }
      throw e
    }

    // Pass the same gist/legacy fallback the client uses, so a missing or
    // un-migrated `plans` row self-heals here instead of 404ing — `post-race-reshape`
    // does the same, for the same reason.
    const { data: settings } = await supabase
      .from('user_settings')
      .select('gist_url, plan_json')
      .eq('id', user.id)
      .single()

    // ARCH-ENG-016 — read the version with the plan so the save can compare-and-set.
    const { plan, version: planVersion } = await fetchPlanWithVersion(user.id, supabase, {
      gistUrl:        settings?.gist_url,
      legacyPlanJson: settings?.plan_json as Plan | null,
    })
    if (!plan.weeks.length) {
      return NextResponse.json({ error: 'No plan found.' }, { status: 404 })
    }

    // RECAL-TRIAL-UNDATED-01 — the in-plan trial arrives undated. Date it from the plan, on this server's clock, so the
    // runner's result reads as the fresh benchmark it is (§10, and the lever on the gap sentence). Never later than
    // today, so it cannot fail the plausibility check above. A benchmark that carries a date, or the runner's word that they
    // do not know it (Update Paces), is left as it was.
    const now = new Date()
    const runDate = !benchmark.benchmark_date && !benchmark.benchmark_date_unknown && recalibration_week_n != null ? trialRunDate(plan, recalibration_week_n, localIsoDate(now)) : null
    const dated: BenchmarkInput = runDate ? { ...benchmark, benchmark_date: runDate } : benchmark

    const currentWeek = getCurrentWeek(plan.weeks)
    const fromWeekN = currentWeek?.n ?? 1

    // ADR-027 B4b — the engine re-prices and stamps `recalibrations_applied` (`adapt`, ARCH-ENG-012).
    // The wall clock is read HERE: the engine reads none (ARCH-ENG-005).
    const recorded = adapt({
      kind: 'benchmark_recorded', plan, benchmark: dated, fromWeekN,
      recalibrationWeekN: recalibration_week_n ?? null, now,
    })
    // BENCHMARK-STAMP-NO-REPRICE-01 — a benchmark that re-prices nothing is refused, not saved: saving it stamped
    // the trial as applied and the prompt never came back. Nothing is written.
    if (!recorded.ok) {
      return NextResponse.json({ error: BENCHMARK_UNUSABLE_COPY, reason: recorded.reason }, { status: 422 })
    }
    const updatedPlan = recorded.plan
    await savePlanForUser(user.id, updatedPlan, supabase, planVersion !== null
      ? { expect_version: planVersion }
      : { unchecked: 'no stored row to compare against (migrate-on-read or first write)' })

    const weeksUpdated = plan.weeks.length - (fromWeekN - 1)
    return NextResponse.json({ plan: updatedPlan, weeks_updated: weeksUpdated })

  } catch (e) {
    console.error('recalibrate-zones error:', e)
    return NextResponse.json({ error: 'Unexpected error' }, { status: 500 })
  }
}
