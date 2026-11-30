// POST /api/post-race-reshape
// Auth-gated (paid/trial via dynamic_reshape_r20).
//
// Step 1: run deterministic rule engine → structural reshaped plan
// Step 2: run Sonnet enricher → per-session coach notes + summary (silent fallback)
// Step 3: save to post_race_reshapes with status: pending
// Step 4: return preview (user must confirm before plan is updated)
//
// Body: { race_result: RaceResult, race_week_n: number }
// Returns: { reshape_id, summary, weeks_affected, sessions_modified, preview_weeks }

import { NextRequest, NextResponse } from 'next/server'
import { getUserFromRequest } from '@/lib/supabase/getUserFromRequest'
import { guardAiRequest } from '@/lib/ai/guardAiRequest'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { getUserTier } from '@/lib/trial'
import { isFeatureAllowed } from '@/lib/plan/canUseFeature'
import { fetchPlanWithVersion, savePlanForUser } from '@/lib/plan'
import { computePostRaceReshape } from '@/lib/coaching/postRaceReshape'
import {
  buildPostRaceReshapePrompt,
  type PostRaceReshapeAIOutput,
} from '@/lib/coaching/prompts/postRaceReshape'
import { ANTHROPIC_MODEL_DEEP } from '@/lib/ai/models'
import { callAnthropic } from '@/lib/ai/callAnthropic'
import type { Plan, RaceResult, Session, Week } from '@/types/plan'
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

const AI_PROMPT_VERSION = '1.0'

