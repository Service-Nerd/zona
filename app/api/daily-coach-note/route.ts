import { getUserFromRequest } from '@/lib/supabase/getUserFromRequest'
import { resolveRunnerName } from '@/lib/analysis/nameToken'
import { enforceAiRateLimit } from '@/lib/ai/guardAiRequest'
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getUserTier } from '@/lib/trial'
import { strengthSessionOn } from '@/lib/strength-bridge/serverDay'
import { strengthSessionTitle } from '@/lib/strength-bridge/display'
import { isFeatureAllowed } from '@/lib/featureAccess'
import { buildDailyCoachNotePrompt, nailedStreak } from '@/lib/ai/prompts/dailyCoachNote'
import { buildAthleteContext } from '@/lib/ai/prompts/athleteContext'
import { achievementLine } from '@/lib/analysis/goalSequencing'
import {
  zoneForSessionType,
  coachingSessionType,
  isLongRun,
  getCurrentWeekIndex,
  isDateWithinWeek,
  isPlanComplete,
  parseLocalDate,
  findWeekByN,
  getCurrentWeekOrdinal,
  weekNAt,
  resolveEffectiveDay,
  slotForOriginalDay,
  type SessionOverride,
  loadResidualWeekScope,
  SESSION_OVERRIDE_COLUMNS,
} from '@/lib/engine'
import { isVerifiedCompletion } from '@/lib/supabase/completionVerification'
import { readPlanJson } from '@/lib/plan'
import { weeksUntilRace } from '@/lib/format'
import type { Plan } from '@/types/plan'
import { ANTHROPIC_MODEL } from '@/lib/ai/models'
import { callAnthropic } from '@/lib/ai/callAnthropic'
import { recordOpsEvent } from '@/lib/ops/recordOpsEvent'
import { getUserDisplayPrefs } from '@/lib/userPrefs'
import { createUserScopedClient } from '@/lib/supabase/userScopedClient'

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

// GET /api/daily-coach-note?date=YYYY-MM-DD
// Auth-gated (paid/trial). Returns the cached daily note if it exists; else
// generates a new one and caches it. One row per user per local date.
//
// Free users get 403. Tier-divergent UI on the client doesn't even fetch.
//
// Query params:
//   date     — user's local date (YYYY-MM-DD). Defaults to UTC date if missing.
//   force    — true to regenerate today's note even if cached.

const DOW_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
const DOW_OFFSET: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 }
// Strength sessions are excluded from coaching logic until the feature is built out.
const EXCLUDED_SESSION_TYPES = ['strength']
// The stamp alone is not enough: a long run turned into a recovery run after a race still carries it.
const hasFastFinish = (s: any): boolean => !!s && isLongRun(s) && !!s.lr_segment_pace

