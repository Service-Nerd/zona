import { describe, it, expect } from 'vitest'
import { generateRulePlan } from './ruleEngine'
import { gateViolations } from '@/lib/engine/gate'
import { unbenchmarkedGoalWithheld, explainsWithholding, ESTIMATED_GOAL_WITHHELD_NOTE, ESTIMATED_GOAL_WITHHELD_CLAUSE } from './goalPaceReach'
import { cohortGrid, COHORT_PLAN_START } from './cohortGrid'
import { GENERATION_CONFIG } from './generationConfig'
import type { GeneratorInput, Plan } from '@/types/plan'

/**
 * §120 Amendment 4 (GOALPACE-UNBENCHMARKED-MARATHON-01, Coaching Board 2026-11-16): on an unbenchmarked time-target
 * plan, goal pace is withheld when it is faster than the CV pace the same plan prescribes. The live instance: a declared
 * beginner, no benchmark, 20 km a week, longest run 10 km, 4:00:00 marathon, was prescribed 36 minutes continuous at
 * 5:34–5:48 /km in Zone 4–5. The control in the same cohort, 5:00:00, stays at goal pace.
 */
const START = '2026-12-14'
const live = {
  race_distance_km: 42.2, race_date: '2027-05-02', goal: 'time_target', target_time: '4:00:00',
  user_declared_level: 'beginner', training_age: '<1yr', age: 35, resting_hr: 60, max_hr: 187,
  current_weekly_km: 20, longest_recent_run_km: 10, days_available: 4, injury_history: [],
} as unknown as GeneratorInput
const gen = (i: GeneratorInput) => generateRulePlan(i, 'paid', START) as Plan
const runs = (p: Plan) => p.weeks.flatMap(w => Object.values(w.sessions ?? {})).filter(s => !!s)
const codes = (p: Plan, i: GeneratorInput) => gateViolations(p, i, 'saved').map(v => v.code)

describe('§120 Am. 4 — the owner', () => {
  const cv = 6.65
  const floor = cv * (1 - GENERATION_CONFIG.RACE_PACE_ANCHOR_MAX_OVER_CV_PCT / 100)
  it('withholds only an estimated time goal past the CV floor', () => {
    expect(unbenchmarkedGoalWithheld({ source: 'fitness_level', minPerKmCV: cv, goal: 'time_target', goalPaceMinPerKm: floor - 0.01 })).toBe(true)
    expect(unbenchmarkedGoalWithheld({ source: 'fitness_level', minPerKmCV: cv, goal: 'time_target', goalPaceMinPerKm: floor + 0.01 })).toBe(false)
    expect(unbenchmarkedGoalWithheld({ source: 'fitness_level', minPerKmCV: cv, goal: 'finish', goalPaceMinPerKm: 5 })).toBe(false)
    expect(unbenchmarkedGoalWithheld({ source: 'vdot', minPerKmCV: cv, goal: 'time_target', goalPaceMinPerKm: 5 })).toBe(false)
  })
  it('an estimated withholding is explained by the levers, a measured one by the gap', () => {
    expect(explainsWithholding(ESTIMATED_GOAL_WITHHELD_NOTE, 'estimated')).toBe(true)
    expect(explainsWithholding(ESTIMATED_GOAL_WITHHELD_NOTE, 'measured')).toBe(false)
    expect(explainsWithholding('Demanding: something else.', 'estimated')).toBe(false)
  })
})

describe('§120 Am. 4 — the live instance and its control', () => {
  const p = gen(live)
  it('the 4:00 marathon withholds goal pace on the estimated basis, and records the CV it decided against', () => {
    expect(p.meta.goal_pace_withheld).toEqual({ basis: 'estimated' })
    expect(p.meta.goal_pace_estimate?.cv_min_per_km).toBeGreaterThan(0)
  })
  it('no session rehearses the goal, and the plan says why with the levers, not a percentage', () => {
    expect(runs(p).filter(s => s.stimulus === 'race_pace').length).toBe(0)
    expect(p.meta.difficulty_band).not.toBe('comfortable')
    expect(p.meta.difficulty_note).toContain(ESTIMATED_GOAL_WITHHELD_NOTE)
    expect(p.meta.difficulty_note ?? '').not.toMatch(/bite harder than the interval work/)
    expect(p.meta.difficulty_note ?? '').not.toMatch(/\d+%/)
  })
  it('the gate passes it', () => {
    expect(codes(p, live).filter(c => /GOAL/.test(c))).toEqual([])
  })
  it('the 5:00 control keeps its goal-pace work', () => {
    const c = gen({ ...live, target_time: '5:00:00' } as GeneratorInput)
    expect(c.meta.goal_pace_withheld).toBeUndefined()
    expect(runs(c).filter(s => s.stimulus === 'race_pace').length).toBeGreaterThan(0)
  })
  it('a finish goal is untouched', () => {
    const f = gen({ ...live, goal: 'finish', target_time: undefined } as unknown as GeneratorInput)
    expect(f.meta.goal_pace_withheld).toBeUndefined()
    expect(f.meta.goal_pace_estimate).toBeUndefined()
  })
})

