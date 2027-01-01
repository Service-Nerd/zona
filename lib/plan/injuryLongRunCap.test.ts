import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { longRunTimeCapMins, longRunTimeCap } from './longRunTimeCap'
import { GENERATION_CONFIG } from './generationConfig'
import { cohortGrid, COHORT_PLAN_START } from './cohortGrid'
import { generateRulePlan } from './ruleEngine'

import { InputEnumError } from './inputs'
import { isDesignedRefusal } from './designedRefusal'
import type { GeneratorInput, Plan } from '@/types/plan'
import { gateViolations } from '@/lib/engine/gate'

// LONG-RUN-BELOW-LONGEST-01 (Coaching Board 2026-10-28, §9 Amendment 3). A back or plantar fasciitis
// history caps the long run (Back at §9's HM cap, Plantar at 120 since LONG-RUN-CAP-INJURY-VALUE-01, 2026-11-20). It was a literal in one of the two callers of the time-cap
// owner, so the other (the V4 long-run repeat path) let 1,562 of 4,500 back plans run past it.

describe('§9 Am. 3 — the injury long-run ceiling has one owner', () => {
  it('the owner applies it, the tighter cap wins, and history matching tolerates spelling', () => {
    expect(longRunTimeCapMins({ race_distance_km: 42.2, goal: 'time_target' })).toBe(210)
    expect(longRunTimeCapMins({ race_distance_km: 42.2, goal: 'time_target', injury_history: ['back'] })).toBe(135)
    expect(longRunTimeCapMins({ race_distance_km: 42.2, goal: 'finish', injury_history: ['Plantar fasciitis'] })).toBe(120)
    expect(longRunTimeCapMins({ race_distance_km: 42.2, goal: 'finish', injury_history: ['knee'] })).toBe(210)
    expect(longRunTimeCapMins({ race_distance_km: 5, goal: 'finish', injury_history: ['back'] })).toBe(GENERATION_CONFIG.LONG_RUN_CAP_MINUTES_5K_FINISH)
    expect(longRunTimeCap({ race_distance_km: 42.2, goal: 'finish', injury_history: ['shin splints'] }).source).toBe('distance')
    expect(longRunTimeCap({ race_distance_km: 42.2, goal: 'finish', injury_history: ['back'] })).toEqual({ mins: 135, source: 'injury', injury: 'back' })
    // A 5K's own ceiling (70 finish / 90) is tighter than the injury's, so the DISTANCE binds and is named.
    expect(longRunTimeCap({ race_distance_km: 5, goal: 'time_target', injury_history: ['back'] }).source).toBe('distance')
  })

  // LONG-RUN-CAP-INJURY-VALUE-01 (Coaching Board 2026-11-20): split by mechanism. Back IS §9's half-marathon cap,
  // read from one constant; Plantar fasciitis keeps 120 (time on feet).
  it('Back is anchored to the HM cap and Plantar stays 120', () => {
    expect(GENERATION_CONFIG.LONG_RUN_CAP_MINUTES_BY_INJURY.back).toBe(GENERATION_CONFIG.LONG_RUN_CAP_MINUTES.HM)
    expect(GENERATION_CONFIG.LONG_RUN_CAP_MINUTES_BY_INJURY.plantar_fasciitis).toBe(120)
    // At the half the two coincide, so the DISTANCE is named, not the injury.
    expect(longRunTimeCap({ race_distance_km: 21.1, goal: 'time_target', injury_history: ['back'] }).source).toBe('distance')
    expect(longRunTimeCap({ race_distance_km: 21.1, goal: 'time_target', injury_history: ['plantar fasciitis'] }))
      .toEqual({ mins: 120, source: 'injury', injury: 'plantar_fasciitis' })
  })

})

const grid = (cohortGrid() as GeneratorInput[]).filter(i => i.race_distance_km === 42.2)
const plans: { input: GeneratorInput; plan: Plan }[] = []
for (let i = 0; i < grid.length && plans.length < 120; i += 37) {
  const input = { ...grid[i]!, injury_history: ['back'] } as GeneratorInput
  try { plans.push({ input, plan: generateRulePlan(input, 'paid', COHORT_PLAN_START) as Plan }) }
  catch (e) { if (!isDesignedRefusal(e)) throw e }
}
const longMins = (p: Plan) => Math.max(...p.weeks.filter(w => w.n > 0)
  .flatMap(w => Object.values(w.sessions).filter(s => s && s.type !== 'race').map(s => s!.duration_mins ?? 0)))

