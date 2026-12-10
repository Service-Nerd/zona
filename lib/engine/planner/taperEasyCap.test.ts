// §6 Am. 3 (COACH-READ-1027-FOLLOWUPS-01 claim 6) — an easy run does not grow inside the taper.
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { gateViolations } from '@/lib/engine/gate'
import { cohortGrid, COHORT_PLAN_START } from '@/lib/plan/cohortGrid'
import { isLongRun } from '@/lib/plan/sessionRole'
import type { GeneratorInput, Plan, Session } from '@/types/plan'

const CODE = 'INV-PLAN-TAPER-EASY-NON-INCREASING'
const gen = (i: GeneratorInput) => { try { return generateRulePlan(i, 'trial', COHORT_PLAN_START, undefined, COHORT_PLAN_START) as Plan } catch { return null } }
const rows = (cohortGrid() as GeneratorInput[]).filter((_, k) => k % 97 === 0)
const plans = rows.map(i => ({ i, p: gen(i) })).filter((x): x is { i: GeneratorInput; p: Plan } => !!x.p)
const easy = (s: Session | undefined): s is Session => !!s && !isLongRun(s) && (s.type === 'easy' || s.type === 'recovery')

describe('§6 Am. 3 — taper easy runs never grow', () => {
  it('🔴 no generated plan breaches it (the producer runs)', () => {
    expect(plans.length).toBeGreaterThan(300)
    const hits = plans.filter(({ p, i }) => gateViolations(p, i, 'saved').some(v => v.code === CODE))
    expect(hits.length).toBe(0)
  })
  it('🔴 the check fires when a taper easy run is grown past the week before', () => {
    const c = plans.find(({ p }) => p.weeks.some(w => w.phase === 'taper' && w.type !== 'race' && Object.values(w.sessions).some(easy)))!
    const p = structuredClone(c.p)
    const w = p.weeks.find(x => x.phase === 'taper' && x.type !== 'race' && Object.values(x.sessions).some(easy))!
    const s = Object.values(w.sessions).find(easy)!
    s.distance_km = 40; s.duration_mins = 240
    expect(gateViolations(p, c.i, 'saved').some(v => v.code === CODE)).toBe(true)
  })
  it('🔴 a race-eve shakeout in a taper week (a Monday race) is §30\'s, not growth', () => {
    // The sweep case, 2026-12-10: Sunday's "Easy shakeout" 5 km in the last taper week against 4 km easy runs the week
    // before fired on 11.6% of sweep plans. Constructed here, because the generated shape needs a fitness_level no
    // production caller sends.
    const c = plans.find(({ p }) => p.weeks.some((w, k) => k > 0 && w.phase === 'taper' && w.type !== 'race'
      && Object.values(w.sessions).some(easy) && Object.values(p.weeks[k - 1]!.sessions).some(easy)))!
    const p = structuredClone(c.p)
    const k = p.weeks.findIndex((w, j) => j > 0 && w.phase === 'taper' && w.type !== 'race' && Object.values(w.sessions).some(easy)
      && Object.values(p.weeks[j - 1]!.sessions).some(easy))
    const s = Object.values(p.weeks[k]!.sessions).find(easy)!
    // Far above any easy run and §9's floor, so only the shakeout exemption can silence it.
    Object.assign(s, { distance_km: 25, duration_mins: null, role: 'shakeout', label: 'Easy shakeout' })
    expect(gateViolations(p, c.i, 'saved').some(v => v.code === CODE)).toBe(false)
    Object.assign(s, { role: undefined, label: 'Easy run' })
    expect(gateViolations(p, c.i, 'saved').some(v => v.code === CODE)).toBe(true)
  })
})