describe('INV-PLAN-UNBENCHMARKED-GOAL-BOUNDED — both directions', () => {
  const p = gen(live)
  const bounded = (plan: Plan) => codes(plan, live).filter(c => c === 'INV-PLAN-UNBENCHMARKED-GOAL-BOUNDED').length
  it('fires when a goal past the plan CV is not withheld', () => {
    const m = structuredClone(p); delete m.meta.goal_pace_withheld
    expect(bounded(m)).toBeGreaterThan(0)
  })
  it('fires when a goal inside the plan CV is withheld', () => {
    const m = structuredClone(p); m.meta.goal_pace_estimate = { cv_min_per_km: 5.0 }
    expect(bounded(m)).toBeGreaterThan(0)
  })
  it('fires when the goal pace is still prescribed after withholding', () => {
    const m = structuredClone(p)
    const q = runs(m).find(s => s.type === 'quality')!
    q.stimulus = 'race_pace'
    expect(bounded(m)).toBeGreaterThan(0)
  })
  it('a plan with no record predates the amendment and is not judged (code review 2026-12-10)', () => {
    // As `goal_pace_reach` is for Am. 2: a stored plan built before 2026-12-10 cannot carry the field.
    const m = structuredClone(p); delete m.meta.goal_pace_estimate; delete m.meta.goal_pace_withheld
    expect(bounded(m)).toBe(0)
  })
  it('🔴 race day never opens at the withheld goal pace', () => {
    const race = runs(p).find(s => s.type === 'race')!
    const notes = (race.coach_notes ?? []).join(' ')
    expect(notes).not.toContain('at goal pace')
    const m = structuredClone(p)
    const r = runs(m).find(s => s.type === 'race')!
    r.coach_notes = [`Start slower than feels right. First 1 km at goal pace: ${m.meta.goal_pace_per_km}.`]
    expect(bounded(m)).toBeGreaterThan(0)
  })
})

describe('the note and its prefix-free clause are one sentence (code review 2026-12-10)', () => {
  it('🔴 the clause is the note without its band label', () => {
    const body = ESTIMATED_GOAL_WITHHELD_NOTE.replace(/^Demanding: /, '')
    expect(ESTIMATED_GOAL_WITHHELD_CLAUSE).toBe(body.charAt(0).toUpperCase() + body.slice(1))
  })
  it('🔴 no withheld plan\'s note carries two band labels, including where a louder arm opened it', () => {
    const rows = (cohortGrid() as GeneratorInput[]).filter(i => i.goal === 'time_target' && !i.benchmark).filter((_, k) => k % 37 === 0)
    let withheld = 0, behindLouder = 0
    for (const i of rows) {
      let p: Plan; try { p = generateRulePlan(i, 'trial', COHORT_PLAN_START, undefined, COHORT_PLAN_START) as Plan } catch { continue }
      if (p.meta.goal_pace_withheld?.basis !== 'estimated') continue
      withheld++
      const n = p.meta.difficulty_note ?? ''
      expect(explainsWithholding(n, 'estimated'), n).toBe(true)
      expect((n.match(/\b(Very demanding|Demanding):/g) ?? []).length, n).toBe(1)
      if (n.includes(ESTIMATED_GOAL_WITHHELD_CLAUSE)) behindLouder++
    }
    // Both shapes reached, or the arm is unproven: the note on its own, and the clause behind a louder arm.
    expect(withheld).toBeGreaterThan(behindLouder)
    expect(behindLouder).toBeGreaterThan(0)
  })
})
