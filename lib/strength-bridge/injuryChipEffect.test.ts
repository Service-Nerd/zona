import { describe, it, expect } from 'vitest'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { slowGoalDates } from '@/lib/plan/slowGoalGrid'
import { WIZARD_INJURY_WIRE } from '@/lib/plan/wizardOptions'
import { planToRunContext } from '@/lib/strength-bridge/runContext'
import type { GeneratorInput } from '@/types/plan'

/**
 * INJURY-HIP-INERT-01 (§89 Amendment 1, Coaching Board 2026-11-20) — every wizard injury chip is an injury history.
 *
 * The board kept the Hip chip because it already changes the prescription through the any-injury gates and S14's
 * strength pacing; what it asked for is that no chip can go inert silently again. So this walks the chip list from
 * its single owner (`WIZARD_INJURY_WIRE`, the spelling the wizard posts) and asserts, for each chip:
 *   (a) §89's onset veto: a ready runner onsets quality early with no history and not with this chip;
 *   (b) the strength bridge reads the chip as at least one strength injury tag (Hip → `hip`).
 * A property of input → engine across a counterfactual, which no single-plan invariant can see.
 */

const { planStart, benchmarkDate } = slowGoalDates()
const raceIn = (weeks: number) => {
  const [y, m, d] = planStart.split('-').map(Number)
  const r = new Date(y, m - 1, d + weeks * 7)
  return `${r.getFullYear()}-${String(r.getMonth() + 1).padStart(2, '0')}-${String(r.getDate()).padStart(2, '0')}`
}

/** A runner §89 calls ready: regular recent quality, deep training age, experienced. */
const ready = (injury_history: string[]): GeneratorInput => ({
  race_date: raceIn(14), race_distance_km: 10, goal: 'time_target', target_time: '0:45:00',
  benchmark: { type: 'race', distance_km: 10, time: '0:49:00', date: benchmarkDate },
  current_weekly_km: 30, longest_recent_run_km: 10, days_available: 4, age: 44,
  resting_hr: 52, max_hr: 185, preferred_long_run_day: 'sun',
  training_age: '2-5yr', user_declared_level: 'experienced', recent_quality_training: 'regular',
  injury_history,
} as GeneratorInput)

const gen = (h: string[]) => generateRulePlan(ready(h), 'paid', planStart, undefined, planStart)

describe('§89 Am. 1 — every wizard injury chip changes the prescription', () => {
  it('the fixture is §89-ready with no history (else every chip below passes vacuously)', () => {
    expect(gen([]).meta.early_quality_onset).toBe(true)
  })

  it('the chip list is the six the wizard shows, Hip included', () => {
    expect(WIZARD_INJURY_WIRE).toContain('hip')
    expect(WIZARD_INJURY_WIRE.length).toBe(6)
  })

  for (const chip of WIZARD_INJURY_WIRE) {
    it(`${chip}: vetoes §89's early onset`, () => {
      expect(gen([chip]).meta.early_quality_onset ?? false).toBe(false)
    })

    it(`${chip}: reaches at least one strength injury tag`, () => {
      expect(planToRunContext(gen([chip])).injury_tags.length).toBeGreaterThan(0)
    })
  }

  it('Hip reaches the `hip` strength tag (S14)', () => {
    expect(planToRunContext(gen(['hip'])).injury_tags).toContain('hip')
  })
})
