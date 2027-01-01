// §136 (Coaching Board 2027-01-01, PACE-GUIDE-PROVENANCE-01) — the paces of a runner with no race time.
import { describe, it, expect } from 'vitest'
import { GENERATION_CONFIG } from './generationConfig'
import { buildFallbackPace } from './runnerPace'
import { VDOT_FRACTIONS, paceAtFraction } from './paceBands'
import { generateRulePlan } from './ruleEngine'
import { cohortGrid, COHORT_PLAN_START } from './cohortGrid'
import { parsePaceMidpoint } from './paceParse'
import { isDesignedRefusal } from './designedRefusal'
import { catalogueRowFor } from './catalogueLink'
import { gateViolations } from '@/lib/engine/gate'
import { applyRecalibration } from '@/lib/engine/planner/recalibration'
import { estimatedVdotForLevel, fractionAtPace } from '@/lib/engine/verifier/formulas'
import type { GeneratorInput, Plan } from '@/types/plan'

const LEVELS = ['beginner', 'intermediate', 'experienced'] as const
const RULE = 'INV-PLAN-NO-BENCHMARK-PACES'

describe('§136 — the level table', () => {
  it('the easy and threshold words and numbers are the ones runners had before', () => {
    const t = Object.fromEntries(LEVELS.map(l => { const p = buildFallbackPace(l); return [l, [p.easyPaceStr, p.minPerKmEasy, p.qualityPaceStr, p.minPerKmQuality]] }))
    expect(t).toEqual({
      beginner:     ['7:30–9:00 /km', 8.0, '6:30–7:30 /km', 7.0],
      intermediate: ['6:30–7:30 /km', 7.0, '5:30–6:00 /km', 5.75],
      experienced:  ['5:45–6:45 /km', 6.25, '4:45–5:20 /km', 5.0],
    })
  })

  it('🔴 the interval pace asks for no more of a runner than it asks of one with a race time', () => {
    for (const l of LEVELS) {
      const p = buildFallbackPace(l), v = estimatedVdotForLevel(l)
      const f = fractionAtPace(v, p.minPerKmInterval)
      expect(f, l).toBeGreaterThan(VDOT_FRACTIONS.I[0] - 0.01)
      expect(f, l).toBeLessThan(VDOT_FRACTIONS.I[1] + 0.01)
      expect(p.minPerKmInterval, `${l}: interval is still quicker than threshold`).toBeLessThan(p.minPerKmQuality)
      expect(Math.abs(p.minPerKmInterval - (paceAtFraction(v, VDOT_FRACTIONS.I[0]) + paceAtFraction(v, VDOT_FRACTIONS.I[1])) / 2), l).toBeLessThan(0.02)
    }
    expect(LEVELS.map(l => buildFallbackPace(l).intervalPaceStr)).toMatchInlineSnapshot(`
      [
        "6:11–6:27 /km",
        "5:04–5:17 /km",
        "4:24–4:36 /km",
      ]
    `)
  })

  it('there is no hand-typed interval value to drift', () => {
    for (const row of Object.values(GENERATION_CONFIG.NO_BENCHMARK_PACES)) expect(Object.keys(row).filter(k => /interval|cv/i.test(k))).toEqual([])
  })
})

const grid = (cohortGrid() as GeneratorInput[]).filter(i => !i.benchmark && (i.race_distance_km === 5 || i.race_distance_km === 10))
const plans: { input: GeneratorInput; plan: Plan }[] = []
for (let i = 0; i < grid.length && plans.length < 90; i += 101) {
  try { plans.push({ input: grid[i]!, plan: generateRulePlan(grid[i]!, 'paid', COHORT_PLAN_START) as Plan }) } catch (e) { if (!isDesignedRefusal(e)) throw e }
}
const vo2 = (p: Plan) => p.weeks.filter(w => w.n > 0).flatMap(w => Object.values(w.sessions)).filter(s => s && s.pace_target && catalogueRowFor(s)?.category === 'vo2max')
const fired = (p: Plan, i: GeneratorInput) => gateViolations(p, i, 'saved').filter(v => v.code === RULE).length

describe(`§136 — ${RULE}`, () => {
  it('reaches interval work, and is silent on real plans', () => {
    expect(plans.length).toBeGreaterThan(60)
    expect(plans.filter(x => vo2(x.plan).length).length, 'plans with paced interval work').toBeGreaterThan(5)
    expect(plans.filter(x => x.plan.meta.level_paced).length).toBe(plans.length)
    expect(plans.filter(x => fired(x.plan, x.input)).length).toBe(0)
  })

  it('🔴 the old hand-typed interval pace fails, and an older plan without the stamp is not judged', () => {
    const { input, plan } = plans.find(x => vo2(x.plan).length)!
    const p = JSON.parse(JSON.stringify(plan)) as Plan
    vo2(p)[0]!.pace_target = '3:30–3:45 /km'
    expect(fired(p, input)).toBe(1)
    delete p.meta.level_paced
    expect(fired(p, input)).toBe(0)
  })

  it('a runner with a race time carries no stamp', () => {
    const { input } = plans[0]!
    const p = generateRulePlan({ ...input, benchmark: { type: 'race', distance_km: 5, time: '0:26:00' } }, 'paid', COHORT_PLAN_START) as Plan
    expect(p.meta.level_paced).toBeUndefined()
  })
})

describe('§136 — a time trial still re-prices a plan built before it', () => {
  const OLD = { beginner: '5:30–6:30 /km', intermediate: '4:30–5:00 /km', experienced: '3:50–4:20 /km' } as const
  const TT = { type: 'race', distance_km: 5, time: '0:29:00' } as const

  for (const level of LEVELS) it(`🔴 ${level}: the old interval band moves, to the same pace as on a new plan`, () => {
    let found: { input: GeneratorInput; plan: Plan } | undefined
    for (let i = 0; i < grid.length && !found; i += 37) {
      try {
        const plan = generateRulePlan(grid[i]!, 'paid', COHORT_PLAN_START) as Plan
        if (plan.meta.fitness_level === level && vo2(plan).length) found = { input: grid[i]!, plan }
      } catch (e) { if (!isDesignedRefusal(e)) throw e }
    }
    // A beginner's plan carries no paced interval session on this grid; its band is still checked against the guide.
    if (!found) { expect(level).toBe('beginner'); return }
    const now = buildFallbackPace(level).intervalPaceStr
    const old = JSON.parse(JSON.stringify(found.plan).split(now).join(OLD[level])) as Plan
    delete old.meta.level_paced
    expect(vo2(old).every(s => s!.pace_target === OLD[level])).toBe(true)
    // The re-pricing keeps a band's own width, so the two plans agree on the centre and not on the ends.
    const centres = (p: Plan) => vo2(applyRecalibration(p, TT, 1, new Date(2027, 0, 1))).map(s => parsePaceMidpoint(s!.pace_target!)!)
    const moved = centres(old), fresh = centres(found.plan)
    expect(moved.length).toBeGreaterThan(0)
    moved.forEach((m, i) => expect(Math.abs(m - fresh[i]!)).toBeLessThan(0.05))
    expect(moved.every(m => Math.abs(m - parsePaceMidpoint(OLD[level])!) > 0.1)).toBe(true)
  })
})
