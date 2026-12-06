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

  it('🔴 construction refuses an unevaluated rule rather than reading it as a verdict', async () => {
    const { judgeForConstruction } = await import('./gate')
    expect(() => judgeForConstruction({ meta: { plan_start: '2026-12-07' }, weeks: [] } as never, {} as never, 'here'))
      .toThrow(/^here: INV-[A-Z0-9-]+ could not be evaluated/)
  })

  it('🔴 a caller that reads only some rules fails only on THEIR crash (foundation composition, code review B8)', async () => {
    const { judgeForConstruction } = await import('./gate')
    const plan = { meta: { plan_start: '2026-12-07' }, weeks: [] } as never
    expect(() => judgeForConstruction(plan, {} as never, 'here', ['INV-PLAN-DELIVERED-RAMP'])).not.toThrow()
    expect(() => judgeForConstruction(plan, {} as never, 'here', ['INV-PLAN-WEEK-HAS-REST-DAY'])).toThrow(/INV-PLAN-WEEK-HAS-REST-DAY/)
  })

  it('the generation ladder reads the tag, not its own copy of the prefix', async () => {
    const { readFileSync } = await import('node:fs')
    // Since ADR-027 B8 the read is the gate's `judgeForConstruction`, which the ladder and foundation composition share.
    const { stripTsComments } = await import('@/lib/ops/stripTsComments')
    const gate = stripTsComments(readFileSync('lib/engine/gate.ts', 'utf8'))
    expect(gate).toMatch(/vs\.find\(v => v\.unverified && /)
    for (const f of ['lib/plan/ruleGeneration.ts', 'lib/plan/foundationCompose.ts']) {
      const src = stripTsComments(readFileSync(f, 'utf8'))
      expect(src, f).toMatch(/judgeForConstruction\(/)
      expect(src, f).not.toMatch(/startsWith\(UNVERIFIED_PREFIX\)/)
    }
  })
})

describe('judgeForConstruction on a plan with no date', () => {
  it('🔴 throws: no rule was evaluated, so its one refusal is not a verdict to build on', async () => {
    const { judgeForConstruction } = await import('./gate')
    expect(() => judgeForConstruction({ meta: {}, weeks: [] } as never, {} as never, 'here')).toThrow(/here: the plan carries no date/)
  })
})
