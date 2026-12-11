// §135 (WIZARD-ADJUSTED-FOR-YOU-01) — the "because of you" stamps, and the two halves the invariant
// cannot hold: that a stamp appears only where its rule CHANGED the plan (a twin comparison), and that
// the stamp is observation only (it never changes what is prescribed).
import { describe, it, expect } from 'vitest'
import { cohortGrid, COHORT_PLAN_START } from '@/lib/plan/cohortGrid'
import { generateRulePlan } from '@/lib/plan/ruleGeneration'
import { adjustmentLine, adjustmentLinesByStep, adjustmentSummaryClause } from '@/lib/plan/planAdjustments'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import type { GeneratorInput, Plan, PlanAdjustment } from '@/types/plan'

const gen = (i: GeneratorInput): Plan => generateRulePlan(i, 'paid', COHORT_PLAN_START, undefined, COHORT_PLAN_START)
const kinds = (p: Plan) => (p.meta.adjustments ?? []).map(a => a.kind)
const hasHills = (p: Plan) => p.weeks.some(w => Object.values(w.sessions ?? {}).some(s =>
  /hill/i.test(`${s?.label ?? ''} ${(s?.coach_notes ?? []).join(' ')}`)))
// Healthy, under-45, uninjured inputs; a stride that spreads across the grid.
const generates = (i: GeneratorInput) => { try { gen(i); return true } catch { return false } }
const BASES = cohortGrid().filter(i => !(i.injury_history?.length)).filter((_, k) => k % 997 === 0)
  .filter(b => generates({ ...b, age: 35, injury_history: [] }))
const at = (b: GeneratorInput, over: Partial<GeneratorInput>): GeneratorInput => ({ ...b, age: 35, injury_history: [], ...over })

describe('§135 wording — what the plan does and why, never a benefit', () => {
  it('each kind reads as a fact about the plan', () => {
    expect(adjustmentLine({ kind: 'no_hills', injuries: ['knee'] })).toBe('No hill sessions, for your knee.')
    expect(adjustmentLine({ kind: 'weekly_cap', injuries: ['shin splints'] })).toBe('Weekly distance builds more slowly, for your shin splints.')
    expect(adjustmentLine({ kind: 'masters_recovery', recovery_weeks: 3, standard_recovery_weeks: 2 }))
      .toBe(`3 recovery weeks instead of 2, because you're ${GENERATION_CONFIG.MASTERS_AGE_THRESHOLD} or over.`)
    expect(adjustmentLine({ kind: 'no_hills', injuries: ['knee', 'achilles'] })).toBe('No hill sessions, for your knee and Achilles.')
    expect(adjustmentLine({ kind: 'masters_recovery', recovery_weeks: 1, standard_recovery_weeks: 0 }))
      .toBe(`A recovery week, because you're ${GENERATION_CONFIG.MASTERS_AGE_THRESHOLD} or over.`)
    expect(adjustmentLine({ kind: 'masters_recovery', recovery_weeks: 2, standard_recovery_weeks: 1 }))
      .toBe(`2 recovery weeks instead of 1, because you're ${GENERATION_CONFIG.MASTERS_AGE_THRESHOLD} or over.`)
  })
  it('no line promises an outcome', () => {
    const all: PlanAdjustment[] = [{ kind: 'no_hills', injuries: ['knee'] }, { kind: 'weekly_cap', injuries: ['knee'] },
      { kind: 'masters_recovery', recovery_weeks: 3, standard_recovery_weeks: 2 }]
    for (const a of all) expect(adjustmentLine(a)).not.toMatch(/prevent|injury-free|keep you|protect|safe|healthy/i)
  })
  it('lines sit under the answer they come from; the closed line names the subjects, age last', () => {
    const adj: PlanAdjustment[] = [{ kind: 'masters_recovery', recovery_weeks: 3, standard_recovery_weeks: 2 },
      { kind: 'no_hills', injuries: ['knee'] }, { kind: 'weekly_cap', injuries: ['knee'] }]
    const by = adjustmentLinesByStep(adj)
    expect(Object.keys(by).sort()).toEqual(['birth-year', 'injuries'])
    expect(by['injuries']).toBe('No hill sessions, for your knee. Weekly distance builds more slowly, for your knee.')
    expect(adjustmentSummaryClause(adj)).toBe('adjusted for your knee and age')
  })
  it('no stamp, no line and no clause', () => {
    expect(adjustmentLinesByStep(undefined)).toEqual({})
    expect(adjustmentSummaryClause([])).toBeNull()
  })
})

