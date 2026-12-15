import type { Plan, GeneratorInput } from '@/types/plan'
import {
  type Tier,
  type Violation,
  type ComposePlanWithFoundationResult,
  errorBaseline,
  statusForReason,
  repairEnrichedCopy,
  stripZonesWithoutAMax,
} from '@/lib/engine'
import type { DistanceUnits } from '@/lib/format'
import { recordOpsEvent } from '@/lib/ops/recordOpsEvent'
import { enrich, type EnrichOutcome } from './enrich'

/** The meta keys `composePlanWithFoundation` decides: added, replaced or removed. The runway pair it writes from
 *  the runway; the ramp pair it re-derives from the ASSEMBLED plan (`reconcileLoadResidualNote`), so the rule plan's
 *  copy can name the wrong week once foundation weeks exist. */
// `difficulty_note` since DIFFICULTY-NOTE-WEEKS-01: compose names the foundation weeks in it, and enrich's meta is the rule plan's.
const COMPOSE_OWNED_META = ['uncovered_runway_weeks', 'uncovered_runway_note', 'load_residual_note', 'load_residual_week', 'load_residual_weeks', 'difficulty_note'] as const

// ── L6, behind one door (ENGINE-ENRICH-ENTRY-01, 2026-11-30) ─────────────────
//
// ADR-027's L6 is enrichment. `lib/plan/engine.ts` gave L1-L5 one entry a year
// ago; this is its twin, and until today L6 had none: `app/api/generate-plan/route.ts`
// imported FIVE enrichment modules and sequenced them itself across 169 lines
// inside a `ReadableStream` handler. The route was the orchestrator and L6 was a
// bag of parts.
//
// 🔑 THE SEAM IS: **what to enrich is L6's; how to deliver it is HTTP's.** This
// module decides and records. It does not stream, it does not hold the function
// open, and it does not write to the database - `waitUntil`, the NDJSON frames
// and the ENRICH-SERVER-SAVE-01 backstop all stay in the route, because every
// one of them is a property of the RESPONSE rather than of the plan.
//
// ⚠️ IT IS A MOVE, NOT A REWRITE. The body below is route lines 433-601 at
// `f2d34215`, dedented by six, with ONE edit: the `plan_rule_invalid` comment, whose
// stated reason was false and is corrected at its site. Verified by `diff` rather
// than asserted — that is the only hunk. The aliasing is load-bearing (`finalPlan`
// IS `composedRule` until `enrich()` returns), which is why nothing else was tidied
// on the way through: FOUNDATION-META-ALIAS-01 is what that costs when it is got wrong.
//
// ⚠️ WHAT IT DOES NOT OWN, AND THE SECOND COPY THAT PROVES IT.
// `scripts/reenrich-plans.ts` writes the same enrich -> baseline -> repair
// sequence out by hand, with a different baseline (`validateSavedPlan`, not
// `composeViolations`), no foundation re-attach and no ops events. It is NOT
// converted here and it is NOT a caller of this entry. `enrichRepair.test.ts`
// holds both files in one population for exactly that reason; two chains is the
// honest count, and a single-owner claim covering only one of them would be the
// `TIER-OWNER-01` shape all over again.

/** Everything L6 needs, and nothing about the response it will travel in. */
export type EnrichPlanRequest = {
  /** Foundation-FREE. §57: the model must never see or touch foundation-week copy. */
  rulePlan: Plan
  /** What the runner receives, and the plan that gets stamped. ADR-020 Option A. */
  composedRule: Plan
  /** `composedRule`'s OWN violations, from the engine - never re-validated here. */
  composeViolations: Violation[]
  input: GeneratorInput
  tier: Tier
  userId: string
  displayUnits: DistanceUnits
  gapClass: ComposePlanWithFoundationResult['gapClass']
}

/**
 * Enrich a generated plan, repair what the model broke, and stamp the outcome.
 *
 * ⚠️ MAY REJECT, DELIBERATELY. `validatePlan` and the revert helpers are synchronous
 * and are not written not-to-throw, and the caller's `waitUntil` contract needs a
 * promise that never rejects - so the catch belongs at the caller, where the fallback
 * (`composedRule`, stamped `fetch_failed`) is a decision about the RESPONSE. Swallowing
 * here would make the route's documented guard unreachable, which is a gate aimed at an
 * impossible failure mode.
 */
