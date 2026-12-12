// COHORT-GRID-TRAINING-AGE-01 (2026-12-07) — `cohort:shape` for the runners `cohortGrid` never holds.
//
// The paired shallow-age grid (`shallowAgeGrid`), reduced per training age and compared with its own committed
// baseline. Same contract as `cohortShape.test.ts`: a move is not automatically wrong, it is automatically
// something to DECLARE. Re-baseline with `npm run cohort:shape -- --write` and say in the commit which number
// moved and why. This is the gate a SHALLOW-AGE-LOAD-01 ruling will be measured on.
import { describe, it, expect } from 'vitest'
import baseline from './__fixtures__/shallowAgeShapeBaseline.json'
import type { Plan } from '@/types/plan'
import { shallowAgeGrid, SHALLOW_TRAINING_AGES, COHORT_PLAN_START, isDesignedRefusal } from './cohortGrid'
import { summariseShallowAge, rampTally, type ShallowAgeShape, type CohortCase } from './cohortShape'
import { generateRulePlan } from './ruleEngine'
import { composePlanWithFoundation } from './foundationCompose'

const grid = shallowAgeGrid()
const cases: CohortCase[] = grid.map(input => {
  try {
    const raw = generateRulePlan(input, 'trial', COHORT_PLAN_START, undefined, COHORT_PLAN_START)
    return { input, plan: composePlanWithFoundation(raw, input, COHORT_PLAN_START, 'add').plan, refused: false }
  } catch (e) { return { input, plan: null, refused: isDesignedRefusal(e) } }
})
const actual = summariseShallowAge(cases)
const base = baseline as unknown as ShallowAgeShape

