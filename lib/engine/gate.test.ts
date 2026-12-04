// ADR-027 B3 exit — the gate covers every rule exactly once: ported (verifier) or held (borrowed).
import { describe, it, expect } from 'vitest'
import { RULES } from '@/lib/engine/catalogue/rules'
import { PORTED_RULES } from '@/lib/engine/verifier/verifyPlan'
import { HELD_CHECKS, planAsOf, gateViolations } from './gate'
import type { GeneratorInput } from '@/types/plan'
import type { Plan } from '@/types/plan'

describe('ADR-027 B3 exit — the gate', () => {
  it('🔴 HELD_CHECKS covers the derived held set exactly: no rule unchecked, none checked twice', () => {
    const ported = new Set<string>(PORTED_RULES as string[])
    const held = RULES.filter(r => r.id.startsWith('INV-') && !ported.has(r.id)).map(r => r.id as string).sort()
    expect(Object.keys(HELD_CHECKS).sort()).toEqual(held)
  })

  // ARCH-ENG-005: the gate's date comes from the plan, never the clock, so one plan is judged against one
  // runner by the audit, a re-save and an adjustment alike.
  it('planAsOf reads the generation date, then the start, and reports none for a plan that carries none', () => {
    const p = (meta: Record<string, unknown>, weeks: unknown[] = []) => ({ meta, weeks }) as unknown as Plan
    expect(planAsOf(p({ generated_at: '2026-11-02T09:14:00Z', plan_start: '2026-11-09' }))).toBe('2026-11-02')
    expect(planAsOf(p({ plan_start: '2026-11-09' }))).toBe('2026-11-09')
    expect(planAsOf(p({ generated_at: 'yesterday', plan_start: '2026-11-09' }))).toBe('2026-11-09')
    expect(planAsOf(p({}, [{ date: '2026-11-16' }]))).toBe('2026-11-16')
    expect(planAsOf(p({}))).toBeNull()
    // …and the gate refuses an undated plan by finding rather than by throwing: the save path runs in the browser.
    const v = gateViolations(p({}), {} as GeneratorInput, 'saved')
    expect(v.map(x => `${x.code}|${x.severity}`)).toEqual(['INV-PLAN-COVERS-RACE-DATE|error'])
  })
})