export async function POST(req: NextRequest) {
  const serviceClient = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )

  const user = await getUserFromRequest(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const tier = await getUserTier(user.id)
  if (!isFeatureAllowed('dynamic_reshape_r20', tier)) {
    return NextResponse.json({ error: 'Subscription required' }, { status: 403 })
  }

  const guard = await guardAiRequest(req, user.id, 'post-race-reshape')
  if (!guard.ok) return guard.response
  const body = guard.body
  const raceResult: RaceResult = body?.race_result ?? {}
  const raceWeekN: number      = Number(body?.race_week_n)
  // §74 — when false ("keep my plan as-is"), the result is still persisted but
  // NO reshape is proposed (no lingering pending row to resurface on reload).
  // Defaults true for the primary "Log result" path.
  const offerReshape: boolean  = body?.offer_reshape !== false

  if (!raceWeekN || isNaN(raceWeekN)) {
    return NextResponse.json({ error: 'race_week_n required' }, { status: 400 })
  }

  // ── 1. Fetch plan ────────────────────────────────────────────────────────────
  // Read/write the plan via the SERVICE client, not the cookie client: this route
  // authenticates off the Bearer token (getUserFromRequest), but the cookie
  // session doesn't sync to the server on native, so a cookie-bound read hits RLS
  // with no session and returns nothing → false "No plan found". Pass the same
  // gist/legacy fallback the client uses so a missing/un-migrated `plans` row
  // self-heals here instead of 404ing.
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

  // ── 2. Persist the result unconditionally (§74) ───────────────────────────────
  // Logging a race result is a single write that happens on submit, never gated
  // by the optional reshape decision. Save the result-embedded plan now and
  // return it so the client reflects it immediately (goal ladder + debrief).
  const planWithResult = embedRaceResult(plan, raceResult, raceWeekN)
  await savePlanForUser(user.id, planWithResult, serviceClient, planVersion !== null
      ? { expect_version: planVersion }
      : { unchecked: 'no stored row to compare against (migrate-on-read or first write)' })

  // ── 3. Run rule engine (skipped when the user opted to keep their plan) ────────
  const reshapeOutput = offerReshape ? computePostRaceReshape(plan, raceResult, raceWeekN) : null

  if (!reshapeOutput) {
    // No weeks to reshape (final-week race / taper-protected), or the user chose
    // "keep my plan as-is". Result is already saved above.
    return NextResponse.json({ reshape_available: false, reason: 'no_remaining_weeks', plan: planWithResult })
  }

  const {
    reshapedPlan,
    weeksAffected,
    sessionsModified,
    distanceBucket,
    peakWeeklyKm,
    recoveryWindowWeeks,
  } = reshapeOutput

  // ── 3. AI enrichment (silent fallback on failure) ────────────────────────────
  let summaryText: string | null  = null
  let aiModel: string | null      = null
  let enrichedPlan: Plan          = reshapedPlan
  let aiEnrichedAt: string | null = null

  try {
    // FMT-01 — render distances/paces in the reader's unit (INV-PREF-001).
    const { units: displayUnits } = await getUserDisplayPrefs(serviceClient, user.id)
    const prompt = buildPostRaceReshapePrompt({
    units: displayUnits,
      plan,
      result: raceResult,
      raceWeekN,
      weeksAffected,
      distanceBucket,
      peakWeeklyKm,
      reshapedWeeks: reshapedPlan.weeks,
    })

    const aiRes = await callAnthropic({
      surface:   'post-race-reshape',
      model:     ANTHROPIC_MODEL_DEEP,
      maxTokens: 2048,
      messages:  [{ role: 'user', content: prompt }],
      userId:    user.id,
    })

    // Behaviour-preserving. This route never checked `.ok`: a non-2xx produced
    // an error body, an empty `raw`, and a JSON.parse throw into the silent
    // fallback below. Identical outcome, except the failure now leaves a trace.
    const raw = aiRes.ok ? aiRes.text.trim() : ''
    const aiOutput: PostRaceReshapeAIOutput = JSON.parse(raw)

    if (typeof aiOutput?.summary === 'string') {
      summaryText  = aiOutput.summary
      aiModel      = ANTHROPIC_MODEL_DEEP
      aiEnrichedAt = new Date().toISOString()
      enrichedPlan = injectAIEnrichment(reshapedPlan, aiOutput, weeksAffected)
    }
  } catch {
    // Silent fallback — rule-engine shape is sufficient
  }

  // Embed the race result on the race week
  const finalReshapedPlan = embedRaceResult(enrichedPlan, raceResult, raceWeekN)

  // ── 4. Save to post_race_reshapes (pending — user must confirm) ──────────────
  // Supersede any earlier pending rows for this user before inserting. Without
  // this, repeated race-result submissions pile up status='pending' rows; the
  // Today-screen query picks the newest pending and the card re-appears on
  // reload even after the user explicitly dismissed the latest proposal.
  await serviceClient
    .from('post_race_reshapes')
    .update({ status: 'dismissed', dismissed_at: new Date().toISOString() })
    .eq('user_id', user.id)
    .eq('status', 'pending')

  const { data: reshapeRow, error: insertError } = await serviceClient
    .from('post_race_reshapes')
    .insert({
      user_id:             user.id,
      race_week_n:         raceWeekN,
      race_distance_km:    raceResult.distance_km ?? plan.meta.race_distance_km,
      race_result:         raceResult,
      original_plan_json:  plan,
      reshaped_plan_json:  finalReshapedPlan,
      summary_text:        summaryText,
      ai_model:            aiModel,
      ai_prompt_version:   summaryText ? AI_PROMPT_VERSION : null,
      ai_enriched_at:      aiEnrichedAt,
      weeks_affected:      weeksAffected,
      sessions_modified:   sessionsModified,
      recovery_config_key: distanceBucket,
      status:              'pending',
    })
    .select('id')
    .single()

  if (insertError || !reshapeRow) {
    console.error('[post-race-reshape] insert error', insertError)
    return NextResponse.json({ error: 'Failed to save reshape proposal' }, { status: 500 })
  }

  return NextResponse.json({
    reshape_id:             reshapeRow.id,
    reshape_available:      true,
    summary:                summaryText,
    weeks_affected:         weeksAffected,
    sessions_modified:      sessionsModified,
    recovery_window_weeks:  recoveryWindowWeeks,
    distance_bucket:        distanceBucket,
    // §74 — result is already live (saved above); the reshape is the optional
    // layer. Return the result-embedded plan so the client reflects the log now.
    plan: planWithResult,
    // Return only the affected weeks so the client can preview changes
    preview_weeks: finalReshapedPlan.weeks
      .map((w, i) => ({ ...w, _week_n: i + 1 }))
      .filter(w => weeksAffected.includes(w._week_n)),
  })
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Embed the race result into the race week's result_embedded field. */
function embedRaceResult(plan: Plan, result: RaceResult, raceWeekN: number): Plan {
  const weeks = plan.weeks.map((w, i) => {
    if (i + 1 !== raceWeekN) return w
    return { ...w, result_embedded: result }
  })
  return { ...plan, weeks }
}

/** Inject AI-generated coach notes and theme overrides into reshaped plan weeks. */
function injectAIEnrichment(
  plan: Plan,
  aiOutput: PostRaceReshapeAIOutput,
  weeksAffected: number[],
): Plan {
  const weeks = plan.weeks.map((week, i) => {
    const weekN      = i + 1
    if (!weeksAffected.includes(weekN)) return week

    const enrichment = aiOutput.week_enrichments?.find(e => e.week_n === weekN)
    if (!enrichment) return week

    const newSessions = { ...week.sessions }

    for (const note of enrichment.session_notes ?? []) {
      const day     = note.day as keyof Week['sessions']
      const existing = newSessions[day]
      if (!existing) continue

      const rawNotes = note.coach_notes?.slice(0, 3) ?? []
      newSessions[day] = {
        ...existing,
        coach_notes: rawNotes.length > 0
          ? (rawNotes as [string, string?, string?])
          : undefined,
      }
    }

    return {
      ...week,
      theme:    enrichment.theme ?? week.theme,
      sessions: newSessions,
    }
  })

  return { ...plan, weeks }
}
