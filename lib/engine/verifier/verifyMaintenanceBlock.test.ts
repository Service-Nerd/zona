// ADR-027 B8 — `generateMaintenanceBlock` judges its block with the verifier's maintenance rules, where the old
// `validateMaintenanceBlock` ran. The block has no runner context, so the verifier is handed one that THROWS on read.
import { describe, it, expect } from 'vitest'
import { verifyMaintenanceBlock, MAINTENANCE_RULES, isUnverified } from './verifyPlan'
import { generateMaintenanceBlock } from '@/lib/plan/maintenance'
import { maintenanceGrid } from '@/lib/scorecard/planRead'
import { enforceViolations, type Violation } from '@/lib/plan/invariants'

describe('verifyMaintenanceBlock', () => {
  it('🔴 every maintenance rule evaluates with no context: none reads it (a rule that did would come back unverified)', () => {
    let blocks = 0
    for (const o of maintenanceGrid()) {
      const weeks = generateMaintenanceBlock(o)   // throws in test on any finding, unverified included
      blocks++
      const fs = verifyMaintenanceBlock(weeks, { baseWeeklyKm: o.baseWeeklyKm, injured: (o.injuryHistory ?? []).length > 0, daysAvailable: o.daysAvailable })
      expect(fs.filter(isUnverified)).toEqual([])
    }
    expect(blocks).toBeGreaterThan(20)
  })

  it('no positive base volume is reported as every rule unevaluated, never thrown', () => {
    for (const base of [0, NaN, -5]) {
      const fs = verifyMaintenanceBlock([], { baseWeeklyKm: base, injured: false, daysAvailable: 4 })
      expect(fs.map(f => f.rule_id).sort()).toEqual([...MAINTENANCE_RULES].sort())
      expect(fs.every(isUnverified)).toBe(true)
    }
  })
})

describe('enforceViolations', () => {
  const v = (severity: 'error' | 'warn', unverified?: true): Violation =>
    ({ code: 'X', principle_ref: '', severity, week: 0, message: 'm', actual: '', expected: '', ...(unverified ? { unverified } : {}) })
  it('🔴 a crashed SOFT rule is enforced like an error: a check that did not run is not a warning', () => {
    expect(() => enforceViolations([v('warn', true)])).toThrow(/Plan invariant violations/)
    expect(() => enforceViolations([v('warn')])).not.toThrow()
  })
})
