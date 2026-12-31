/**
 * POST /api/post-run-reframe
 *
 * The post-run reframe surface (POST-RUN-REFRAME-01).
 *
 * Body: { week_n: number, session_day: string, user_note: string }
 * Auth: paid/trial only (post_run_reframe gate).
 * Model: ANTHROPIC_MODEL_DEEP (Sonnet) — reframe-with-cohort-and-trend reasoning.
 *
 * Flow:
 *   1. Auth + tier check
 *   2. Validate body, sanitise user_note
 *   3. Load plan, settings, session_completion, run_analysis in parallel
 *   4. Detect reframe tier (A/B/C) via detectReframeTier
 *   5. Branch on tier → fetch the appropriate evidence
 *   6. Build prompt via buildSessionReframePrompt
 *   7. Call Sonnet
 *   8. Reject cheerleader outputs (matching daily-coach-note pattern)
 *   9. Persist to session_reflections + return
 *
 * Risk-gate wiring (Step 4) will sit between steps 4 and 5 — if overload
 * flags fire, the route returns a silenced response without calling the LLM.
 */

import { readPlanJson } from '@/lib/plan'
import {
  findWeekByN,
  weekIndexOfN,
  isFatigueTag,
  COHORT_SIMILARITY,
  REFRAME_RISK,
  REFRAME_TIER,
  FATIGUE_HIGH_TAGS,
  coachingSessionType,
  prescribedHrBand,
  TREND_SERIES,
} from '@/lib/engine'
import { getUserFromRequest } from '@/lib/supabase/getUserFromRequest'
import { guardAiRequest } from '@/lib/ai/guardAiRequest'
import { NextRequest, NextResponse } from 'next/server'
import { getUserTier } from '@/lib/trial'
import { isFeatureAllowed } from '@/lib/featureAccess'
import { hasFastFinish } from '@/lib/analysis/sessionWords'
import { riseIsPlanned } from '@/lib/analysis/plannedRise'
import { buildSessionReframePrompt, REFRAME_PROMPT_VERSION } from '@/lib/ai/prompts/sessionReframe'
import { buildAthleteContext } from '@/lib/ai/prompts/athleteContext'
import { detectReframeTier } from '@/lib/supabase/detectReframeTier'
import { assessReframeRiskGate, type CoachingFlag, type FatigueTag } from '@/lib/analysis/reframeRiskGate'
import { resolveAvgHr } from '@/lib/analysis/resolveAvgHr'
import { inferLimiter } from '@/lib/analysis/limiter'
import { raceInjuryFlagged } from '@/lib/analysis/raceNarrative'
import { resolveRunnerName } from '@/lib/analysis/nameToken'

/**
 * REFRAME-NOTE-LOSS-01 — THE SINGLE OWNER OF "write the runner's reflection down".
 *
 * ⚠️ WHY THIS EXISTS AND WHY IT IS NOT THREE UPSERTS. This route wrote the SAME
 * row shape from two places and forgot it entirely in a third. The silenced path
 * carried the principle in a comment — *"the runner's note is sacred even when we
 * don't reframe"* — and the branch a few hundred lines below returned before
 * reaching its upsert, so on any AI failure the runner's own writing was thrown
 * away. Same route, same table, same field, opposite behaviour.
 *
 * Adding a third copy to fix it would be D-16. One owner, three callers.
 *
 * ⚠️ `reframe_text: null` + `reframe_silenced: false` is the FAILED state and is
 * distinguishable from the SILENCED state (`reframe_silenced: true`) and the
 * SUCCESS state (`reframe_text` set). No migration: the columns already carry it.
 */