export async function enrichPlanForRunner(req: EnrichPlanRequest): Promise<Plan> {
  const { rulePlan, composedRule, composeViolations, input, tier, displayUnits, gapClass } = req
  // Named `user` so the moved body below reads unchanged.
  const user = { id: req.userId }


  // ENRICH-ATTRIB-01 (2026-09-03) — baseline the rule plan's OWN violations
  // BEFORE enrichment runs. generateRulePlan validates itself, but in
  // production it only console.errors and returns the plan (ruleEngine.ts
  // — never break the user). So the rule plan reaching this point may
  // already carry error-severity violations, and the post-enrich check
  // below must not attribute them to the AI. See the incident note there.
  //
  // ADR-020 Option A — baselined on composedRule (with foundation weeks),
  // not the foundation-free rulePlan, and reuses composeViolations rather
  // than calling validatePlan a second time on the same plan. The
  // post-enrich comparison below re-attaches foundation weeks onto
  // finalPlan before diffing, so both sides of the diff are apples-to-apples.
  const baseline = errorBaseline(composeViolations)

  // A rule plan that violates its own constitution is a separate, more
  // serious defect than a failed enrichment, and it had no durable signal
  // at all — console.error on a Vercel function is not a record.
  //
  // 🔴 THIS COMMENT USED TO SAY the event was recorded in the ROUTE "because
  // lib/plan/* must stay free of the service-role client (it is imported by
  // DashboardClient)", and that was the stated reason the decision and its record
  // sat in different files. It was false when written and is measurably false now:
  // `engine.ts`, `enrich.ts` and `enrichMaintenance.ts` are all in this directory
  // and all import `recordOpsEvent`, and `enginePurity.test.ts` bans a DIRECT
  // `@supabase/` import, which this is not. A record belongs beside the decision
  // that produces it.
  if (baseline.size > 0) {
    await recordOpsEvent(
      'plan_rule_invalid',
      { codes: Array.from(baseline), tier, race_distance_km: input.race_distance_km },
      user.id,
    )
  }

  let finalPlan: Plan = composedRule
  let outcome: EnrichOutcome
  try {
    // enrich() takes the foundation-free rulePlan, never composedRule —
    // the AI must never see or touch foundation-week copy (§57;
    // ADR-020's own blast-radius table confirms this is correct by
    // design, not an oversight).
    const result = await enrich(rulePlan, input, tier, user.id, displayUnits, composedRule)
    // Re-attach foundation weeks the enricher never saw. Mirrors,
    // almost verbatim, what GeneratePlanScreen used to do client-side
    // at the final_plan merge point — now server-side, ahead of the
    // post-enrich validatePlan check below so it sees the full plan.
    const foundationWeeks = composedRule.weeks.filter(w => w.n <= 0)
    // 🔴 ENRICH-META-RUNWAY-LOST-01 (2026-11-30) — THE META MUST BE MERGED, NOT INHERITED.
    //
    // `result.plan` IS `rulePlan` (enrich mutates it in place and hands it back), and a
    // spread copies `meta` BY REFERENCE — so before this line existed `finalPlan.meta` was
    // `rulePlan.meta`, and every field `composePlanWithFoundation` had added to its own
    // FRESH meta was silently absent from the plan the runner ends up with.
    //
    // 📐 Measured over a 3,406-row grid: compose ADDS exactly two keys
    // (`uncovered_runway_weeks` 2,268 rows, `uncovered_runway_note` 2,046) and CHANGED or
    // DROPPED none, as of 2026-11-30. Both were lost. So `RunwayRevealCard` rendered off the `rule_plan` frame
    // and then VANISHED when `final_plan` landed, and the persisted plan carried no record
    // of a declaration the runner had already been shown.
    //
    // 📐 On 2026-11-30 compose added two keys enrich never writes and changed no shared key in 3,406 rows;
    // enrich adds `coach_intro`/confidence after compose has run (not `notes` since ENRICH-NOTES-UNREAD-01). ⚠️ SINCE 2026-12-06 COMPOSE CHANGES SHARED KEYS: it re-derives the ramp note from the
    // assembled plan and can remove a runway note. COMPOSE_OWNED_META settles those keys after the spread.
    // ⚠️ THE ORDER IS LOAD-BEARING FOR `coach_intro` and confidence: enrich writes them on the rule plan's meta and
    // `composedRule.meta` holds the copy from before enrichment, so enrich's meta must be spread last. (It was
    // stated for `notes` until ENRICH-NOTES-UNREAD-01.) No arm here runs a SUCCESSFUL enrichment (no API key), so
    // a mutation reversing the spread stays green: this is from reading the code, not a test.
    //
    // ⚠️ AND IT MUST BE BOTH BRANCHES. `uncovered_runway_weeks` is set on the `skip`
    // decision too, which has NO foundation weeks — 2,268 adds against 1,515 rows with
    // foundation weeks, so the majority are the branch that used to return `result.plan`
    // untouched. **This is FOUNDATION-META-ALIAS-01's fix seen from the other side:** making
    // compose's meta fresh is what stranded these fields on it.
    // ⚠️ COMPOSE ALSO CHANGES AND DROPS KEYS NOW (B5-NOTE-TRUTH-JUDGED-01): the ramp note follows the assembled
    // plan, and a runway note is removed when no weeks are uncovered. Enrich's meta is the rule plan's, so the
    // spread would put the old values back. For the keys compose owns, its answer, present or absent, is kept.
    const mergedMeta: Record<string, unknown> = { ...composedRule.meta, ...result.plan.meta }
    for (const k of COMPOSE_OWNED_META) {
      if (k in composedRule.meta) mergedMeta[k] = (composedRule.meta as unknown as Record<string, unknown>)[k]
      else delete mergedMeta[k]
    }
    // §32 Am. 1 — compose may have MOVED the tune-up offer off a week its verdict warns, writing copies of the weeks
    // it touched (never `rulePlan`'s). Enrich never writes the field, so compose's placement is the answer, as for
    // COMPOSE_OWNED_META (code review, 2026-12-07: without this the callout went back to the warned week).
    const composedCallout = new Map(composedRule.weeks.map(w => [w.n, w.tune_up_callout]))
    const mainWeeks = result.plan.weeks.map(w => {
      const c = composedCallout.get(w.n)
      if (c === w.tune_up_callout) return w
      const { tune_up_callout: _dropped, ...rest } = w
      return (c ? { ...rest, tune_up_callout: c } : rest) as typeof w
    })
    finalPlan = { ...result.plan, meta: mergedMeta as unknown as Plan['meta'], weeks: [...foundationWeeks, ...mainWeeks] }
    outcome = result.outcome
  } catch (e) {
    // enrich() is written not to throw; this is the backstop.
    console.error('[generate-plan] enrich threw unexpectedly', e)
    outcome = {
      status: 'failed',
      reason: 'fetch_failed',
      detail: e instanceof Error ? e.message : String(e),
    }
  }

  finalPlan.meta.enrichment =
    outcome.status === 'applied' ? 'applied' : statusForReason(outcome.reason)

  // PV2-A — re-validate AFTER enrichment. The copy invariants
  // (INV-PLAN-COPY-MATCHES-SESSIONS, -THEME-MATCHES-PRESCRIPTION,
  // -TAPER-COPY-MATCHES-DURATION, -NO-PLACEHOLDER-COPY) run inside
  // generateRulePlan, i.e. BEFORE the AI rewrites labels/themes/notes — so
  // an enricher that promises a session the week doesn't contain sailed
  // through unchecked. The rule plan is already valid; enriched voice is a
  // paid nicety, and a correct plan is not negotiable. If enrichment
  // introduced an error-severity violation, fall back to rule copy.
  //
  // ENRICH-ATTRIB-01: "introduced" means NEW relative to `baseline`. The
  // original code compared against zero, so one pre-existing engine
  // violation discarded every enriched plan — and the enricher cannot
  // produce most violation classes at all (EnrichedWeekSchema exposes only
  // label, theme and coach_notes; it cannot touch a single numeric).
  if (outcome.status === 'applied') {
    // ENRICH-RESTORE-REPAIR-01 — one validation pass, inside the owner, rather than
    // the route computing `introduced` and the owner computing it again.
    const repair = repairEnrichedCopy(finalPlan, composedRule, baseline, input)
    const introduced = repair.introduced
    if (repair.outcome !== 'clean') {
      // ENRICH-PARTIAL-01 (2026-09-04) — revert the OFFENDING WEEKS, not
      // the whole plan.
      //
      // The old behaviour discarded every week's copy for one bad word on
      // one week. Observed on a real trial plan: two §27 violations, on two
      // of the five weeks that carry no intensity, cost the runner enriched
      // copy across all fourteen. Base phase is all-easy BY DESIGN (§4/§5),
      // so the runners with the most exposure are beginners and finish-goal
      // plans — the ones least likely to know the app should sound
      // different, and most likely to be on trial.
      //
      // A partial revert leaves the plan correct everywhere and enriched
      // almost everywhere, which strictly dominates correct-everywhere and
      // enriched-nowhere. The full revert remains the fallback for anything
      // that cannot be attributed to a week (plan-level and meta checks),
      // and for the case where reverting the named weeks does not actually
      // clear the violations — re-validated rather than assumed.
      // ENRICH-PARTIAL-02 (2026-10-02) — try the NARROWEST repair first.
      //
      // A week is still too wide. Measured on live traffic the same day: one
      // mis-named zone in ONE coach note cost a runner week 20 entirely, and
      // another lost weeks 10, 12-16 and 18 — five sessions each, four of
      // which were fine. ⚠️ Neither cause is a false positive: the prompt
      // says "NEVER NAME A ZONE OTHER THAN THE SESSION'S OWN" and "never add
      // a stride note to a session that has NO strides field", so the model
      // broke an instructed rule and the invariants are right. The only
      // honest lever is how much copy one mistake destroys.
      //
      // Ladder: session -> week -> full, and EVERY rung is re-validated
      // rather than assumed, which is the rule ENRICH-PARTIAL-01 already set.
      // ENRICH-RESTORE-REPAIR-01 — the ladder lives in one owner so the voice-restore
      // script runs the same repair. ADR-020 Option A: composedRule, not rulePlan,
      // because rule copy for a foundation week is only on the composed plan, and a
      // full revert to rulePlan used to drop the runner's foundation block.
      const repaired = repair.outcome !== 'full_revert'   // 'clean' cannot reach here
      const repairedAtSessionLevel = repair.outcome === 'partial_revert_session'
      const { badSessions, badWeeks } = repair
      finalPlan = repair.plan
      finalPlan.meta.enrichment = repaired ? 'applied_partial' : 'failed_invalid_copy'

      // Recorded AFTER the decision so the event says what actually
      // happened. Reporting it before meant every partial repair still
      // logged as a flat failure, which is how a fixed problem keeps
      // looking broken in the data.
      console.error(
        `[generate-plan] enrichment introduced invariant violations (${repaired ? 'reverted ' + badWeeks.size + ' week(s)' : 'full revert'})`,
        introduced.map(v => `${v.code}@W${v.week}`))
      await recordOpsEvent(
        'plan_enrich_failed',
        {
          reason: 'post_enrich_invalid',
          // ENRICH-PARTIAL-02 — the RUNG matters in the data. A session
          // revert and a week revert both used to log as 'partial_revert',
          // so the narrowing would have been invisible in production and
          // the next person measuring blast radius would see no change.
          outcome: !repaired ? 'full_revert'
            : badSessions.size > 0 && repairedAtSessionLevel ? 'partial_revert_session'
            : 'partial_revert',
          reverted_sessions: repairedAtSessionLevel ? Array.from(badSessions) : undefined,
          reverted_weeks: !repaired ? 'all' : repairedAtSessionLevel ? undefined : Array.from(badWeeks),
          codes: introduced.map(v => v.code),
          // ENRICH-PARTIAL-01 — `weeks` and `messages` added 2026-09-04.
          // The event recorded codes and nothing else, so diagnosing the
          // real failure meant reconstructing by hand which weeks could
          // even trip §27. One field would have made it a two-minute job.
          weeks: introduced.map(v => v.week),
          messages: introduced.slice(0, 3).map(v => v.message),
          pre_existing: Array.from(baseline),
          tier,
          race_distance_km: input.race_distance_km,
        },
        user.id,
      )
    }
  }

  // Silent to the user (ADR-006), visible to us. Awaited so the row is
  // durable before the stream closes — recordOpsEvent never throws.
  if (outcome.status === 'failed') {
    await recordOpsEvent(
      'plan_enrich_failed',
      { reason: outcome.reason, detail: outcome.detail, tier, race_distance_km: input.race_distance_km },
      user.id,
    )
  }

  // Belt-and-braces: composedRule.meta already carries this (shared meta
  // reference with rulePlan, stamped before enrich() ran), but finalPlan
  // may be a fresh object from enrich()'s own meta-spread — stamp
  // explicitly rather than depend on that being complete.
  finalPlan.meta.foundation_gap_class = gapClass

  // ZONE-TEXT-NO-ZONES-01 (code review): the model writes coach notes after the engine's strip ran, and its prompt
  // speaks of Zone 2. On a plan with no zones, its words go through the same swap.
  stripZonesWithoutAMax(finalPlan)

  return finalPlan
}

// Re-exported so the route has ONE enrichment import. These three are the
// CALLER's by doctrine and are not consolidated: `generateFreeIntro` is the free
// tier's own single AI line (ADR-003 - it is gated on a row count the route reads),
// `shouldServerPersist` is the predicate for a WRITE the route owns (ARCH-ENG-016),
// and `statusForReason` is what the route stamps in its own catch.
export { generateFreeIntro } from './freeIntro'
export { shouldServerPersist } from '@/lib/engine'
export { statusForReason } from '@/lib/engine'
export type { EnrichOutcome }
