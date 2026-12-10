// §94 Am. 4 (RAMP-SILENT-BAND-01) — the delivered-ramp allowance is what rounding can move, not 10 points.
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { gateViolations } from '@/lib/engine/gate'
import { cohortGrid, COHORT_PLAN_START } from '@/lib/plan/cohortGrid'
import { roundingAllowanceKm } from '@/lib/plan/sessionDistance'
import { isLongRun } from '@/lib/plan/sessionRole'
import type { GeneratorInput, Plan, Session, Week } from '@/types/plan'

const CODE = 'INV-PLAN-DELIVERED-RAMP'
const runs = (w: Week) => Object.values(w.sessions).filter((s): s is Session => !!s && s.type !== 'strength' && s.type !== 'rest')
const base = (cohortGrid() as GeneratorInput[]).filter((_, k) => k % 211 === 0).map(i => ({ i: { ...i, current_weekly_km: 5 } as GeneratorInput, p: (() => {
  try { return generateRulePlan({ ...i, current_weekly_km: 5 } as GeneratorInput, 'trial', COHORT_PLAN_START, undefined, COHORT_PLAN_START) as Plan } catch { return null } })() }))
  .filter((x): x is { i: GeneratorInput; p: Plan } => !!x.p)
// Two consecutive non-deload build weeks, every run distance-anchored, so km can be set exactly.
const pick = base.map(({ i, p }) => ({ i, p, k: p.weeks.findIndex((w, k) => k > 0 && w.n > 1 && w.phase === 'build' && p.weeks[k - 1]!.phase === 'build'
  && w.type === 'normal' && p.weeks[k - 1]!.type === 'normal' && runs(w).length >= 3 && runs(w).length === runs(p.weeks[k - 1]!).length
  && [...runs(w), ...runs(p.weeks[k - 1]!)].every(s => s.distance_km != null)) })).find(x => x.k > 0)!
const set = (w: Week, total: number) => { const r = runs(w); const lr = r.find(s => isLongRun(s)); r.forEach(s => { s.distance_km = s === lr ? total * 0.4 : total * 0.6 / (r.length - (lr ? 1 : 0)) }) }
const fires = (before: number, now: number) => {
  const p = structuredClone(pick.p); set(p.weeks[pick.k - 1]!, before); set(p.weeks[pick.k]!, now)
  return gateViolations(p, pick.i, 'saved').some(v => v.code === CODE && v.week === p.weeks[pick.k]!.n)
}

describe('§94 Am. 4 — the delivered-ramp allowance is derived from rounding', () => {
  it('the allowance is half a rounding step per run in both weeks', () => {
    expect(roundingAllowanceKm(4, 4)).toBe(2)
  })
  it('🔴 a +19% week fires (Enoch\'s week 5; silent under the old 10-point slack)', () => {
    expect(fires(40, 47.6)).toBe(true)
  })
  it('a rise inside the rounding allowance is silent', () => {
    const n = runs(pick.p.weeks[pick.k]!).length
    expect(fires(40, 44 + roundingAllowanceKm(n, n) - 0.1)).toBe(false)
  })
})
