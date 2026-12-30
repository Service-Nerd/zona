import { NextRequest, NextResponse } from 'next/server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { getUserFromRequest } from '@/lib/supabase/getUserFromRequest'
import { guardAiRequest } from '@/lib/ai/guardAiRequest'
import { findWeekByN } from '@/lib/engine'
import { readPlanJson } from '@/lib/plan'
import { producedBeforeVersion } from '@/lib/planRead'
import { getUserTier } from '@/lib/trial'
import { isFeatureAllowed } from '@/lib/featureAccess'
import {
  buildPlanWeeklyNotePrompt,
  parsePlanWeeklyNoteResponse,
} from '@/lib/ai/prompts/planWeeklyNote'
import { buildAthleteContext } from '@/lib/ai/prompts/athleteContext'
import { ANTHROPIC_MODEL } from '@/lib/ai/models'
import { callAnthropic } from '@/lib/ai/callAnthropic'
import type { Plan } from '@/types/plan'
import { getUserDisplayPrefs } from '@/lib/userPrefs'
import { weeksUntilRace } from '@/lib/format'
import { hasMakeUp, saysFastFinish, sessionWords } from '@/lib/analysis/sessionWords'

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

// POST /api/plan-weekly-note
// Generates and caches an AI-voiced week-ahead headline + 1–2 items for the
// Plan screen voice card. Cached per (user_id, week_n) — subsequent calls
// return the cached row instead of re-generating. Cache is invalidated on
// any plan save (see savePlanForUser in lib/plan.ts).
//
// Auth: bearer token. PAID/TRIAL — activity_intelligence gate.
// Body: { week_n: number } — the canonical `week.n` (ADR-013), NOT an array
//        index. Foundation weeks are n <= 0 (§57) and are accepted.
//
// Pattern: mirrors app/api/phase-summary/route.ts (PLAN-VOICE-AI).

// Plan sessions are keyed by lowercase 3-letter day names (mon|tue|…) per
// types/plan.ts Week.sessions. Earlier this array was capitalised, which
// never matched anything — every cached weekly note was generated against
// an empty sessions block and the AI produced "no running this week" copy.
// The 20260522 migration purges those bad rows.
const DAYS_OF_WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
const DAY_DISPLAY: Record<typeof DAYS_OF_WEEK[number], string> = {
  mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun',
}

// Self-healing cache cutoff. Rows generated before this timestamp predate
// the capitalised-keys fix and narrate empty session blocks ("nothing
// scheduled this week"). Survives migration deploy lag and any future
// prompt change that requires a forced refresh — bump this constant.
// 2026-12-30: earlier notes were told a long run was `easy` (WEEKLY-NOTES-LONG-RUN-TYPE-01).
const CACHE_MIN_GENERATED_AT = '2026-12-30T18:46:00Z'

