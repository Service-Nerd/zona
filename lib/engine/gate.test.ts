// ADR-027 B3 exit — the gate covers every rule exactly once: ported (verifier) or held (borrowed).
import { describe, it, expect } from 'vitest'
import { RULES } from '@/lib/engine/catalogue/rules'
import { PORTED_RULES } from '@/lib/engine/verifier/verifyPlan'
import { HELD_CHECKS, planAsOf } from './gate'
import type { Plan } from '@/types/plan'

describe('ADR-027 B3 exit — the gate', () => {
  it('🔴 HELD_CHECKS covers the derived held set exactly: no rule unchecked, none checked twice', () => {
    const ported = new Set<string>(PORTED_RULES as string[])
    const held = RULES.filter(r => r.id.startsWith('INV-') && !ported.has(r.id)).map(r => r.id as string).sort()
    expect(Object.keys(HELD_CHECKS).sort()).toEqual(held)
  })

  // ARCH-ENG-005: the gate's date comes from the plan, never the clock, so one plan is judged against one
  // runner by the audit, a re-save and an adjustment alike.
  it('planAsOf reads the generation date, then the start, and refuses a plan that carries neither', () => {
    const p = (meta: Record<string, unknown>, weeks: unknown[] = []) => ({ meta, weeks }) as unknown as Plan
    expect(planAsOf(p({ generated_at: '2026-11-02T09:14:00Z', plan_start: '2026-11-09' }))).toBe('2026-11-02')
    expect(planAsOf(p({ plan_start: '2026-11-09' }))).toBe('2026-11-09')
    expect(planAsOf(p({ generated_at: 'yesterday', plan_start: '2026-11-09' }))).toBe('2026-11-09')
    expect(planAsOf(p({}, [{ date: '2026-11-16' }]))).toBe('2026-11-16')
    expect(() => planAsOf(p({}))).toThrow(/no date to judge it as of/)
  })
})
