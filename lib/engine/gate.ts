// ADR-027 B3 EXIT — THE GATE: the verifier plus the old checks it does not yet run itself.
//
// Founder sign-off, 2026-12-04, on the evidence of that day: 172 of 173 rules ported, each agreeing with
// `validatePlan` finding for finding on the agreement battery, and on the 45 live plans 0 gaining a code,
// 0 losing one, 0 escalating, 0 unverified. Generation, the save path and the stored-plan path judge plans
// HERE. `validatePlan` is no longer a gate: it remains inside the planner's own search (ruleEngine's yield
// loops) and inside L6's before/after comparison until those move (B4, B8).
//
// The held set is DERIVED (catalogue INV ids minus `PORTED_RULES`), and `HELD_CHECKS` must cover it
// exactly: a rule the verifier cannot run and the gate does not borrow would be a rule nobody checks.
// `gate.test.ts` holds that both ways.
import type { Plan, GeneratorInput } from '@/types/plan'
import type { Violation } from '@/lib/plan/invariants'
import { RULES } from '@/lib/engine/catalogue/rules'
import { verifyPlan, type VerifierPolicy, type VerifierFinding } from '@/lib/engine/verifier/verifyPlan'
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
  }
}

/**
 * The date a plan is judged AS OF: the day it was generated, else the Monday it starts. Read from the plan, never
 * the clock (ARCH-ENG-005), so the audit, a re-save and an adjustment all judge one plan against one runner.
 * The profile reads it for age and benchmark staleness. A plan that can say neither (the type requires
 * `plan_start`) is refused by name rather than judged against today: the audit catches per row.
 */
export function planAsOf(plan: Plan): string {
  const meta = (plan.meta ?? {}) as unknown as { generated_at?: unknown; plan_start?: unknown }
  for (const d of [meta.generated_at, meta.plan_start, plan.weeks?.[0]?.date]) {
    if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10)
  }
  throw new Error('gate: the plan carries no generated_at, plan_start or first-week date, so there is no date to judge it as of')
}

export interface GateOptions {
  /** The instant the runner is judged as of. A stored plan is judged as of the day it was BUILT (§10's
   *  staleness ramp makes the level depend on it), a new plan as of today. Required: a default would be
   *  a clock read nobody chose. */
  asOf: string
  /** A reshape is answerable only for the week it touched on the two week-scoped copy rules (the same
   *  scope `validateReshapedPlan` applied). */
  reshapedWeekN?: number
}

const RESHAPE_WEEK_SCOPED = new Set(['INV-PLAN-COPY-MATCHES-SESSIONS', 'INV-PLAN-LONG-IS-LONGEST-MINS'])

export function gateViolations(plan: Plan, input: GeneratorInput, policy: VerifierPolicy, opts: GateOptions): Violation[] {
  const profile = buildRunnerProfile(factsFromInput(input), { asOf: opts.asOf, timezone: null, planStart: plan.meta?.plan_start })
  const found = verifyPlan(plan, { input, profile }, policy).map(asViolation)
  const held = Object.values(HELD_CHECKS).flatMap(check => check(plan))
  const all = [...found, ...held]
  return opts.reshapedWeekN == null ? all
    : all.filter(v => !RESHAPE_WEEK_SCOPED.has(v.code) || v.week === opts.reshapedWeekN)
}
