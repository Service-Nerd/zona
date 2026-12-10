// COACH-READ-1027-FOLLOWUPS-01 claim 4a — "highest volume" is a claim about the plan, not "highest so far".
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { cohortGrid, COHORT_PLAN_START } from '@/lib/plan/cohortGrid'
import { demoteFalseVolumePeakClaims } from './weekCopy'
import type { GeneratorInput, Plan, Week } from '@/types/plan'

const CLAIM = /highest volume|fitness is built/
const claims = (w: Week) => CLAIM.test(`${w.label ?? ''} | ${w.theme ?? ''}`.toLowerCase())
const falseClaims = (p: Plan) => {
  const main = p.weeks.filter(w => w.n >= 1)
  return main.filter(w => claims(w) && main.some(x => x !== w && x.type !== 'race' && x.type !== 'deload' && x.weekly_km > w.weekly_km)).map(w => w.n)
}
const plans = (cohortGrid() as GeneratorInput[]).filter((_, k) => k % 97 === 0).flatMap(i => {
  try { return [generateRulePlan(i, 'trial', COHORT_PLAN_START, undefined, COHORT_PLAN_START) as Plan] } catch { return [] }
})

describe('§27 / claim 4a — an overload claim is judged against the whole plan', () => {
  it('🔴 no generated plan claims "highest volume" on a week a later week out-volumes', () => {
    expect(plans.length).toBeGreaterThan(100)
    expect(plans.filter(p => falseClaims(p).length > 0).map(p => p.meta.race_name)).toEqual([])
  })
  const withClaim = () => {
    const p = structuredClone(plans.find(x => x.weeks.some(w => w.n >= 1 && claims(w)))!)
    const k = p.weeks.findIndex(w => w.n >= 1 && claims(w))
    for (const x of p.weeks) if (x !== p.weeks[k] && x.weekly_km > p.weeks[k]!.weekly_km) x.weekly_km = p.weeks[k]!.weekly_km
    return { p, k }
  }
  it('🔴 the pass keeps a true claim and removes one a LATER week disproves', () => {
    const { p, k } = withClaim()
    expect(demoteFalseVolumePeakClaims(p)).not.toContain(p.weeks[k]!.n)
    p.weeks.slice(k + 1).find(x => x.n >= 1 && x.type !== 'race' && x.type !== 'deload')!.weekly_km = p.weeks[k]!.weekly_km + 2
    expect(demoteFalseVolumePeakClaims(p)).toContain(p.weeks[k]!.n)
    expect(claims(p.weeks[k]!)).toBe(false)
  })
  it('🔴 and one an EARLIER week disproves (a peak week after a step-back)', () => {
    const { p, k } = withClaim()
    p.weeks.slice(0, k).reverse().find(x => x.n >= 1 && x.type !== 'race' && x.type !== 'deload')!.weekly_km = p.weeks[k]!.weekly_km + 2
    expect(demoteFalseVolumePeakClaims(p)).toContain(p.weeks[k]!.n)
  })
})