describe('COHORT-GRID-TRAINING-AGE-01: the shallow-age cohort must not change silently', () => {
  it('population: every age, every volume and distance, paired row for row', () => {
    expect(Object.keys(actual).sort()).toEqual([...SHALLOW_TRAINING_AGES].sort())
    for (const age of SHALLOW_TRAINING_AGES) {
      const rows = grid.filter(i => i.training_age === age)
      expect(rows.length).toBe(grid.length / SHALLOW_TRAINING_AGES.length)
      expect(new Set(rows.map(i => i.current_weekly_km)).size, 'every volume').toBe(4)
      expect(new Set(rows.map(i => i.race_distance_km)).size, 'every distance').toBeGreaterThanOrEqual(4)
      expect(new Set(rows.map(i => i.user_declared_level)).size, 'every level').toBe(3)
      expect(actual[age]!.shape.failed, 'a hard failure is never acceptable').toBe(0)
      expect(actual[age]!.shape.generated).toBeGreaterThan(1000)
    }
  })

  // `cohortShape.test.ts`'s tolerances, field for field: one plan is ~0.05pp here, so 0.5pp is a few plans.
  const TOL: Record<string, number> = { meanQualityPerBuildWeek: 0.05, meanPlanWeeks: 0.05, meanDeliveredPeakKm: 0.3 }
  it.each(SHALLOW_TRAINING_AGES.map(a => [a]))('%s: generated count and every rate match the baseline', age => {
    const a = actual[age]!.shape as unknown as Record<string, unknown>, b = base[age]!.shape as unknown as Record<string, unknown>
    expect(Object.keys(a).sort(), 'every emitted field is baselined').toEqual(Object.keys(b).sort())
    expect(a.generated).toBe(b.generated)
    for (const [k, v] of Object.entries(b)) {
      if (typeof v === 'number') {
        const tol = k.endsWith('Pct') ? 0.5 : TOL[k] ?? 0
        expect(Math.abs((a[k] as number) - v), `${age} ${k}: baseline ${v}, now ${a[k]}`).toBeLessThanOrEqual(tol)
      } else {
        const am = a[k] as Record<string, number>, bm = v as Record<string, number>
        expect(Object.keys(am).sort(), `${age} ${k} keys`).toEqual(Object.keys(bm).sort())
        for (const d of Object.keys(bm)) expect(Math.abs(am[d]! - bm[d]!), `${age} ${k}[${d}]: baseline ${bm[d]}`).toBeLessThanOrEqual(0.5)
      }
    }
  })

  it.each(SHALLOW_TRAINING_AGES.map(a => [a]))('%s: the ramp tally matches the baseline exactly', age => {
    expect(actual[age]!.ramp, 'a ramp count moved: declare it with --write and the reason').toEqual(base[age]!.ramp)
  })

  it('the tally counts what it says (fixture: 20 → 26 → 31 → 32 km, long run 7 → 11 → 14.5 → 14.5, then a 0 km week)', () => {
    const wk = (n: number, easy: number, lr: number) => ({ n, phase: 'build', type: 'normal', sessions: {
      mon: { type: 'easy', distance_km: easy }, sat: { type: 'easy', role: 'long_run', distance_km: lr } } })
    const plan = { weeks: [wk(1, 13, 7), wk(2, 15, 11), wk(3, 16.5, 14.5), wk(4, 17.5, 14.5)] } as unknown as Plan
    const t = rampTally([{ input: { current_weekly_km: 20 } as never, plan, refused: false }])
    // +30% and +19.2% both warned since §94 Am. 6 (4 runs may round by 1 km, not 2.6), +3.2% neither;
    // long run +4 and +3.5 km: over 20%, inside the 5 km allowance.
    expect(t).toEqual({ plans: 1, silentWeeks: 0, warnedWeeks: 2, plansBackToBack: 1, longRunStepsAbsAllowed: 2, longRunStepsOverBoth: 0 })
    // A long run 8 → 18 km breaks both caps; a week from 0 km to 26 km is warned (no `before > 0` guard, as the check).
    const two = { weeks: [wk(1, 0, 8), wk(2, 8, 18)] } as unknown as Plan
    expect(rampTally([{ input: { current_weekly_km: 5 } as never, plan: two, refused: false }]))
      .toMatchObject({ warnedWeeks: 1, longRunStepsOverBoth: 1, longRunStepsAbsAllowed: 0 })
    const zero = { weeks: [{ n: 1, phase: 'build', type: 'normal', sessions: {} }, wk(2, 18, 8)] } as unknown as Plan
    expect(rampTally([{ input: { current_weekly_km: 5 } as never, plan: zero, refused: false }]).warnedWeeks).toBe(1)
    // A rise inside the rounding allowance is silent: 25 → 28.2 km over 2 + 2 runs is +3.2 against 2.5 + 1 km.
    const tiny = { weeks: [wk(1, 18, 7), wk(2, 20.2, 8)] } as unknown as Plan
    expect(rampTally([{ input: { current_weekly_km: 5 } as never, plan: tiny, refused: false }])).toMatchObject({ silentWeeks: 1, warnedWeeks: 0 })
    // Knee/shin runners (ADR-022's levers) keep §90's allowance (10 points): +19.2% is silent for them.
    const inj = rampTally([{ input: { current_weekly_km: 20, injury_history: ['knee'] } as never, plan, refused: false }])
    expect(inj).toMatchObject({ silentWeeks: 1, warnedWeeks: 1 })
    // An Achilles runner has no levers and takes the derived allowance like anyone.
    const ach = rampTally([{ input: { current_weekly_km: 20, injury_history: ['achilles'] } as never, plan, refused: false }])
    expect(ach).toMatchObject({ silentWeeks: 0, warnedWeeks: 2 })
    // Duration-anchored long runs (beginner plans) are priced from their own pace band, never read as 0.
    const dur = (n: number, mins: number) => ({ n, phase: 'build', type: 'normal', sessions: {
      sat: { type: 'easy', role: 'long_run', duration_mins: mins, pace_target: '7:00-7:30 /km' } } })
    const d = rampTally([{ input: { current_weekly_km: 5 } as never, plan: { weeks: [dur(1, 40), dur(2, 60)] } as unknown as Plan, refused: false }])
    expect(d.longRunStepsAbsAllowed + d.longRunStepsOverBoth).toBe(1)
  })
})
