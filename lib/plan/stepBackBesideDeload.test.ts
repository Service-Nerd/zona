import { describe, it, expect } from 'vitest'
import { applyLongRunStepBacks } from '@/lib/engine/planner/longRunCaps'
import { generateRulePlan } from './ruleEngine'
import { cohortGrid } from './cohortGrid'
import { isLongRun } from './sessionRole'
import { gateViolations } from '@/lib/engine/gate'
import type { GeneratorInput, Plan, Session, Week } from '@/types/plan'

/**
 * §9 Amendment 6 (DELOAD-DELIVERED-REDUCTION-01): a build long-run step-back is never placed beside a deload.
 * Before one it moves one build long run earlier; after one it is skipped.
 */

const PACE = { minPerKmEasy: 6 } as never
const RULE = 'INV-PLAN-STEPBACK-NOT-BESIDE-DELOAD'

const week = (n: number, deload = false): Week => ({
  n, phase: 'build', type: deload ? 'deload' : 'normal', ...(deload ? { badge: 'deload' } : {}), weekly_km: 30,
  sessions: {
    tue: { type: 'easy', distance_km: 6, duration_mins: 36 } as Session,
    sun: { type: 'easy', role: 'long_run', label: 'Long run', distance_km: 15, duration_mins: 90 } as Session,
  },
} as unknown as Week)
const lrs = (ws: Week[]) => ws.map(w => Object.values(w.sessions).find(s => s && isLongRun(s))!.distance_km)

describe('§9 Am. 6 — placement of the build step-back', () => {
  it('with no deload nearby the 3rd build long run steps back 20% (the cadence is unchanged)', () => {
    const ws = [1, 2, 3, 4].map(n => week(n))
    applyLongRunStepBacks(ws, PACE, 5)
    expect(lrs(ws)).toEqual([15, 15, 12, 15])
  })

  it('when the 3rd build long run is the week before a deload, the one before it steps back instead', () => {
    const ws = [week(1), week(2), week(3), week(4, true), week(5)]
    applyLongRunStepBacks(ws, PACE, 5)
    expect(lrs(ws)).toEqual([15, 12, 15, 15, 15])
  })

  it('a step-back moved onto the week after a deload is skipped', () => {
    const ws = [week(1), week(2, true), week(3), week(4), week(5, true)]
    applyLongRunStepBacks(ws, PACE, 5)
    expect(lrs(ws)).toEqual([15, 15, 15, 15, 15])
  })
})

describe(`${RULE}`, () => {
  const g = cohortGrid()
  const sample: GeneratorInput[] = []
  for (let i = 0; i < g.length; i += 97) sample.push(g[i] as GeneratorInput)
  const plans = sample.flatMap(input => {
    try { return [{ input, plan: generateRulePlan(input, 'paid', '2026-01-05') }] } catch { return [] }   // a refused input has no plan
  })

  it('no generated plan steps the long run back in the week before a deload', () => {
    expect(plans.length).toBeGreaterThan(400)
    const hits = plans.flatMap(({ input, plan }) => gateViolations(plan, input, 'saved').filter(v => v.code === RULE))
    expect(hits).toEqual([])
  })

  it('fires when a pre-deload long run is cut by §9’s 20%', () => {
    const found = plans.find(({ plan }) => plan.weeks.some((w, i) =>
      w.phase === 'build' && w.type !== 'deload' && plan.weeks[i + 1]?.type === 'deload' && i > 0 && plan.weeks[i - 1].type !== 'deload'))
    expect(found, 'the sample must hold a build week before a deload').toBeTruthy()
    const plan: Plan = structuredClone(found!.plan)
    const i = plan.weeks.findIndex((w, k) => w.phase === 'build' && w.type !== 'deload' && plan.weeks[k + 1]?.type === 'deload' && k > 0 && plan.weeks[k - 1].type !== 'deload')
    const lr = Object.values(plan.weeks[i].sessions).find(s => s && isLongRun(s))!
    const prev = Object.values(plan.weeks[i - 1].sessions).find(s => s && isLongRun(s))!
    if (lr.distance_km != null && prev.distance_km != null) lr.distance_km = prev.distance_km * 0.8
    else lr.duration_mins = Math.round((prev.duration_mins ?? 0) * 0.8)
    const hits = gateViolations(plan, found!.input, 'saved').filter(v => v.code === RULE)
    expect(hits.map(v => v.week)).toEqual([plan.weeks[i].n])
  })

  it('does not fire on a shorter long run in the week AFTER a deload (the engine’s rule only)', () => {
    const found = plans.find(({ plan }) => plan.weeks.some((w, i) => w.phase === 'build' && w.type !== 'deload' && plan.weeks[i - 1]?.type === 'deload'))!
    const plan: Plan = structuredClone(found.plan)
    const i = plan.weeks.findIndex((w, k) => w.phase === 'build' && w.type !== 'deload' && plan.weeks[k - 1]?.type === 'deload')
    const lr = Object.values(plan.weeks[i].sessions).find(s => s && isLongRun(s))!
    if (lr.distance_km != null) lr.distance_km *= 0.5
    else lr.duration_mins = Math.round((lr.duration_mins ?? 0) * 0.5)
    expect(gateViolations(plan, found.input, 'saved').filter(v => v.code === RULE && v.week === plan.weeks[i].n)).toEqual([])
  })
})
