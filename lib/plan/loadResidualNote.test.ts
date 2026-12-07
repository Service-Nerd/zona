import { describe, it, expect } from 'vitest'
import { cohortGrid, COHORT_PLAN_START } from './cohortGrid'
import { generateRulePlan } from './ruleEngine'

import { planRationaleNotes } from './planRationale'
import { RAMP_RESIDUAL_CODES, reconcileLoadResidualNote, loadResidualWeekScope, LOAD_RESIDUAL_MULTI_NOTE } from './loadResidualNote'
import type { Violation } from './invariants'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDesignedRefusal } from './designedRefusal'
import type { GeneratorInput, Plan } from '@/types/plan'
import { gateViolations } from '@/lib/engine/gate'
import { NOTE_TRUTH } from '@/lib/scorecard/predicates/noteTruth'
import { applyAdjustmentToPlan } from '@/lib/coaching/adjustmentEngine'
import { placeTuneUpClearOfRamp } from './tuneUpPlacement'

// INJURY-PEAK-JUMP-01 (Coaching Board 2026-10-28): a plan the ramp checks WARN must tell the runner,
// and a plan they do not warn must not carry the warning. Before this, the note was suppressed by the
// maintenance note on 38-75% of warned plans and rendered by nothing on the rest: 0 runners told.

const RAMP = new Set(RAMP_RESIDUAL_CODES)
const grid = cohortGrid() as GeneratorInput[]
const rows: { warned: boolean; stamped: boolean; shown: boolean; namesFlaggedWeek: boolean; warnedWeeks: string; stampedWeeks: string;
  scopesRight: boolean; multi: boolean; mixed: boolean; tuneUpOnWarned: boolean; injuryWordingRight: boolean; labelRight: boolean }[] = []
const warnedSamples: { p: Plan; input: GeneratorInput; week: number }[] = []
for (let i = 0; i < grid.length; i += 97) {
  for (const injury_history of [[], ['achilles'], ['knee']]) {
    const input = { ...grid[i]!, injury_history } as GeneratorInput
    let p: Plan
    // Only a DESIGNED refusal is skipped: anything else is a failure of this test's population.
    try { p = generateRulePlan(input, 'paid', COHORT_PLAN_START) as Plan } catch (e) { if (isDesignedRefusal(e)) continue; throw e }
    const vs = gateViolations(p, input, 'saved')
    const ramp = vs.filter(v => RAMP.has(v.code) && v.week > 0)
    const warned = ramp.length > 0
    const note = p.meta.load_residual_note
    const warnedSet = Array.from(new Set(ramp.map(v => v.week))).sort((a, b) => a - b)
    const stampedSet = (p.meta.load_residual_weeks ?? []).map(w => w.week)
    const multi = warnedSet.length > 1
    if (warned && p.weeks.some(w => !!w.tune_up_callout) && warnedSamples.length < 3) warnedSamples.push({ p, input, week: warnedSet[0]! })
    rows.push({ warned, stamped: !!note, shown: planRationaleNotes(p.meta).some(n => n.text === note),
      // A single-week note names the week the check flagged; a multi-week one names none, so it cannot disagree.
      namesFlaggedWeek: !note || (multi ? !/eek \d/.test(note) : ramp.some(v => v.week === p.meta.load_residual_week && note.includes(`eek ${v.week}`))),
      warnedWeeks: warnedSet.join(','), stampedWeeks: stampedSet.join(','),
      // Per week, `non_long` iff that week carries the injury-cap finding (Coaching Board 2026-11-20, artifact 3).
      scopesRight: warnedSet.every(w => (loadResidualWeekScope(p.meta, w) === 'non_long')
        === ramp.some(v => v.week === w && v.code === 'INV-PLAN-INJURY-CAP-DELIVERED')),
      multi, mixed: new Set((p.meta.load_residual_weeks ?? []).map(w => w.scope)).size > 1,
      tuneUpOnWarned: p.weeks.some(w => !!w.tune_up_callout && warnedSet.includes(w.n)),
      // A multi-week tile names the injury history only when EVERY stamped week is the injury cap's (code review).
      injuryWordingRight: !note || !multi || /injury history/.test(note) === (p.meta.load_residual_weeks ?? []).every(w => w.scope === 'non_long'),
      labelRight: !note || planRationaleNotes(p.meta).find(n => n.text === note)?.label === (multi ? 'Heavier weeks' : 'Heavier week') })
  }
}

