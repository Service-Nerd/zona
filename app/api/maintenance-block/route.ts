// POST /api/maintenance-block
// FREE — plan structure generation; AI voice enrichment is PAID (maintenance_coaching gate).
//
// Called by DashboardClient when isPlanComplete + result_embedded + no maintenance weeks.
// Idempotent: a second call returns the existing plan unchanged if maintenance weeks exist.
//
// Body: { intent?: 'rest' | 'tick_over' | 'stay_sharp' } — optional; Layer 5's fallback, used only when the race
//       result carries no `maintenance_intent`. Everything else is derived from the plan + user settings.
// Returns: { plan: Plan, weeks_added: number } | { plan: Plan, skipped: true }

import { NextRequest, NextResponse } from 'next/server'
import { getUserFromRequest } from '@/lib/supabase/getUserFromRequest'
import { enforceAiRateLimit } from '@/lib/ai/guardAiRequest'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { fetchPlanWithVersion, savePlanForUser } from '@/lib/plan'
import { createMaintenancePlan, maintenanceHandoffBlocked, READINESS, storedPlanHadZones, stripZonesWithoutAMax } from '@/lib/engine'
import { enrichMaintenanceBlock } from '@/lib/ai/enrichMaintenance'
import { computeReadiness, type DailyHealthSample } from '@/lib/analysis/readinessBaseline'
import { getUserTier } from '@/lib/trial'
import { isFeatureAllowed } from '@/lib/featureAccess'
import type { Plan } from '@/types/plan'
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

