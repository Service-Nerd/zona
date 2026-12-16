/**
 * RECAL-HR-BAND-01 — a time trial re-prices the paces, and the HR bands move with them (§84 Am. 2; not §125 clause 3, which Am. 3 vetoed for distance).
 *
 * ADR-026 made the quality band a function of the VDOT, while `applyRecalibration` still wrote no HR, so forward
 * sessions read a pace from the new VDOT and a band from the old one. Measured 2026-12-16: 4 `HR-MATCHES-PACE` on a
 * benchmarked marathon after a 5K time trial, 5 on an unbenchmarked one. Past weeks keep their pace, so they keep
 * their band, and the verifier judges from `meta.vdot_anchor_from_week`.
 */
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from './ruleEngine'
import { applyRecalibration } from '@/lib/engine/planner/recalibration'
import { gateViolations } from '@/lib/engine/gate'
import { inRecalibrationScope } from './recalibrationScope'
import type { BenchmarkInput, GeneratorInput, Plan, Session } from '@/types/plan'

const BASE = {
  age: 44, goal: 'time_target', max_hr: 185, terrain: 'road', race_date: '2027-04-24', race_name: 'Test', resting_hr: 48,
  target_time: '4:00:00', athlete_name: 'Athlete', training_age: '2-5yr', days_available: 4, race_distance_km: 42.2,
  current_weekly_km: 35, days_cannot_train: ['monday', 'wednesday', 'saturday'], user_declared_level: 'experienced',
  longest_recent_run_km: 17, preferred_long_run_day: 'sun', recent_quality_training: 'regular', hard_session_relationship: 'love',
} as unknown as GeneratorInput
const BENCHED = { ...BASE, benchmark: { type: 'race', distance_km: 10, time: '0:50:00', date: '2026-11-20' } } as GeneratorInput
const TT: BenchmarkInput = { type: 'race', distance_km: 5, time: '0:21:00', date: '2026-12-16' } as BenchmarkInput
const NOW = new Date('2026-12-16')
const FROM = 8

const gen = (i: GeneratorInput): Plan => generateRulePlan(i, 'paid', '2026-12-21', undefined, '2026-12-16')
const hrPace = (p: Plan, i: GeneratorInput) => gateViolations(p, i, 'saved').filter(v => v.code === 'INV-PLAN-HR-MATCHES-PACE')
const quality = (p: Plan, pred: (n: number) => boolean): Array<[number, string, Session]> =>
  p.weeks.filter(w => pred(w.n)).flatMap(w => Object.entries(w.sessions).filter(([, s]) => s?.type === 'quality').map(([d, s]) => [w.n, d, s as Session] as [number, string, Session]))

describe.each([['benchmarked', BENCHED], ['unbenchmarked', BASE]] as const)('%s plan, 5K time trial at week 8', (_, input) => {
  const before = gen(input)
  const after = applyRecalibration(before, TT, FROM, NOW)

  it('the fixture has quality work both before and after the recalibration week', () => {
    expect(quality(before, n => n < FROM).length).toBeGreaterThan(0)
    expect(quality(before, n => n >= FROM).length).toBeGreaterThan(0)
  })

  it('pace and HR band describe the same VDOT on every judged week', () => {
    expect(hrPace(after, input)).toEqual([])
  })

  it('forward bands moved with the pace; past weeks are untouched', () => {
    const moved = quality(after, n => n >= FROM).filter(([n, d, s]) => (before.weeks.find(w => w.n === n)!.sessions as Record<string, Session | undefined>)[d]?.hr_target !== s.hr_target)
    expect(moved.length).toBeGreaterThan(0)
    const past = (p: Plan) => JSON.stringify(p.weeks.filter(w => w.n < FROM))
    expect(past(after)).toBe(past(before))
  })

  it('records where the current anchor starts, and a measured VDOT replaces the level-table estimate', () => {
    expect(after.meta.vdot_anchor_from_week).toBe(FROM)
    expect(after.meta.vdot_band_estimate).toBeUndefined()
  })
})

describe('RECAL-HR-BAND-01 guards', () => {
  it('a no-op recalibration (the same time trial again) is byte-identical', () => {
    const once = applyRecalibration(gen(BENCHED), TT, FROM, NOW)
    expect(JSON.stringify(applyRecalibration(once, TT, FROM, NOW))).toBe(JSON.stringify(once))
  })

  it('re-entering the benchmark the plan was built from does not stamp an anchor week', () => {
    expect(applyRecalibration(gen(BENCHED), BENCHED.benchmark as BenchmarkInput, FROM, NOW).meta.vdot_anchor_from_week).toBeUndefined()
  })

  it('FALSIFICATION: without the anchor-week stamp, past weeks fire against the new anchor', () => {
    const after = applyRecalibration(gen(BENCHED), TT, FROM, NOW)
    delete (after.meta as { vdot_anchor_from_week?: number }).vdot_anchor_from_week
    expect(hrPace(after, BENCHED).length).toBeGreaterThan(0)
  })

  it('the HR pair is declared in the recalibration scope', () => {
    expect(inRecalibrationScope('hr', 'zone')).toBe(true)
    expect(inRecalibrationScope('hr', 'hr_target')).toBe(true)
    expect(inRecalibrationScope('meta', 'vdot_anchor_from_week')).toBe(true)
  })
})
