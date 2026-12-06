import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { summariseUnverified } from './verifierUnverified'
import { stripTsComments } from './stripTsComments'
import type { Violation } from '@/lib/plan/invariants'

const v = (code: string, unverified?: true): Violation =>
  ({ code, principle_ref: '', severity: 'error', week: 0, message: '', actual: '', expected: '', ...(unverified ? { unverified } : {}) })

describe('ADR-027 B8 — the nightly unverified count', () => {
  it('counts plans and findings, by rule, and only tagged findings', () => {
    const s = summariseUnverified([[v('A'), v('B', true)], [], [v('B', true), v('C', true)]], 1)
    expect(s).toEqual({ plans_checked: 3, plans_not_judged: 1, plans_unverified: 2, unverified: 3, unverified_by_rule: { B: 2, C: 1 } })
  })

  it('🔴 a plan with no date is counted apart from a crashed rule (code review, B8)', async () => {
    const { gateViolations } = await import('@/lib/engine/gate')
    const vs = gateViolations({ meta: {}, weeks: [] } as never, {} as never, 'stored')
    // Refused under COVERS-RACE-DATE, and NOT tagged: a data condition must not read as a predicate throwing.
    expect(vs.map(v => [v.code, v.unverified ?? false])).toEqual([['INV-PLAN-COVERS-RACE-DATE', false]])
    expect(summariseUnverified([vs], 0).plans_unverified).toBe(0)
    const route = stripTsComments(readFileSync(join(process.cwd(), 'app/api/ops/plan-audit/route.ts'), 'utf8'))
    expect(route).toMatch(/if \(planAsOf\(plan\) == null\) noDate\+\+/)
    expect(route).toMatch(/plans_no_date: noDate/)
  })

  it('a clean fleet is a measured zero, not an absent row', () => {
    expect(summariseUnverified([[v('A')], [v('B')]], 0)).toEqual({ plans_checked: 2, plans_not_judged: 0, plans_unverified: 0, unverified: 0, unverified_by_rule: {} })
  })

  it('🔴 the audit records it every run, from the gate output, under its own source', () => {
    const route = stripTsComments(readFileSync(join(process.cwd(), 'app/api/ops/plan-audit/route.ts'), 'utf8'))
    expect(route).toMatch(/summariseUnverified\(judgedPlans, notJudged\)/)
    expect(route).toMatch(/notJudged\+\+/)
    expect(route).toMatch(/judgedPlans\.push\(all\)/)
    expect(route).toMatch(/source: 'plan-audit-verifier'/)
    // The old checker is gone from the audit (ADR-027 B8).
    expect(route).not.toMatch(/legacyValidate/)
  })
})