export async function POST(req: NextRequest) {
  const serviceClient = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )

  const user = await getUserFromRequest(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const limited = await enforceAiRateLimit(user.id, 'maintenance-block')
  if (limited) return limited

  // ── 1. Fetch plan via service client (native auth — Bearer token) ─────────────
  const { data: settings } = await serviceClient
    .from('user_settings')
    .select('gist_url, plan_json')
    .eq('id', user.id)
    .single()

  // ARCH-ENG-016 — read the version with the plan so the save can compare-and-set.
  const { plan, version: planVersion } = await fetchPlanWithVersion(user.id, serviceClient, {
    gistUrl:        settings?.gist_url,
    legacyPlanJson: settings?.plan_json as Plan | null,
  })
  if (!plan || plan.weeks.length === 0) {
    return NextResponse.json({ error: 'No plan found' }, { status: 404 })
  }

  // ── 2. Trigger checks, before any read they would waste (idempotency; a race week with a result) ──
  const blocked = maintenanceHandoffBlocked(plan)
  if (blocked === 'already_maintained') return NextResponse.json({ plan, skipped: true })
  if (blocked === 'no_race_week') return NextResponse.json({ error: 'No race week found' }, { status: 400 })
  if (blocked === 'no_result') return NextResponse.json({ error: 'Race result not yet logged' }, { status: 400 })

  // ── 3. Person & circumstance I/O (§75 Layers 3 and 4) ──────────────────────
  // The engine derives the rest from the plan (ADR-027 B4b: `createMaintenancePlan`).
  const { data: completions } = await serviceClient
    .from('session_completions')
    .select('rpe, fatigue_tag, week_n, session_day, status')
    .eq('user_id', user.id)
    .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only

  // Layer 4 — are RHR/HRV still off baseline right now? (health optional — silent degrade)
  let recoverySuppressed = false
  try {
    const since = new Date()
    since.setDate(since.getDate() - (READINESS.BASELINE_WINDOW_DAYS + 1))
    const { data: samples } = await serviceClient
      .from('health_daily_samples')
      .select('sample_date, rhr_bpm, hrv_ms, sleep_hours')
      .eq('user_id', user.id)
      .gte('sample_date', since.toISOString().slice(0, 10))
      .order('sample_date', { ascending: false })
    const todayStr = new Date().toISOString().slice(0, 10)
    const today = (samples ?? []).find((s: any) => s.sample_date === todayStr)
      ?? { rhr_bpm: null, hrv_ms: null, sleep_hours: null }
    const baseline: DailyHealthSample[] = (samples ?? [])
      .filter((s: any) => s.sample_date !== todayStr)
      .map((s: any) => ({ sampleDate: s.sample_date, rhrBpm: s.rhr_bpm, hrvMs: s.hrv_ms, sleepHours: s.sleep_hours }))
    const readiness = computeReadiness(baseline, {
      rhrBpm: today.rhr_bpm, hrvMs: today.hrv_ms, sleepHours: today.sleep_hours, sleepStages: null,
    })
    recoverySuppressed = readiness.hasBaseline && (readiness.isElevatedRHR || readiness.isLowHRV)
  } catch { /* health data optional — neutral when absent */ }

  // Layer 5's fallback — the POST body's intent, read only when the race result carries none.
  const body = await req.json().catch(() => ({} as any))

  // ── 4. The handoff (ARCH-ENG-012 `create`): idempotency, trigger, §75, the new plan ──
  let handoff
  try {
    handoff = createMaintenancePlan({
      plan, completions: completions ?? [], recoverySuppressed, requestedIntent: body?.intent, now: new Date(),
    })
  } catch (err) {
    console.error('[maintenance-block] generation failed:', err)
    return NextResponse.json({ error: 'Maintenance block generation failed' }, { status: 500 })
  }
  if (!handoff.ok) {
    if (handoff.reason === 'already_maintained') return NextResponse.json({ plan, skipped: true })
    if (handoff.reason === 'no_race_week') return NextResponse.json({ error: 'No race week found' }, { status: 400 })
    return NextResponse.json({ error: 'Race result not yet logged' }, { status: 400 })
  }
  let maintenancePlan: Plan = handoff.plan

  // ── 5. AI voice enrichment (PAID — MAINT-02) ─────────────────────────────────
  // Gated by `maintenance_coaching`. Adds per-session coach_notes + a per-week
  // coach_debrief. Enricher failure is silent — returns rule-engine weeks unchanged
  // (ADR-006 hybrid pattern). Free/expired users keep the rule-engine block as-is.
  const tier = await getUserTier(user.id)
  if (isFeatureAllowed('maintenance_coaching', tier)) {
    // UNITS-PROSE-01 / ADR-015 amendment — the AI layer is a display surface,
    // so the prompt quotes the race distance in the units the runner reads.
    //
    // ⚠️ THE SERVICE CLIENT, DELIBERATELY. The first cut created a
    // `createUserScopedClient` here and `rlsCoverage.test.ts` went red — not on
    // this read, but on a `charity_codes` UPDATE elsewhere in the route, because
    // introducing a JWT client into a service-role route makes every operation
    // in it ambiguous. **Under a JWT client an unpermitted write no-ops
    // SILENTLY.** This route already holds `serviceClient`, the user is already
    // authenticated, and `getUserDisplayPrefs` takes any client — so one client
    // per route is both the safer and the simpler answer.
    const mUnits = (await getUserDisplayPrefs(serviceClient, user.id)).units
    maintenancePlan = {
      ...maintenancePlan,
      weeks: await enrichMaintenanceBlock(maintenancePlan.weeks, {
        raceResult:     handoff.raceResult,
        raceName:       plan.meta.race_name,
        raceDistanceKm: plan.meta.race_distance_km,
        units:          mUnits,
      }, undefined, user.id),
    }
    // ZONE-TEXT-NO-ZONES-01 (code review): the enricher rewrites coach notes after the handoff's strip, and its
    // prompt says "Zone 2". Same decision as the handoff: only where the race plan had no zones.
    if (!storedPlanHadZones(plan)) stripZonesWithoutAMax(maintenancePlan)
  }

  // ── 6. Save: the finished race plan moves to history (`savePlanForUser`'s race-change guard archives it) ──
  try {
    await savePlanForUser(user.id, maintenancePlan, serviceClient, planVersion !== null
      ? { expect_version: planVersion }
      : { unchecked: 'no stored row to compare against (migrate-on-read or first write)' })
  } catch (err) {
    console.error('[maintenance-block] save failed:', err)
    return NextResponse.json({ error: 'Failed to save plan' }, { status: 500 })
  }

  return NextResponse.json({ plan: maintenancePlan, weeks_added: handoff.weeksAdded })
}
