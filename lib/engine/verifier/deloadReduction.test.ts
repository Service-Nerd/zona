// §3 (COACH-READ-1027-FOLLOWUPS-01 claim 1) — a recovery week is a reduction, read at full precision.
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { gateViolations } from '@/lib/engine/gate'
import { cohortGrid, COHORT_PLAN_START } from '@/lib/plan/cohortGrid'
import type { GeneratorInput, Plan, Session, Week } from '@/types/plan'

const CODE = 'INV-PLAN-DELOAD-IS-A-REDUCTION'
const rows = (cohortGrid() as GeneratorInput[]).filter((_, k) => k % 211 === 0)
const gen = (i: GeneratorInput) => { try { return generateRulePlan(i, 'trial', COHORT_PLAN_START, undefined, COHORT_PLAN_START) as Plan } catch { return null } }
// A plan with a deload whose week before is all distance-anchored easy-ish running, so km can be set exactly.
const found = rows.map(i => ({ i, p: gen(i) })).filter((x): x is { i: GeneratorInput; p: Plan } => !!x.p).find(({ p }) => p.weeks.some((w, k) => k > 0 && w.type === 'deload'
  && p.weeks[k - 1]!.type !== 'deload' && Object.values(w.sessions).every(s => !s || s.distance_km != null)
  && Object.values(p.weeks[k - 1]!.sessions).every(s => !s || s.distance_km != null)))!
const runs = (w: Week) => Object.values(w.sessions).filter((s): s is Session => !!s && s.type !== 'strength' && s.type !== 'rest')
const setKm = (w: Week, total: number) => { const r = runs(w); r.forEach(s => { s.distance_km = total / r.length }) }
const fires = (p: Plan) => gateViolations(p, found.i, 'saved').some(v => v.code === CODE)

describe('§3 — a deload is a reduction', () => {
  const k = found.p.weeks.findIndex((w, j) => j > 0 && w.type === 'deload' && found.p.weeks[j - 1]!.type !== 'deload')
  it('🔴 a deload carrying exactly the week before fires (the strict `>` let it through)', () => {
    const p = structuredClone(found.p); setKm(p.weeks[k - 1]!, 30); setKm(p.weeks[k]!, 30)
    p.weeks[k - 1]!.weekly_km = 30; p.weeks[k]!.weekly_km = 30
    expect(fires(p)).toBe(true)
  })
  it('🔴 a deload that reduces at full precision does not fire, even where the rounded weekly_km is equal', () => {
    const p = structuredClone(found.p); setKm(p.weeks[k - 1]!, 30.4); setKm(p.weeks[k]!, 29.6)
    p.weeks[k - 1]!.weekly_km = 30; p.weeks[k]!.weekly_km = 30
    expect(fires(p)).toBe(false)
  })
  it('🔴 a deload that grows at full precision fires, even where the rounded weekly_km is equal', () => {
    const p = structuredClone(found.p); setKm(p.weeks[k - 1]!, 29.6); setKm(p.weeks[k]!, 30.4)
    p.weeks[k - 1]!.weekly_km = 30; p.weeks[k]!.weekly_km = 30
    expect(fires(p)).toBe(true)
  })
})
