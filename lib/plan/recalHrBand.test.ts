/**
 * RECAL-HR-BAND-01 — a time trial re-prices the paces, and the HR bands move with them (§84 Am. 2; not §125 clause 3,
 * which Am. 3 vetoed for distance).
 *
 * ADR-026 made the quality band a function of the VDOT, while `applyRecalibration` still wrote no HR, so forward
 * sessions read a pace from the new VDOT and a band from the old one: 4 `HR-MATCHES-PACE` on a benchmarked marathon
 * after a 5K time trial, 5 on an unbenchmarked one. After a recalibration different weeks are priced at different
 * VDOTs, so `meta.vdot_anchor_history` records which, and the HR owner, the recalibration and the verifier read it per
 * week (`bandVdotForWeek`). An unbenchmarked plan is re-priced from the level table it was built from.
 */
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from './ruleEngine'
import { applyHrToPlan } from './zones'
import { buildFallbackPace } from './runnerPace'
import { applyRecalibration } from '@/lib/engine/planner/recalibration'
import { gateViolations } from '@/lib/engine/gate'
import { inRecalibrationScope } from './recalibrationScope'
import type { BenchmarkInput, GeneratorInput, Plan, Session } from '@/types/plan'

// Undated benchmarks, deliberately: §10's staleness ramp reads the wall clock at generation, so a dated literal here
// would age (GOALPACE-5K-CLOCK-01). The product sends undated benchmarks too.
const BENCH_10K: BenchmarkInput = { type: 'race', distance_km: 10, time: '0:50:00' }
const TT: BenchmarkInput = { type: 'race', distance_km: 5, time: '0:21:00' }
const TT2: BenchmarkInput = { type: 'race', distance_km: 5, time: '0:20:15' }
const BASE = {
  age: 44, goal: 'time_target', max_hr: 185, terrain: 'road', race_date: '2027-04-24', race_name: 'Test', resting_hr: 48,
  target_time: '4:00:00', athlete_name: 'Athlete', training_age: '2-5yr', days_available: 4, race_distance_km: 42.2,
  current_weekly_km: 35, days_cannot_train: ['monday', 'wednesday', 'saturday'], user_declared_level: 'experienced',
  longest_recent_run_km: 17, preferred_long_run_day: 'sun', recent_quality_training: 'regular', hard_session_relationship: 'love',
} as unknown as GeneratorInput
const BENCHED: GeneratorInput = { ...BASE, benchmark: BENCH_10K }
const NOW = new Date('2026-12-16')
const FROM = 8

const gen = (i: GeneratorInput): Plan => generateRulePlan(i, 'paid', '2026-12-21', undefined, '2026-12-16')
const codes = (p: Plan, i: GeneratorInput, code: string) => gateViolations(p, i, 'saved').filter(v => v.code === code)
const hrPace = (p: Plan, i: GeneratorInput) => codes(p, i, 'INV-PLAN-HR-MATCHES-PACE')
type Slot = [number, string, Session]
const slots = (p: Plan, pred: (n: number) => boolean): Slot[] =>
  p.weeks.filter(w => pred(w.n)).flatMap(w => Object.entries(w.sessions).filter(([, s]) => !!s).map(([d, s]) => [w.n, d, s as Session] as Slot))
const sessionAt = (p: Plan, n: number, d: string) => (p.weeks.find(w => w.n === n)!.sessions as Record<string, Session | undefined>)[d]
const past = (p: Plan) => JSON.stringify(p.weeks.filter(w => w.n < FROM))
const bands = (p: Plan) => slots(p, () => true).map(([n, d, s]) => `${n}${d}${s.zone}${s.hr_target}`)

describe('benchmarked plan, 5K time trial at week 8', () => {
  const before = gen(BENCHED)
  const after = applyRecalibration(before, TT, FROM, NOW)

  it('the fixture has quality work before and after the recalibration week', () => {
    expect(slots(before, n => n < FROM).filter(([, , s]) => s.type === 'quality').length).toBeGreaterThan(0)
    expect(slots(before, n => n >= FROM).filter(([, , s]) => s.type === 'quality').length).toBeGreaterThan(0)
  })

  it('every week, past and forward, has a band describing the VDOT its pace was priced at', () => {
    expect(hrPace(after, BENCHED)).toEqual([])
  })

  it('forward quality bands moved; easy sessions and every past week are untouched; the prior VDOT is recorded', () => {
    const moved = slots(after, n => n >= FROM).filter(([n, d, s]) => sessionAt(before, n, d)?.hr_target !== s.hr_target)
    expect(moved.length).toBeGreaterThan(0)
    expect(moved.every(([, , s]) => s.type === 'quality')).toBe(true)
    expect(past(after)).toBe(past(before))
    expect(after.meta.vdot_anchor_history).toEqual([{ from_week: FROM, prior: before.meta.vdot_training_anchor }])
  })

  it('a later HR correction re-bands EVERY week with the new HR, each at its own fitness', () => {
    const corrected = applyHrToPlan(after as never, 52, 190) as unknown as Plan
    expect(slots(corrected, n => n < FROM).some(([n, d, s]) => s.type === 'easy' && sessionAt(after, n, d)?.hr_target !== s.hr_target)).toBe(true)
    corrected.meta.resting_hr = 52; corrected.meta.max_hr = 190
    expect(hrPace(corrected, { ...BENCHED, resting_hr: 52, max_hr: 190 } as GeneratorInput)).toEqual([])
  })

  it('a repeat of the same time trial is byte-identical; a second, faster one stacks the history', () => {
    expect(JSON.stringify(applyRecalibration(after, TT, FROM, NOW))).toBe(JSON.stringify(after))
    const twice = applyRecalibration(after, TT2, 12, NOW)
    expect(twice.meta.vdot_anchor_history).toEqual([
      { from_week: FROM, prior: before.meta.vdot_training_anchor }, { from_week: 12, prior: after.meta.vdot_training_anchor }])
    expect(hrPace(twice, BENCHED)).toEqual([])
  })

  it('re-entering the benchmark the plan was built from moves nothing and records nothing', () => {
    expect(applyRecalibration(before, BENCH_10K, FROM, NOW).meta.vdot_anchor_history).toBeUndefined()
  })

  it('no resting HR: paces are re-priced and the history still recorded, so a resting HR added later bands right', () => {
    const noRhr = gen({ ...BENCHED, resting_hr: undefined } as GeneratorInput)
    const r = applyRecalibration(noRhr, TT, FROM, NOW)
    expect(r.meta.vdot_anchor_history?.[0]?.from_week).toBe(FROM)
    const withRhr = applyHrToPlan(r as never, 48, 185) as unknown as Plan
    withRhr.meta.resting_hr = 48
    expect(hrPace(withRhr, BENCHED)).toEqual([])
  })
})

