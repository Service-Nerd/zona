// GATE-INTENSITY-OVERRIDE-01 — §89's early-onset veto reads the ASSESSED intensity (Coaching Board sitting B4, Willy
// binding: a self-declaration must not unlock a veto), in the planner, in the gate, and after a stored round-trip.
import { describe, it, expect } from 'vitest'
import type { GeneratorInput } from '@/types/plan'
import { generateRulePlan } from './ruleGeneration'
import { storedPlanInput } from './storedPlanInput'
import { gateViolations } from '@/lib/engine/gate'

const START = '2026-04-27'
const raceDate = (weeks: number) => new Date(Date.parse(`${START}T00:00:00Z`) + weeks * 7 * 864e5).toISOString().slice(0, 10)
const READY: GeneratorInput = {
  race_distance_km: 10, race_date: raceDate(14), goal: 'time_target', target_time: '0:45:00', days_available: 5,
  age: 40, current_weekly_km: 45, longest_recent_run_km: 12, resting_hr: 50, max_hr: 186, preferred_long_run_day: 'sun',
  training_age: '5yr+', recent_quality_training: 'regular', weeks_at_current_volume: 20, user_declared_level: 'experienced',
} as GeneratorInput

describe('GATE-INTENSITY-OVERRIDE-01 — the assessed intensity survives the round-trip', () => {
  it('control: a ready runner gets early onset', () => {
    expect(generateRulePlan(READY, 'paid', START, undefined, START).meta.early_quality_onset).toBe(true)
  })

  it('assessed beginner, declared experienced: no onset, and the stored plan still says beginner', () => {
    const input = { ...READY, fitness_intensity_level: 'beginner' } as GeneratorInput
    const plan = generateRulePlan(input, 'paid', START, undefined, START)
    expect(plan.meta.early_quality_onset ?? false, 'the declaration must not unlock the veto').toBe(false)
    expect(plan.meta.fitness_intensity_assessed).toBe('beginner')
    const stored = storedPlanInput(plan)
    expect(stored.fitness_intensity_level, 'round-trip carries the assessment, not the declaration').toBe('beginner')
    expect(generateRulePlan(stored, 'paid', START, undefined, START).meta.early_quality_onset ?? false).toBe(false)
    // And the gate judges the stored plan against the same runner: a forced onset is caught.
    const forced = { ...plan, meta: { ...plan.meta, early_quality_onset: true } }
    expect(gateViolations(forced, stored, 'saved').map(v => v.code)).toContain('INV-PLAN-EARLY-ONSET-GATED')
  })

  it('no declaration movement: nothing extra is stamped', () => {
    const plan = generateRulePlan({ ...READY, user_declared_level: undefined } as GeneratorInput, 'paid', START, undefined, START)
    expect(plan.meta.fitness_intensity_assessed).toBeUndefined()
  })
})
