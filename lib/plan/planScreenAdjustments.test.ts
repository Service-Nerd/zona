// PLAN-ADJUSTED-FOR-YOU-01 (Design Board 2026-12-11): the §135 lines show on the Plan screen under
// "Why this plan", after the notes, OUTSIDE the 3-note cap, and a plan with a stamp and no notes
// still renders the section. The render arm reads source (vitest runs in node, no DOM).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cohortGrid, COHORT_PLAN_START } from '@/lib/plan/cohortGrid'
import { generateRulePlan } from '@/lib/plan/ruleGeneration'
import { adjustmentLine, adjustmentLines } from '@/lib/plan/planAdjustments'
import { composePlanWithFoundation } from '@/lib/plan/foundationCompose'
import type { GeneratorInput, Plan } from '@/types/plan'
import { stripComments } from '@/lib/engine/planner/__enginePopulation'

describe('adjustmentLines — every stamp, in order, from the one owner', () => {
  it('maps each stamp through adjustmentLine; empty for none', () => {
    const adjs = [{ kind: 'no_hills' as const, injuries: ['knee'] }, { kind: 'masters_recovery' as const, recovery_weeks: 3, standard_recovery_weeks: 2 }]
    expect(adjustmentLines(adjs)).toEqual(adjs.map(adjustmentLine))
    expect(adjustmentLines(undefined)).toEqual([])
    expect(adjustmentLines([])).toEqual([])
  })
})

describe('the masters count still matches the weeks after foundation weeks are added', () => {
  // Plan shows the line beside every week, so "N recovery weeks" must equal what the runner can count.
  // Foundation weeks are prepended after the planner stamps (ADR-020). Today they are never deloads
  // (composePlanWithFoundation builds a flat block), so the count holds; a future ramp would break it here.
  it('recovery_weeks equals the delivered deload weeks on a composed plan', () => {
    const d = new Date(COHORT_PLAN_START + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 7 * 12)
    const today = d.toISOString().slice(0, 10)
    let checked = 0
    for (const b of cohortGrid().filter(i => !(i.injury_history?.length)).filter((_, k) => k % 997 === 0)) {
      const inp = { ...b, age: 52, injury_history: [] } as GeneratorInput
      let plan: Plan
      try { plan = composePlanWithFoundation(generateRulePlan(inp, 'paid', COHORT_PLAN_START, undefined, today), inp, today, 'add').plan } catch { continue }
      const st = plan.meta.adjustments?.find(a => a.kind === 'masters_recovery')
      if (!st || st.kind !== 'masters_recovery') continue
      if (!plan.weeks.some(w => w.phase === 'foundation')) continue
      checked++
      expect(st.recovery_weeks).toBe(plan.weeks.filter(w => w.type === 'deload').length)
    }
    expect(checked, 'no composed masters plan was checked').toBeGreaterThan(0)
  })
})

describe('Plan screen render site', () => {
  const src = readFileSync(join(process.cwd(), 'app/dashboard/DashboardClient.tsx'), 'utf8')
  // Bounded by the two block comments, then comments stripped: a commented-out copy must not pass.
  const start = src.indexOf('WHY THIS PLAN — rule-engine plan rationale')
  const end = src.indexOf('PLAN VOICE — this-week coaching card', start)
  const block = stripComments(src.slice(start, end))
  it('is bounded to the Why-this-plan block', () => {
    expect(start).toBeGreaterThan(0)
    expect(end).toBeGreaterThan(start)
  })
  // The lines are never folded into the capped notes: they come from their own owner and are not
  // passed to planRationaleNotes, so the 3-note cap cannot drop a note for them.
  it('reads the stamp, renders it after the notes, outside the cap, and returns null only when BOTH are empty', () => {
    expect(block).not.toMatch(/planRationaleNotes\([^)]*adjust/)
    expect(block).not.toMatch(/rationale\s*=\s*\[|rationale\.(push|concat|unshift)|\[\.\.\.rationale/)
    expect(block).toMatch(/const adjusted = adjustmentLines\(plan\.meta\?\.adjustments\)/)
    expect(block).toMatch(/if \(rationale\.length === 0 && adjusted\.length === 0\) return null/)
    expect(block.indexOf('data-plan-adjust')).toBeGreaterThan(block.indexOf('rationale.map('))
    expect(block).toMatch(/color: 'var\(--ink-2\)'/)
  })
})
