// BASEBUILD-DURATION-01 — §116 Amendment 14 (Coaching Board 2026-11-20, option A; founder 2026-11-20). The base-build
// ramp is sized in the runner's own time: it may hold at their stated weekday limit, each week states what it places,
// and a block that cannot climb at all is refused with the levers named rather than served flat.
import { describe, it, expect, beforeAll } from 'vitest'
import type { GeneratorInput, Plan } from '@/types/plan'
import { runEngine } from '@/lib/plan/engine'
import { gateViolations } from '@/lib/engine/gate'
import { buildBaseBuildCases, type BaseBuildCase } from '@/lib/plan/baseBuildShape'
import { rampNeverClimbs, BudgetCannotClimbError } from '@/lib/plan/baseBuildOnRamp'
import { placedWeekKm, placedDriftToleranceKm } from '@/lib/plan/foundationBlock'
import { COHORT_PLAN_START } from '@/lib/plan/cohortGrid'
import { generateGetRunningPlan } from '@/lib/plan/getRunningPlan'
import { weeksBetweenLocal } from '@/lib/plan/length'
import { slowGoalDates } from '@/lib/plan/slowGoalGrid'
import { placedReachesDoor } from '@/lib/plan/stagedRacePlan'

const RUN = (t?: string) => t !== 'rest' && t !== 'strength' && t !== 'cross-train'
let cases: BaseBuildCase[] = []
beforeAll(() => { cases = buildBaseBuildCases().filter(c => c.plan) })

describe('§116 Am. 14 — the ramp held at the runner\'s weekday limit', () => {
  it('every ramp week states what its runs place, within the rounding tolerance', () => {
    let weeks = 0
    for (const c of cases) for (const w of (c.plan as Plan).weeks.filter(w => w.phase === 'base_build')) {
      const runs = Object.values(w.sessions ?? {}).filter(s => s && RUN(s.type)).length
      const placed = placedWeekKm(w.sessions, null)
      if (placed <= 0) continue
      weeks++
      expect(Math.abs(placed - (w.weekly_km ?? 0)), `${c.corpus} W${w.n}`).toBeLessThanOrEqual(placedDriftToleranceKm(w.weekly_km ?? 0, runs) + 1e-9)
    }
    expect(weeks).toBeGreaterThan(1000)
  })

  it('lifting the stated limit turns a held week red (the exemption binds only where the limit does)', () => {
    let lifted = 0
    for (const c of cases) {
      const plan = c.plan as Plan
      const gi = (plan.meta as unknown as { generator_input?: GeneratorInput }).generator_input
      if (lifted >= 3 || !gi || (gi.max_weekday_mins == null && !gi.day_budgets)) continue
      expect(gateViolations(plan, c.input, 'saved').filter(v => v.code === 'INV-PLAN-ONRAMP-CURVE-CLIMBS')).toEqual([])
      const open = JSON.parse(JSON.stringify(plan)) as Plan
      const og = (open.meta as unknown as { generator_input: GeneratorInput }).generator_input
      delete og.max_weekday_mins; delete og.day_budgets
      if (gateViolations(open, c.input, 'saved').some(v => v.code === 'INV-PLAN-ONRAMP-CURVE-CLIMBS')) lifted++
    }
    expect(lifted, 'a held week the limit explains, red once the limit is gone').toBe(3)
  })

  it('a ramp that never climbs does so only because of the stated limit: the same runner without it climbs', () => {
    const flat = cases.filter(c => rampNeverClimbs(c.plan as Plan))
    expect(flat.length, 'the corpus holds the cohort the refusal exists for').toBeGreaterThan(0)
    for (const c of flat.slice(0, 12)) {
      expect(c.input.max_weekday_mins != null || !!c.input.day_budgets, 'a flat ramp with no limit to blame').toBe(true)
      const open = { ...c.input, max_weekday_mins: undefined, day_budgets: undefined } as GeneratorInput
      const again = generateGetRunningPlan(open, COHORT_PLAN_START, weeksBetweenLocal(COHORT_PLAN_START, open.race_date)).plan
      expect(rampNeverClimbs(again)).toBe(false)
    }
  })

  it('no ramp run carries more than §52\'s 60% of the week it is placed in', () => {
    for (const c of cases) for (const w of (c.plan as Plan).weeks.filter(w => w.phase === 'base_build')) {
      const km = Object.values(w.sessions ?? {}).filter(s => s && RUN(s.type)).map(s => s!.distance_km ?? 0)
      const total = km.reduce((a, b) => a + b, 0)
      if (km.length >= 2 && total > 0) expect(Math.max(...km) / total, `${c.corpus} W${w.n}`).toBeLessThanOrEqual(0.605)
    }
  })
})

describe('§116 Am. 14 — a block that cannot climb is refused with the levers', () => {
  // Dates derived from today (PINNED-CLOCK-01): the engine ages a benchmark against the wall clock by design.
  const { planStart, benchmarkDate } = slowGoalDates()
  const raceDate = new Date(Date.parse(`${planStart}T00:00:00Z`) + 52 * 7 * 864e5).toISOString().slice(0, 10)
  const today = new Date().toISOString().slice(0, 10)
  const capped = {
    race_distance_km: 21.1, race_date: raceDate, days_available: 3, goal: 'finish', current_weekly_km: 55,
    longest_recent_run_km: 51, age: 40, injury_history: ['achilles', 'hip', 'shin splints'], max_weekday_mins: 30,
    days_cannot_train: ['monday', 'wednesday', 'friday', 'sunday'], recent_quality_training: 'none', training_age: '2-5y',
    benchmark: { type: 'race', distance_km: 5, time: '0:20:00', benchmark_date: benchmarkDate },
  } as unknown as GeneratorInput

  it('the accepted base build is refused as budget_cannot_climb, naming the day the runner must free and the limit', () => {
    const out = runEngine({ input: capped, tier: 'free', displayUnits: 'km', planStart, today, acceptBaseBuild: true } as never) as { kind: string; body?: { reason?: string; budget?: { alternatives: string[] } } }
    expect(out.kind).toBe('refusal')
    expect(out.body?.reason).toBe('budget_cannot_climb')
    expect(out.body?.budget?.alternatives).toEqual([
      'Free up one more day, so you can train 4 days a week instead of 3.',
      'Allow weekday runs more than 30 min.',
    ])
  })

  it('the day lever says "train" when a day is still open, and the limit lever never invents a figure', () => {
    const open = new BudgetCannotClimbError({ ...capped, days_cannot_train: [], max_weekday_mins: undefined } as GeneratorInput)
    expect(open.budget.alternatives).toEqual(['Train 4 days a week instead of 3.', "Allow weekday runs more time than you've set."])
  })
})

describe('§116 Am. 14 C2 — reaches_door reads the placed week', () => {
  const week = (km: number, phase = 'base_build') => ({ n: 1, phase, weekly_km: km, sessions: {} }) as unknown as Plan['weeks'][number]
  it('true only when the last placed ramp week is at the door (to the 0.1 km unit)', () => {
    expect(placedReachesDoor([week(10), week(19.96)], 20)).toBe(true)
    expect(placedReachesDoor([week(10), week(19.9)], 20)).toBe(false)
    expect(placedReachesDoor([week(25), week(12)], 20), 'the LAST week, not the largest').toBe(false)
    expect(placedReachesDoor([week(30, 'build')], 20), 'no ramp week, no claim').toBe(false)
  })
})