export async function POST(req: NextRequest) {
  const user = await getUserFromRequest(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const tier = await getUserTier(user.id)
  if (!isFeatureAllowed('activity_intelligence', tier)) {
    return NextResponse.json({ error: 'Subscription required' }, { status: 403 })
  }

  const guard = await guardAiRequest(req, user.id, 'plan-weekly-note')
  if (!guard.ok) return guard.response
  const body = guard.body
  const week_n = Number((body as { week_n?: number }).week_n)
  // ADR-020 / CB-2 — foundation weeks carry n <= 0 (§57), so a positive-only
  // guard 422'd every one of them. A paid runner in a foundation block (up to 3
  // weeks) got a hard "failed" card for the whole block, while this same route
  // has carried an explicit `phase === 'foundation'` branch below since it was
  // written — unreachable code guarding against a case the guard rejected first.
  // Week lookup is `findWeekByN` (ADR-013), which resolves negatives correctly,
  // and no table constrains week_n, so nonsense values 404 rather than 422.
  if (!Number.isInteger(week_n)) {
    return NextResponse.json({ error: 'week_n (integer) required' }, { status: 422 })
  }

  const serviceSupabase = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )

  // ── Idempotency check ───────────────────────────────────────────────────
  // Cutoff filter: ignore rows generated before the capitalised-keys fix so
  // any stale "nothing scheduled this week" copy regenerates on next view.
  //
  // SAVEPLAN-PARTIAL-THROW-01 (2026-12-18) — a note older than the plan is stale, whether or not the save managed
  // to clear it. `savePlanForUser` clears notes after every write, but that clear can now fail without failing the
  // save (it is recorded instead), so the cache no longer trusts its own existence: the plan's version is read
  // beside it, in parallel, and a note generated before that version is regenerated. A failed plan read serves the
  // cache as before, because it cannot tell.
  const [{ data: existing }, planRes] = await Promise.all([
    serviceSupabase
      .from('plan_weekly_notes')
      .select('headline, items, generated_at')
      .eq('user_id', user.id)
      .eq('week_n', week_n)
      .gte('generated_at', CACHE_MIN_GENERATED_AT)
      .maybeSingle(),
    readPlanJson(serviceSupabase, user.id),
  ])
  const noteOlderThanPlan = !!existing && !planRes.error
    && producedBeforeVersion(existing.generated_at as string | null, planRes.version)

  if (existing && !noteOlderThanPlan) {
    return NextResponse.json({
      headline: existing.headline,
      items:    (existing.items as string[]) ?? [],
      cached:   true,
    })
  }

  // ── Fetch plan + settings + previous week's note ────────────────────────
  const [settingsRes, prevNoteRes] = await Promise.all([
    serviceSupabase.from('user_settings').select('first_name').eq('id', user.id).single(),
    // AI-DEPTH-10 continuity — most recent prior weekly note (typically week N-1
    // but may skip when invalidation cleared the cache).
    serviceSupabase
      .from('plan_weekly_notes')
      .select('week_n, headline, items')
      .eq('user_id', user.id)
      .lt('week_n', week_n)
      .order('week_n', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  // PLANS-SINGLE-NOT-MAYBE-01 — a failed READ is not "no plan": answering that would be false.
  if (planRes.error) return NextResponse.json({ error: 'Could not load your plan' }, { status: 500 })
  const plan = planRes.plan as Plan | null
  if (!plan) return NextResponse.json({ error: 'Plan not found' }, { status: 404 })

  // ADR-013: week_n is the canonical week.n key, NOT an array index. A standalone
  // maintenance plan's array restarts at 0 while week.n continues (26+), so
  // plan.weeks[week_n - 1] was out of bounds → 404 → the AI plan-voice card
  // silently fell back to rule copy on every maintenance week.
  const week = findWeekByN(plan.weeks, week_n) as any
  if (!week) {
    return NextResponse.json({ error: `Week ${week_n} not found in plan` }, { status: 404 })
  }

  const firstName = settingsRes.data?.first_name ?? null

  // ── Derive prompt inputs ────────────────────────────────────────────────
  const phase: string | null = week.phase ?? null

  // Race countdown — null when no race date set.
  const raceDateStr = (plan as any)?.meta?.race_date as string | undefined
  const raceName    = (plan as any)?.meta?.race_name as string | undefined ?? null
  const raceDistance = (plan as any)?.meta?.race_distance as string | undefined ?? null
  // 🔴 THIS USED TO DEPEND ON THE TIME OF DAY THE NOTE WAS GENERATED. A race
  // 4 days out gave `0` in the evening and `1` in the morning, and the prompt
  // branches on `=== 0` to say *"Race week."* — so the coaching FRAME moved with
  // the clock. One owner, whole calendar days (ADR-015 Am. 1: a number handed to
  // the model is user-facing).
  const weeksToRace = weeksUntilRace(raceDateStr ?? null)

  // Session list — skip rest days; preserve plan-week day order (Mon–Sun).
  const sessionsBlock = DAYS_OF_WEEK.flatMap(day => {
    const sess = week.sessions?.[day] as { type?: string; role?: string; label?: string; distance_km?: number; lr_segment_pace?: string; eased_for?: 'recovery'; trimmed?: boolean; softened_to?: number } | undefined
    if (!sess || !sess.type || sess.type === 'rest') return []
    return [{
      day:        DAY_DISPLAY[day],
      type:       sessionWords(sess),
      distanceKm: sess.distance_km ?? null,
      fastFinish: saysFastFinish(sess),
    }]
  })

  // Rest-heavy classification — grounds the AI so it doesn't pattern-match
  // "no quality session" to "rest week" and tell the user their easy/long
  // week is a rest week. True only when the week is genuinely deload:
  // foundation/taper phase, deload-typed/badged week, or ≤2 sessions total.
  const weekType  = week.type as string | undefined
  const weekBadge = week.badge as string | undefined
  const isRestHeavyWeek = (
    phase === 'foundation' || phase === 'taper' ||
    weekType === 'deload' || weekBadge === 'deload' ||
    sessionsBlock.length <= 2
  )

  // ── Build prompt + call AI ──────────────────────────────────────────────
  // FMT-01 — render distances/paces in the reader's unit (INV-PREF-001).
  const { units: displayUnits } = await getUserDisplayPrefs(serviceSupabase, user.id)
  const prompt = buildPlanWeeklyNotePrompt({
    units: displayUnits,
    weekN:           week_n,
    phase,
    weeksToRace,
    raceName,
    raceDistance,
    sessions:        sessionsBlock,
    firstName,
    athleteContext:  buildAthleteContext({ plan }),
    previousWeeklyNote: prevNoteRes.data
      ? {
          weekN:    prevNoteRes.data.week_n as number,
          headline: prevNoteRes.data.headline as string,
          items:    (prevNoteRes.data.items as string[]) ?? [],
        }
      : null,
    isRestHeavyWeek,
    hasMakeUp: hasMakeUp(week),
  })

  let rawContent: string | null = null
  try {
    const aiRes = await callAnthropic({
      surface:   'plan-weekly-note',
      model:     ANTHROPIC_MODEL,
      maxTokens: 220,
      messages:  [{ role: 'user', content: prompt }],
      userId:    user.id,
    })
    if (aiRes.ok) {
      rawContent = aiRes.text.trim() || null
    }
  } catch {
    // silent — client will fall back to rule-engine voice
  }

  if (!rawContent) {
    return NextResponse.json({ error: 'AI generation failed' }, { status: 503 })
  }

  const parsed = parsePlanWeeklyNoteResponse(rawContent)
  if (!parsed) {
    return NextResponse.json({ error: 'AI response unparseable' }, { status: 503 })
  }

  // ── Store ───────────────────────────────────────────────────────────────
  // Upsert so a pre-cutoff stale row gets overwritten when we regenerate
  // (otherwise the primary-key conflict would silently leave the bad copy).
  const { error: insertErr } = await serviceSupabase
    .from('plan_weekly_notes')
    .upsert({
      user_id:      user.id,
      week_n,
      headline:     parsed.headline,
      items:        parsed.items,
      ai_model:     ANTHROPIC_MODEL,
      generated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,week_n' })

  if (insertErr) {
    console.error('[plan-weekly-note] upsert failed', insertErr.message)
    // Still return content — client renders even if persist failed.
  }

  return NextResponse.json({
    headline: parsed.headline,
    items:    parsed.items,
    cached:   false,
  })
}
