import { describe, it, expect, vi } from 'vitest'

/**
 * ADR027-B4Z code review: the onset ladder and §95's deload comparison judge through the gate, and the gate turns a
 * rule that THROWS into an ordinary-looking `unverified: ` finding. Read as a verdict, a crashing check would steer
 * construction in silence. `generateRulePlan` must throw instead, the way `validatePlan` let the exception surface.
 */
const gate = vi.hoisted(() => ({ broken: false }))
// The verifier is mocked, not the gate: since ADR-027 B8 the ladder and `finalise` call the gate's own
// `judgeForConstruction`, which reaches `gateViolations` inside the module where a module mock cannot see it.
vi.mock('@/lib/engine/verifier/verifyPlan', async (orig) => {
  const real = await orig<typeof import('@/lib/engine/verifier/verifyPlan')>()
  return {
    ...real,
    verifyPlan: (...args: Parameters<typeof real.verifyPlan>) => gate.broken
      ? [{ rule_id: 'INV-PLAN-INTENSITY-DISTRIBUTION', severity: 'error' as const, week: 0, day: null, detail: 'unverified: predicate threw' }]
      : real.verifyPlan(...args),
  }
})

import { generateRulePlan } from './ruleGeneration'

const INPUT = {
  race_date: '2027-04-18', race_distance_km: 21.1, goal: 'finish' as const,
  current_weekly_km: 30, longest_recent_run_km: 12, days_available: 4, age: 40,
  user_declared_level: 'intermediate' as const,
}

describe('ADR027-B4Z — a check that cannot be evaluated stops generation', () => {
  it('generates normally when the gate evaluates', () => {
    gate.broken = false
    expect(generateRulePlan(INPUT as never, 'paid', '2026-12-07', undefined, '2026-12-05').weeks.length).toBeGreaterThan(4)
  })

  it('🔴 throws, naming the rule, when the gate returns an unverified finding', () => {
    gate.broken = true
    try {
      expect(() => generateRulePlan(INPUT as never, 'paid', '2026-12-07', undefined, '2026-12-05'))
        .toThrow(/INV-PLAN-INTENSITY-DISTRIBUTION could not be evaluated/)
    } finally { gate.broken = false }
  })
})
