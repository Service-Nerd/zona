/**
 * RECAL-HR-BAND-01 — a time trial re-prices the paces, and the HR bands move with them (§84 Am. 2; not §125 clause 3,
 * which Am. 3 vetoed for distance).
 *
 * ADR-026 made the quality band a function of the VDOT, while `applyRecalibration` still wrote no HR, so forward
 * sessions read a pace from the new VDOT and a band from the old one: 4 `HR-MATCHES-PACE` on a benchmarked marathon
 * after a 5K time trial, 5 on an unbenchmarked one. A recalibration prices per SESSION (it skips earlier weeks and
 * overridden steps alike), so a quality session it did not re-price records `hr_band_vdot`, and the HR owner and the
 * verifier read it (`bandVdotFor`). An unbenchmarked plan is re-priced from the level table it was built from.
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
// Past weeks, ignoring the stamp a recalibration adds to quality sessions it did not re-price.
const past = (p: Plan) => JSON.stringify(p.weeks.filter(w => w.n < FROM), (k, v) => k === 'hr_band_vdot' ? undefined : v)
const stamps = (p: Plan) => slots(p, () => true).filter(([, , s]) => s.hr_band_vdot !== undefined).map(([n, , s]) => [n, s.hr_band_vdot])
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
    // Every past quality session records the VDOT it was priced at; no forward session does.
    const pastQ = slots(after, n => n < FROM).filter(([, , s]) => s.type === 'quality')
    expect(pastQ.length).toBeGreaterThan(0)
    expect(pastQ.every(([, , s]) => s.hr_band_vdot === before.meta.vdot_training_anchor)).toBe(true)
    expect(slots(after, n => n >= FROM).filter(([, , s]) => s.hr_band_vdot !== undefined && s.stimulus !== 'race_pace')).toEqual([])
  })

  it('a later HR correction re-bands EVERY week with the new HR, each at its own fitness', () => {
    const corrected = applyHrToPlan(after as never, 52, 190) as unknown as Plan
    expect(slots(corrected, n => n < FROM).some(([n, d, s]) => s.type === 'easy' && sessionAt(after, n, d)?.hr_target !== s.hr_target)).toBe(true)
    corrected.meta.resting_hr = 52; corrected.meta.max_hr = 190
    expect(hrPace(corrected, { ...BENCHED, resting_hr: 52, max_hr: 190 } as GeneratorInput)).toEqual([])
  })

  it('a repeat of the same time trial is byte-identical; a second, faster one keeps each stretch at its own VDOT', () => {
    expect(JSON.stringify(applyRecalibration(after, TT, FROM, NOW))).toBe(JSON.stringify(after))
    const twice = applyRecalibration(after, TT2, 12, NOW)
    const at = (n: number) => slots(twice, w => w === n).find(([, , s]) => s.type === 'quality' && s.stimulus !== 'race_pace')?.[2].hr_band_vdot
    const qWeeks = slots(twice, () => true).filter(([, , s]) => s.type === 'quality' && s.stimulus !== 'race_pace').map(([n]) => n)
    const early = qWeeks.find(n => n < FROM), mid = qWeeks.find(n => n >= FROM && n < 12)
    expect(early != null && mid != null).toBe(true)
    expect(at(early!)).toBe(before.meta.vdot_training_anchor)
    expect(at(mid!)).toBe(after.meta.vdot_training_anchor)
    expect(hrPace(twice, BENCHED)).toEqual([])
  })

  it('a second time trial from an EARLIER week leaves sessions priced at an older fitness at that fitness', () => {
    const back = applyRecalibration(after, TT2, 2, NOW)
    expect(hrPace(back, BENCHED)).toEqual([])
    const corrected = applyHrToPlan(back as never, 52, 190) as unknown as Plan
    corrected.meta.resting_hr = 52; corrected.meta.max_hr = 190
    expect(hrPace(corrected, { ...BENCHED, resting_hr: 52, max_hr: 190 } as GeneratorInput)).toEqual([])
  })

  it('re-entering the benchmark the plan was built from changes no week and keeps the unrounded VDOT', () => {
    // Generation stores e.g. 38.8117; at the stored precision the same benchmark is no move.
    expect(before.meta.vdot_training_anchor).not.toBe(Math.round((before.meta.vdot_training_anchor as number) * 10) / 10)
    const same = applyRecalibration(before, BENCH_10K, FROM, NOW)
    expect(JSON.stringify(same.weeks)).toBe(JSON.stringify(before.weeks))
    expect(same.meta.vdot_training_anchor).toBe(before.meta.vdot_training_anchor)
    expect(same.meta.vdot).toBe(before.meta.vdot)
    expect(same.meta.vdot_discount_applied_pct).toBe(before.meta.vdot_discount_applied_pct)
    expect(hrPace(same, BENCHED)).toEqual([])
  })

  it('effort-governed work (hill reps) carries no HR band, so a recalibration stamps and re-bands none of it', () => {
    const tenK = { ...BENCHED, race_distance_km: 10, target_time: '0:45:00', terrain: 'trail', hard_session_relationship: 'love' } as GeneratorInput
    const p = gen(tenK)
    const hills = slots(p, w => w >= FROM).filter(([, , s]) => s.catalogue_id === 'hill_reps')
    expect(hills.length).toBeGreaterThan(0)
    const after = applyRecalibration(p, TT, FROM, NOW)
    for (const [n, d] of hills) {
      expect(sessionAt(after, n, d)?.hr_band_vdot).toBeUndefined()
      expect(sessionAt(after, n, d)?.hr_target ?? null).toBeNull()
      expect(sessionAt(after, n, d)?.zone).toBe(sessionAt(p, n, d)?.zone)
    }
    expect(hrPace(after, tenK)).toEqual([])
  })

  it('small moves: a forward session left stamped has no work-step pace changed, and the gate stays 0', () => {
    let inspected = 0
    for (const time of ['0:49:40', '0:49:50', '0:50:10', '0:50:20', '0:49:30', '0:50:30']) {
      const after = applyRecalibration(before, { ...BENCH_10K, time }, FROM, NOW)
      expect(hrPace(after, BENCHED)).toEqual([])
      for (const [n, d, s] of slots(after, w => w >= FROM)) {
        if (s.hr_band_vdot === undefined) continue
        inspected++
        const was = sessionAt(before, n, d)
        expect(JSON.stringify(s.derived_set?.blocks?.flatMap(b => b.steps.filter(st => st.role === 'work')) ?? null))
          .toBe(JSON.stringify(was?.derived_set?.blocks?.flatMap(b => b.steps.filter(st => st.role === 'work')) ?? null))
      }
    }
    expect(inspected).toBeGreaterThan(0)
  })

  it('no resting HR: paces are re-priced and the history still recorded, so a resting HR added later bands right', () => {
    const noRhr = gen({ ...BENCHED, resting_hr: undefined } as GeneratorInput)
    const r = applyRecalibration(noRhr, TT, FROM, NOW)
    expect(stamps(r).length).toBeGreaterThan(0)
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
    expect(slots(after, n => n < FROM).filter(([, , s]) => s.type === 'quality').every(([, , s]) => s.hr_band_vdot === before.meta.vdot_band_estimate)).toBe(true)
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
  it('an unbenchmarked plan built before §84 Am. 3 (no estimate, zone-table bands): no band moves except where re-priced', () => {
    const before = gen(BASE)
    delete (before.meta as { vdot_band_estimate?: number }).vdot_band_estimate
    const legacy = applyHrToPlan(before as never, 48, 185) as unknown as Plan   // zone-table bands: no VDOT to derive from
    const after = applyRecalibration(legacy, TT, FROM, NOW)
    expect(past(after)).toBe(past(legacy))
    const pastQ = slots(after, n => n < FROM).filter(([, , s]) => s.type === 'quality')
    expect(pastQ.length).toBeGreaterThan(0)
    expect(pastQ.every(([, , s]) => s.hr_band_vdot === null)).toBe(true)
    expect(hrPace(after, BASE)).toEqual([])
    const corrected = applyHrToPlan(after as never, 52, 190) as unknown as Plan
    expect(slots(corrected, n => n < FROM).filter(([, , s]) => s.type === 'quality').every(([n, d, s]) => s.zone === sessionAt(after, n, d)?.zone)).toBe(true)
  })

  it('pre-ADR-026 plans gain no stamp', () => {
    const before = gen(BENCHED)
    delete (before.meta as { hr_band_source?: string }).hr_band_source
    expect(stamps(applyRecalibration(before, TT, FROM, NOW))).toEqual([])
  })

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
    expect(sessionAt(after, n, d)?.hr_band_vdot).toBe(before.meta.vdot_training_anchor)
    // ...and stays at that fitness through the gate and a later HR correction.
    expect(hrPace(after, BENCHED).filter(v => v.week === n)).toEqual([])
    const corrected = applyHrToPlan(after as never, 52, 190) as unknown as Plan
    corrected.meta.resting_hr = 52; corrected.meta.max_hr = 190
    expect(hrPace(corrected, { ...BENCHED, resting_hr: 52, max_hr: 190 } as GeneratorInput).filter(v => v.week === n)).toEqual([])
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
  it('a re-priced session drops a stamp it carried, so its band follows its new pace', () => {
    const once = applyRecalibration(gen(BENCHED), TT, FROM, NOW)
    // A forward session priced at the current anchor, stamped with that same value (a coincidence the code must survive).
    const [n, d, q] = slots(once, w => w >= FROM).find(([, , s]) => s.type === 'quality' && s.stimulus !== 'race_pace' && !!s.derived_set)!
    q.hr_band_vdot = once.meta.vdot_training_anchor as number
    const twice = applyRecalibration(once, TT2, FROM, NOW)
    expect(sessionAt(twice, n, d)?.hr_band_vdot).toBeUndefined()
    expect(hrPace(twice, BENCHED).filter(v => v.week === n)).toEqual([])
  })

  it('a stamp exactly equal to the new anchor is dropped; past weeks stay self-consistent on the way back', () => {
    const there = applyRecalibration(gen(BENCHED), TT, FROM, NOW)
    const ttTwiceWeek = 12
    const further = applyRecalibration(there, TT2, ttTwiceWeek, NOW)          // weeks 8–11 stamped at `there`'s anchor
    const back = applyRecalibration(further, TT, ttTwiceWeek, NOW)             // the anchor returns to exactly that value
    expect(stamps(further).some(([, v]) => v === there.meta.vdot_training_anchor)).toBe(true)
    expect(stamps(back).filter(([, v]) => v === back.meta.vdot_training_anchor)).toEqual([])
    expect(hrPace(back, BENCHED)).toEqual([])
  })

  it('FALSIFICATION: without the stamps, past weeks fire against the new anchor', () => {
    const after = applyRecalibration(gen(BENCHED), TT, FROM, NOW)
    for (const [, , s] of slots(after, () => true)) delete s.hr_band_vdot
    expect(hrPace(after, BENCHED).length).toBeGreaterThan(0)
  })

  it('FALSIFICATION: a stamp recording the wrong VDOT fires', () => {
    const after = applyRecalibration(gen(BENCHED), TT, FROM, NOW)
    for (const [, , s] of slots(after, n => n < FROM)) if (typeof s.hr_band_vdot === 'number') s.hr_band_vdot += 6
    expect(hrPace(after, BENCHED).some(v => (v.week ?? 0) < FROM)).toBe(true)
  })

  it('the HR pair and the history are declared in the recalibration scope', () => {
    expect(inRecalibrationScope('hr', 'zone')).toBe(true)
    expect(inRecalibrationScope('hr', 'hr_target')).toBe(true)
    expect(inRecalibrationScope('hr', 'hr_band_vdot')).toBe(true)
  })
})
