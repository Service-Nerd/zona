import { getUserFromRequest } from '@/lib/supabase/getUserFromRequest'
import { NextRequest, NextResponse } from 'next/server'
import { adapt } from '@/lib/engine'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { getUserTier } from '@/lib/trial'
import { isFeatureAllowed } from '@/lib/featureAccess'
import { readPlanJson } from '@/lib/plan'
import { applyAnsweredProposal } from '@/lib/supabase/applyAnsweredProposal'
import { recordOpsEvent } from '@/lib/ops/recordOpsEvent'
import type { Plan } from '@/types/plan'

// POST /api/revert-adjustment
// Auth-gated (paid/trial). Reverts a plan adjustment using the sessions_before snapshot.

export async function POST(req: NextRequest) {
  const user = await getUserFromRequest(req)
  // ADJUST-PLAN-SAVE-CLIENT-01 — bearer-authenticated route, so the save must NOT go
  // through the cookie client: on native it has no session and `plans` RLS refused the
  // upsert. It uses the SERVICE client, deliberately. This comment used to say
  // "user-scoped rather than service", which was the fix's abandoned first cut:
  // `savePlanForUser` calls `reanchorCharityGrant`, which UPDATEs `charity_codes`, and a
  // user-scoped client may only SELECT that table, so grants would have stopped
  // re-anchoring silently. adjust-plan carries the full reasoning (corrected
  // 2026-10-16, ADJUST-STATUS-WITHOUT-SAVE-01).
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const tier = await getUserTier(user.id)
  if (!isFeatureAllowed('dynamic_reshape_r20', tier)) {
    return NextResponse.json({ error: 'Subscription required' }, { status: 403 })
  }

  const { adjustment_id } = await req.json()
  if (!adjustment_id) return NextResponse.json({ error: 'adjustment_id required' }, { status: 422 })

  const serviceSupabase = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  // Fetch the adjustment
  const { data: adjustment, error: adjError } = await serviceSupabase
    .from('plan_adjustments')
    .select('*')
    .eq('id', adjustment_id)
    .eq('user_id', user.id)
    .is('superseded_at', null)   // PLAN-WEEK-COLLISION-01: live plan only
    .single()

  if (adjError || !adjustment) {
    // `closed`: read, and no longer there. A failed read is not that, so the card stays.
    return NextResponse.json({ error: 'Adjustment not found', ...(!adjError || adjError.code === 'PGRST116' ? { reason: 'closed' } : {}) }, { status: 404 })
  }

  if (adjustment.status === 'reverted') {
    return NextResponse.json({ error: 'Already reverted' }, { status: 409 })
  }

  // Fetch current plan
  const { plan: planRowPlan, version: planVersion, error: planRowError } = await readPlanJson(serviceSupabase, user.id)
  // PLANS-SINGLE-NOT-MAYBE-01 — a failed READ is not "no plan": answering that would be false.
  if (planRowError) return NextResponse.json({ error: 'Could not load your plan' }, { status: 500 })

  const plan = planRowPlan as Plan | null
  if (!plan) return NextResponse.json({ error: 'No plan found' }, { status: 404 })

  // Restore sessions_before into the plan week
  const weekN        = adjustment.week_n
  const sessionsBefore: any[] = adjustment.sessions_before

  // ADR-027 B4b — the engine applies the answer (`adapt`, ARCH-ENG-012); this route never edits plan JSON.
  const answered = adapt({ kind: 'proposal_answered', plan, weekN, from: adjustment.sessions_after, to: sessionsBefore, triggerDetail: adjustment.trigger_detail,
    triggerType: adjustment.trigger_type, now: new Date().toISOString(),
    answer: adjustment.status === 'pending' ? 'declined' : 'undone' })
  // 🔴 ADJUST-WEEK-COORD-01 — NO MATCHING WEEK: RESOLVE THE ROW, NEVER SAVE THE PLAN.
  // With nothing on the else this used to SAVE the unchanged plan (an archive row and a write for
  // nothing) and mark the row `reverted`. Marking it is right and is kept: "reverted" claims the
  // change is not in the plan, and with no week carrying it, it is not. It is the asymmetric twin
  // of confirm, which REFUSES here because "confirmed" would claim the change IS in the plan.
  // ⚠️ Refusing both would strand a pending row for good: confirm 409, revert 409, and
  // adjust-plan re-serves the pending row before it runs the engine, so the runner could never
  // clear the card and no new adjustment could be made (code review, 2026-11-21).
  if (!answered.ok && answered.reason === 'week_not_found') {
    const nowIso = new Date().toISOString()
    // Code review rounds 2-3: the ROW decides whether a retry can succeed, so it is written first.
    // A failed row write → 500 with nothing else touched (the row stays pending, the retry works,
    // Me still agrees with the card). The flag is written only after; its failure is recorded and
    // the resolution stands, because a retry would meet "Already reverted".
    const rowRes = await serviceSupabase.from('plan_adjustments').update({ status: 'reverted', reverted_at: nowIso }).eq('id', adjustment_id)
    if (rowRes?.error) {
      await recordOpsEvent('adjustment_week_not_found', { route: 'revert-adjustment', week_n: weekN, row_error: rowRes.error.message }, user.id)
      return NextResponse.json({ error: 'Could not resolve this change' }, { status: 500 })
    }
    const flagRes = await serviceSupabase.from('user_settings')
      .update({ last_adjustment_check_at: nowIso, last_adjustment_check_found_change: false })
      .eq('id', user.id)
    await recordOpsEvent('adjustment_week_not_found', {
      route: 'revert-adjustment', week_n: weekN, row_error: null, flag_error: flagRes?.error?.message ?? null,
    }, user.id)
    return NextResponse.json({ plan, reason: 'week_not_found' })
  }
  // READINESS-WRONG-DAY-01 — only the days that changed, and never a malformed row.
  if (!answered.ok) return NextResponse.json({ error: 'This change can no longer be applied' }, { status: 409 })
  const updatedPlan = answered.plan

  // Resetting last_adjustment_check_found_change here too (see same comment
  // in confirm-adjustment): reverting is the resolution of a pending change,
  // so the Me-screen flag should reflect "nothing pending" after this runs.
  // ADJUST-STATUS-WITHOUT-SAVE-01 (2026-10-16) — SAVE FIRST, THEN MARK IT DONE.
  // These three writes used to run together in one `Promise.all`, so when the save
  // rejected the row had ALREADY flipped to `reverted` and the Me flag to "nothing
  // pending": the adjustment claimed to be applied while the plan was unchanged, and
  // the change card vanished on the next load with nothing to retry. Nothing was
  // recorded either; only `adjust-plan` emitted `plan_save_failed`. Now a failed save
  // leaves the row `pending`, which is what the client already assumes (it keeps the
  // card visible on any non-200).
  //
  // CONFIRM-REVERT-WRITE-ERRORS-01 (2026-11-25) — see `applyAnsweredProposal`, the single owner
  // of the save + conditional transition shared with the three sibling routes.
  //
  // ⚠️ `fromStatus` is the status READ above, not a constant. This route accepts a row that is
  // `pending` OR `confirmed` (it refuses only one already `reverted`), so hardcoding `'pending'`
  // would make every revert-after-confirm report a conflict.
  const written = await applyAnsweredProposal(serviceSupabase, {
    userId:  user.id,
    route:   'revert-adjustment',
    plan:    updatedPlan,
    proposal: { table: 'plan_adjustments', id: adjustment_id, fromStatus: adjustment.status, answer: 'reverted' },
    // ARCH-ENG-016 — the plan saved below is derived from the row read above, so the version
    // read with it is exactly the one being replaced. A real compare-and-set.
    concurrency: planVersion !== null
      ? { expect_version: planVersion }
      : { unchecked: 'readPlanJson returned a plan with no version, which cannot happen for an existing row' },
    clearAdjustmentFlag: true,
    detail:  { week_n: weekN },
  })
  if (!written.ok) return NextResponse.json({ error: 'Could not save the plan' }, { status: 500 })

  return NextResponse.json({ plan: updatedPlan })
}