describe('§135 stamps — only where the rule fired and changed this plan', () => {
  it('the sample is real', () => expect(BASES.length).toBeGreaterThanOrEqual(30))

  it('a healthy runner under 45 carries no stamp', () => {
    for (const b of BASES) expect(gen(at(b, {})).meta.adjustments).toBeUndefined()
  })

  // ⚠️ ONE DIRECTION ONLY, ON PURPOSE. A stamped Achilles plan always lost hills against its healthy
  // twin (no false line). The reverse can miss: an injury also widens §79's re-entry window, which
  // withholds hills on its own, so §21 had nothing left to remove. A missing line is silence, which
  // §135 allows; a false one is not (measured 191 plans: 114 stamped, 114 of them twin-confirmed, 10 missed).
  it('no_hills on an Achilles plan is never false against the healthy twin', () => {
    let stamped = 0
    for (const b of BASES) {
      const p = gen(at(b, { injury_history: ['achilles'] }))
      expect(hasHills(p)).toBe(false)
      if (!kinds(p).includes('no_hills')) continue
      stamped++
      expect(hasHills(gen(at(b, {}))), `base ${BASES.indexOf(b)}: stamped, but the twin has no hills either`).toBe(true)
    }
    expect(stamped, 'nothing stamped, so the arm proved nothing').toBeGreaterThan(0)
  })

  it('weekly_cap names knee and shin only, and only the injury the runner gave', () => {
    for (const b of BASES.slice(0, 10)) {
      const k = gen(at(b, { injury_history: ['knee', 'hip'] }))
      const cap = k.meta.adjustments?.find(a => a.kind === 'weekly_cap')
      if (cap && cap.kind === 'weekly_cap') expect(cap.injuries).toEqual(['knee'])
      expect(kinds(gen(at(b, { injury_history: ['achilles'] })))).not.toContain('weekly_cap')
    }
  })

  it('hip and back get no line (no single rule owns their effect)', () => {
    for (const b of BASES.slice(0, 10)) {
      expect(gen(at(b, { injury_history: ['hip'] })).meta.adjustments).toBeUndefined()
      expect(gen(at(b, { injury_history: ['back'] })).meta.adjustments).toBeUndefined()
    }
  })

  it('masters: a stated 45+ age that added recovery weeks; the count is the plan\'s own; no age, no line', () => {
    let stamped = 0
    for (const b of BASES) {
      const p = gen(at(b, { age: 50 }))
      const m = p.meta.adjustments?.find(a => a.kind === 'masters_recovery')
      const deloads = p.weeks.filter(w => w.type === 'deload').length
      if (m && m.kind === 'masters_recovery') {
        stamped++
        expect(m.recovery_weeks).toBe(deloads)
        expect(deloads).toBeGreaterThan(gen(at(b, { age: 35 })).weeks.filter(w => w.type === 'deload').length)
      }
      // No guard: a stamp naming an absent age also trips the invariant, which throws under test,
      // and a `generates` guard here once turned that red into a silent skip.
      expect(gen(at(b, { age: undefined })).meta.adjustments).toBeUndefined()
      expect(gen(at(b, { age: 44 })).meta.adjustments).toBeUndefined()
    }
    expect(stamped).toBeGreaterThan(0)
  })
})
