// VERIFIER-DETAIL-CARRIES-VALUE-01: a rule the verifier could not evaluate reaches the gate's callers TAGGED, so each
// decides what an unchecked rule means (the ladder throws; the adjust path refuses only one the reshape introduced).
import { describe, it, expect, vi } from 'vitest'
import { UNVERIFIED_PREFIX } from '@/lib/engine/verifier/verifyPlan'

vi.mock('@/lib/engine/verifier/verifyPlan', async orig => ({
  ...(await orig<typeof import('@/lib/engine/verifier/verifyPlan')>()),
  verifyPlan: () => [
    { rule_id: 'INV-PLAN-WEEK-HAS-REST-DAY', week: 1, day: null, detail: 'unverified: a rule threw', severity: 'error' },
    { rule_id: 'INV-PLAN-WEEK-HAS-REST-DAY', week: 2, day: null, detail: 'no rest day', severity: 'error' },
    { rule_id: 'INV-PLAN-COPY-MATCHES-SESSIONS', week: 0, day: null, detail: 'unverified: the copy rule threw', severity: 'error' },
    { rule_id: 'INV-PLAN-COPY-MATCHES-SESSIONS', week: 3, day: null, detail: 'copy needs a fix', severity: 'error' },
  ],
}))

describe('the gate tags an unverified finding', () => {
  it('🔴 a finding that could not be evaluated carries unverified: true, and a breach does not', async () => {
    const { gateViolations } = await import('./gate')
    const plan = { meta: { plan_start: '2026-12-07' }, weeks: [] } as never
    const vs = gateViolations(plan, {} as never, 'saved')
    expect(vs.map(v => [v.week, v.unverified ?? false])).toEqual([[1, true], [2, false], [0, true], [3, false]])
    expect(vs[0].message.startsWith(UNVERIFIED_PREFIX)).toBe(true)
  })

  it('🔴 a reshape scoped to one week still sees a crash of a week-scoped rule (it carries week 0)', async () => {
    const { gateViolations } = await import('./gate')
    const vs = gateViolations({ meta: { plan_start: '2026-12-07' }, weeks: [] } as never, {} as never, 'saved', { reshapedWeekN: 5 })
    expect(vs.filter(v => v.code === 'INV-PLAN-COPY-MATCHES-SESSIONS').map(v => [v.week, v.unverified ?? false])).toEqual([[0, true]])
  })

  it('the generation ladder reads the tag, not its own copy of the prefix', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync('lib/plan/ruleGeneration.ts', 'utf8')
    expect(src).toMatch(/vs\.find\(v => v\.unverified\)/)
    expect(src).not.toMatch(/startsWith\(UNVERIFIED_PREFIX\)/)
  })
})
