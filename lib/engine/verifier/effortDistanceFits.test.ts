// S9-QUALITY-FLOOR-REACH-01 / §40b Am. 5 — an effort-governed session's stated distance fits inside its own duration.
import { describe, it, expect } from 'vitest'
import { cohortGrid, COHORT_PLAN_START } from '@/lib/plan/cohortGrid'
import { generateRulePlan, gateViolations } from '@/lib/engine'
import { catalogueRowFor } from '@/lib/plan/catalogueLink'
import { isEffortGovernedRow } from '@/lib/plan/hrBand'
import type { Plan, Session } from '@/types/plan'

const CODE = 'INV-PLAN-EFFORT-DISTANCE-FITS-DURATION'
// cohortGrid row 3668: an uncapped 5K, 3-day plan whose hill session the old producer stated at 8 km in 47 minutes
// (53 needed at easy pace). Row 1200 was the fixture until §81 Am. 4 (WEEKDAY-OVERRUN-BOUND-01): it is capped at 30
// minutes, so its hill session is now re-selected away, and uncapping it moved the easy pace this check reads.
const INPUT = cohortGrid()[3668]
const fresh = (): Plan => generateRulePlan(INPUT, 'paid', COHORT_PLAN_START)
const hills = (p: Plan): Session[] => p.weeks.flatMap(w => Object.values(w.sessions ?? {}))
  .filter((s): s is Session => !!s && isEffortGovernedRow(catalogueRowFor(s)))
const fired = (p: Plan) => gateViolations(p, INPUT, 'saved').filter(v => v.code === CODE)

describe('§40b Am. 5 — effort-governed distance from its own structure', () => {
  it('the producer states a distance the session can cover at easy pace', () => {
    const p = fresh()
    expect(hills(p).length).toBeGreaterThan(0)
    expect(fired(p)).toEqual([])
  })
  it('🔴 the pre-fix shape (the weekly budget: 8 km in 47 min) fires, as an error', () => {
    const p = fresh()
    for (const s of hills(p)) s.distance_km = 8
    const f = fired(p)
    expect(f.length).toBe(hills(p).length)
    expect(f.every(v => v.severity === 'error')).toBe(true)
  })
  it('one rounding step of slack: the stated distance plus 0.5 km does not fire on its own', () => {
    const p = fresh()
    for (const s of hills(p)) s.distance_km = (s.distance_km ?? 0) + 0.5
    expect(fired(p)).toEqual([])
  })
  it('a plan with no easy run carrying both numbers is still judged, at the verifier\'s pricing pace', () => {
    const p = fresh()
    for (const s of hills(p)) s.distance_km = 20
    for (const w of p.weeks) for (const s of Object.values(w.sessions ?? {})) if (s && s.type === 'easy') s.distance_km = null as never
    expect(fired(p).length).toBe(hills(p).length)
  })
  it('🔴 a STORED plan warns, so a runner\'s adjustment to a plan built before §40b Am. 5 is never refused', () => {
    const p = fresh()
    for (const s of hills(p)) s.distance_km = 8
    const stored = gateViolations(p, INPUT, 'stored').filter(v => v.code === CODE)
    expect(stored.length).toBe(hills(p).length)
    expect(stored.every(v => v.severity === 'warn')).toBe(true)
  })
})