async function persistReflection(
  // Was a structural `{ from: … upsert … }` shape, which is why all three call sites
  // pass `service as never`. The write is `writeLiveRow`'s now, so the real client type
  // is what this takes.
  service: SupabaseClient,
  row: {
    userId: string
    weekN: number
    sessionDay: string
    userNote: string
    dataTier: string
    reframeText: string | null
    silenced: boolean
    silencedReason?: string | null
  },
): Promise<void> {
  // 🔴 WEEKLY-REPORT-SUPERSEDED-WRITE-01 — this was
  // `.upsert(…, { onConflict: 'user_id,week_n,session_day' })`, COMPLETION-TOMBSTONE-01's
  // twin. `week_n` is a WITHIN-PLAN coordinate (ADR-013), so a new plan restarts at 1 and
  // the upsert updated the PREVIOUS plan's row in place, inheriting its `superseded_at`
  // while every reader filters it out. Measured 2026-11-02: this table holds 8 superseded
  // rows and ZERO live ones, so the next reflection on a re-used (week, day) was the one
  // that would have been lost.
  const written = await writeLiveRow(
    service,
    'session_reflections',
    { user_id: row.userId, week_n: row.weekN, session_day: row.sessionDay },
    {
      user_id:                 row.userId,
      week_n:                  row.weekN,
      session_day:             row.sessionDay,
      note_text:               row.userNote,
      note_source:             'text',
      reframe_text:            row.reframeText,
      reframe_data_tier:       row.dataTier,
      reframe_model:           ANTHROPIC_MODEL_DEEP,
      reframe_prompt_version:  REFRAME_PROMPT_VERSION,
      reframe_silenced:        row.silenced,
      ...(row.silencedReason != null ? { reframe_silenced_reason: row.silencedReason } : {}),
      reframe_generated_at:    new Date().toISOString(),
      updated_at:              new Date().toISOString(),
    },
  )
  // Persist failure is logged, never thrown: the runner already has their words
  // on screen and a 500 here would lose them a second time.
  if (!written.ok) console.warn('[post-run-reframe] persist failed', written.reason, written.message)
}
import type { SupabaseClient } from '@supabase/supabase-js'
import { createUserScopedClient } from '@/lib/supabase/userScopedClient'
import { writeLiveRow } from '@/lib/supabase/liveRowWrite'
import { fetchRunHistory } from '@/lib/supabase/fetchRunHistory'
import {
  findSimilarRuns,
  summariseCohort,
  pickWindowDays,
  buildHrTrendSeries,
} from '@/lib/analysis/runHistory'
import { computeHrStreamSummary } from '@/lib/analysis/streamAnalysis'
import { computePaceFadeSummary, type StravaSplitMetric } from '@/lib/analysis/paceAnalysis'
import { ANTHROPIC_MODEL_DEEP } from '@/lib/ai/models'
import { callAnthropic } from '@/lib/ai/callAnthropic'
import type { Plan, Session } from '@/types/plan'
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

const DAY_NAME: Record<string, string> = {
  mon: 'Monday',    tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday',
  fri: 'Friday',    sat: 'Saturday', sun: 'Sunday',
  monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday', thursday: 'Thursday',
  friday: 'Friday', saturday: 'Saturday', sunday: 'Sunday',
}

// Cheerleader words — silent rejection. Mirrors daily-coach-note pattern.
const BAD_OUTPUT_RE = /\b(amazing|crushing|smash|beast mode|you['']ve got this|crushed|don['']t give up)\b/i

