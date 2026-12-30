import { calendarDaysBetween } from '@/lib/dates'
import { getUserFromRequest } from '@/lib/supabase/getUserFromRequest'
import { enforceAiRateLimit } from '@/lib/ai/guardAiRequest'
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { secretMatches } from '@/lib/security/secrets'
import { getUserTier } from '@/lib/trial'
import { isFeatureAllowed } from '@/lib/featureAccess'
import { computeWeeklyReportData, pickSpotlightSession } from '@/lib/analysis/weeklyReport'
import { hasFastFinish, saysFastFinish, sessionWords } from '@/lib/analysis/sessionWords'
import { fetchWeeklyLoad } from '@/lib/supabase/fetchWeeklyLoad'
import {
  priorWeeks,
  EMPTY_LOAD,
  COACHING_RULE_ENGINE_VERSION,
  raceKm,
  plannedCoveredKm,
  plannedCoveredKmOnDays,
  getCurrentWeekIndex,
  isDateWithinWeek,
  isDateBeforePlan,
  weekNAt,
} from '@/lib/engine'
import { daysDueByEndOfYesterday } from '@/lib/analysis/dayBoundary'
import { buildWeeklyReportPrompt } from '@/lib/ai/prompts/weeklyReport'
import { buildAthleteContext } from '@/lib/ai/prompts/athleteContext'
import { isVerifiedCompletion } from '@/lib/supabase/completionVerification'
import { readPlanJson } from '@/lib/plan'
import type { Plan } from '@/types/plan'
import { ANTHROPIC_MODEL_DEEP } from '@/lib/ai/models'
import { callAnthropic } from '@/lib/ai/callAnthropic'
import { getUserDisplayPrefs } from '@/lib/userPrefs'
import { FAST_FINISH_NOTE, promptDistanceFormatters } from '@/lib/ai/prompts/promptFormat'
import { createUserScopedClient } from '@/lib/supabase/userScopedClient'
import { writeLiveRow } from '@/lib/supabase/liveRowWrite'
import { recordOpsEvent } from '@/lib/ops/recordOpsEvent'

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

// POST /api/weekly-report
// Auth-gated (paid/trial). Computes this week's coaching report.
// If a report already exists for this week, returns it. Otherwise generates a new one.
// Query param: ?force=true to regenerate.

