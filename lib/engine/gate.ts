// ADR-027 B3 EXIT — THE GATE: the verifier plus the old checks it does not yet run itself.
//
// Founder sign-off, 2026-12-04, on the evidence of that day: 172 of 173 rules ported, each agreeing with
// `validatePlan` finding for finding on the agreement battery, and on the 45 live plans 0 gaining a code,
// 0 losing one, 0 escalating, 0 unverified. Generation, the save path and the stored-plan path judge plans
// HERE, and since ADR-027 B8 so does construction: the planner's searches, `generateRulePlan`'s own tail and
// `composePlanWithFoundation` ask `judgeForConstruction`, and `generateMaintenanceBlock` asks the verifier's
// maintenance rules. A magnitude finding carries its measured value, so the adjust path judges WORSENING here too
// (VERIFIER-DETAIL-CARRIES-VALUE-01).
//
// The held set is DERIVED (catalogue INV ids minus `PORTED_RULES`), and `HELD_CHECKS` must cover it
// exactly: a rule the verifier cannot run and the gate does not borrow would be a rule nobody checks.
// `gate.test.ts` holds that both ways.
import type { Plan, GeneratorInput } from '@/types/plan'
import type { Violation } from '@/lib/plan/invariants'
import { RULES } from '@/lib/engine/catalogue/rules'
import { verifyPlan, isUnverified, PORTED_RULES, type VerifierPolicy, type VerifierFinding } from '@/lib/engine/verifier/verifyPlan'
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

/** Every rule the gate can emit: the verifier's ported rules plus the held checks. `verify:invariants` holds the
 *  registry against this, so a registered code with no emitter fails there. */
export function gateRuleIds(): string[] {
  return [...PORTED_RULES, ...Object.keys(HELD_CHECKS)]
}

/** A verifier finding in the shape every gate caller already reads. `actual`/`expected` are not the
 *  verifier's vocabulary; its `detail` carries both, and no gate caller parses either field. */
function asViolation(f: VerifierFinding): Violation {
  return {
    code: f.rule_id, principle_ref: `CoachingPrinciples ${PRINCIPLE.get(f.rule_id) ?? ''}`.trim(),
    severity: f.severity, week: f.week, ...(f.day ? { day: f.day } : {}),
    message: f.detail, actual: '', expected: '',
    ...(isUnverified(f) ? { unverified: true as const } : {}),
    ...(f.ramp ? { ramp: f.ramp } : {}),
    ...(f.breach ? { breach: f.breach } : {}),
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

/**
 * Only these verifier rules, for a construction step that reads nothing else (§32 Am. 1's placement reads the two ramp
 * checks). The whole gate costs about a quarter of a generation per call, and the placement runs inside every §95/§98
 * candidate (measured 2026-12-07: 1.30s → 1.62s on `anchorBandFlip`'s threshold case with the full gate). Held checks
 * are not run; a requested rule that could not be evaluated throws, as `judgeForConstruction` does.
 */
export function judgeRulesForConstruction(plan: Plan, input: GeneratorInput, where: string, rules: readonly string[]): Violation[] {
  const asOf = planAsOf(plan)
  if (asOf == null) throw new Error(`${where}: the plan carries no date to judge it as of, so no rule was evaluated`)
  const profile = buildRunnerProfile(factsFromInput(input), { asOf, timezone: null, planStart: plan.meta?.plan_start })
  const vs = verifyPlan(plan, { input, profile }, 'saved', rules).map(asViolation)
  const broken = vs.find(v => v.unverified)
  if (broken) throw new Error(`${where}: ${broken.code} could not be evaluated (${broken.message})`)
  return vs
}

/**
 * The gate, for CONSTRUCTION: the planner deciding what to build and what to tell the runner from the verdict.
 * A rule that could not be evaluated THROWS here, in every environment. Read as a verdict it would steer the
 * build (a crashing §1 check makes every rung "breach") or silently drop the load note it feeds (a crashed ramp
 * check carries no `ramp` numbers). The old checker let the exception surface; so does this (ADR027-B4Z, B8).
 */
export function judgeForConstruction(plan: Plan, input: GeneratorInput, where: string, readsOnly?: readonly string[]): Violation[] {
  // A plan with no date to judge it as of has had NO rule evaluated; its one refusal is not a verdict to build on.
  if (planAsOf(plan) == null) throw new Error(`${where}: the plan carries no date to judge it as of, so no rule was evaluated`)
  const vs = gateViolations(plan, input, 'saved')
  // `readsOnly`: the caller reads only these rules' findings, so only their crash can mislead it. Any other unevaluated
  // rule is left to the caller's `enforceViolations`, which treats it as an error at any severity (code review, B8:
  // composition must not fail a runner's plan in production over a rule the note never reads).
  const broken = vs.find(v => v.unverified && (!readsOnly || readsOnly.includes(v.code)))
  if (broken) throw new Error(`${where}: ${broken.code} could not be evaluated (${broken.message})`)
  return vs
}
