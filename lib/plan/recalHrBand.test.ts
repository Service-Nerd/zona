/**
 * RECAL-HR-BAND-01 — a time trial re-prices the paces, and the HR bands move with them (§84 Am. 2; not §125 clause 3,
 * which Am. 3 vetoed for distance).
 *
 * ADR-026 made the quality band a function of the VDOT, while `applyRecalibration` still wrote no HR, so forward
 * sessions read a pace from the new VDOT and a band from the old one: 4 `HR-MATCHES-PACE` on a benchmarked marathon
 * after a 5K time trial. Past weeks keep their pace, so they keep their band; the verifier and the HR owner both read
 * `meta.vdot_anchor_from_week`. A plan whose quality paces a recalibration does NOT re-price (no stamped VDOT) is left
 * alone: moving only its band would split pace and HR across two fitnesses (`RECAL-UNBENCHMARKED-REPRICE-01`).
 */
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from './ruleEngine'
import { applyHrToPlan } from './zones'
import { hrBandFor } from './hrBand'
import { applyRecalibration } from '@/lib/engine/planner/recalibration'
import { gateViolations } from '@/lib/engine/gate'
import { inRecalibrationScope } from './recalibrationScope'
import type { BenchmarkInput, GeneratorInput, Plan, Session } from '@/types/plan'

// Undated benchmarks, deliberately: §10's staleness ramp reads the wall clock at generation, so a dated literal here
// would age (GOALPACE-5K-CLOCK-01). The product sends undated benchmarks too.
const BENCH_10K: BenchmarkInput = { type: 'race', distance_km: 10, time: '0:50:00' }
const TT: BenchmarkInput = { type: 'race', distance_km: 5, time: '0:21:00' }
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
const hrPace = (p: Plan, i: GeneratorInput) => gateViolations(p, i, 'saved').filter(v => v.code === 'INV-PLAN-HR-MATCHES-PACE')
type Slot = [number, string, Session]
const slots = (p: Plan, pred: (n: number) => boolean): Slot[] =>
  p.weeks.filter(w => pred(w.n)).flatMap(w => Object.entries(w.sessions).filter(([, s]) => !!s).map(([d, s]) => [w.n, d, s as Session] as Slot))
const sessionAt = (p: Plan, n: number, d: string) => (p.weeks.find(w => w.n === n)!.sessions as Record<string, Session | undefined>)[d]
const isBanded = (s: Session) => { const b = hrBandFor(s as never); return b === 'quality' || b === 'intervals' }
const past = (p: Plan) => JSON.stringify(p.weeks.filter(w => w.n < FROM))

describe('benchmarked plan, 5K time trial at week 8', () => {
  const before = gen(BENCHED)
  const after = applyRecalibration(before, TT, FROM, NOW)

  it('the fixture has quality work before and after the recalibration week', () => {
    expect(slots(before, n => n < FROM).filter(([, , s]) => s.type === 'quality').length).toBeGreaterThan(0)
    expect(slots(before, n => n >= FROM).filter(([, , s]) => s.type === 'quality').length).toBeGreaterThan(0)
  })

  it('before the fix the gate fired; now pace and HR describe the same VDOT on every judged week', () => {
    expect(hrPace(after, BENCHED)).toEqual([])
  })

  it('forward quality bands moved; every other session and every past week is untouched', () => {
    const moved = slots(after, n => n >= FROM).filter(([n, d, s]) => sessionAt(before, n, d)?.hr_target !== s.hr_target)
    expect(moved.length).toBeGreaterThan(0)
    expect(moved.every(([, , s]) => isBanded(s))).toBe(true)
    const others = (p: Plan) => slots(p, () => true).filter(([, , s]) => !isBanded(s)).map(([n, d, s]) => `${n}${d}${s.zone}${s.hr_target}`)
    expect(others(after)).toEqual(others(before))
    expect(past(after)).toBe(past(before))
    expect(after.meta.vdot_anchor_from_week).toBe(FROM)
  })

  it('a later HR correction leaves the past weeks alone, so the skipped weeks are not where a mismatch hides', () => {
    const corrected = applyHrToPlan(after as never, 50, 188) as unknown as Plan
    expect(past(corrected)).toBe(past(after))
    expect(hrPace(corrected, { ...BENCHED, resting_hr: 50, max_hr: 188 } as GeneratorInput)).toEqual([])
  })

  it('a repeat of the same time trial is byte-identical', () => {
    expect(JSON.stringify(applyRecalibration(after, TT, FROM, NOW))).toBe(JSON.stringify(after))
  })

  it('re-entering the benchmark the plan was built from moves nothing and stamps nothing', () => {
    expect(applyRecalibration(before, BENCH_10K, FROM, NOW).meta.vdot_anchor_from_week).toBeUndefined()
  })
})

describe('plans a recalibration does not re-band', () => {
  it('unbenchmarked: its quality paces are not re-priced, so its bands do not move either', () => {
    const before = gen(BASE)
    const after = applyRecalibration(before, TT, FROM, NOW)
    const bands = (p: Plan) => slots(p, () => true).map(([n, d, s]) => `${n}${d}${s.zone}${s.hr_target}`)
    expect(bands(after)).toEqual(bands(before))
    expect(after.meta.vdot_anchor_from_week).toBeUndefined()
  })

  it('pre-ADR-026 (no hr_band_source): zone-table bands are not migrated by a benchmark', () => {
    const before = gen(BENCHED)
    delete (before.meta as { hr_band_source?: string }).hr_band_source
    const after = applyRecalibration(before, TT, FROM, NOW)
    const bands = (p: Plan) => slots(p, () => true).map(([n, d, s]) => `${n}${d}${s.zone}${s.hr_target}`)
    expect(bands(after)).toEqual(bands(before))
  })
})

describe('RECAL-HR-BAND-01 guards', () => {
  it('an easy run carrying an older formula\'s band keeps it: a benchmark has nothing to say about easy HR', () => {
    const before = gen(BENCHED)
    const easy = slots(before, n => n >= FROM).filter(([, , s]) => s.type === 'easy')
    expect(easy.length).toBeGreaterThan(0)
    for (const [, , s] of easy) s.hr_target = '111–122 bpm'   // a stored plan from an older easy-HR formula
    const after = applyRecalibration(before, TT, FROM, NOW)
    for (const [n, d] of easy) expect(sessionAt(after, n, d)?.hr_target).toBe('111–122 bpm')
  })

  it('FALSIFICATION: without the anchor-week stamp, past weeks fire against the new anchor', () => {
    const after = applyRecalibration(gen(BENCHED), TT, FROM, NOW)
    delete (after.meta as { vdot_anchor_from_week?: number }).vdot_anchor_from_week
    expect(hrPace(after, BENCHED).length).toBeGreaterThan(0)
  })

  it('a stamp outside the plan cannot silence the rule', () => {
    const after = applyRecalibration(gen(BENCHED), TT, FROM, NOW)
    after.meta.vdot_anchor_from_week = 999
    expect(hrPace(after, BENCHED).length).toBeGreaterThan(0)
  })

  it('the HR pair and the stamp are declared in the recalibration scope', () => {
    expect(inRecalibrationScope('hr', 'zone')).toBe(true)
    expect(inRecalibrationScope('hr', 'hr_target')).toBe(true)
    expect(inRecalibrationScope('meta', 'vdot_anchor_from_week')).toBe(true)
  })
})
