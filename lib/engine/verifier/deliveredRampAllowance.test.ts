// §94 Am. 6 (RAMP-SILENT-BAND-01) — the delivered-ramp allowance is what rounding can move, not 10 points.
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { gateViolations } from '@/lib/engine/gate'
import { cohortGrid, COHORT_PLAN_START } from '@/lib/plan/cohortGrid'
import { roundingAllowanceKm } from '@/lib/plan/sessionDistance'
import { isLongRun } from '@/lib/plan/sessionRole'
import type { GeneratorInput, Plan, Session, Week } from '@/types/plan'

const CODE = 'INV-PLAN-DELIVERED-RAMP'
const runs = (w: Week) => Object.values(w.sessions).filter((s): s is Session => !!s && s.type !== 'strength' && s.type !== 'rest')
// Generated from the real row; judged with a low current volume so the check's "not above what they already run"
// floor never hides the rise (generation itself would refuse that input).
const base = (cohortGrid() as GeneratorInput[]).filter((_, k) => k % 211 === 0).map(i => ({ i: { ...i, current_weekly_km: 5 } as GeneratorInput, p: (() => {
  try { return generateRulePlan(i, 'trial', COHORT_PLAN_START, undefined, COHORT_PLAN_START) as Plan } catch { return null } })() }))
  .filter((x): x is { i: GeneratorInput; p: Plan } => !!x.p)
// Two consecutive normal main weeks before the taper; every run is set distance-anchored, so km is exact.
const pick = base.map(({ i, p }) => ({ i, p, k: p.weeks.findIndex((w, k) => k > 0 && w.n > 1 && p.weeks[k - 1]!.n >= 1 && w.phase !== 'taper'
  && w.type === 'normal' && p.weeks[k - 1]!.type === 'normal' && runs(w).length >= 3 && runs(p.weeks[k - 1]!).length >= 3) })).find(x => x.k > 0)!
const set = (w: Week, total: number) => { const r = runs(w); const lr = r.find(s => isLongRun(s)); r.forEach(s => { s.duration_mins = null as never; s.distance_km = lr ? (s === lr ? total * 0.4 : total * 0.6 / (r.length - 1)) : total / r.length }) }
const fires = (before: number, now: number) => {
  const p = structuredClone(pick.p); set(p.weeks[pick.k - 1]!, before); set(p.weeks[pick.k]!, now)
  return gateViolations(p, pick.i, 'saved').some(v => v.code === CODE && v.week === p.weeks[pick.k]!.n)
}

describe('§94 Am. 6 — the delivered-ramp allowance is derived from rounding', () => {
  it('the allowance is half a rounding step per run in both weeks', () => {
    expect(roundingAllowanceKm(4, 4)).toBe(2)
  })
  it('🔴 a +19% week fires (Enoch\'s week 5; silent under the old 10-point slack)', () => {
    expect(fires(40, 47.6)).toBe(true)
  })
  it('a rise inside the rounding allowance is silent', () => {
    const allow = roundingAllowanceKm(runs(pick.p.weeks[pick.k]!).length, runs(pick.p.weeks[pick.k - 1]!).length)
    expect(fires(40, 44 + allow - 0.1)).toBe(false)
    expect(fires(40, 44 + allow + 0.3)).toBe(true)
  })
  it('🔴 knee/shin runners keep §90\'s allowance (§94 Am. 5); an Achilles runner takes the derived one', () => {
    const at = (injury_history: string[]) => {
      const p = structuredClone(pick.p); set(p.weeks[pick.k - 1]!, 40); set(p.weeks[pick.k]!, 47.6)
      return gateViolations(p, { ...pick.i, injury_history }, 'saved').some(v => v.code === CODE && v.week === p.weeks[pick.k]!.n)
    }
    expect(at(['knee'])).toBe(false)
    expect(at(['achilles'])).toBe(true)
  })
})
