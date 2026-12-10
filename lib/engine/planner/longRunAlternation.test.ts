import { describe, it, expect } from 'vitest'
import { cohortGrid, COHORT_PLAN_START } from '@/lib/plan/cohortGrid'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { isLongRun } from '@/lib/plan/sessionRole'
import { sessionKmSelfPaced } from '@/lib/plan/sessionDistance'
import { gateViolations } from '@/lib/engine/gate'
import type { GeneratorInput, Plan, Week } from '@/types/plan'

/**
 * §47 Amendment 4, part 2 (STEPBACK-SPECIFICITY-SCOPE-01, Coaching Board 2026-11-20, option b): a time-target plan gets §47's
 * peak long-run step-back whether or not its peak long runs carry race pace; a finish goal still needs a segment.
 * Measured on cohortGrid stride 7: +494 plans step back (all beginner time-target 5K and 10K), 0 lose one, 0 errors.
 */

const lrOf = (w: Week) => Object.values(w.sessions ?? {}).find(s => !!s && isLongRun(s))
const peakWeeks = (p: Plan) => p.weeks.filter(w => w.phase === 'peak' && w.type !== 'deload')
const noRacePace = (p: Plan) => peakWeeks(p).every(w => !lrOf(w)?.lr_segment_pace)

// The cohort the amendment reaches: beginner time-target 5K/10K whose peak long runs carry no race pace.
const reached: { input: GeneratorInput; plan: Plan }[] = []
const grid = (cohortGrid() as GeneratorInput[]).filter(i =>
  (i.race_distance_km === 5 || i.race_distance_km === 10) && i.goal === 'time_target' && i.user_declared_level === 'beginner')
for (let i = 0; i < grid.length && reached.length < 12; i += 11) {
  let plan: Plan
  try { plan = generateRulePlan(grid[i]!, 'trial', COHORT_PLAN_START, undefined, COHORT_PLAN_START) as Plan } catch { continue }
  if (peakWeeks(plan).length >= 2 && noRacePace(plan)) reached.push({ input: grid[i]!, plan })
}

describe('§47 Am. 4 — a time-target plan steps back without race pace', () => {
  it('the cohort exists: time-target plans with ≥2 peak weeks and no race-pace long run', () => {
    expect(reached.length).toBeGreaterThan(3)
  })

  it('every one of them carries a peak step-back week (the producer gate)', () => {
    expect(reached.filter(r => !r.plan.weeks.some(w => w.peak_stepback === true)).map(r => r.input.race_distance_km)).toEqual([])
  })

  it('the checker reads a time-target long run as peak-level: undoing the step-back fires', () => {
    let fired = 0
    for (const { input, plan } of reached) {
      expect(gateViolations(plan, input, 'saved').filter(v => v.code === 'INV-PLAN-PEAK-LR-ALTERNATION')).toEqual([])
      const p = structuredClone(plan)
      const peak = peakWeeks(p)
      const max = Math.max(...peak.map(w => sessionKmSelfPaced(lrOf(w)) ?? 0))
      for (const w of peak) {
        const lr = lrOf(w)!
        if (lr.distance_km != null) lr.distance_km = max
        else if (lr.duration_mins != null) lr.duration_mins = Math.max(...peak.map(x => lrOf(x)?.duration_mins ?? 0))
      }
      if (gateViolations(p, input, 'saved').some(v => v.code === 'INV-PLAN-PEAK-LR-ALTERNATION')) fired++
    }
    expect(fired).toBe(reached.length)
  })

  it('🔴 a pair at §9\'s long-run floor does not fire: there is nowhere to step back to (CI sweep, 2026-12-10)', () => {
    const { input, plan } = reached.find(r => (r.input.longest_recent_run_km ?? 0) >= 5)!
    const atFloor = structuredClone(plan), above = structuredClone(plan)
    for (const w of peakWeeks(atFloor)) { const lr = lrOf(w)!; lr.distance_km = 5; lr.duration_mins = 35 }
    for (const w of peakWeeks(above)) { const lr = lrOf(w)!; lr.distance_km = 7; lr.duration_mins = 49 }
    const hits = (p: Plan) => gateViolations(p, input, 'saved').filter(v => v.code === 'INV-PLAN-PEAK-LR-ALTERNATION').length
    expect(hits(atFloor)).toBe(0)
    expect(hits(above)).toBeGreaterThan(0)
  })

  it('a finish goal still needs a race-pace segment: the same plan read as a finish goal does not fire', () => {
    const { input, plan } = reached[0]!
    const p = structuredClone(plan)
    const peak = peakWeeks(p)
    const max = Math.max(...peak.map(w => sessionKmSelfPaced(lrOf(w)) ?? 0))
    for (const w of peak) { const lr = lrOf(w)!; if (lr.distance_km != null) lr.distance_km = max }
    const finish = { ...input, goal: 'finish' } as GeneratorInput
    expect(gateViolations(p, finish, 'saved').filter(v => v.code === 'INV-PLAN-PEAK-LR-ALTERNATION')).toEqual([])
  })
})

// Found by USE-CASE-ENVELOPE-01 once §47 reached 10K: peak long runs of 8.5 then 6.5 km. The walk treated the last peak
// week as peak-level without checking, stepped the 8.5 down to 6.5, and left two equal long runs the checker reads as
// back-to-back peaks (72 of 4,608 envelope 10K plans).
describe('§47 — a step-back is placed only beside a week that is actually peak-level', () => {
  const input = {
    athlete_name: 'Envelope', age: 28, race_name: 'Target race', primary_metric: 'distance', race_distance_km: 10,
    race_date: '2027-01-11', plan_start: '2026-11-02', goal: 'time_target', user_declared_level: 'intermediate',
    training_age: '2-5yr', resting_hr: 55, max_hr: 185, current_weekly_km: 8, longest_recent_run_km: 4, days_available: 4,
    injury_history: [], hard_session_relationship: 'neutral', recent_quality_training: 'occasional',
    acknowledged_days_warning: true, acknowledged_prep_warning: true, target_time: '0:54:00',
  } as unknown as GeneratorInput
  it('generates, and the peak long runs do not alternate into a pair', () => {
    const plan = generateRulePlan(input, 'paid', '2026-11-02') as Plan
    expect(gateViolations(plan, input, 'saved').filter(v => v.code === 'INV-PLAN-PEAK-LR-ALTERNATION')).toEqual([])
    const lrs = peakWeeks(plan).map(w => sessionKmSelfPaced(lrOf(w)) ?? 0)
    expect(new Set(lrs).size, `peak long runs ${lrs.join(', ')}`).toBeGreaterThan(1)
  })
})