export async function GET(req: NextRequest) {
  const user = await getUserFromRequest(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const tier = await getUserTier(user.id)
  if (!isFeatureAllowed('activity_intelligence', tier)) {
    return NextResponse.json({ error: 'Subscription required' }, { status: 403 })
  }

  const limited = await enforceAiRateLimit(user.id, 'daily-coach-note')
  if (limited) return limited

  const userId = user.id
  const dateParam = req.nextUrl.searchParams.get('date')
  const noteDate = dateParam ?? new Date().toISOString().slice(0, 10)
  const force    = req.nextUrl.searchParams.get('force') === 'true'

  // SEC-08 — user-scoped (JWT) client, not the service role. Queries run as the
  // user, so RLS backstops the .eq(user_id) filters rather than the filter being
  // the only thing between one runner's data and another's. Every table touched
  // here is policy-covered; enforced on every build by rlsCoverage.test.ts.
  const serviceSupabase = createUserScopedClient(req)
  if (!serviceSupabase) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Cache hit?
  //
  // The `error` here is NOT discardable, and discarding it cost real money.
  // `daily_coach_notes` was absent from production for months — the migration
  // was committed and recorded in the applied-migrations ledger, but never
  // landed — so this read returned `{ data: null, error: <relation does not
  // exist> }` every time. `existing?.content` was falsy, the route regenerated,
  // and the whole thing looked exactly like a cold cache. Every app open by a
  // paid or trial runner paid for a fresh model call.
  //
  // A cache that never hits is invisible by construction. The only way to
  // notice is to make the failure say so.
  if (!force) {
    const { data: existing, error: cacheReadError } = await serviceSupabase
      .from('daily_coach_notes')
      .select('content, generated_at')
      .eq('user_id', userId)
      .eq('note_date', noteDate)
      .maybeSingle()

    if (cacheReadError) {
      console.error('[daily-coach-note] cache read failed', cacheReadError.message)
      await recordOpsEvent('coach_note_cache_unavailable',
        { stage: 'read', message: cacheReadError.message }, userId)
    }

    if (existing?.content) {
      return NextResponse.json({ note: existing.content, cached: true })
    }
  }

  // Build context: plan + last completions + run_analysis + first_name + last weekly report + swap overrides
  const [planRes, settingsRes, completionsRes, analysisRes, lastWeeklyRes, overridesRes] = await Promise.all([
    readPlanJson(serviceSupabase, userId),
    serviceSupabase.from('user_settings').select('first_name, resting_hr, max_hr').eq('id', userId).single(),
    serviceSupabase
      .from('session_completions')
      .select('week_n, session_day, status, rpe, fatigue_tag, avg_hr, updated_at, apple_health_uuid, strava_activity_id')
      .eq('user_id', userId)
      .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
      .order('week_n', { ascending: false })
      .order('updated_at', { ascending: false, nullsFirst: false })
      .limit(8),
    serviceSupabase
      .from('run_analysis')
      .select('week_n, session_day, verdict, hr_above_ceiling_pct, created_at')
      .eq('user_id', userId)
      .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
      .order('created_at', { ascending: false })
      .limit(5),
    // AI-DEPTH-10 — connective tissue. The daily note may reference the
    // most recent weekly report's headline when today's session connects
    // to it (e.g. weekly said "easy ran hot", today is easy → "hold the
    // zone today"). Both fields required — silent-fallback weeks skip.
    serviceSupabase
      .from('weekly_reports')
      .select('headline, body, week_n')
      .eq('user_id', userId)
      .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
      .not('headline', 'is', null)
      .order('week_n', { ascending: false })
      .limit(1)
      .maybeSingle(),
    serviceSupabase.from('session_overrides')
      .select(SESSION_OVERRIDE_COLUMNS)
      .eq('user_id', userId)
      .is('superseded_at', null),   // PLAN-WEEK-COLLISION-01: live plan only
  ])

  // PLANS-SINGLE-NOT-MAYBE-01 — a failed READ is not "no plan": answering that would be false.
  if (planRes.error) return NextResponse.json({ error: 'Could not load your plan' }, { status: 500 })
  const plan = planRes.plan as Plan | null
  if (!plan || plan.weeks.length === 0) {
    return NextResponse.json({ error: 'No plan found' }, { status: 404 })
  }

  const weekIndex = getCurrentWeekIndex(plan.weeks)
  // ADJUST-WEEK-COORD-01 — two numbers, named apart. `weekN` is the KEY (overrides are keyed
  // by `week.n`); `weekOrdinal` is the position the prompt prints as "week 4/11".
  const weekN       = weekNAt(plan.weeks, weekIndex)
  const weekOrdinal = getCurrentWeekOrdinal(plan.weeks)
  const week      = plan.weeks[weekIndex]
  if (!week) return NextResponse.json({ error: 'No current week in plan' }, { status: 404 })

  // Today's session — slot lookup must respect swap/move overrides.
  // Without this, a session moved into today's slot reads as "nothing today".
  const allOverrides: SessionOverride[] = (overridesRes.data as SessionOverride[] | null) ?? []
  const currentWeekOverrides = allOverrides.filter(o => o.week_n === weekN)
  const effectiveWeek = resolveEffectiveDay(week, currentWeekOverrides)
  const dayOfWeek = new Date(noteDate + 'T00:00:00Z').getUTCDay()  // 0=Sun..6=Sat
  const dowKey    = DOW_KEYS[dayOfWeek]
  // getCurrentWeekIndex() pins to the last week once today is past the plan, so
  // a slot lookup would surface a stale session (e.g. the final week's Monday
  // shakeout) days after the plan ended. Only trust today's slot when today is
  // genuinely inside this week's window; otherwise there is no session today.
  const noteDateLocal = parseLocalDate(noteDate)
  const withinWeek    = isDateWithinWeek(week, noteDateLocal)
  const planComplete  = isPlanComplete(plan.weeks, noteDateLocal)
  // Treat strength as a rest day for coaching purposes — feature not yet built out.
  // SESSION-SLOTS-01 — the day's first session leads; a second one (a double, §126) is named to the prompt.
  const todayList = withinWeek ? (effectiveWeek[dowKey] ?? []) : []
  const rawTodaySession = todayList[0]?.session ?? null
  const todaySession = rawTodaySession && !EXCLUDED_SESSION_TYPES.includes(rawTodaySession.type) ? rawTodaySession : null
  const todayDayName = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][dayOfWeek]
  const todayZone = zoneForSessionType(todaySession?.type)
  // STRENGTH-APP-01 (A′) — the strength session today, so a strength day is never called rest.
  const { data: adminRow } = await serviceSupabase.from('user_settings').select('is_admin').eq('id', userId).maybeSingle()
  const strengthToday = await strengthSessionOn(serviceSupabase, userId, noteDate, { isAdmin: adminRow?.is_admin === true, tier })

  const completions = completionsRes.data ?? []

  // Last completed non-strength session — must also reference a session that still exists
  // in the current plan to avoid orphaned completions from old plan versions surfacing.
  const lastCompleted = completions.find((c: any) => {
    if (c.status !== 'complete') return false
    // RESHAPE-FIX-WAVE2B-AUDIT: a bare-stub tap (no RPE / fatigue / avg_hr /
    // activity link) is not a real run — never narrate it as "your last
    // session" (ADR-011 §3b Verified-Completion Rule). Select carries the
    // link ids + rpe/fatigue/avg_hr, so the helper classifies correctly.
    if (!isVerifiedCompletion(c)) return false
    const lcWeekCheck = findWeekByN(plan.weeks, c.week_n) as any
    const lcSessionCheck = lcWeekCheck?.sessions?.[c.session_day]
    if (!lcSessionCheck) return false  // skip completions whose plan session no longer exists
    return !EXCLUDED_SESSION_TYPES.includes(lcSessionCheck.type)
  })

  let lastSession: any = null
  if (lastCompleted) {
    const noteDateMs  = new Date(noteDate + 'T00:00:00Z').getTime()
    const lcWeek      = findWeekByN(plan.weeks, lastCompleted.week_n) as any
    const lcSession   = lcWeek?.sessions?.[lastCompleted.session_day] ?? null

    // Resolve actual run date from the linked activity (Apple Health primary, Strava secondary).
    // Falls back to the planned session date only when the completion has no linked activity.
    let actualRunMs: number | null = null
    if (lastCompleted.apple_health_uuid || lastCompleted.strava_activity_id) {
      const baseQuery = serviceSupabase
        .from('strava_activities')
        .select('start_date')
        .eq('user_id', userId)
      const { data: activity } = lastCompleted.apple_health_uuid
        ? await baseQuery.eq('apple_health_uuid', lastCompleted.apple_health_uuid).maybeSingle()
        : await baseQuery.eq('strava_activity_id', lastCompleted.strava_activity_id).maybeSingle()
      if (activity?.start_date) {
        const activityDayMs = new Date((activity.start_date as string).slice(0, 10) + 'T00:00:00Z').getTime()
        actualRunMs = activityDayMs
      }
    }

    if (actualRunMs == null) {
      // Completions are keyed by original_day; if that session was swapped, the
      // planned calendar date is the new_day slot, not the original.
      const lcWeekOverrides = allOverrides.filter(o => o.week_n === lastCompleted.week_n)
      const effectiveSlot = slotForOriginalDay(lastCompleted.session_day, lcWeekOverrides)
      const weekStart = lcWeek?.date ? new Date(lcWeek.date + 'T00:00:00Z').getTime() : noteDateMs
      const dayOffset = DOW_OFFSET[effectiveSlot] ?? 0
      actualRunMs     = weekStart + dayOffset * 86_400_000
    }

    const daysAgo = Math.max(1, Math.round((noteDateMs - actualRunMs) / 86_400_000))

    // Sessions older than 14 days are not useful coaching context — skip them so a
    // stale completion (e.g. from a Strava re-sync touching an old record) can't
    // surface as "the last session" and produce confusing day-name references.
    if (daysAgo > 14) {
      // leave lastSession null
    } else {
      const lastRunDayName = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][new Date(actualRunMs).getUTCDay()]
      // Match analysis row
      const analysis = (analysisRes.data ?? []).find(
        (a: any) => a.week_n === lastCompleted.week_n && a.session_day === lastCompleted.session_day
      )
      lastSession = {
        daysAgo,
        dayName: lastRunDayName,
        type: lcSession ? coachingSessionType(lcSession) : 'run',
        fastFinish: hasFastFinish(lcSession),
        verdict: analysis?.verdict ?? null,
        hrAboveCeilingPct: analysis?.hr_above_ceiling_pct ?? null,
        rpe: lastCompleted.rpe ?? null,
        fatigueTag: lastCompleted.fatigue_tag ?? null,
      }
    }
  }

  // Fatigue trend — last 3 non-strength tags
  const recentTags = completions
    .filter((c: any) => {
      if (!c.fatigue_tag) return false
      const w = findWeekByN(plan.weeks, c.week_n) as any
      const s = w?.sessions?.[c.session_day]
      return !EXCLUDED_SESSION_TYPES.includes(s?.type)
    })
    .slice(0, 3)
    .map((c: any) => c.fatigue_tag as string)
  const heavyFatigueTrend = recentTags.length >= 3 &&
    recentTags.filter(t => ['Heavy', 'Wrecked', 'Cooked'].includes(t)).length >= 2

  // Consecutive nailed sessions (most recent forward)
  const consecutiveNailed = nailedStreak((analysisRes.data ?? []).map((a: any) => ({
    verdict: a.verdict,
    fastFinish: hasFastFinish((findWeekByN(plan.weeks, a.week_n) as any)?.sessions?.[a.session_day]),
  })))

  // Race + plan context
  const weeksToRace = weeksUntilRace(plan.meta.race_date)

  // §71.2 — when the plan is over and the last session was the goal race, lead
  // the debrief with a deterministic achievement acknowledgement rather than a
  // plan-scoring verdict. Reuses achievementLine (CA-03). RACE-DEBRIEF-02:
  // enrich with the runner's logged result (Week.result_embedded) when present —
  // finish time + outcome make the line specific ("You ran 14:32 …"); it
  // degrades gracefully to "<distance> done. In the book." when no result exists.
  const raceWeekResult = (planComplete && lastSession?.type === 'race' && lastCompleted)
    ? ((findWeekByN(plan.weeks, lastCompleted.week_n) as any)?.result_embedded ?? null)
    : null
  const raceAchievement = (planComplete && lastSession?.type === 'race' && (raceWeekResult?.distance_km || plan.meta.race_distance_km))
    ? achievementLine({
        distanceKm: raceWeekResult?.distance_km ?? plan.meta.race_distance_km,
        finishTime: raceWeekResult?.finish_time ?? null,
        targetTime: (plan.meta as any).target_time ?? null,
        outcome:    raceWeekResult?.outcome ?? null,
      })
    : null

  // FMT-01 — render distances in the reader's unit (INV-PREF-001).
  const { units: displayUnits } = await getUserDisplayPrefs(serviceSupabase, userId)
  const promptInput = {
    units: displayUnits,
    todayDayName,
    // A long run is stored as `type: 'easy'`: `coachingSessionType` is what names it.
    todaySessionType:  todaySession ? coachingSessionType(todaySession) : null,
    todayFastFinish: hasFastFinish(todaySession),
    todayEased: todaySession?.eased_for === 'recovery',
    todaySessionLabel: todaySession?.label ?? null,
    todayZoneLabel:    todayZone?.label ?? null,
    todayDistanceKm:   todaySession?.distance_km ?? null,
    todayStrength:     strengthToday ? { title: strengthSessionTitle(strengthToday), minutes: strengthToday.estimated_minutes } : null,
    todayDouble:       todayList.length >= 2,
    lastSession,
    weekPhase: (week as any).phase as string | null,
    deloadWeek: (week as any).badge === 'deload',
    heavierWeek: loadResidualWeekScope(plan.meta as any, (week as any).n),
    weekN: weekOrdinal,
    totalWeeks: plan.weeks.length,
    planComplete,
    weeksToRace,
    raceName: plan.meta.race_name ?? null,
    raceDistanceKm: plan.meta.race_distance_km ?? null,
    heavyFatigueTrend,
    consecutiveNailed,
    firstName: settingsRes.data?.first_name ?? null,
    athleteContext: buildAthleteContext({ plan }),
    previousWeeklyReport: lastWeeklyRes.data?.headline && lastWeeklyRes.data?.body
      ? { headline: lastWeeklyRes.data.headline as string, body: lastWeeklyRes.data.body as string }
      : null,
    raceAchievement,
  }

  // Generate via Claude — silent fallback to null on failure
  let content: string | null = null
  try {
    const prompt = buildDailyCoachNotePrompt(promptInput)
    const aiRes = await callAnthropic({
      surface:   'daily-coach-note',
      model:     ANTHROPIC_MODEL,
      maxTokens: 80,
      messages:  [{ role: 'user', content: prompt }],
      userId:    user.id,
    })

    if (aiRes.ok) {
      const raw    = aiRes.text.trim()
      // Strip surrounding quotes if the model added them despite instructions
      // ENRICH-PII-MINIMISE-01 — the model wrote a token, not the name.
      content = resolveRunnerName(raw.replace(/^["']|["']$/g, '').trim(), settingsRes.data?.first_name ?? null) || null
      // Reject cheerleader words — silent fallback
      if (content && /\b(amazing|crushing|smash|beast mode|you've got this|crushed)\b/i.test(content)) {
        content = null
      }
    }
  } catch {
    // silent fallback
  }

  if (!content) {
    return NextResponse.json({ note: null, cached: false, fallback: true })
  }

  // Unchecked before. A failed write here means the next request pays for the
  // model again, so silence is the expensive option.
  const { error: cacheWriteError } = await serviceSupabase
    .from('daily_coach_notes')
    .upsert({
      user_id:      userId,
      note_date:    noteDate,
      content,
      generated_at: new Date().toISOString(),
      ai_model:     ANTHROPIC_MODEL,
    }, { onConflict: 'user_id,note_date' })

  if (cacheWriteError) {
    console.error('[daily-coach-note] cache write failed', cacheWriteError.message)
    await recordOpsEvent('coach_note_cache_unavailable',
      { stage: 'write', message: cacheWriteError.message }, userId)
  }

  return NextResponse.json({ note: content, cached: false })
}