describe('§9 Am. 3 — back-history marathon plans', () => {
  it('population', () => expect(plans.length).toBeGreaterThan(60))

  it('no long run exceeds the injury ceiling (the V4 repeat path used to)', () => {
    const over = plans.filter(({ plan }) => longMins(plan) > GENERATION_CONFIG.LONG_RUN_CAP_MINUTES_BY_INJURY.back + 0.5)
    expect(over.length).toBe(0)
  })

  it('INV-PLAN-LONG-CAP-MINS reads the injury ceiling itself: a 140-minute long run fails for back, passes healthy', () => {
    const { input, plan } = plans.find(({ plan }) => plan.weeks.some(w => w.n > 0 && Object.values(w.sessions).some(s => s?.duration_mins)))!
    const p = JSON.parse(JSON.stringify(plan)) as Plan
    const w = p.weeks.find(x => x.n > 0 && Object.values(x.sessions).some(s => s?.duration_mins && /long/i.test(s.label ?? '')))!
    const s = Object.values(w.sessions).find(x => x?.duration_mins && /long/i.test(x.label ?? ''))!
    s.duration_mins = 140
    const codes = (inp: GeneratorInput) => gateViolations(p, inp, 'saved').filter(v => v.code === 'INV-PLAN-LONG-CAP-MINS').length
    expect(codes(input)).toBeGreaterThan(0)
    expect(codes({ ...input, injury_history: [] })).toBe(0)
  })

  it('when the ceiling holds the long run, the note names it instead of "ran out of weeks"', () => {
    const named = plans.filter(({ plan }) => /back injury history keeps the long run to 2h/.test(plan.meta.volume_constraint_note ?? ''))
    const wrong = plans.filter(({ plan }) => /back injury history/.test(plan.meta.volume_constraint_note ?? '') && /ran out of weeks/.test(plan.meta.volume_constraint_note ?? ''))
    expect(named.length, 'plans whose note names the cap').toBeGreaterThan(0)
    expect(wrong.length).toBe(0)
  })

  // Code review 2026-10-28: the §80 finish-goal note read the distance table directly, so a
  // back-capped finisher was told "your weekly volume is what limits it".
  it('a finish-goal runner held by the injury ceiling is told the ceiling, never "weekly volume"', () => {
    const finish: Plan[] = []
    for (let i = 0; i < grid.length && finish.length < 80; i += 29) {
      const input = { ...grid[i]!, goal: 'finish', injury_history: ['back'] } as GeneratorInput
      try { finish.push(generateRulePlan(input, 'paid', COHORT_PLAN_START) as Plan) } catch (e) { if (!isDesignedRefusal(e)) throw e }
    }
    const notes = finish.map(p => p.meta.long_run_shortfall_note).filter((n): n is string => !!n)
    expect(notes.length, 'finish-goal plans with a long-run note').toBeGreaterThan(5)
    expect(notes.filter(n => /back injury history keeps the long run to 2h/.test(n)).length).toBeGreaterThan(0)
    expect(notes.filter(n => n.includes('your weekly volume is what limits it')).length).toBe(0)
  })
})


// §9 Am. 3, recency clause (Coaching Board 2026-11-20, INJURY-RECENCY-01).
describe('INJURY-RECENCY-01 — a history settled over a year ago stops holding the long run, and nothing else changes', () => {
  const M = { race_distance_km: 42.2, goal: 'finish' } as const

  it('only the answered injury lifts; unanswered and "in the last year" both mean current', () => {
    expect(longRunTimeCap({ ...M, injury_history: ['back'], injury_recency: { back: 'over_a_year' } })).toEqual({ mins: 210, source: 'distance' })
    expect(longRunTimeCapMins({ ...M, injury_history: ['back'] })).toBe(135)
    expect(longRunTimeCapMins({ ...M, injury_history: ['back'], injury_recency: { back: 'within_year' } })).toBe(135)
    expect(longRunTimeCapMins({ ...M, injury_history: ['back', 'plantar fasciitis'], injury_recency: { back: 'over_a_year' } })).toBe(120)
    expect(longRunTimeCapMins({ ...M, injury_history: ['back', 'plantar fasciitis'], injury_recency: { plantar_fasciitis: 'over_a_year' } })).toBe(135)
  })

  it('the table names two injuries and one limit', () => {
    expect(GENERATION_CONFIG.INJURY_LIMITS_LIFTED_AFTER_A_YEAR).toEqual({ back: ['long_run_time_cap'], plantar_fasciitis: ['long_run_time_cap'] })
  })

  const settled = plans.map(({ input, plan }) => {
    const i = { ...input, injury_recency: { back: 'over_a_year' } } as GeneratorInput
    return { input: i, plan: generateRulePlan(i, 'paid', COHORT_PLAN_START) as Plan, current: plan }
  })

  it('a plan changes where the ceiling was what stopped it, and one that says "in the last year" is the plan we give today', () => {
    expect(settled.filter(x => longMins(x.plan) > 135.5).length).toBeGreaterThan(0)
    const weeks = (p: Plan) => JSON.stringify(p.weeks)
    for (const { input, plan } of plans.slice(0, 20)) {
      expect(weeks(generateRulePlan({ ...input, injury_recency: { back: 'within_year' } }, 'paid', COHORT_PLAN_START) as Plan)).toBe(weeks(plan))
    }
  })

  it('🔴 INV-PLAN-INJURY-RECENCY-SCOPE: a lift the runner did not ask for fails', () => {
    const scope = (p: Plan, i: GeneratorInput) => gateViolations(p, i, 'saved').filter(v => v.code === 'INV-PLAN-INJURY-RECENCY-SCOPE').length
    const lifted = settled.find(x => longMins(x.plan) > 135.5)!
    expect(scope(lifted.plan, lifted.input)).toBe(0)
    const unanswered = { ...lifted.input }; delete unanswered.injury_recency
    expect(scope(lifted.plan, unanswered)).toBeGreaterThan(0)
    expect(scope(lifted.plan, { ...lifted.input, injury_recency: { back: 'within_year' } })).toBeGreaterThan(0)
    expect(scope(lifted.current, unanswered)).toBe(0)
  })

  it('an answer for an injury that has no such question is refused', () => {
    const bad = (r: unknown) => () => generateRulePlan({ ...plans[0]!.input, injury_recency: r } as GeneratorInput, 'paid', COHORT_PLAN_START)
    expect(bad({ knee: 'over_a_year' })).toThrow(InputEnumError)
    expect(bad({ back: 'ages ago' })).toThrow(InputEnumError)
    expect(bad('over_a_year')).toThrow(InputEnumError)
  })
})