describe('unbenchmarked plan: re-priced from the level table it was built from', () => {
  const before = gen(BASE)
  const after = applyRecalibration(before, TT, FROM, NOW)

  it('forward quality paces move (they used to stay on the level table), and the prior is the estimate', () => {
    expect(buildFallbackPace(before.meta.fitness_level as 'intermediate').vdotEstimate).toBe(before.meta.vdot_band_estimate)
    const paceMoved = slots(after, n => n >= FROM).filter(([n, d, s]) => s.type === 'quality' && sessionAt(before, n, d)?.pace_target !== s.pace_target)
    expect(paceMoved.length).toBeGreaterThan(0)
    expect(after.meta.vdot_anchor_history).toEqual([{ from_week: FROM, prior: before.meta.vdot_band_estimate }])
  })

  it('pace and band agree on every week, and no forward session reads a threshold pace off T', () => {
    expect(hrPace(after, BASE)).toEqual([])
    expect(codes(after, BASE, 'INV-PLAN-LABEL-MATCHES-PACE').filter(v => (v.week ?? 0) >= FROM)).toEqual([])
  })

  it('a second time trial still agrees (the first one left nothing on the level table)', () => {
    expect(hrPace(applyRecalibration(after, TT2, 12, NOW), BASE)).toEqual([])
  })
})

describe('what a recalibration does not re-band', () => {
  it('pre-ADR-026 (no hr_band_source): zone-table bands are not migrated by a benchmark', () => {
    const before = gen(BENCHED)
    delete (before.meta as { hr_band_source?: string }).hr_band_source
    expect(bands(applyRecalibration(before, TT, FROM, NOW))).toEqual(bands(before))
  })

  it('a forward quality session whose steps were overridden is not re-priced, so its band does not move', () => {
    const before = gen(BENCHED)
    const [n, d, q] = slots(before, w => w >= FROM).find(([, , s]) => s.type === 'quality' && !!s.derived_set)!
    for (const b of q.derived_set!.blocks) for (const st of b.steps) if (st.role === 'work') st.pace = '4:00–4:10 /km'
    const after = applyRecalibration(before, TT, FROM, NOW)
    expect(sessionAt(after, n, d)?.pace_target).toBe(q.pace_target)
    expect(sessionAt(after, n, d)?.hr_target).toBe(q.hr_target)
  })

  it('an easy run carrying an older formula\'s band keeps it: a benchmark has nothing to say about easy HR', () => {
    const before = gen(BENCHED)
    const easy = slots(before, n => n >= FROM).filter(([, , s]) => s.type === 'easy')
    expect(easy.length).toBeGreaterThan(0)
    for (const [, , s] of easy) s.hr_target = '111–122 bpm'
    const after = applyRecalibration(before, TT, FROM, NOW)
    for (const [n, d] of easy) expect(sessionAt(after, n, d)?.hr_target).toBe('111–122 bpm')
  })
})

describe('RECAL-HR-BAND-01 guards', () => {
  it('FALSIFICATION: without the history, past weeks fire against the new anchor', () => {
    const after = applyRecalibration(gen(BENCHED), TT, FROM, NOW)
    delete (after.meta as { vdot_anchor_history?: unknown }).vdot_anchor_history
    expect(hrPace(after, BENCHED).length).toBeGreaterThan(0)
  })

  it('FALSIFICATION: a history recording the wrong prior fires on the past weeks', () => {
    const after = applyRecalibration(gen(BENCHED), TT, FROM, NOW)
    after.meta.vdot_anchor_history = [{ from_week: FROM, prior: (after.meta.vdot_training_anchor as number) + 6 }]
    expect(hrPace(after, BENCHED).some(v => (v.week ?? 0) < FROM)).toBe(true)
  })

  it('the HR pair and the history are declared in the recalibration scope', () => {
    expect(inRecalibrationScope('hr', 'zone')).toBe(true)
    expect(inRecalibrationScope('hr', 'hr_target')).toBe(true)
    expect(inRecalibrationScope('meta', 'vdot_anchor_history')).toBe(true)
  })
})
