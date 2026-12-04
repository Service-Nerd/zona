// HELD-RULE-DERIVE-02 — the two rules whose helper was REFUSED (a producer decision) and derived in the verifier.
//
// The agreement battery proves the verifier and `validatePlan` agree on every case it builds, and a mutation that
// loosened §111's cap by 0.5 stayed GREEN there: every firing case sat far above 4.0x, so nothing could tell 4.0
// from 4.5. Moving the battery's declared volume to reach the boundary re-scoped two unrelated rules, so the
// boundary is pinned here instead, against the producer's own computation (`assessBaseBuild`) on both sides of it.
import { describe, it, expect } from 'vitest'
import type { Plan, GeneratorInput } from '@/types/plan'
import { verifyPlan } from './verifyPlan'
import { assessBaseBuild } from '@/lib/plan/baseVolume'
import { runWalkPrescriptionApplies, runWalkOutOfScopeUnready } from '@/lib/plan/runWalkPlan'
import { buildRunnerProfile, factsFromInput } from '@/lib/engine/profile/buildRunnerProfile'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'

const AS_OF = '2026-12-01'
const input = (o: Partial<GeneratorInput>): GeneratorInput => ({
  race_distance_km: 42.2, race_date: '2027-06-06', goal: 'finish', days_available: 4, current_weekly_km: 20,
  longest_recent_run_km: 12, training_age: '5yr+', weeks_at_current_volume: 52, injury_history: [], ...o,
} as GeneratorInput)
const plan = (peak: number): Plan => ({
  meta: { plan_start: '2026-12-07' },
  weeks: [{ n: 1, phase: 'base', type: 'normal', weekly_km: peak / 2, sessions: {} },
          { n: 2, phase: 'peak', type: 'normal', weekly_km: peak, sessions: {} },
          { n: 3, phase: 'race', type: 'race', weekly_km: peak * 2, sessions: {} }],
} as unknown as Plan)
const ctx = (i: GeneratorInput) => ({ input: i, profile: buildRunnerProfile(factsFromInput(i), { asOf: AS_OF, timezone: null }) })
const fires = (rule: string, p: Plan, i: GeneratorInput) =>
  verifyPlan(p, ctx(i), 'saved').some(f => f.rule_id === rule && !f.detail.startsWith('unverified'))

describe('HELD-RULE-DERIVE-02 — §111 derived in the verifier agrees with the refusal at its boundary', () => {
  const cap = GENERATION_CONFIG.MAX_BASE_BUILD_RATIO
  for (const ratio of [cap - 0.1, cap, cap + 0.05, cap + 0.5, Infinity]) {
    it(`peak at ${ratio}x the start`, () => {
      const i = input({ current_weekly_km: ratio === Infinity ? 0 : 20 })
      const p = plan(ratio === Infinity ? 40 : 20 * ratio)
      expect(fires('INV-PLAN-BASE-BUILD-RATIO', p, i)).toBe(assessBaseBuild(p, i).exceeded)
    })
  }
  it('the race week is not the peak (a 2x race week alone does not fire)', () => {
    const i = input({}); const p = plan(20 * (cap - 0.1))
    expect(fires('INV-PLAN-BASE-BUILD-RATIO', p, i)).toBe(false)
  })
  it('below the distance (21 km, Am. 4) the rule does not apply', () => {
    const i = input({ race_distance_km: 10 }); const p = plan(20 * (cap + 1))
    expect(fires('INV-PLAN-BASE-BUILD-RATIO', p, i)).toBe(false)
  })
})

describe('HELD-RULE-DERIVE-02 — §117\'s readiness bar derived in the verifier agrees with the prescription', () => {
  const bar = GENERATION_CONFIG.RUNWALK_PRESCRIBE_LONGEST_RUN_PCT_OF_RACE / 100
  const rows: Array<Partial<GeneratorInput>> = []
  for (const race_distance_km of [5, 10, 21.1, 42.2, 50])
    for (const share of [0, bar - 0.01, bar, bar + 0.01])
      for (const goal of ['finish', 'time_target'] as const)
        for (const after_walk_run_start of [undefined, true])
          rows.push({ race_distance_km, longest_recent_run_km: Math.round(race_distance_km * share * 100) / 100, goal, after_walk_run_start,
                      current_weekly_km: 5, training_age: '<6mo', weeks_at_current_volume: 4 })
  it('both rules, every row, the same answer as the owner (level from L1, as the verifier reads it)', () => {
    const bad: string[] = []
    let fired = 0
    for (const r of rows) {
      const i = input(r)
      const { profile } = ctx(i)
      const level = profile.levels.structural.value
      // The owner is called on the NORMALISED goal, as `validatePlan` calls it (`coherentGoal` first): a time
      // target with no target time is a finish goal. The verifier reads `profile.race.goal` for the same reason.
      const norm = { ...i, goal: profile.race.goal } as GeneratorInput
      const p = plan(10)
      const a = fires('INV-PLAN-RUNWALK-PRESCRIBED-WHEN-UNREADY', p, i), ea = runWalkPrescriptionApplies(norm, level)
      const b = fires('INV-PLAN-RUNWALK-SHORTDIST-SCOPE', p, i), eb = runWalkOutOfScopeUnready(norm, level)
      if (a !== ea || b !== eb) bad.push(JSON.stringify({ r, a, ea, b, eb }))
      if (a || b) fired++
    }
    expect(bad).toEqual([])
    expect(fired, 'the rows must reach both outcomes').toBeGreaterThan(0)
  })
  it('a prescribed plan is never flagged', () => {
    const i = input({ race_distance_km: 10, longest_recent_run_km: 0, current_weekly_km: 5, training_age: '<6mo' })
    const p = plan(10); (p.meta as { run_walk_prescribed?: unknown }).run_walk_prescribed = { interval: '1:1' }
    expect(fires('INV-PLAN-RUNWALK-PRESCRIBED-WHEN-UNREADY', p, i)).toBe(false)
  })
})