export async function POST(req: NextRequest) {
  const user = await getUserFromRequest(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const tier = await getUserTier(user.id)
  if (!isFeatureAllowed('post_run_reframe', tier)) {
    return NextResponse.json({ error: 'Subscription required' }, { status: 403 })
  }

  const guard = await guardAiRequest(req, user.id, 'post-run-reframe')
  if (!guard.ok) return guard.response
  const body = guard.body as
    | { week_n?: number; session_day?: string; user_note?: string }
    | null
  if (!body || typeof body.week_n !== 'number' || !body.session_day || !body.user_note) {
    return NextResponse.json({ error: 'week_n, session_day, user_note required' }, { status: 422 })
  }

  const userNote = body.user_note.trim().slice(0, REFRAME_TIER.USER_NOTE_MAX_CHARS)
  if (!userNote) {
    return NextResponse.json({ error: 'user_note empty after trim' }, { status: 422 })
  }

  const userId = user.id
  const weekN = body.week_n
  const sessionDay = body.session_day

  // SEC-08 — user-scoped (JWT) client, not the service role. Queries run as the
  // user, so RLS backstops the .eq(user_id) filters rather than the filter being
  // the only thing between one runner's data and another's. Every table touched
  // here is policy-covered; enforced on every build by rlsCoverage.test.ts.
  const service = createUserScopedClient(req)
  if (!service) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Parallel: plan, settings, completion, analysis (if linked), tier
  const [planRes, settingsRes, completionRes, analysisRes, tierResult] = await Promise.all([
    readPlanJson(service, userId),
    service.from('user_settings').select('first_name, resting_hr, max_hr').eq('id', userId).maybeSingle(),
    service
      .from('session_completions')
      .select('rpe, fatigue_tag, avg_hr, coaching_flag, strava_activity_id, apple_health_uuid, strava_activity_km, updated_at')
      .eq('user_id', userId)
      .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
      .eq('week_n', weekN)
      .eq('session_day', sessionDay)
      .maybeSingle(),
    service
      .from('run_analysis')
      .select('hr_in_zone_pct, hr_above_ceiling_pct, hr_below_floor_pct, verdict')
      .eq('user_id', userId)
      .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
      .eq('week_n', weekN)
      .eq('session_day', sessionDay)
      .maybeSingle(),
    detectReframeTier(service, userId),
  ])

  // PLANS-SINGLE-NOT-MAYBE-01 — a failed READ is not "no plan": answering that would be false.
  if (planRes.error) return NextResponse.json({ error: 'Could not load your plan' }, { status: 500 })
  const plan = planRes.plan as Plan | null
  if (!plan || !plan.weeks.length) {
    return NextResponse.json({ error: 'No plan found' }, { status: 404 })
  }
  // ADJUST-WEEK-COORD-01 — `week_n` is a key; look the week up by it, never by position.
  const week = findWeekByN(plan.weeks, weekN) as { sessions?: Record<string, Session>; phase?: string } | undefined
  const session = (week?.sessions?.[sessionDay] ?? null) as Session | null
  if (!session) {
    return NextResponse.json({ error: 'Session not found in plan' }, { status: 404 })
  }

  const completion = completionRes.data
  const analysis = analysisRes.data
  const dataTier = tierResult.tier

  // Build session execution snapshot — what just happened
  const rpe = completion?.rpe ?? null
  const fatigueTag = completion?.fatigue_tag ?? null
  const actualDistKm = completion?.strava_activity_km ?? null
  // SESSION-COMPLETION-AVG-HR-STALE-01 — the completion's copy is null for a run linked before its HR arrived; the
  // activity row below fills it (`resolveAvgHr`). Reassigned after that read.
  let actualAvgHr = completion?.avg_hr ?? null
  const hrInZonePct = analysis?.hr_in_zone_pct != null ? Number(analysis.hr_in_zone_pct) : null
  const hrAboveCeilingPct = analysis?.hr_above_ceiling_pct != null ? Number(analysis.hr_above_ceiling_pct) : null
  const hrBelowFloorPct = analysis?.hr_below_floor_pct != null ? Number(analysis.hr_below_floor_pct) : null

  // ── Environmental context — temperature + per-km splits from the matched activity ──
  // Available on Strava-sourced rows. Null on HealthKit, manual, and
  // pre-migration Strava activities. Fetched unconditionally — these
  // signals aren't gated by Tier A.
  let tempC: number | null = null
  let paceFadeSummary = null
  if (completion?.strava_activity_id || completion?.apple_health_uuid) {
    try {
      const filterCol = completion.strava_activity_id ? 'strava_activity_id' : 'apple_health_uuid'
      const filterVal = completion.strava_activity_id ?? completion.apple_health_uuid
      const { data: actRow } = await service
        .from('strava_activities')
        .select('avg_temp_c, splits_metric, avg_hr')
        .eq('user_id', userId)
        .eq(filterCol, filterVal)
        .maybeSingle()
      tempC = actRow?.avg_temp_c != null ? Number(actRow.avg_temp_c) : null
      actualAvgHr = resolveAvgHr(completion?.avg_hr, actRow?.avg_hr as number | null | undefined)
      paceFadeSummary = computePaceFadeSummary(
        actRow?.splits_metric as StravaSplitMetric[] | null,
      )
    } catch (err) {
      console.warn('[post-run-reframe] temp/splits fetch failed', err)
    }
  }

  // ── Tier A evidence: cohort + stream + previousSimilar ─────────────────
  let cohortContext = null
  let streamSummary = null
  let trendSeries = null
  let previousSimilarSession = null

  if (dataTier === 'A') {
    try {
      const fullHistory = await fetchRunHistory(service, userId, COHORT_SIMILARITY.WINDOW_DAYS_DEFAULT)
      const sixMonthsAgo = new Date()
      sixMonthsAgo.setDate(sixMonthsAgo.getDate() - COHORT_SIMILARITY.WINDOW_DAYS_DENSE)
      const recentCount = fullHistory.filter(r => r.startDate >= sixMonthsAgo).length
      const window = pickWindowDays(recentCount)
      const cohort = window === COHORT_SIMILARITY.WINDOW_DAYS_DENSE
        ? fullHistory.filter(r => r.startDate >= sixMonthsAgo)
        : fullHistory
      if (actualDistKm != null && actualAvgHr != null) {
        // Exclude the matched activity by start_date when known
        const excludeDate = completion?.updated_at ? new Date(completion.updated_at) : new Date(0)
        const similar = findSimilarRuns(cohort, { distanceKm: actualDistKm, avgHr: actualAvgHr }, excludeDate)
        if (similar.length >= COHORT_SIMILARITY.MIN_COHORT_SIZE) {
          cohortContext = summariseCohort(similar)
        }
      }

      // Multi-month trend (AI-DEPTH-03) — same-effort runs at this distance
      // bucketed by month. Returns null when below the threshold gates.
      if (actualDistKm != null) {
        trendSeries = buildHrTrendSeries(
          fullHistory,
          { sessionType: coachingSessionType(session), distanceKm: actualDistKm },
          TREND_SERIES.DEFAULT_WINDOW_MONTHS,
        )
      }
    } catch (err) {
      console.warn('[post-run-reframe] cohort/trend lookup failed', err)
    }

    // Stream summary — only available on HealthKit-sourced activities
    if (completion?.apple_health_uuid) {
      try {
        const { data: act } = await service
          .from('strava_activities')
          .select('raw_payload, moving_time_s')
          .eq('user_id', userId)
          .eq('apple_health_uuid', completion.apple_health_uuid)
          .maybeSingle()
        const samples = (act?.raw_payload as { hrSamples?: Array<{ valueBpm: number; timestamp: string }> } | null)?.hrSamples
        streamSummary = computeHrStreamSummary(samples ?? null, act?.moving_time_s ?? 0)
      } catch (err) {
        console.warn('[post-run-reframe] stream summary failed', err)
      }
    }

    // Previous similar session — walk recent run_analysis for the same session type
    try {
      const { data: priorRows } = await service
        .from('run_analysis')
        .select('week_n, session_day, verdict, hr_in_zone_pct, created_at')
        .eq('user_id', userId)
        .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
        .order('created_at', { ascending: false })
        .limit(REFRAME_TIER.PREVIOUS_SIMILAR_SCAN_ROWS)
      for (const row of priorRows ?? []) {
        if (row.week_n === weekN && row.session_day === sessionDay) continue
        const priorWeek = findWeekByN(plan.weeks, row.week_n as number) as { sessions?: Record<string, Session> } | undefined
        const priorSession = priorWeek?.sessions?.[row.session_day as string]
        // §58 role axis: a long run compares against long runs, not against every
        // `type: 'easy'` session. The generator models long runs as easy, so raw
        // `.type` equality pooled a 2h long run with a 30-min shakeout.
        if (!priorSession || coachingSessionType(priorSession) !== coachingSessionType(session) || hasFastFinish(priorSession)) continue
        const createdMs = new Date(row.created_at as string).getTime()
        const daysAgo = Math.max(1, Math.round((Date.now() - createdMs) / 86_400_000))
        previousSimilarSession = {
          dayLabel: DAY_NAME[row.session_day as string] ?? (row.session_day as string),
          daysAgo,
          verdict: (row.verdict as string | null) ?? null,
          hrInZonePct: row.hr_in_zone_pct != null ? Number(row.hr_in_zone_pct) : null,
        }
        break
      }
    } catch (err) {
      console.warn('[post-run-reframe] previousSimilar lookup failed', err)
    }
  }

  // ── Tier B evidence: plan completion + RPE pattern + previousSimilar ───
  let planCompletion = null
  let recentRpePattern = null

  if (dataTier === 'B' || dataTier === 'A') {
    // Two different windows, deliberately. The RPE cohort is role-filtered (§58)
    // so it needs the wider window to stay above its sample floor; the completion
    // ratio must stay on the 4-week window its `scheduled` count is derived from,
    // or an 8-week `completed` gets divided by a 4-week `scheduled`.
    const rpeWindowStart = new Date()
    rpeWindowStart.setDate(rpeWindowStart.getDate() - REFRAME_TIER.RPE_PATTERN_WINDOW_DAYS)
    const completionWindowStart = new Date()
    completionWindowStart.setDate(completionWindowStart.getDate() - REFRAME_TIER.TIER_B_WINDOW_DAYS)
    try {
      const { data: recent } = await service
        .from('session_completions')
        .select('week_n, session_day, status, rpe, updated_at')
        .eq('user_id', userId)
        .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
        .gte('updated_at', rpeWindowStart.toISOString())
      const completionsList = recent ?? []
      const completionWindowMs = completionWindowStart.getTime()
      const completedCount = completionsList.filter(
        c => c.status === 'complete' &&
          new Date(c.updated_at as string).getTime() >= completionWindowMs
      ).length

      // Scheduled count = sessions in the last 4 plan weeks (approx — counts non-rest days)
      // ADJUST-WEEK-COORD-01 — the INDEX of the week keyed `weekN`, not `weekN - 1`.
      const currentWeekIdx = weekIndexOfN(plan.weeks, weekN)
      const startIdx = Math.max(0, currentWeekIdx - 3)
      let scheduledCount = 0
      for (let i = startIdx; i <= currentWeekIdx; i++) {
        const w = plan.weeks[i] as { sessions?: Record<string, Session> } | undefined
        if (!w?.sessions) continue
        for (const s of Object.values(w.sessions)) {
          if (s && s.type !== 'rest') scheduledCount++
        }
      }
      if (scheduledCount > 0) {
        planCompletion = {
          completed: completedCount,
          scheduled: scheduledCount,
          windowWeeks: 4,
        }
      }

      // RPE pattern for the same COACHING ROLE — §58 third axis. The label on this
      // object has always said `coachingSessionType(session)` ("long"), so filtering
      // by raw `.type` printed "your long runs" over a pool of short easy runs.
      // Cohort label and cohort pool must agree (§60).
      const sessionRole = coachingSessionType(session)
      const sameRoleRpes: Array<{ rpe: number; ms: number }> = []
      for (const c of completionsList) {
        if (c.rpe == null) continue
        const w = findWeekByN(plan.weeks, c.week_n as number) as { sessions?: Record<string, Session> } | undefined
        const s = w?.sessions?.[c.session_day as string]
        // A planned faster finish is harder by design: pooled in, it reads as fatigue building up.
        if (!s || coachingSessionType(s) !== sessionRole || hasFastFinish(s)) continue
        sameRoleRpes.push({
          rpe: Number(c.rpe),
          ms: new Date(c.updated_at as string).getTime(),
        })
      }
      if (sameRoleRpes.length >= REFRAME_TIER.RPE_PATTERN_MIN_SAMPLES) {
        sameRoleRpes.sort((a, b) => a.ms - b.ms)
        const half = Math.floor(sameRoleRpes.length / 2)
        const earlier = sameRoleRpes.slice(0, half)
        const recent2 = sameRoleRpes.slice(-half)
        const earlierAvg = earlier.reduce((s, x) => s + x.rpe, 0) / earlier.length
        const recentAvg = recent2.reduce((s, x) => s + x.rpe, 0) / recent2.length
        recentRpePattern = {
          sessionType: sessionRole,
          recentAvg,
          earlierAvg,
          windowWeeks: Math.round(REFRAME_TIER.RPE_PATTERN_WINDOW_DAYS / 7),
        }
      }
    } catch (err) {
      console.warn('[post-run-reframe] tier-B evidence failed', err)
    }
  }

  // ── Tier C evidence: phase + sessions logged ───────────────────────────
  const phasePosition = week?.phase
    ? {
        phase: week.phase,
        weekInPhase: 1, // approximation — full phase math is in CoachingPrinciples §phases
        totalWeeksInPhase: plan.weeks.filter(w => (w as { phase?: string }).phase === week.phase).length,
      }
    : null

  let totalSessionsLogged: number | null = null
  try {
    const { count } = await service
      .from('session_completions')
      .select('week_n', { count: 'exact', head: true })
      .eq('user_id', userId)
      .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
      .eq('status', 'complete')
    totalSessionsLogged = count ?? null
  } catch {
    // best-effort
  }

  // ── Risk gate — silence the reframe if overload signals fire ──────────
  // Reframe-positive against a risk signal is harm. brand.md § Reframe Voice.
  let recentFatigueTags: FatigueTag[] = []
  let recentCompletionFlags: CoachingFlag[] = []
  try {
    const { data: recentRows } = await service
      .from('session_completions')
      .select('fatigue_tag, coaching_flag, updated_at')
      .eq('user_id', userId)
      .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
      .not('updated_at', 'is', null)
      .order('updated_at', { ascending: false })
      .limit(REFRAME_RISK.REPEATED_OVERLOAD_WINDOW)
    recentFatigueTags = (recentRows ?? [])
      .map(r => r.fatigue_tag as FatigueTag | null)
      .filter(isFatigueTag)
    recentCompletionFlags = (recentRows ?? [])
      .map(r => r.coaching_flag as CoachingFlag | null)
      .filter((f): f is CoachingFlag => f === 'ok' || f === 'watch' || f === 'flag')
  } catch (err) {
    console.warn('[post-run-reframe] risk-gate context fetch failed', err)
  }

  const riskOutcome = assessReframeRiskGate({
    currentSessionFlag: (completion?.coaching_flag as CoachingFlag | null) ?? null,
    recentCompletionFlags,
    recentFatigueTags,
    riseIsPlanned: riseIsPlanned(session),
    hrDriftBpm: streamSummary?.hrDriftBpm ?? null,
    hrDriftPct: streamSummary?.hrDriftPct ?? null,
  })

  if (riskOutcome.silenced) {
    // Persist a silenced row — the runner's note is sacred even when we
    // don't reframe. The warning message is what the UI shows.
    await persistReflection(service, {
      userId, weekN, sessionDay, userNote, dataTier,
      reframeText: null, silenced: true, silencedReason: riskOutcome.reason,
    })

    return NextResponse.json({
      reframe: null,
      tier: dataTier,
      silenced: true,
      silencedReason: riskOutcome.reason,
      silencedMessage: riskOutcome.message,
      fallback: false,
    }, { status: 200 })
  }

  // ── Limiter hypothesis (deterministic) ────────────────────────────────
  // Reuse risk-gate fatigue array — same window (last 5), same definition
  // of "high fatigue". Avoids a redundant query.
  const recentHighFatigueCount = recentFatigueTags
    .filter((t) => (FATIGUE_HIGH_TAGS as readonly string[]).includes(t))
    .length
  // §84 — the prescription, not the type. `prescribedHrCeiling` reaches exactly one branch of
  // `inferLimiter` (heat), whose `reasoning` is fed verbatim into the AI prompt; reading the
  // type gave a VO2max session the Zone 3 ceiling, so a runner holding their prescribed Z4–5
  // band in warm weather could be told their HR was "above the ceiling" when it was exactly
  // where the plan put it (EFFORT-GOVERNED-HR-DISPLAY-01).
  const liveBand = prescribedHrBand(
    session as { type?: string; zone?: string | null },
    settingsRes.data?.resting_hr ?? null,
    settingsRes.data?.max_hr ?? null,
  )
  // RACE-DEBRIEF-02 — the runner's own race account (race week only). Feeds the
  // reframe's race override and the limiter's injury silence guard (§71.3).
  const raceResult = (week as any)?.result_embedded ?? null

const { units: displayUnits } = await getUserDisplayPrefs(service, userId)  // UNITS-DURATION-01 — hoisted ABOVE inferLimiter: `reasoning` is fed
  // verbatim into the AI prompt, so it is a display surface and needs the
  // reader's units. It was already being read here, just LATER.
    const limiter = inferLimiter({
    units: displayUnits,
    sessionType:            coachingSessionType(session),
    actualAvgHr,
    prescribedHrCeiling:    liveBand?.hi ?? null,
    hrAboveCeilingPct,
    hrBelowFloorPct,
    riseIsPlanned:          riseIsPlanned(session),
    streamSummary,
    paceFadeSummary,
    tempC,
    rpe,
    fatigueTag,
    recentHighFatigueCount,
    actualDistKm,
    plannedDistKm:          (session as any).distance_km ?? null,
    injuryFlagged:          raceInjuryFlagged(raceResult),
  })

  // ── Build prompt + call Sonnet ────────────────────────────────────────
  // FMT-01 — render distances/paces in the reader's unit (INV-PREF-001).
  const prompt = buildSessionReframePrompt({
    units: displayUnits,
    userNote,
    tier: dataTier,
    session,
    weekN,
    plan,
    rpe,
    fatigueTag,
    actualDistKm,
    actualAvgHr,
    hrInZonePct,
    hrAboveCeilingPct,
    hrBelowFloorPct,
    cohortContext,
    streamSummary,
    trendSeries,
    planCompletion,
    recentRpePattern,
    previousSimilarSession,
    phasePosition,
    totalSessionsLogged,
    athleteContext: buildAthleteContext({ plan }),
    firstName: settingsRes.data?.first_name ?? null,
    tempC,
    limiter,
    paceFadeSummary,
    raceResult,
  })

  let reframeText: string | null = null
  try {
    const aiRes = await callAnthropic({
      surface:   'post-run-reframe',
      model:     ANTHROPIC_MODEL_DEEP,
      maxTokens: 300,
      messages:  [{ role: 'user', content: prompt }],
      userId:    userId,
    })
    if (aiRes.ok) {
      const raw = aiRes.text.trim()
      const cleaned = raw.replace(/^["']|["']$/g, '').trim()
      if (cleaned && !BAD_OUTPUT_RE.test(cleaned)) {
        // ENRICH-PII-MINIMISE-01 — the model wrote a token, not the name.
        reframeText = resolveRunnerName(cleaned, settingsRes.data?.first_name ?? null)
      }
    }
  } catch (err) {
    console.warn('[post-run-reframe] AI call failed', err)
  }

  // REFRAME-NOTE-LOSS-01 — PERSIST BEFORE RETURNING. This early return used to
  // sit above the only upsert in the function, so every path that left
  // `reframeText` null discarded what the runner had written.
  //
  // ⚠️ THREE WAYS IT GOES NULL AND ONLY TWO ARE OUTAGES: `!aiRes.ok` (credit,
  // rate limit, API error), `fetch` throwing (network), and — the one that is
  // not an outage — `BAD_OUTPUT_RE` rejecting a cheerleading answer we were
  // billed for. In that third case the model replied, we paid, we binned it, and
  // we also binned the runner's reflection.
  if (!reframeText) {
    await persistReflection(service, {
      userId, weekN, sessionDay, userNote, dataTier,
      reframeText: null, silenced: false,
    })
    return NextResponse.json({ reframe: null, tier: dataTier, fallback: true }, { status: 200 })
  }

  // Persist
  await persistReflection(service, {
    userId, weekN, sessionDay, userNote, dataTier,
    reframeText, silenced: false,
  })

  return NextResponse.json({ reframe: reframeText, tier: dataTier, fallback: false }, { status: 200 })
}
