import { getUserFromRequest } from '@/lib/supabase/getUserFromRequest'
import { duplicateOf, countsTowardCap, type LedgerRowLike } from '@/lib/supabase/adjustmentLedger'
import { getUserDisplayPrefs } from '@/lib/userPrefs'
import { guardAiRequest } from '@/lib/ai/guardAiRequest'
import { NextRequest, NextResponse } from 'next/server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { getUserTier } from '@/lib/trial'
import { isFeatureAllowed } from '@/lib/featureAccess'
// ADJUST-ENGINE-ENTRY-01 — ONE engine door for the synchronous adjustment path, and since
// `ADR027-B7-LEDGER-OUT` (2026-12-04) it is the DECLARED API rather than a file inside the engine.
// `getCurrentWeekN` comes through the same door: it is ADR-016 read-model API, and it was reaching
// this route through the `@/lib/plan` barrel, which leaves that barrel holding persistence only.
// `fetchWeeklyLoad` is I/O, not engine: the FETCH is the caller's, what the triggers read off the
// result is the engine's.
import { adapt, acceptAiSummary, changesSessions, findWeekByN, getCurrentWeekN, resolveAsOf, restDayGone, SESSION_OVERRIDE_COLUMNS } from '@/lib/engine'
import { fetchWeeklyLoad } from '@/lib/supabase/fetchWeeklyLoad'
// The AI layer stays here (ADR-006): these two assemble runner-facing voice for a
// model the engine may not call, and their failure must be silent.
import { buildAdjustmentExplanationPrompt } from '@/lib/ai/prompts/planAdjustment'
import { buildAthleteContext } from '@/lib/ai/prompts/athleteContext'
import { savePlanForUser, saveWasRefused, readPlanJson } from '@/lib/plan'
import { recordOpsEvent } from '@/lib/ops/recordOpsEvent'
import type { Plan } from '@/types/plan'
import { ANTHROPIC_MODEL_DEEP } from '@/lib/ai/models'
import { callAnthropic } from '@/lib/ai/callAnthropic'
import { BRAND } from '@/lib/brand'
import { notifyUser } from '@/lib/webpush'
import { recordNotification } from '@/lib/notifications'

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

// POST /api/adjust-plan
// Auth-gated (paid/trial). Checks adjustment triggers for the current week.
// If a trigger fires: saves to plan_adjustments (status: pending).
// Auto-applies low-risk adjustments; requires confirmation for significant ones.
//
// Every successful engine evaluation also stamps user_settings with the check
// time and outcome — powers the "Last checked …" line in the Me screen so the
// feature is visible even when it has nothing to suggest. Early-exit paths
// (subscription required / user_disabled / no plan) intentionally do NOT
// stamp, since the engine never ran.

// Typed loosely on purpose: SupabaseClient generics are awkward to thread
// through, and this helper is internal to this route.
async function recordAdjustmentCheck(
  serviceSupabase: any, // eslint-disable-line @typescript-eslint/no-explicit-any
  userId: string,
  foundChange: boolean,
): Promise<void> {
  await serviceSupabase
    .from('user_settings')
    .update({
      last_adjustment_check_at:           new Date().toISOString(),
      last_adjustment_check_found_change: foundChange,
    })
    .eq('id', userId)
}