describe('INJURY-PEAK-JUMP-01 — the ramp warning reaches the runner', () => {
  it('population: both warned and unwarned plans are generated', () => {
    expect(rows.filter(r => r.warned).length, 'warned plans').toBeGreaterThan(50)
    expect(rows.filter(r => !r.warned).length, 'unwarned plans').toBeGreaterThan(50)
  })

  it('every warned plan carries the note, and the plan screen shows it', () => {
    const silent = rows.filter(r => r.warned && !(r.stamped && r.shown)).length
    expect(silent).toBe(0)
  })

  it('no unwarned plan carries it (the note had over-declared on 78% of plans)', () => {
    expect(rows.filter(r => !r.warned && r.stamped).length).toBe(0)
  })

  it('the note names a week the check flagged (it used to come from its own predicate)', () => {
    expect(rows.filter(r => !r.namesFlaggedWeek).length).toBe(0)
  })

  // PLAN-NOTE-MULTIWEEK-RAMP-01 (Coaching Board 2026-11-20, CORRECT; §90 Am. 3): EVERY warned week is stamped, each in
  // its own scope. Falsified by restoring the single-week stamp and by stamping the plan's largest scope on every week.
  it('the stamped weeks EQUAL the warned weeks, and the population has multi-week plans to make that mean something', () => {
    expect(rows.filter(r => r.warnedWeeks !== r.stampedWeeks).length).toBe(0)
    expect(rows.filter(r => r.multi).length, 'multi-week warned plans').toBeGreaterThan(10)
  })

  it('each stamped week carries its own scope: non_long iff that week has the injury-cap finding', () => {
    expect(rows.filter(r => !r.scopesRight).length).toBe(0)
    expect(rows.filter(r => r.mixed).length, 'mixed-scope plans (injury overlay)').toBeGreaterThan(0)
  })

  it('a multi-week tile names the injury history only when every stamped week is injury-scoped, and its label is plural', () => {
    expect(rows.filter(r => r.mixed).length, 'a mixed-scope plan, or the wording arm cannot fail').toBeGreaterThan(0)
    expect(rows.filter(r => !r.injuryWordingRight).length).toBe(0)
    expect(rows.filter(r => !r.labelRight).length).toBe(0)
  })

  it('§32 Am. 1: no tune-up callout sits on a ramp-warned week', () => {
    expect(rows.filter(r => r.tuneUpOnWarned).length).toBe(0)
  })

  it('§32 Am. 1 binds the producer: the arm is an error on a saved plan and a warn on a stored one (adjust, audit)', () => {
    expect(warnedSamples.length).toBeGreaterThan(0)
    for (const { p, input, week } of warnedSamples) {
      // A plan stored before Am. 1, its callout on a warned week.
      const legacy = { ...p, weeks: p.weeks.map(w => ({ ...w, tune_up_callout: w.n === week ? 'x' : undefined })) } as Plan
      const arm = (policy: 'saved' | 'stored') => gateViolations(legacy, input, policy)
        .filter(v => v.code === 'INV-PLAN-TUNE-UP-CALLOUT' && v.week === week)
      expect(arm('saved').map(v => v.severity)).toEqual(['error'])
      expect(arm('stored').map(v => v.severity)).toEqual(['warn'])
    }
  })

  it('§32 Am. 1 on the reshape path: an adjustment never leaves the offer on a ramp-warned week, and never edits the stored plan', () => {
    for (const { p, input, week } of warnedSamples) {
      const stored = { ...p, meta: { ...p.meta, generator_input: input },
        weeks: p.weeks.map(w => ({ ...w, tune_up_callout: w.n === week ? 'x' : undefined })) } as Plan
      const before = JSON.stringify(stored)
      const after = applyAdjustmentToPlan(stored, p.weeks[p.weeks.length - 2]!.n, [], undefined, '2026-12-07T12:00:00Z')
      expect(after.weeks.find(w => w.n === week)!.tune_up_callout, `W${week} still offers it`).toBeUndefined()
      expect(JSON.stringify(stored), 'the stored plan the reshape diffs against must not change').toBe(before)
    }
  })

  it('every callout on a warned week is cleared, not only the first; a clear one is kept', () => {
    let checked = 0
    for (const { p, input, week } of warnedSamples) {
      const vs = gateViolations(p, input, 'saved')
      const warnedNow = new Set(vs.filter(v => RAMP.has(v.code) && v.week > 0).map(v => v.week))
      const clear = p.weeks.find(w => w.n >= 1 && w.n < week && !warnedNow.has(w.n))
      if (!clear) continue
      // The clear callout comes FIRST in week order, so a `find` would stop at it.
      const two = { ...p, weeks: p.weeks.map(w => ({ ...w, tune_up_callout: w.n === week || w === clear ? 'x' : undefined })) } as Plan
      placeTuneUpClearOfRamp(two, vs)
      checked++
      expect(two.weeks.filter(w => !!w.tune_up_callout).map(w => w.n)).toEqual([clear.n])
    }
    expect(checked, 'no sample had a clear earlier build week').toBeGreaterThan(0)
  })

  it('the stamp is read through ONE accessor; a stored plan with only the named week marks nothing', () => {
    expect(loadResidualWeekScope({ load_residual_week: 7, load_residual_note: 'x' }, 7)).toBeNull()
    expect(loadResidualWeekScope({ load_residual_weeks: [{ week: 7, scope: 'non_long' }] }, 7)).toBe('non_long')
    expect(loadResidualWeekScope({ load_residual_weeks: [{ week: 7, scope: 'week' }] }, 8)).toBeNull()
  })

  it('a stored note written before the verdict rule (no load_residual_week) is not shown', () => {
    const old = { load_residual_note: 'We hold weekly volume to about 10% growth, and week 4 rises about 14%.' } as unknown as Plan['meta']
    expect(planRationaleNotes(old).some(n => n.label === 'Heavier week')).toBe(false)
  })

  // ADR-020: composing foundation weeks re-validates the plan the runner receives, and the note must
  // follow THAT verdict. ⚠️ Measured: on the composed plans this grid produces, the verdict never
  // differs before and after composing, so an end-to-end arm passed with the reconciliation removed.
  // So the two halves are tested directly: the function obeys the verdict it is given, and the compose
  // step calls it on its own verdict.
  it('reconcileLoadResidualNote follows the verdict it is given: writes, rewrites and clears', () => {
    const plan = { meta: { load_residual_note: 'stale', load_residual_week: 3 }, weeks: [] } as unknown as Plan
    reconcileLoadResidualNote(plan, [], { race_distance_km: 42.2 })
    expect(plan.meta.load_residual_note).toBeUndefined()
    expect(plan.meta.load_residual_week).toBeUndefined()
    const v = { code: 'INV-PLAN-DELIVERED-RAMP', week: 7, severity: 'warn', principle_ref: '', message: '', actual: '', expected: '',
      ramp: { rise_pct: 23.4, cap_pct: 10, scope: 'week' } } as Violation
    reconcileLoadResidualNote(plan, [v], { race_distance_km: 42.2 })
    expect(plan.meta.load_residual_week).toBe(7)
    expect(plan.meta.load_residual_note).toMatch(/^Week 7 rises about 23%, above the 10% weekly growth/)
  })

  // LOAD-NOTE-INFINITY-01 (founder wording, 2026-12-06): a rise from a 0 km week is still the biggest jump and
  // is still the one named, without a percentage. The predicate that judges the note agrees only when the week
  // before really is empty.
  it('a rise from a 0 km week says "big step up", never "Infinity%", and the note-truth check holds it to an empty week', () => {
    const plan = { meta: {}, weeks: [] } as unknown as Plan
    const inf = { code: 'INV-PLAN-DELIVERED-RAMP', week: 4, severity: 'warn', principle_ref: '', message: '', actual: '', expected: '',
      ramp: { rise_pct: Infinity, cap_pct: 10, scope: 'week' } } as Violation
    const small = { ...inf, week: 6, ramp: { rise_pct: 30, cap_pct: 10, scope: 'week' } } as Violation
    reconcileLoadResidualNote(plan, [small, inf], { race_distance_km: 10 })
    expect(plan.meta.load_residual_week).toBe(4)
    // Two warned weeks: the tile names neither (PLAN-NOTE-MULTIWEEK-RAMP-01), and both are stamped.
    expect(plan.meta.load_residual_note).toBe(LOAD_RESIDUAL_MULTI_NOTE.week)
    expect(plan.meta.load_residual_weeks).toEqual([{ week: 4, scope: 'week' }, { week: 6, scope: 'week' }])
    reconcileLoadResidualNote(plan, [inf], { race_distance_km: 10 })
    expect(plan.meta.load_residual_note).toMatch(/^Week 4 is a big step up from last week\. Ease into it\./)
    expect(plan.meta.load_residual_note).not.toMatch(/Infinity|NaN/)
    const truth = NOTE_TRUTH.find(x => x.id === 'NT-LOAD-RESIDUAL-WRONG')!
    const wk = (n: number, km: number) => ({ n, sessions: km ? { mon: { type: 'easy', distance_km: km } } : {} })
    const judged = (prevKm: number) => truth.test({ ...plan, weeks: [wk(3, prevKm), wk(4, 12)] } as unknown as Plan,
      { race_distance_km: 10 } as GeneratorInput)
    expect(judged(0)).toBeNull()
    expect(judged(5)).toMatch(/big step up/)
  })

  it('composePlanWithFoundation reconciles the note from its own validation of the assembled plan', () => {
    const src = readFileSync(join(__dirname, 'foundationCompose.ts'), 'utf8')
    // Since ADR-027 B8 the note reads the gate's verdict of the ASSEMBLED plan, which carries the ramp numbers,
    // and the gate runs after it, so the returned violations judge the plan the runner receives.
    const verdict = src.indexOf("const rampVerdict = judgeForConstruction(assembled, input, 'composePlanWithFoundation', RAMP_RESIDUAL_CODES)")
    const call = src.indexOf('reconcileLoadResidualNote(assembled, rampVerdict, input)', verdict)
    expect(verdict).toBeGreaterThan(0)
    expect(call).toBeGreaterThan(verdict)
    // §32 Am. 1: the tune-up follows the same verdict, before the gate.
    const tune = src.indexOf('placeTuneUpClearOfRamp(assembled, rampVerdict)', call)
    expect(tune).toBeGreaterThan(call)
    const gate = src.indexOf("const violations = gateViolations(assembled, input, 'saved'", call)
    const ret = src.indexOf('return { plan: assembled', call)
    expect(gate, 'the gate runs after the note and the tune-up').toBeGreaterThan(tune)
    expect(ret, 'and both before the composed plan is returned').toBeGreaterThan(gate)
  })
})

