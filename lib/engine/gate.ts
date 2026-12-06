// ADR-027 B3 EXIT — THE GATE: the verifier plus the old checks it does not yet run itself.
//
// Founder sign-off, 2026-12-04, on the evidence of that day: 172 of 173 rules ported, each agreeing with
// `validatePlan` finding for finding on the agreement battery, and on the 45 live plans 0 gaining a code,
// 0 losing one, 0 escalating, 0 unverified. Generation, the save path and the stored-plan path judge plans
// HERE. ⚠️ Generation is still DOUBLE-gated until B4: `generateRulePlan` ends on `enforceViolations(validatePlan(…))`
// and `generateMaintenanceBlock` on `validateMaintenanceBlock`, and the planner's yield loops search on
// `validatePlan`. A magnitude finding carries its measured value, so the adjust path judges WORSENING here too
// (VERIFIER-DETAIL-CARRIES-VALUE-01).
//
// The held set is DERIVED (catalogue INV ids minus `PORTED_RULES`), and `HELD_CHECKS` must cover it
// exactly: a rule the verifier cannot run and the gate does not borrow would be a rule nobody checks.
// `gate.test.ts` holds that both ways.
import type { Plan, GeneratorInput } from '@/types/plan'
import type { Violation } from '@/lib/plan/invariants'
import { RULES } from '@/lib/engine/catalogue/rules'
import { verifyPlan, isUnverified, type VerifierPolicy, type VerifierFinding } from '@/lib/engine/verifier/verifyPlan'
import { buildRunnerProfile, factsFromInput } from '@/lib/engine/profile/buildRunnerProfile'
import { validateStagedRace } from '@/lib/plan/baseBuildValidate'

const PRINCIPLE = new Map(RULES.map(r => [r.id as string, r.principle_ref]))

/** The old checks still borrowed, by rule. Each runs only where the old dispatch ran it. */
export const HELD_CHECKS: Record<string, (plan: Plan) => Violation[]> = {
  // §116 Am. 11: judged by regenerating the race block behind the door, so a port would be the producer
  // checking itself. Base-build plans only, as `validateStoredPlan`'s dispatch ran it.
  'INV-PLAN-STAGED-DOOR-RATIO': plan => plan.meta?.plan_kind === 'base_build'
    ? validateStagedRace(plan).filter(v => v.code === 'INV-PLAN-STAGED-DOOR-RATIO') : [],
}

/** A verifier finding in the shape every gate caller already reads. `actual`/`expected` are not the
 *  verifier's vocabulary; its `detail` carries both, and no gate caller parses either field. */
function asViolation(f: VerifierFinding): Violation {
  return {
    code: f.rule_id, principle_ref: `CoachingPrinciples ${PRINCIPLE.get(f.rule_id) ?? ''}`.trim(),
    severity: f.severity, week: f.week, ...(f.day ? { day: f.day } : {}),
    message: f.detail, actual: '', expected: '',
    ...(isUnverified(f) ? { unverified: true as const } : {}),
  }
}

/**
 * The date a plan is judged AS OF: the day it was generated, else the Monday it starts, else its first week.
 * Read from the plan, never the clock (ARCH-ENG-005), so generation, the audit, a re-save and an adjustment all
 * judge one plan against one runner; the profile reads it for age and §10's benchmark staleness. `null` when the
 * plan carries none of the three (the type requires `plan_start`; 0 of 45 live plans lack it, 2026-12-04).
 */
export function planAsOf(plan: Plan): string | null {
  const meta = (plan.meta ?? {}) as unknown as { generated_at?: unknown; plan_start?: unknown }
  for (const d of [meta.generated_at, meta.plan_start, plan.weeks?.[0]?.date]) {
    if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10)
  }
  return null
}

export interface GateOptions {
  /** A reshape is answerable only for the week it touched on the two week-scoped copy rules (the same
   *  scope `validateReshapedPlan` applied). */
  reshapedWeekN?: number
}

const RESHAPE_WEEK_SCOPED = new Set(['INV-PLAN-COPY-MATCHES-SESSIONS', 'INV-PLAN-LONG-IS-LONGEST-MINS'])

/**
 * Judge a plan. The date it is judged as of is `planAsOf(plan)`, read here and never passed in: a caller-supplied
 * date is how generation and the audit came to judge one plan against two different runners (code review,
 * 2026-12-04: the checkpoint path passed `planStart`, the stored paths `generated_at`).
 */
export function gateViolations(plan: Plan, input: GeneratorInput, policy: VerifierPolicy, opts: GateOptions = {}): Violation[] {
  const asOf = planAsOf(plan)
  // A plan with no date cannot be judged against a runner, and a validator must not throw (`baseBuildValidate.ts`):
  // the save path runs in the browser. It is refused under the rule about the plan's own dates.
  if (asOf == null) return [{
    code: 'INV-PLAN-COVERS-RACE-DATE', principle_ref: `CoachingPrinciples ${PRINCIPLE.get('INV-PLAN-COVERS-RACE-DATE') ?? ''}`.trim(),
    severity: 'error', week: 0, message: 'the plan carries no generated_at, plan_start or first-week date, so it cannot be judged',
    actual: 'no date', expected: 'meta.plan_start',
  }]
  const profile = buildRunnerProfile(factsFromInput(input), { asOf, timezone: null, planStart: plan.meta?.plan_start })
  const found = verifyPlan(plan, { input, profile }, policy).map(asViolation)
  const held = Object.values(HELD_CHECKS).flatMap(check => check(plan))
  const all = [...found, ...held]
  return opts.reshapedWeekN == null ? all
    // An unverified finding carries week 0 whatever week it concerns, so it is never scoped away (code review).
    : all.filter(v => !RESHAPE_WEEK_SCOPED.has(v.code) || v.unverified || v.week === opts.reshapedWeekN)
}