export async function POST(req: NextRequest) {
  const user = await getUserFromRequest(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // 🔴 ADJUST-PLAN-SAVE-CLIENT-01 — THIS ROUTE AUTHENTICATES OFF THE BEARER TOKEN
  // AND USED TO HAND `savePlanForUser` A COOKIE CLIENT. On native there is no
  // cookie session, so `auth.uid()` is NULL, `plans` RLS refuses the upsert and
  // the save throws — while the adjustment row had already been written. Measured
  // on the founder's account: 3 `plan_save_failed` events (2026-10-11, 2×2026-08-17),
  // every one `new row violates row-level security policy for table "plans"`, and
  // a `plan_integrity_mismatch` the next day because `plans.updated_at` was 8 days
  // older than the adjustment that claimed to have changed it.
  //
  // This is the WRITE half of `RECALIBRATE-ZONES-COOKIE-CLIENT-01` (2026-09-25).
  // That item fixed the read and its guard keys on `fetchPlanForUser`, so it was
  // structurally unable to see a save. The guard now keys on both.
  //
  // ⚠️ SERVICE, NOT USER-SCOPED, AND THE REASON IS A HELPER RATHER THAN A TABLE.
  // The first cut of this fix used `createUserScopedClient`, reasoning that `plans`,
  // `plan_archive` and `plan_weekly_notes` all carry `auth.uid() = user_id` policies
  // so RLS could stay live. That checked what `savePlanForUser` WRITES and not what
  // it CALLS: it invokes `reanchorCharityGrant`, which UPDATEs `charity_codes`, and a
  // user-scoped client may only SELECT that table. The write would have no-opped
  // SILENTLY and charity grants would have stopped re-anchoring to race day — for the
  // 500 Make-A-Wish runners. `rlsCoverage.test.ts` caught it, which is exactly why
  // that gate and `CLIENT_ACCEPTING_HELPERS` exist.
  const serviceSupabase = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const tier = await getUserTier(user.id)
  if (!isFeatureAllowed('dynamic_reshape_r20', tier)) {
    return NextResponse.json({ error: 'Subscription required' }, { status: 403 })
  }

  // Parse body signals
  const guard = await guardAiRequest(req, user.id, 'adjust-plan')
  if (!guard.ok) return guard.response
  const body        = guard.body
  const isManual    = body?.manual === true
  // Trigger 5: RPE disconnect
  const rpeSignal: { rpe: number; sessionType: string } | undefined =
    body?.rpe != null && body?.sessionType ? { rpe: body.rpe, sessionType: body.sessionType } : undefined
  // Trigger 2: Skip with reason
  const skipSignalRaw: { reason: string; sessionType: string; sessionDay: string } | undefined =
    body?.skipReason ? { reason: body.skipReason, sessionType: body.sessionType ?? 'easy', sessionDay: body.sessionDay ?? 'mon' } : undefined
  // Trigger 1: Session reorder
  const reorderSignal: { fromDay: string; toDay: string } | undefined =
    body?.fromDay && body?.toDay ? { fromDay: body.fromDay, toDay: body.toDay } : undefined

  // Explicit user signals bypass the opt-out toggle
  const isExplicitSignal = !!(skipSignalRaw || reorderSignal)

  // Respect the user's dynamic adjustments opt-out for automatic triggers only
  if (!isManual && !isExplicitSignal) {
    const { data: settings } = await serviceSupabase
      .from('user_settings')
      .select('dynamic_adjustments_enabled')
      .eq('id', user.id)
      .single()
    if (settings?.dynamic_adjustments_enabled === false) {
      return NextResponse.json({ skipped: true, reason: 'user_disabled' })
    }
  }

  // Fetch plan first — weekN is needed to scope the adjustment count query.
  const planRes = await readPlanJson(serviceSupabase, user.id)
  // ARCH-ENG-016 — the version of the row this route will overwrite, read with the plan itself.
  const planVersion = planRes.version

  // PLANS-SINGLE-NOT-MAYBE-01 — a failed READ is not "no plan": answering that would be false.
  if (planRes.error) return NextResponse.json({ error: 'Could not load your plan' }, { status: 500 })
  const plan = planRes.plan as Plan | null
  if (!plan || plan.weeks.length === 0) {
    return NextResponse.json({ error: 'No plan found' }, { status: 404 })
  }

  // ⚠️ RESOLVED HERE, NOT IN THE ENGINE, AND THE REASON IS NECESSITY RATHER THAN
  // DOCTRINE: `weekN` scopes three of the queries below, so it has to be known
  // before the engine can be called. It is passed in.
  // 🔴 ADJUST-WEEK-COORD-01 — `week.n`, NEVER the array position. This line read
  // `getCurrentWeekIndex(plan.weeks) + 1`: on a plan with foundation weeks (n <= 0) the
  // engine read the runner's week and wrote the week whose n equalled the position, three
  // weeks later on all four live rows it touched. The three queries it scopes are keyed by n.
  const weekN = getCurrentWeekN(plan.weeks)

  const [analysisRes, adjustmentsThisWeekRes, existingPendingRes, completionsRes, lastResolvedAdjustmentRes, loggedThisWeekRes, movesRes, zoneRes] = await Promise.all([
    serviceSupabase
      .from('run_analysis')
      // ENGINE-01/02: week_n, pace_score, hr_above_ceiling_pct, distance_score added
      // for fitness-signal and long-run-shortfall triggers.
      .select('week_n, session_day, hr_in_zone_pct, actual_load_km, planned_load_km, actual_load_mins, planned_load_mins, ef_trend_pct, pace_score, hr_above_ceiling_pct, distance_score')
      .eq('user_id', user.id)
      .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
      .order('created_at', { ascending: false })
      .limit(30),
    // ⚠️ The prior-weeks `run_analysis` query that used to sit here is GONE.
    // `fetchWeeklyLoad` answers the same question from the activity log, and
    // leaving a second producer alive is how DELOAD-OWNER-01 happened.
    // ⚠️ `trigger_type` and `trigger_detail` come back for ADJUST-LEDGER-DUPLICATE-01's
    // idempotency check below. The count use is `.length` and is unaffected; fetching them here
    // costs nothing, where a second query before the insert would be another round trip on the
    // hot path. `reverted` is in the status list for the check, NOT for the cap: the cap counts
    // what is live, and the list it counts is derived below rather than shared.
    serviceSupabase
      .from('plan_adjustments')
      .select('id, status, trigger_type, trigger_detail')
      .eq('user_id', user.id)
      .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
      .eq('week_n', weekN)
      .in('status', ['pending', 'confirmed', 'auto_applied', 'reverted']),
    // Return any existing pending adjustment rather than creating a duplicate
    serviceSupabase
      .from('plan_adjustments')
      .select('*')
      .eq('user_id', user.id)
      .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    // Recent reported cost for Trigger 4 (fatigue_accumulation, §112).
    //
    // 🔴 WIDENED AT §112, AND THE OLD SHAPE IS WHY THE TRIGGER COULD NOT SEE A
    // SKIP. `.eq('status', 'complete')` meant a skipped session was NEVER in
    // this window — not since part 1 moved the column, but from the beginning.
    // So the runner most obviously reporting cost, the one who could not start,
    // was the one the trigger was blind to.
    //
    // RESHAPE-FIX-WAVE2B-AUDIT's bare-stub protection is PRESERVED, not
    // dropped: a data-less "done" tap has null in BOTH columns, so the `.or()`
    // excludes it exactly as `.not('fatigue_tag','is',null)` used to.
    serviceSupabase
      .from('session_completions')
      .select('week_n, session_day, fatigue_tag, skip_reason, status')
      .eq('user_id', user.id)
      .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
      .in('status', ['complete', 'skipped'])
      .or('fatigue_tag.not.is.null,skip_reason.not.is.null')
      .order('week_n', { ascending: false })
      .limit(10),
    // AI-DEPTH-10 — connective tissue. Most recent non-pending adjustment
    // (confirmed / auto_applied / reverted) so the new explanation can
    // reference continuity or contradiction with what just happened.
    serviceSupabase
      .from('plan_adjustments')
      .select('summary, trigger_type, adjustment_type, week_n, created_at, status')
      .eq('user_id', user.id)
      .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
      .in('status', ['confirmed', 'auto_applied', 'reverted'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    // Every session answered this week, tagged or not: a hard session already run is never swapped to easy.
    serviceSupabase
      .from('session_completions')
      .select('session_day, status')
      .eq('user_id', user.id)
      .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
      .eq('week_n', weekN)
      .in('status', ['complete', 'skipped']),
    serviceSupabase
      .from('session_overrides')
      .select(SESSION_OVERRIDE_COLUMNS)
      .eq('user_id', user.id)
      .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
      .eq('week_n', weekN),
    serviceSupabase.from('user_settings').select('timezone').eq('id', user.id).maybeSingle(),
  ])

  const unread = loggedThisWeekRes.error ?? movesRes.error
  const loggedDays = (loggedThisWeekRes.data ?? []).map(r => r.session_day as string)
  const overrides = movesRes.data ?? []
  const { as_of: today, timezone_known } = resolveAsOf(new Date(), zoneRes.data?.timezone)

  // A rest day offered for a run since done, moved or missed can only be refused (§112 Am. 6). It never applied, so it is
  // retired with `superseded_at`, which every reader already skips, and this check goes on: left open it would hold back
  // every later one, an injury skip included. Of two checks at once only the one whose write lands carries on, so they
  // make one offer; what the runner did themselves (a skip, a move) is always answered.
  const pending = existingPendingRes.data
  const offeredWeek = pending && !unread ? findWeekByN(plan.weeks, pending.week_n) : null
  let closed = false
  // The logs and moves read above are this week's: an offer from another week is judged on its date alone.
  const thisWeek = pending?.week_n === weekN
  if (pending && offeredWeek && restDayGone(offeredWeek, { triggerType: pending.trigger_type, from: pending.sessions_before, to: pending.sessions_after }, { ...(thisWeek ? { loggedDays, overrides } : {}), today, timezone_known })) {
    const { data: gone, error } = await serviceSupabase.from('plan_adjustments').update({ status: 'reverted', superseded_at: new Date().toISOString() })
      .eq('id', pending.id).eq('status', 'pending').is('superseded_at', null).select('id')
    if (error) await recordOpsEvent('stale_offer_not_retired', { route: 'adjust-plan', week_n: pending.week_n, message: error.message }, user.id)
    closed = !!gone?.length || isExplicitSignal
  }

  // Return existing pending adjustment instead of creating a duplicate
  if (pending && !closed) {
    await recordAdjustmentCheck(serviceSupabase, user.id, true)
    return NextResponse.json({ adjustment: existingPendingRes.data, requires_confirmation: true })
  }

  // Not "nothing run yet": without it a hard session already run could be offered as an easy one.
  if (unread) {
    console.error('[adjust-plan] this week\'s logged days or moves unavailable', unread.message)
    return NextResponse.json({ error: 'Could not read this week\'s sessions. No adjustment was checked.' }, { status: 503 })
  }

  // Count of adjustments already made this week — enforces MAX_ADJUSTMENTS_PER_WEEK.
  // ⚠️ `reverted` is excluded HERE, so widening the query above for the duplicate check did not
  // quietly widen the cap. A reverted adjustment is one the runner rejected; counting it toward
  // their weekly allowance would punish them for saying no.
  // Read before the offer above was retired, so it is dropped here too.
  const weekRows = ((adjustmentsThisWeekRes.data ?? []) as LedgerRowLike[]).filter(r => !closed || r.id !== pending.id)
  const adjustmentsThisWeek = weekRows.filter(countsTowardCap).length

  // 🔴 LOG-OFFPLAN-01 — the week's load comes from the SINGLE OWNER, which reads
  // the activity log rather than `run_analysis`. Five routes had hand-rolled this
  // sum and they agreed only by accident; §68 Am.1 records one of them querying a
  // table that has neither column, silently, for four months.
  //
  // ⚠️ THE FETCH IS THE CALLER'S; WHAT THE TRIGGERS READ OFF IT IS THE ENGINE'S.
  // `priorWeeks` and the linked/off-plan split moved behind the entry point with
  // the triggers that read them, because which figure feeds which trigger is the
  // board's ruling (ADJUST-ENGINE-ENTRY-01).
  //
  // ⚠️ A FETCH FAILURE MUST NOT READ AS "THE RUNNER DID NOTHING". An empty map
  // would mean zero load, a ratio of 1.0 and a shadow of 0 — every load trigger
  // silently disarmed, which is §68 Am.1's failure exactly (an error destructured
  // away, a feature applying to nobody for four months). So this refuses to decide
  // rather than deciding on absent data, and the engine is never called at all.
  let weeklyLoad
  try {
    weeklyLoad = await fetchWeeklyLoad(serviceSupabase, user.id, plan)
  } catch (err) {
    console.error('[adjust-plan] LOG-OFFPLAN-01 weekly load unavailable', err)
    return NextResponse.json(
      { error: 'Could not read this week\'s load. No adjustment was checked.' },
      { status: 503 },
    )
  }

  // ADJUST-ENGINE-ENTRY-01 — THE ENGINE, in one call. Row→signal assembly, the
  // trigger stack, §69 magnitude, the prospective plan and the constitutional
  // re-validation all live behind this door. Everything above and below it is the
  // caller's: auth, the paywall, persistence, the AI pass and telemetry.
  const outcome = adapt({ kind: 'adjustment_check', request: {
    plan,
    weekN,
    isManual,
    adjustmentsThisWeek,
    analyses:    analysisRes.data ?? [],
    completions: completionsRes.data ?? [],
    loggedDays,
    skippedDays: (loggedThisWeekRes.data ?? []).filter(r => r.status === 'skipped').map(r => r.session_day as string),
    overrides,
    today,
    timezone_known,
    weeklyLoad,
    rpeSignal,
    skipSignal: skipSignalRaw,
    reorderSignal,
    now:         new Date().toISOString(),   // ARCH-ENG-005: the route reads the clock, not the engine (it used to read this itself)
  } })

  // The engine RAN and found nothing. The check is still stamped — that line
  // reports that the engine ran, not that it changed something, which is why the
  // early-exit paths above (403 / user_disabled / 404) deliberately do not stamp.
  if (outcome.kind === 'none') {
    await recordAdjustmentCheck(serviceSupabase, user.id, false)
    return NextResponse.json({ adjustment: null, message: 'No adjustment needed', ...(outcome.advice ? { advice: outcome.advice } : {}) })
  }

  // ⚠️ DESTRUCTURED, NOT PROPERTY-ACCESSED, AND THAT IS LOAD-BEARING: a new
  // `AdjustmentOutcome` kind fails to have these fields, so `tsc` flags it here.
  // That guard is real and incidental, so `adjustmentOutcomeHandled.test.ts`
  // asserts the property directly as well.
  const { proposed, status, requiresConfirmation, updatedPlan, blockingErrors, toleratedErrors, ruleEngineVersion } = outcome

  // AI explanation — silent fallback to rule-based summary
  let explanationText: string = proposed.summary
  // Advice with no change behind it is shown as written (§112 Am. 6).
  if (!proposed.wordsOnly) try {
    // AI-DEPTH-10 — pass the most recent non-pending adjustment as continuity context.
    // Null when this is the user's first adjustment ever.
    const previousAdjustment = lastResolvedAdjustmentRes.data
      ? {
          summary:        lastResolvedAdjustmentRes.data.summary as string,
          triggerType:    lastResolvedAdjustmentRes.data.trigger_type as string,
          adjustmentType: lastResolvedAdjustmentRes.data.adjustment_type as string,
          status:         lastResolvedAdjustmentRes.data.status as string,
          daysAgo: Math.max(
            0,
            Math.round(
              (Date.now() - new Date(lastResolvedAdjustmentRes.data.created_at as string).getTime()) / 86_400_000,
            ),
          ),
        }
      : null
    // PROMPT-UNITS-ADJUST-01 — the runner's own units reach the model.
    //
    // ADR-015 Amendment: the AI layer is a display surface, so a miles runner must
    // not be told why their plan changed in kilometres. This route never read
    // `getUserDisplayPrefs`, which is why `buildAdjustmentExplanationPrompt`
    // carried a hardcoded `'km'` as a declared gap.
    const { units } = await getUserDisplayPrefs(serviceSupabase, user.id)
    const prompt  = buildAdjustmentExplanationPrompt(
      proposed, units, buildAthleteContext({ plan }), previousAdjustment)
    const aiRes   = await callAnthropic({
      surface:    'adjust-plan',
      model:      ANTHROPIC_MODEL_DEEP,
      maxTokens:  150,
      messages:   [{ role: 'user', content: prompt }],
      userId:     user.id,
    })
    if (aiRes.ok) {
      const text = aiRes.text.trim()
      if (text) {
        // RESHAPE-FIX-WAVE2A — validate the AI's prose against the structural
        // diff before publishing. The 2026-06-26 incident shipped a summary
        // ("the 24km run stays intact") that flatly contradicted the diff (the
        // 24km run moved). Anti-confabulation rules in the prompt failed to catch
        // it; the validator is the safety net.
        //
        // ⚠️ THE CHECK IS THE ENGINE'S, THE FALLBACK IS OURS. `acceptAiSummary`
        // asks "does this prose contradict what I changed?" and the engine is the
        // only thing holding the diff. What the runner reads on a rejection is the
        // caller's call: the rule-engine summary, silently (ADR-006), with the
        // reason logged so prompt drift surfaces.
        const verdict = acceptAiSummary(proposed, text)
        if (verdict.ok) {
          explanationText = text
        } else {
          console.warn('[adjust-plan] AI summary rejected by validator:', verdict.reason)
        }
      }
    }
  } catch {
    // silent fallback to rule-based summary
  }

  // RESHAPE-FIX-WAVE3-PHASE2 (Hutchinson) — the constitutional layer ran on the
  // reshaped plan INSIDE the engine, BEFORE anything is persisted, and the
  // prospective plan was built ONCE (reused by the auto-apply save below).
  //
  // ⚠️ THE CHECK IS THE ENGINE'S; THE REACTION IS DELIBERATELY NOT. Dev/test:
  // error-severity violations throw so property and matrix tests fail loudly.
  // Prod: record to `ops_events` and soft-degrade rather than break the runner's
  // flow, mirroring `generateRulePlan`'s posture. Both stay here, verbatim,
  // because the message and the ops event are observable and a refactor must not
  // quietly reword either (ADJUST-ENGINE-ENTRY-01).
  // 🩹 RESHAPE-SCOPE-TO-CHANGE-01 / §134 — THE BOARD'S SECOND BINDING CONDITION.
  //
  // §134 refuses only on what a reshape INTRODUCED, so breaches the plan already carried no
  // longer block. That is correct and it is NOT the same as deciding they are fine:
  // measured on 2026-11-03, 17 stored plans carry error-severity violations that will now
  // be tolerated, and the set includes load rules — `INV-PLAN-LR-MAX-WEEKLY-PCT` on 3,
  // `INV-PLAN-ONRAMP-FLOOR` on 4, `INV-PLAN-WEEK-1-2-LONG-CAP` on 2.
  //
  // 🩹 Willy's condition, verbatim: *"If 17 plans are carrying load breaches we have decided
  // not to refuse on, I want to be able to list them tomorrow morning."* Not a counter —
  // the codes and the weeks. §93's doctrine is that a pre-existing defect is DECLARED DEBT,
  // NOT AN EXEMPTION, and a debt nobody can enumerate is an exemption wearing a better word.
  //
  // ⚠️ RECORDED BEFORE THE REFUSAL CHECK, deliberately: a reshape can both introduce a
  // breach AND sit on pre-existing ones, and the refusal path returns early. Recording
  // second would have made the tolerated set invisible on exactly the plans carrying most
  // of it. Repair is tracked as `STORED-PLAN-DEBT-REPAIR-01`.
  if (toleratedErrors.length > 0) {
    await recordOpsEvent(
      'reshape_preexisting_tolerated',
      { route: 'adjust-plan', week_n: weekN, trigger: proposed.trigger.type,
        violations: toleratedErrors.map(v => ({ code: v.code, week: v.week, message: v.message, ...(v.unverified ? { unverified: true } : {}) })) },
      user.id,
    )
  }

  if (blockingErrors.length > 0) {
    if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') {
      throw new Error(`reshape produced invalid plan: ${blockingErrors.map(v => v.code).join(', ')}`)
    }
    await recordOpsEvent(
      'reshape_invalid',
      { route: 'adjust-plan', week_n: weekN, trigger: proposed.trigger.type,
        violations: blockingErrors.map(v => ({ code: v.code, week: v.week, message: v.message, ...(v.unverified ? { unverified: true } : {}) })) },
      user.id,
    )
    console.error('[adjust-plan] reshape validation failed', blockingErrors)
    // 🔴 SKIP-MAKEUP-DAY-01: a change that breaks the plan's rules is NEVER offered. It used to be written as a pending
    // adjustment anyway, so the runner could confirm it and `savePlanForUser` (which logs, never refuses, in
    // production) would have saved it. The runner's own action (the skip) is already recorded; the plan stays as it is.
    //
    // 🔴 PLAN-CHECK-REFUSED-01 (2026-11-03) — `refused` IS THE WHOLE FIX, and the shape it replaces mattered.
    // This returned `{ adjustment: null, message: 'No adjustment needed' }`, which is the SAME body the
    // engine returns when it genuinely found nothing. `ReshapeScreen` reads `adjustment: null` as `clean`
    // and renders a green tick over "Plan looks good." So a refusal was displayed as reassurance, and
    // `onChecked(false)` stamped "Last checked …" as a check that ran and found nothing.
    //
    // `validateReshapedPlan` returns EVERY error in the plan, not only new ones or the touched week, so one
    // historical defect anywhere refuses every adjustment forever: 18 of 39 live plans (46%), measured at
    // 20 / 51% before the 2 plans §40b Am.4 had frozen were remediated on 2026-11-03. Those
    // runners were being told their plan looks good by a check that declined to run.
    //
    // ⚠️ `adjustment: null` IS KEPT so no existing caller changes behaviour; `refused` is additive and the
    // only client that reads it is `ReshapeScreen`. The ops event above is unchanged — it was already
    // correct, and it is what the daily digest used to find this.
    return NextResponse.json({ adjustment: null, refused: 'plan_invalid', message: 'No adjustment needed' })
  }

  const adjustmentRow = {
    user_id:         user.id,
    week_n:          weekN,
    trigger_type:    proposed.trigger.type,
    // Later long runs held back with this change (§112 Am. 4) sit beside the trigger, so confirm and revert can write them.
    trigger_detail:  proposed.laterLongRuns ? { ...proposed.trigger.detail, later_long_runs: proposed.laterLongRuns } : proposed.trigger.detail,
    adjustment_type: proposed.adjustmentType,
    summary:         explanationText,
    sessions_before: proposed.sessionsBefore,
    sessions_after:  proposed.sessionsAfter,
    status,
    rule_engine_version: ruleEngineVersion,
    confirmed_at:    status === 'auto_applied' ? new Date().toISOString() : null,
  }

  // 🔴 ADJUST-LEDGER-DUPLICATE-01 (2026-11-10) — A DOUBLE-INVOCATION WROTE A SECOND IDENTICAL
  // ROW, AND THE GUARD THAT EXISTS FOR THIS COULD NOT SEE IT.
  //
  // There is already a duplicate guard above — "return any existing pending adjustment rather
  // than creating a duplicate" — and it is scoped to `status: 'pending'`. ⚠️ **An auto-applied
  // adjustment never passes through `pending`**, so the only status the guard protects is the
  // one that already blocks itself, and the statuses that actually duplicated in production
  // (`auto_applied`, `reverted`) were unguarded. The population excluded the cases at risk.
  //
  // 📐 MEASURED ON PRODUCTION, 22 ledger rows, and the item's premise was wrong by 4×. It read
  // "8 of 22 rows are duplicates — 4 pairs". Grouping by `(user, week_n, trigger_type, status)`
  // and never comparing `trigger_detail` is what produced that: **four of the five sub-10-second
  // pairs are DISTINCT MOVES**, mostly a runner shuffling two sessions in one interaction
  // (week 21: `wed → thu` then `tue → wed`, two seconds apart; week 17: `wed → tue` then
  // `wed → thu`, a correction). **Exactly one pair is a true duplicate** — week 6 `zone_drift`,
  // identical `{rpe: 8, source: rpe_disconnect, sessionType: easy}` four seconds apart. So the
  // ledger is **2 of 22 (9%)**, not 36%.
  //
  // 🔑 WHICH IS WHY THIS MATCHES ON `trigger_detail` AND NOT ON A UNIQUE INDEX. The item's
  // candidate — a unique index on `(user_id, week_n, trigger_type) where superseded_at is null`
  // — **would forbid all four legitimate chains**, and it needs a migration and a GRANT. The
  // payload is the measured discriminator: identical on the one real duplicate, different on
  // every chain. No migration, and it cannot refuse a move the runner actually made.
  // Asked for by hand, or by a skip or a move, an offer declined earlier is made again: a declined row has nothing left to confirm.
  const openIdentical = duplicateOf(isManual || isExplicitSignal ? weekRows.filter(r => r.status !== 'reverted') : weekRows, adjustmentRow)
  if (openIdentical) {
    await recordAdjustmentCheck(serviceSupabase, user.id, !proposed.wordsOnly && openIdentical.status !== 'reverted')
    const { data: existing } = await serviceSupabase
      .from('plan_adjustments')
      .select('*')
      .eq('id', openIdentical.id)
      // ⚠️ PLAN-WEEK-COLLISION-01, and `supersedeCoverage.test.ts` caught this on the way in.
      // The id comes from `weekRows`, which is already filtered, so the row is provably live —
      // but a read that is correct only because ANOTHER query filtered is correct by
      // inheritance, and the next edit to that query breaks this one silently.
      .is('superseded_at', null)
      .maybeSingle()
    return NextResponse.json({
      adjustment: existing,
      requires_confirmation: existing?.status === 'pending',
      deduplicated: true,
      ...(proposed.wordsOnly ? { advice: proposed.summary } : {}),
    })
  }

  const { data: inserted, error: insertError } = await serviceSupabase
    .from('plan_adjustments')
    .insert(adjustmentRow)
    .select()
    .single()

  if (insertError) {
    console.error('[adjust-plan] insert failed', insertError.message)
    return NextResponse.json({ error: 'Failed to save adjustment' }, { status: 500 })
  }

  // For auto-applied adjustments, update the plan immediately (updatedPlan was
  // computed + constitutionally validated above).
  if (status === 'auto_applied') {
    // The row is written first on purpose: the other order can leave a changed plan with nothing recording or undoing
    // it. So a save that throws takes its row back (ADJUST-ROW-BEFORE-SAVE-01), or the app would list a change that
    // never happened and the next check would match it as a duplicate and save nothing.
    try {
      await savePlanForUser(user.id, updatedPlan, serviceSupabase, planVersion !== null
      ? { expect_version: planVersion }
      // ⚠️ UNREACHABLE, and the reason says so rather than describing a case that cannot arise.
      // This route reads via `readPlanJson` and refuses with a 404 when there is no plan, so it
      // never reaches a save without a version. The first version of this line said "migrate-on-read
      // or first write" — neither of which exists on this path.
      : { unchecked: 'unreachable: this route 404s when readPlanJson returns no plan, so a save without a version cannot happen here' })
    } catch (err) {
      const refused = saveWasRefused(err)
      // Recorded before anything else is asked of a database that has just failed.
      await recordOpsEvent(
        'plan_save_failed',
        { route: 'adjust-plan', week_n: weekN, message: err instanceof Error ? err.message : String(err), refused },
        user.id,
      )
      // Only when the database refused the save: one that lost its connection may still land, and retiring that row
      // would hide a real change and let the next check cut again. `ops/reshape-integrity` reports a row left with no
      // save after it.
      if (refused) {
        const retire = () => serviceSupabase.from('plan_adjustments')
          .update({ status: 'reverted', superseded_at: new Date().toISOString() }).eq('id', inserted.id)
        let { error } = await retire()
        if (error) ({ error } = await retire())
        if (error) await recordOpsEvent('unsaved_change_not_retired', { route: 'adjust-plan', week_n: weekN, adjustment_id: inserted.id, message: error.message }, user.id)
      }
      throw err
    }

    // RESHAPE-FIX-WAVE3-PHASE2 (NOTIF quietness) — an auto-applied adjustment is
    // sub-threshold by construction (§69: high-magnitude changes route to
    // `pending` and DO push, below). A lock-screen ping for a small silent trim
    // is notification noise, so we no longer push here. Visibility stays passive
    // and discoverable: the durable inbox row below + the Me-screen "what changed
    // this week" audit surface. Manual adjustments are the user's own change —
    // no inbox row either.
    // WATCHED-SIGNALS-DISCLOSURE-01 — and never for a change that changed nothing: a
    // `shadow_load` observation auto-applies with identical before/after sessions, and was
    // announced as "Plan's been shifted." (1 of the 5 such inbox rows in production, 2026-11-21).
    if (!isManual && (changesSessions(proposed) || proposed.wordsOnly)) {
      const url = '/dashboard?screen=plan'
      void recordNotification(user.id, {
        type:  'plan_adjustment',
        title: proposed.wordsOnly ? BRAND.push.planNeedsReview : BRAND.push.planAdjusted,   // nothing was shifted
        body:  explanationText,
        url,
      })
    }
  }

  // NOTIF-01 (pending path) — engine detected something that needs the runner's
  // confirmation but previously had no active channel to reach them. Without this,
  // the adjustment sits silently in the DB until they happen to open Me.
  //
  // Scope: automatic triggers only. Skip and reorder are user-initiated
  // (isExplicitSignal) — they already know what they asked for. Manual
  // (ReshapeScreen "Check now") is the user polling — no notification either.
  //
  // Deep-link to Me so the "1 change pending · Tap to review" badge is the
  // first thing they see. One more tap takes them to ReshapeScreen to confirm.
  if (status === 'pending' && !isManual && !isExplicitSignal) {
    const url = '/dashboard?screen=me'
    void notifyUser(user.id, {
      title: BRAND.push.planNeedsReview,
      body:  explanationText,
      tag:   'plan-adjustment',
      data:  { url },
    })
    void recordNotification(user.id, {
      type:  'plan_adjustment',
      title: BRAND.push.planNeedsReview,
      body:  explanationText,
      url,
    })
  }

  await recordAdjustmentCheck(serviceSupabase, user.id, !proposed.wordsOnly)
  // RESHAPE-FIX-WAVE3: use the magnitude-derived value, not the builder's
  // pre-Wave-3 ad-hoc flag (kept on the proposal type for backward
  // compatibility but no longer authoritative).
  return NextResponse.json({ adjustment: inserted, requires_confirmation: requiresConfirmation, ...(proposed.wordsOnly ? { advice: proposed.summary, plan: updatedPlan } : {}) })
}