export async function POST(req: NextRequest) {
  // Internal cron bypass
  const serviceKey     = req.headers.get('x-service-key')
  const headerUserId   = req.headers.get('x-user-id')
  const isInternalCall = secretMatches(serviceKey, process.env.SUPABASE_SERVICE_ROLE_KEY) && !!headerUserId

  let userId: string

  if (isInternalCall) {
    userId = headerUserId!
  } else {
    const user = await getUserFromRequest(req)
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    userId = user.id
    const tier = await getUserTier(user.id)
    if (!isFeatureAllowed('activity_intelligence', tier)) {
      return NextResponse.json({ error: 'Subscription required' }, { status: 403 })
    }

    // SEC-15 (2026-09-20) — this was the ONE AI route with no per-user ceiling.
    // Eleven of the twelve call `guardAiRequest` or `enforceAiRateLimit`; this
    // one called neither, and it is a Sonnet route.
    //
    // ⚠️ INSIDE THE `else`, DELIBERATELY. The route has two callers (see the
    // internal-cron bypass above). The cron passes a service key and an
    // `x-user-id` header, and rate-limiting it would mean the scheduled report
    // silently stops for a runner who had opened the app a few times that hour
    // — a limiter that breaks the product it protects. The interactive caller
    // is the only one a client loop can drive.
    //
    // The rate-limit-only guard is the right one: this route reads no request
    // body, deriving everything from the DB by user id. Same shape as
    // `daily-coach-note`.
    //
    // ⚠️ NOT A HARD CAP, and that is documented and correct. `checkAiRateLimit`
    // FAILS OPEN — an RPC error or unreachable DB allows the request, because a
    // false denial breaks the product while a brief limiter outage has bounded
    // exposure. `OPS-AI-SPEND-01` is what makes the spend visible regardless.
    const limited = await enforceAiRateLimit(userId, 'weekly-report')
    if (limited) return limited
  }

  const force = req.nextUrl.searchParams.get('force') === 'true'

  // SEC-08 — BRANCHED, not swapped.
  //
  // This route serves two callers. The interactive one carries the runner's
  // bearer token, so it gets a user-scoped client and RLS applies — the
  // `.eq(user_id)` filters below become a second layer rather than the only one.
  // The INTERNAL one is a cron calling on the runner's behalf with
  // `x-service-key` + `x-user-id`, where there is no user JWT at all;
  // `createUserScopedClient` would return null and the route would have nothing
  // to query with.
  //
  // That distinction is invisible to table-usage analysis, which is why
  // `scripts/rls-convertible-routes.ts` asks `acceptsInternalServiceCall()`
  // separately and blocks these two from a blanket conversion.
  const serviceSupabase = isInternalCall
    ? createServiceClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
      )
    : createUserScopedClient(req)
  if (!serviceSupabase) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Fetch plan + user settings in parallel
  const [planRes, settingsRes] = await Promise.all([
    readPlanJson(serviceSupabase, userId),
    serviceSupabase.from('user_settings').select('first_name').eq('id', userId).single(),
  ])

  // PLANS-SINGLE-NOT-MAYBE-01 — a failed READ is not "no plan": answering that would be false.
  if (planRes.error) return NextResponse.json({ error: 'Could not load your plan' }, { status: 500 })
  const plan = planRes.plan as Plan | null
  if (!plan || plan.weeks.length === 0) {
    return NextResponse.json({ error: 'No plan found' }, { status: 404 })
  }

  // Before-start guard (ADR-016 / INV-TIME-001): getCurrentWeekIndex saturates to
  // week 1 when today is before the plan begins, so without this the report would
  // narrate a training week that hasn't happened. Nothing to report yet.
  const nowMidnight = new Date(); nowMidnight.setHours(0, 0, 0, 0)
  if (isDateBeforePlan(plan.weeks, nowMidnight)) {
    return NextResponse.json({ error: 'Plan not yet started' }, { status: 404 })
  }

  const weekIndex = getCurrentWeekIndex(plan.weeks)
  const week      = plan.weeks[weekIndex]
  if (!week) return NextResponse.json({ error: 'No current week in plan' }, { status: 404 })
  // ADR-013: key the report (and its completions/run_analysis reads below) by
  // canonical week.n, NOT array position. A standalone maintenance plan's array
  // restarts at 0 while week.n continues (26+); keying by position would read
  // the archived race plan's rows at that index and store the report under the
  // wrong week. No-op on race plans (position == n).
  const weekN     = weekNAt(plan.weeks, weekIndex)

  // Check existing report
  const { data: existing } = await serviceSupabase
    .from('weekly_reports')
    .select('*')
    .eq('user_id', userId)
    .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
    .eq('week_n', weekN)
    .maybeSingle()

  const todayUTC       = new Date().toISOString().slice(0, 10)
  const generatedToday = existing?.generated_at?.slice(0, 10) === todayUTC

  // Return cache if: no force requested, OR already regenerated today (once-per-day cap).
  if (existing?.headline && (!force || generatedToday)) {
    return NextResponse.json({ report: existing, cached: true, refresh_blocked: force && generatedToday })
  }

  // Fetch completions, run_analysis, and previous week's report in parallel
  const [completionsRes, analysisRes, prevReportRes] = await Promise.all([
    serviceSupabase
      .from('session_completions')
      // strava_activity_id + apple_health_uuid are needed so isVerifiedCompletion
      // (RESHAPE-FIX-WAVE2B-AUDIT) recognises an activity-linked run that carries
      // no RPE/HR (e.g. phone-only Strava) as verified — without them such a real
      // run would be misclassified as a bare stub and dropped from the count.
      .select('week_n, session_day, status, rpe, fatigue_tag, avg_hr, coaching_flag, strava_activity_id, apple_health_uuid')
      .eq('user_id', userId)
      .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
      .eq('week_n', weekN),
    serviceSupabase
      .from('run_analysis')
      .select('session_day, total_score, verdict, hr_in_zone_pct, hr_above_ceiling_pct, hr_below_floor_pct, ef_trend_pct, actual_load_km, planned_load_km')
      .eq('user_id', userId)
      .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
      .eq('week_n', weekN),
    // ⚠️ The prior-weeks `run_analysis` query that used to sit here is GONE —
    // `fetchWeeklyLoad` is the single owner. A second producer left alive is
    // exactly how DELOAD-OWNER-01 and §68 Am.1 happened.
    // AI-DEPTH-04: conversation memory — pull last week's headline + body so the
    // model can reference progress or repeat-issues. Null on week 1 or when the
    // previous report had a silent AI fallback (headline/body null).
    weekN > 1
      ? serviceSupabase
          .from('weekly_reports')
          .select('headline, body')
          .eq('user_id', userId)
          .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
          .eq('week_n', weekN - 1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  const completions     = completionsRes.data ?? []
  const analyses        = analysisRes.data ?? []
  // AI-DEPTH-04 — only pass when both fields are present. Partial reports
  // (one field null from silent AI fallback) aren't worth referencing.
  const previousReport  = prevReportRes.data?.headline && prevReportRes.data?.body
    ? { headline: prevReportRes.data.headline as string, body: prevReportRes.data.body as string }
    : null

  // 🔴 LOG-OFFPLAN-01 — weekly load comes from the single owner now, not from a
  // hand-rolled sum over `run_analysis`. Clause 1: the report states what the
  // runner ACTUALLY ran, which includes runs the plan did not prescribe
  // (measured: 20.4% of in-plan distance). `computeWeeklyReportData` adds
  // linked + off-plan for `totalKmActual` and shadow load, and keeps the
  // acute:chronic ratio on linked only, per clause 2.
  //
  // ⚠️ Same guard as `adjust-plan`: a report claiming 0 km because a query failed
  // is worse than no report — the runner reads it as a week they did not train.
  let weeklyLoad
  try {
    weeklyLoad = await fetchWeeklyLoad(serviceSupabase, userId, plan)
  } catch (err) {
    console.error('[weekly-report] LOG-OFFPLAN-01 weekly load unavailable', err)
    return NextResponse.json(
      { error: 'Could not read this week\'s load. No report was generated.' },
      { status: 503 },
    )
  }
  const thisWeek   = weeklyLoad.get(weekN) ?? EMPTY_LOAD
  const priorWeeksKm  = priorWeeks(weeklyLoad, weekN, 4)

  const DAY_ORDER_REPORT = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
  const DAY_LABELS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

  // How far through the week are we? (0 = Monday, 6 = Sunday). Used for the
  // user-facing "it is currently {dayOfWeek}" line and to identify today's
  // session for the "remaining" bucket below. Day-boundary doctrine is in
  // the shared helper (CoachingPrinciples §65).
  const weekStart       = new Date(week.date)
  weekStart.setHours(0, 0, 0, 0)
  const todayMidnight   = new Date(); todayMidnight.setHours(0, 0, 0, 0)
  // DATE-DST-01 — calendar days, not milliseconds (see `lib/dates.ts`).
  const dayIndex        = Math.min(Math.max(calendarDaysBetween(weekStart, todayMidnight), 0), 6)
  // getCurrentWeekIndex() pins to the last week once today is past the plan, so
  // dayIndex clamps to 6 ("Sunday") and the prompt would wrongly tell the model
  // "it is currently Sunday, day in flight". When today is outside this week's
  // window the week is DONE — no in-flight framing, no remaining sessions.
  const weekComplete    = !isDateWithinWeek(week, todayMidnight)
  const dayOfWeek       = weekComplete ? undefined : DAY_LABELS[dayIndex]
  // Today is in flight until midnight — a session due today is NOT missed
  // even at noon when the runner hasn't run yet. Single source of truth in
  // `daysDueByEndOfYesterday`; both this route and CoachScreen call it so
  // the "in-flight vs done" bug can't ship a third time.
  const daysDueByToday  = daysDueByEndOfYesterday(week.date)
  const todayKey        = DAY_ORDER_REPORT[dayIndex]

  // Strength sessions excluded from coaching logic until that feature is built out.
  const isCountableSession = (s: any) => s && s.type !== 'rest' && s.type !== 'strength'

  // Total sessions and km planned for the full week
  const sessionsPlanned = Object.keys(week.sessions).filter(d => {
    return isCountableSession(week.sessions[d as keyof typeof week.sessions])
  }).length
  // 🔴 RACE-WEEK-ZERO-KM-01 (2026-11-09). §121 takes the race out of `weekly_km`
  // ("the race is the test, not the training"), so on race week this read 0 — while
  // `plannedKmToDate` below sums session `distance_km` and `isCountableSession` does NOT
  // exclude a race, so THAT figure includes it. Two planned numbers, two bases, one
  // sentence: measured on a real Monday-race plan, the prompt handed the model
  // **"42.2km actual vs 42.2km due by end of yesterday (0.0km full-week target)"** — a
  // full-week target smaller than the to-date figure, on the one week that matters most.
  //
  // ⚠️ THE COMPARISON NEEDS ONE BASIS AND THE ACTUAL SETS IT. `linkedKm + offPlanKm`
  // includes the race the runner ran, so the planned side must too.
  // ⚠️ `raceKm(week)`, NEVER A LITERAL, and ADDED AT THE CALLER, never in `weekly_km`.
  // §121 is the statute and `weekVolume.ts`'s header warns that touching it double-counts;
  // this is a caller choosing the basis for its own comparison.
  // ⚠️ AND THE TWO ARE KEPT SEPARATE IN THE PROMPT, because §121 Amendment 1 is binding
  // (Sims): race week shows what the runner TRAINS and what they RACE, never folded.
  // ⚠️ `plannedCoveredKm`, NOT THE ADDITION WRITTEN OUT HERE. The first cut of this
  // fix computed `trainingKm + raceKm` at this call site and its test restated the
  // same expression — so reverting this line to `week.weekly_km ?? 0` left the test
  // GREEN. A checker sharing the producer's expression cannot catch the producer
  // being wrong (`TIER-OWNER-01`, `deloadCadence.test.ts`).
  const plannedRaceKm = raceKm(week as never)
  const plannedKm = plannedCoveredKm(week as never)

  // Sessions and km that were due by yesterday end-of-day (for mid-week
  // comparison). Today is excluded — it's still in flight.
  const sessionsPlannedToDate = daysDueByToday.filter(d => {
    return isCountableSession(week.sessions[d as keyof typeof week.sessions])
  }).length
  // 🔴 THE OWNER, AND `?? 0` IS GONE (RACE-WEEK-ZERO-KM-01, code review 2026-11-09).
  // This summed `s.distance_km ?? 0` while the full-week figure read `weekly_km` — two
  // bases in one sentence — and `?? 0` asserts a duration-anchored session covered no
  // ground (`SESSION-KM-01/02`). Measured on production: **229 of 632 stored weeks hold
  // a null-distance session (705 sessions)**, and on `f3ae3cba` weeks 1-3 this computed
  // **0.0 km against a real 13.1**. Both halves now come from `weekVolume`, which uses
  // `sessionKmSelfPaced` and shares the countable predicate.
  const plannedKmToDate = plannedCoveredKmOnDays(week as never, daysDueByToday as never)

  // RESHAPE-FIX-WAVE2B-AUDIT: the completed-session COUNT is an analytic and
  // must not treat a bare-stub tap as a real session (ADR-011 §3b).
  const sessionsCompleted = completions.filter((c: any) => {
    if (c.status !== 'complete') return false
    if (!isVerifiedCompletion(c)) return false
    const s = week.sessions[c.session_day as keyof typeof week.sessions]
    return isCountableSession(s)
  }).length

  // Sessions on past days that weren't completed — truly missed.
  // Today is never in this list.
  // NOTE: this set intentionally does NOT filter bare stubs — a "done" tap is
  // attendance ("I showed up"), so it must not be reported as a MISSED session
  // even when it carries no data. Verification gates the quality count above,
  // not the attendance/missed signal here.
  const completedDays = new Set(
    completions
      .filter((c: any) => c.status === 'complete')
      .map((c: any) => c.session_day as string)
  )
  const missedSessionTypes = daysDueByToday
    .filter(d => {
      if (!isCountableSession(week.sessions[d as keyof typeof week.sessions])) return false
      return !completedDays.has(d)
    })
    .map(d => sessionWords(week.sessions[d as keyof typeof week.sessions] as any))

  // PREF-SWEEP-01 — the reader's units are needed HERE, not only at the prompt
  // call. These labels are assembled before `buildWeeklyReportPrompt` runs and
  // are handed to it as finished strings, so a `km` written in by hand survives
  // the `displayUnits` argument completely: the prompt told the model to speak
  // miles while these lines said "8km". ADR-015's amendment — a number handed
  // to the model is a display surface — so the prescribed session distance goes
  // through `fmtPlanned`, the same string the session card shows.
  const { units: displayUnits } = await getUserDisplayPrefs(serviceSupabase, userId)
  const { fmtPlanned } = promptDistanceFormatters(displayUnits)

  // Remaining scheduled sessions: today (if not yet completed) + all future
  // days. Today goes first so the model can frame "still to do today" as
  // present-tense intent, not past-tense miss.
  const formatRemainingDay = (d: string): string | null => {
    const s = week.sessions[d as keyof typeof week.sessions]
    if (!isCountableSession(s)) return null
    const label = DAY_LABELS[DAY_ORDER_REPORT.indexOf(d as typeof DAY_ORDER_REPORT[number])]
    const dist  = (s as any)?.distance_km ? ` (${fmtPlanned((s as any).distance_km)})` : ''
    return `${label}: ${sessionWords(s as any)}${dist}${saysFastFinish(s as any) ? `, ${FAST_FINISH_NOTE}` : ''}`
  }
  const todayRemaining = !weekComplete && todayKey && !completedDays.has(todayKey)
    ? formatRemainingDay(todayKey)
    : null
  const futureLabels = weekComplete
    ? []
    : (DAY_ORDER_REPORT.slice(dayIndex + 1)
        .map(formatRemainingDay)
        .filter(Boolean) as string[])
  const remainingSessionLabels = [
    ...(todayRemaining ? [`${todayRemaining} (today, still to do)`] : []),
    ...futureLabels,
  ]

  // ── Race debrief ──────────────────────────────────────────────────────────
  // When this week contains a completed goal race, the report is a race DEBRIEF,
  // not a training-week scorecard. A race is run at race effort — not by holding
  // easy zones — so judging it on zone discipline is wrong, and a load spike on
  // race week is expected by design. We pass the real race day (fixes "Sunday's
  // race" when it was Saturday) and the pacing direction so below-zone on a long
  // race reads as smart pacing, never as "ran too hot".
  const raceDayKey = DAY_ORDER_REPORT.find(
    d => (week.sessions[d as keyof typeof week.sessions] as any)?.type === 'race'
  ) ?? null
  const raceAnalysis = raceDayKey
    ? analyses.find((a: any) => a.session_day === raceDayKey)   // SHARE-WEEK-CARD-SOURCE-01 twin: `session_day` is the bare day; the query is already week-scoped
    : null
  const raceCompleted = !!raceDayKey && (
    completedDays.has(raceDayKey) || !!raceAnalysis
  )
  let raceDebrief: {
    dayName: string
    distanceKm: number | null
    zoneDirection: 'below' | 'above' | 'mixed' | null
  } | null = null
  if (raceDayKey && raceCompleted) {
    let zoneDirection: 'below' | 'above' | 'mixed' | null = null
    if (raceAnalysis) {
      const below  = Number((raceAnalysis as any).hr_below_floor_pct ?? 0)
      const above  = Number((raceAnalysis as any).hr_above_ceiling_pct ?? 0)
      const inZone = Number((raceAnalysis as any).hr_in_zone_pct ?? 0)
      if (below > above && below > inZone)       zoneDirection = 'below'
      else if (above > below && above > inZone)  zoneDirection = 'above'
      else                                       zoneDirection = 'mixed'
    }
    raceDebrief = {
      dayName:    DAY_LABELS[DAY_ORDER_REPORT.indexOf(raceDayKey as typeof DAY_ORDER_REPORT[number])],
      distanceKm: plan.meta.race_distance_km
        ?? (week.sessions[raceDayKey as keyof typeof week.sessions] as any)?.distance_km
        ?? null,
      zoneDirection,
    }
  }

  const flagCounts = { ok: 0, watch: 0, flag: 0 }
  completions.forEach((c: any) => {
    const f = c.coaching_flag as keyof typeof flagCounts
    if (f && flagCounts[f] !== undefined) flagCounts[f]++
  })

  const rpeValues = completions.filter((c: any) => c.rpe != null).map((c: any) => c.rpe as number)
  const avgRpe    = rpeValues.length ? rpeValues.reduce((s, v) => s + v, 0) / rpeValues.length : null

  const hrInZoneData = analyses.map((a: any) => ({
    hrInZonePct:  a.hr_in_zone_pct ?? null,
    actualLoadKm: a.actual_load_km ?? null,
  }))

  const efTrendPct = analyses.length > 0
    ? analyses.reduce((s: number, a: any) => s + (a.ef_trend_pct ?? 0), 0) / analyses.length
    : null

  const reportData = computeWeeklyReportData({
    weekN,
    sessionsCompleted,
    sessionsPlanned,
    sessionsPlannedToDate,
    linkedKm:         thisWeek.linkedKm,
    offPlanKm:        thisWeek.offPlanKm,
    plannedKm,
    plannedKmToDate,
    priorWeeksKm,
    sessionFlagCounts: flagCounts,
    hrInZoneData,
    efTrendPct,
  })

  // Merge avgRpe back in
  const reportDataWithRpe = { ...reportData, avgRpe }

  // Identify the single session that pulled the week's signal down hardest, if any.
  // Null when no session is concerning — the prompt then writes a clean-week message
  // without inventing a problem.
  // On a race week the "concerning session" is usually the race itself (low
  // in-zone %) — spotlighting it re-introduces the scolding we're removing.
  // The race-debrief block carries the race context instead.
  const spotlight = raceDebrief ? null : pickSpotlightSession(
    analyses.map((a: any) => ({
      session_day:    a.session_day,
      total_score:    a.total_score,
      verdict:        a.verdict,
      hr_in_zone_pct: a.hr_in_zone_pct,
      ef_trend_pct:   a.ef_trend_pct,
    })),
    week,
    weekN,
  )

  // Its heart rate is in the zone score above, and the stored row does not say what it was judged against.
  const scoredFastFinish = analyses.filter((a: any) => a.hr_in_zone_pct != null)
    .map((a: any) => week.sessions[a.session_day as keyof typeof week.sessions] as any).find(hasFastFinish)
  const fastFinishScored = !scoredFastFinish ? null : saysFastFinish(scoredFastFinish) ? 'planned' : 'cut_back'

  // AI report generation — silent fallback to null
  let headline: string | null = null
  let body:     string | null = null
  let cta:      string | null = null

  try {
    // FMT-01 — render distances in the reader's unit (INV-PREF-001).
    // `displayUnits` is resolved once, above, where the session labels are built.
    const prompt = buildWeeklyReportPrompt(
      reportDataWithRpe,
      plan,
      weekN,
      settingsRes.data?.first_name ?? undefined,
      dayOfWeek,
      sessionsPlannedToDate,
      plannedKmToDate,
      remainingSessionLabels,
      missedSessionTypes,
      spotlight,
      buildAthleteContext({ plan }),
      previousReport,
      raceDebrief,
      displayUnits,
      plannedRaceKm,
      fastFinishScored,
    )

    const aiRes = await callAnthropic({
      surface:   'weekly-report',
      model:     ANTHROPIC_MODEL_DEEP,
      maxTokens: 300,
      messages:  [{ role: 'user', content: prompt }],
      userId:    userId,
    })

    if (aiRes.ok) {
      const rawText = aiRes.text.trim()
      const parsed  = parseReportFields(rawText)
      headline = parsed.headline
      body     = parsed.body
      cta      = parsed.cta
    }
  } catch {
    // silent fallback — report saved without AI content, UI falls back to rule-based
  }

  const reportRow = {
    user_id:              userId,
    week_n:               weekN,
    sessions_completed:   sessionsCompleted,
    sessions_planned:     sessionsPlanned,
    total_km_actual:      reportDataWithRpe.totalKmActual,
    total_km_planned:     plannedKm,
    acute_chronic_ratio:  reportDataWithRpe.acuteChronicRatio,
    zone_discipline_score: reportDataWithRpe.zoneDisciplineScore,
    avg_rpe:              avgRpe,
    dominant_flag:        reportDataWithRpe.dominantFlag,
    headline,
    body,
    cta,
    generated_at:         new Date().toISOString(),
    ai_model:             ANTHROPIC_MODEL_DEEP,
    rule_engine_version:  COACHING_RULE_ENGINE_VERSION,
  }

  // 🔴 WEEKLY-REPORT-SUPERSEDED-WRITE-01 — this was
  // `.upsert(reportRow, { onConflict: 'user_id,week_n' })`, and that key is not
  // plan-scoped. `week_n` is a WITHIN-PLAN coordinate (ADR-013), so a new plan restarts
  // at 1 and the upsert found the PREVIOUS plan's week-1 row, updated it in place and
  // inherited its `superseded_at`. The read above filters live rows, so the report then
  // existed nowhere the runner could see it AND the archived plan's report was gone.
  // Measured on one account: week 1 superseded 2026-10-18, rewritten 2026-10-25.
  //
  // `writeLiveRow` targets the live row by primary key, which cannot reach a tombstone.
  const written = await writeLiveRow(
    serviceSupabase,
    'weekly_reports',
    { user_id: userId, week_n: weekN },
    reportRow,
  )
  if (!written.ok) {
    // ⚠️ REPORTED, NOT SWALLOWED. A tombstone collision means the live partial index is
    // absent, and the only alternative to failing here is writing the superseded row —
    // which is the defect. The runner still receives the report in this response; what
    // is lost is the cache, so the next read regenerates rather than showing them
    // somebody else's week.
    console.error('[weekly-report] live write failed', written.reason, written.message)
    await recordOpsEvent('weekly_report_write_failed', {
      reason: written.reason, message: written.message, week_n: weekN,
    }, userId)
  }

  return NextResponse.json({ report: reportRow, cached: false })
}

function parseReportFields(text: string): { headline: string | null; body: string | null; cta: string | null } {
  const headlineMatch = text.match(/Headline:\s*["']?(.+?)["']?\n/i)
  const bodyMatch     = text.match(/Body:\s*["']?(.+?)["']?\n/i)
  const ctaMatch      = text.match(/CTA:\s*["']?(.+?)["']?(?:\n|$)/i)

  return {
    headline: headlineMatch?.[1]?.trim() ?? null,
    body:     bodyMatch?.[1]?.trim() ?? null,
    cta:      ctaMatch?.[1]?.trim() ?? null,
  }
}
