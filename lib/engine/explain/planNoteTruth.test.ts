// B5-NOTE-TRUTH-WORDING-01 and B5-NOTE-TRUTH-BOARD-01 — the corrections, and the guards on them, no corpus reaches.
//
// The golden corpus and every scorecard corpus were run with each of these fixes reverted, and no count moved:
// no generated plan has a withheld goal pace AND the "not to chase a time" opening, or a hard-averse plan with
// quality work AND a time trial, or no loading week. So the gate cannot hold them. These cases do, on plans built
// by hand to the shape each fix guards.
import { REENTRY_OPENER } from '@/lib/engine/planner/reentryCopy'
import { REENTRY_OPENER_RESTATED, VO2MAX_ROWS_RESTATED, THRESHOLD_IDS_RESTATED } from '@/lib/scorecard/predicates/noteTruth'
import { V1_SESSION_CATALOGUE } from '@/lib/plan/sessionCatalogueData'
import { describe, it, expect } from 'vitest'
import type { GeneratorInput, Plan, Session, Week } from '@/types/plan'
import { reconcilePlanNotes } from './planNoteTruth'
import { applyAdjustmentToPlan } from '@/lib/coaching/adjustmentEngine'
import { planRationaleNotes } from '@/lib/plan/planRationale'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { NOTE_TRUTH } from '@/lib/scorecard/predicates/noteTruth'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'

const NOT_CHASE = 'This plan is built to get you round, not to chase a time. Your longest run reaches 29 km. You will still get fitter: starting from where you are, you could hardly not.'
const AT_CEILING = 'Your weekly volume is already where this distance wants it, so this plan sharpens rather than builds. Rest of note.'
const NO_HARD = 'This plan has no hard sessions in it. You asked for that.'

const run = (o: Partial<Session>): Session => ({ id: 'x', label: 'Easy run', type: 'easy', distance_km: 8, ...o } as Session)
const week = (n: number, sessions: Record<string, Session>, o: Partial<Week> = {}): Week =>
  ({ n, label: '', theme: '', type: 'normal', phase: 'build', weekly_km: 40, sessions, long_run_hrs: null, ...o } as unknown as Week)
const plan = (weeks: Week[], meta: Record<string, unknown>): Plan => ({ weeks, meta } as unknown as Plan)
const input = { current_weekly_km: 50, days_available: 4 } as GeneratorInput
const pred = (id: string) => NOTE_TRUTH.find(p => p.id === id)!

const longRun = (pace: string) => run({ label: 'Long run', role: 'long_run', distance_km: 20, lr_segment_pace: pace } as Partial<Session>)

describe('the volume note names goal-pace work only where the plan works the goal pace', () => {
  it('a withheld goal pace keeps "not to chase a time", though the long run carries a segment pace', () => {
    // On a withheld plan `lr_segment_pace` holds the runner's CURRENT race pace (longRunPlace.ts).
    const p = plan([week(1, { sun: longRun('6:00 /km'), tue: run({}) })],
      { volume_constraint_note: NOT_CHASE, goal_pace_withheld: { gap_pct: 9 }, goal_pace_per_km: '5:20 /km', race_distance_km: 42.2 })
    reconcilePlanNotes(p, input)
    expect(p.meta.volume_constraint_note).toBe(NOT_CHASE)
    expect(pred('NT-NOT-CHASE-WITH-GOAL-PACE').test(p, input)).toBeNull()
  })

  it('a withheld plan is not goal-pace work even where a segment matches the recorded goal pace', () => {
    // Only the withheld guard separates this case: the pace match alone would call it goal-pace work.
    const p = plan([week(1, { sun: longRun('5:20 /km'), tue: run({}) })],
      { volume_constraint_note: NOT_CHASE, goal_pace_withheld: { gap_pct: 9 }, goal_pace_per_km: '5:20 /km', race_distance_km: 42.2 })
    reconcilePlanNotes(p, input)
    expect(p.meta.volume_constraint_note).toBe(NOT_CHASE)
    expect(pred('NT-NOT-CHASE-WITH-GOAL-PACE').test(p, input)).toBeNull()
  })

  it('a 5K plan\'s HM-pace finish is not goal-pace work, even when it matches a slow goal to the second', () => {
    const p = plan([week(1, { sun: longRun('4:50 /km'), tue: run({}) })],
      { volume_constraint_note: NOT_CHASE, goal_pace_per_km: '4:50 /km', race_distance_km: 5 })
    reconcilePlanNotes(p, input)
    expect(p.meta.volume_constraint_note).toBe(NOT_CHASE)
  })

  it('a segment AT the recorded goal pace is, and the note says so', () => {
    const p = plan([week(1, { sun: longRun('5:20 /km'), tue: run({}) })],
      { volume_constraint_note: NOT_CHASE, goal_pace_per_km: '5:20 /km', race_distance_km: 42.2 })
    reconcilePlanNotes(p, input)
    expect(p.meta.volume_constraint_note).toMatch(/^This plan works on your goal pace/)
    expect(p.meta.volume_constraint_note).not.toMatch(/could hardly not/)
    expect(pred('NT-BUILD-CLAIM-WRONG').test(p, input)).toBeNull()
  })

  it('a finish goal with no recorded goal pace has no goal-pace work, whatever a label stamped', () => {
    const p = plan([week(1, { tue: run({ type: 'quality', label: 'Marathon-pace run', stimulus: 'race_pace' } as Partial<Session>) })],
      { volume_constraint_note: NOT_CHASE, race_distance_km: 42.2 })
    reconcilePlanNotes(p, input)
    expect(p.meta.volume_constraint_note).toBe(NOT_CHASE)
    expect(pred('NT-NOT-CHASE-WITH-GOAL-PACE').test(p, input)).toBeNull()
  })

  it('🔴 the gate\'s predicate refuses the claim on a withheld plan (falsifies the old, loose definition)', () => {
    const p = plan([week(1, { sun: longRun('6:00 /km'), tue: run({}) })], {
      volume_constraint_note: "This plan works on your goal pace, but it can't build the volume this distance usually asks for.",
      goal_pace_withheld: { gap_pct: 9 }, goal_pace_per_km: '5:20 /km', race_distance_km: 42.2,
    })
    expect(pred('NT-BUILD-CLAIM-WRONG').test(p, input)).toBe('no goal-pace work')
  })
})

describe('no peak, no "peaks at"', () => {
  it('a plan with no loading week keeps its opening rather than saying it peaks at 0km', () => {
    const p = plan([week(1, { sun: run({}) }, { type: 'deload', badge: 'deload' }), week(2, { sun: run({}) }, { phase: 'taper' })],
      { volume_constraint_note: AT_CEILING })
    reconcilePlanNotes(p, input)
    expect(p.meta.volume_constraint_note).toBe(AT_CEILING)
  })

  it('🔴 the predicate refuses a stated peak of 0, even where the plan has no peak to compare it with', () => {
    // No loading week, so the plan's own peak also reads 0 and only the x > 0 arm can refuse it.
    const p = plan([week(1, { sun: run({}) }, { type: 'deload', badge: 'deload' })],
      { volume_constraint_note: 'This plan peaks at 0km, below the 50km you run now.' })
    expect(pred('NT-PEAK-FIGURE-WRONG').test(p, input)).not.toBeNull()
  })
})

describe('"apart from the time trials" only where the time trials are the only hard work', () => {
  it('a plan with a time trial AND quality work is NOT told its time trials are its only hard work, and the gate flags it', () => {
    // No approved sentence covers this case and no corpus reaches it. The rewrite would be a new false sentence,
    // so the note is left for the gate, which must call it false: the case is a known gap, not a pass.
    const p = plan([week(1, { tue: run({ type: 'hard', label: '5K time trial' }), thu: run({ type: 'quality', label: 'Tempo' }) })],
      { hard_pref_note: NO_HARD })
    reconcilePlanNotes(p, input)
    expect(p.meta.hard_pref_note).not.toMatch(/apart from the time trials/)
    expect(pred('NT-NO-HARD-SESSIONS-FALSE').test(p, input)).not.toBeNull()
  })

  it('a plan whose only hard sessions are time trials says so', () => {
    const p = plan([week(1, { tue: run({ type: 'hard', label: '5K time trial' }), thu: run({}) })],
      { hard_pref_note: NO_HARD })
    reconcilePlanNotes(p, input)
    expect(p.meta.hard_pref_note).toMatch(/^No hard sessions apart from the time trials/)
  })
})

describe('a taper that holds says so, only where it holds and race week drops', () => {
  const V7 = 'Two week taper. Long enough for adaptation to consolidate without losing sharpness. Volume drops. Trust the work.'
  const taperPlan = (raceKm: number, taperKm: number) => plan([
    week(1, { sun: run({}) }, { weekly_km: 30 }),
    week(2, { sun: run({ coach_notes: [V7] }) }, { weekly_km: taperKm, phase: 'taper' }),
    week(3, { sat: run({ type: 'race', label: 'Race day' }) }, { weekly_km: raceKm, phase: 'taper', type: 'race' }),
  ], {})
  const v7Of = (p: Plan) => p.weeks[1].sessions.sun!.coach_notes![0]

  it('a held taper with a lighter race week swaps the false closer', () => {
    const p = taperPlan(5, 30)
    reconcilePlanNotes(p, input)
    expect(v7Of(p)).toMatch(/Volume holds close to your biggest week until race week, then drops\.$/)
    expect(pred('NT-TAPER-UNDECLARED').test(p, input)).toBeNull()
  })

  it('a taper that drops keeps "Volume drops"', () => {
    const p = taperPlan(5, 20)
    reconcilePlanNotes(p, input)
    expect(v7Of(p)).toBe(V7)
    expect(pred('NT-TAPER-UNDECLARED').test(p, input)).toBeNull()
  })

  it('the held taper week\'s theme says the same, and the gate reads themes', () => {
    const p = taperPlan(5, 30)
    p.weeks[1].theme = 'Volume drops. Trust the work you have done.'
    reconcilePlanNotes(p, input)
    expect(p.weeks[1].theme).toBe('Volume holds close to your biggest week until race week, then drops.')
    expect(pred('NT-TAPER-UNDECLARED').test(p, input)).toBeNull()
    p.weeks[1].theme = 'Volume drops. Trust the work you have done.'
    expect(pred('NT-TAPER-UNDECLARED').test(p, input)).not.toBeNull()
  })

  it('a held taper week before a later drop says so on its card and its note', () => {
    const p = plan([
      week(1, { sun: run({}) }, { weekly_km: 30 }),
      week(2, { sun: run({ coach_notes: [V7] }) }, { weekly_km: 29, phase: 'taper', theme: 'Volume drops. Trust the work you have done.' }),
      week(3, { sun: run({}) }, { weekly_km: 20, phase: 'taper', theme: 'Volume drops. Trust the work you have done.' }),
      week(4, { sat: run({ type: 'race', label: 'Race day' }) }, { weekly_km: 5, phase: 'taper', type: 'race' }),
    ], {})
    reconcilePlanNotes(p, input)
    expect(p.weeks[1].theme).toBe('Volume holds close to your biggest week for now, then drops before race day.')
    expect(p.weeks[1].sessions.sun!.coach_notes![0]).toMatch(/for now, then drops before race day\.$/)
    expect(p.weeks[2].theme).toBe('Volume drops. Trust the work you have done.')
    expect(pred('NT-TAPER-UNDECLARED').test(p, input)).toBeNull()
    // 🔴 the sentence on a week that drops is false, and the gate says so, though a true one comes first
    p.weeks[2].theme = 'Volume holds close to your biggest week for now, then drops before race day.'
    expect(pred('NT-TAPER-UNDECLARED').test(p, input)).toMatch(/W3 says it holds for now/)
    p.weeks[1].theme = 'x'; p.weeks[1].sessions.sun!.coach_notes = ['y']
    expect(pred('NT-TAPER-UNDECLARED').test(p, input)).toMatch(/holds for now; it does not/)
  })

  it('🔴 one held taper week whose card says "Volume drops" is flagged, though the taper as a whole drops', () => {
    const p = plan([
      week(1, { sun: run({}) }, { weekly_km: 30 }),
      week(2, { sun: run({}) }, { weekly_km: 29, phase: 'taper', theme: 'Volume drops. Trust the work you have done.' }),
      week(3, { sun: run({}) }, { weekly_km: 20, phase: 'taper' }),
      week(4, { sat: run({ type: 'race', label: 'Race day' }) }, { weekly_km: 5, phase: 'taper', type: 'race' }),
    ], { long_run_note: 'taper' })
    expect(pred('NT-TAPER-UNDECLARED').test(p, input)).toMatch(/its card says volume drops/)
  })

  it('a held taper before a race week with no km is left alone and the gate flags it (0 of 649 golden race weeks)', () => {
    // "then drops" would claim a race-week drop nobody measured, so the closer is not rewritten there.
    const p = taperPlan(5, 30)
    delete (p.weeks[2] as any).weekly_km
    reconcilePlanNotes(p, input)
    expect(v7Of(p)).toBe(V7)
    expect(pred('NT-TAPER-UNDECLARED').test(p, input)).toMatch(/note says volume drops/)
  })

  it('🔴 a held taper whose race week does not drop either is left alone, and the gate calls it false', () => {
    // "until race week, then drops" would be a new false sentence; no corpus plan has this shape.
    const p = taperPlan(30, 30)
    reconcilePlanNotes(p, input)
    expect(v7Of(p)).toBe(V7)
    expect(pred('NT-TAPER-UNDECLARED').test(p, input)).not.toBeNull()
  })
})

describe('"coming back from a break" gives way to the longest recent run only where that run bounds week 1', () => {
  const BREAK = 'Week 1 starts at 5 km rather than the 15 km you are running now, because you are coming back from a break. It climbs from there.'
  const retInput = { ...input, current_weekly_km: 15, longest_recent_run_km: 2 } as GeneratorInput
  const w1 = (lrKm: number) => plan([week(1, {
    sun: run({ label: 'Long run', role: 'long_run', distance_km: lrKm } as Partial<Session>),
    tue: run({ distance_km: 1.5 }), thu: run({ distance_km: 1.5 }),
  }, { weekly_km: 5 })], { returning_runner_note: BREAK })

  it('a week-1 long run at the longest recent run names it as the cause', () => {
    const p = w1(2)
    reconcilePlanNotes(p, retInput)
    expect(p.meta.returning_runner_note).toBe('Week 1 starts at 5 km rather than the 15 km you are running now, because your longest recent run is 2 km and the other runs stay shorter than the long run. It climbs from there.')
    expect(pred('NT-RETURNING-LR-CAUSE-WRONG').test(p, retInput)).toBeNull()
  })

  it('🔴 a week-1 long run well under the longest recent run is not held by it either', () => {
    const p = w1(1.8)
    const wide = { ...retInput, longest_recent_run_km: 4 } as GeneratorInput
    reconcilePlanNotes(p, wide)
    expect(p.meta.returning_runner_note).toBe(BREAK)
    p.meta.returning_runner_note = 'Week 1 starts at 5 km rather than the 15 km you are running now, because your longest recent run is 4 km and the other runs stay shorter than the long run. It climbs from there.'
    expect(pred('NT-RETURNING-LR-CAUSE-WRONG').test(p, wide)).not.toBeNull()
  })

  it('a week 1 a placement gap under the break\'s start keeps the break as its cause, and the gate agrees', () => {
    // 30 km now, the break starts at 21, placement delivers 19: the 378 targeted-grid plans' shape.
    const i30 = { ...input, current_weekly_km: 30, longest_recent_run_km: 12 } as GeneratorInput
    const note = 'Week 1 starts at 19 km rather than the 30 km you are running now, because you are coming back from a break. It climbs from there.'
    const p = plan([week(1, { sun: run({ label: 'Long run', role: 'long_run', distance_km: 6.5 } as Partial<Session>), tue: run({ distance_km: 4 }) }, { weekly_km: 19 })], { returning_runner_note: note })
    reconcilePlanNotes(p, i30)
    expect(p.meta.returning_runner_note).toBe(note)
    expect(pred('NT-RETURNING-WRONG-CAUSE').test(p, i30)).toBeNull()
  })

  it('🔴 the first long run is read in day order, not key order, as the gate reads it', () => {
    // Keys inserted sun before sat. In day order the first long run is sat's 1 km, which the 2 km sun run is not
    // shorter than, so no swap. Key order would pick sun's 2 km, AT the longest recent run, and swap.
    const p = plan([week(1, {
      sun: run({ label: 'Long run', role: 'long_run', distance_km: 2 } as Partial<Session>),
      sat: run({ label: 'Long run', role: 'long_run', distance_km: 1 } as Partial<Session>),
    }, { weekly_km: 3 })], { returning_runner_note: BREAK })
    reconcilePlanNotes(p, retInput)
    expect(p.meta.returning_runner_note).toBe(BREAK)
  })

  it('🔴 a week-1 long run longer than the longest recent run is not bound by it: the note is left, and the gate calls it false', () => {
    const p = w1(4)
    reconcilePlanNotes(p, retInput)
    expect(p.meta.returning_runner_note).toBe(BREAK)
    expect(pred('NT-RETURNING-WRONG-CAUSE').test(p, retInput)).not.toBeNull()
  })
})

describe('the returning check writes the break fraction as a literal; it must be the config\'s', () => {
  it('🔴 FRESH_RETURN_START_FRACTION is the 0.7 NT-RETURNING-WRONG-CAUSE states (change both, or the gate drifts)', () => {
    expect(GENERATION_CONFIG.FRESH_RETURN_START_FRACTION).toBe(0.7)
  })
})

describe('the zone predicates read a max the way the producer does (review round 7)', () => {
  const zoned = (meta: Record<string, unknown>) => plan([
    week(1, { tue: run({ label: 'Easy run — Zone 2', detail: '8.0km easy. Zone 2 throughout. Conversational pace.' }) }, { weekly_km: 30 }),
  ], meta)
  it('a stored max with no target is real zones: neither predicate fires', () => {
    for (const meta of [{ max_hr: 182 }, { hr_derived_max: 182 }])
      for (const id of ['NT-ZONE-LABEL-NO-ZONES', 'NT-ZONE-TEXT-NO-ZONES']) expect(pred(id).test(zoned(meta), input)).toBeNull()
  })
  it('🔴 max_hr 0 and hr_derived_max 0 are not a max: both fire', () => {
    for (const meta of [{ max_hr: 0 }, { hr_derived_max: 0 }, {}]) {
      expect(pred('NT-ZONE-LABEL-NO-ZONES').test(zoned(meta), input)).not.toBeNull()
      expect(pred('NT-ZONE-TEXT-NO-ZONES').test(zoned(meta), input)).not.toBeNull()
    }
  })
})

describe('B5-NOTE-TRUTH-01 — the six notes no predicate judged', () => {
  const OBSERVED = 'Max HR (186 bpm) is the highest your device has recorded, not a measured maximum: if you have never run flat out wearing it, your true max is likely higher. The 5K time trial in your recalibration weeks will sharpen this.'
  const TT = run({ type: 'hard', label: '5K time trial' } as Partial<Session>)

  it('the observed-max note keeps its time-trial promise only where a trial is placed', () => {
    const withTT = plan([week(1, { tue: TT })], { hr_assumption_note: OBSERVED, hr_derived_max: 186 })
    reconcilePlanNotes(withTT, input)
    expect(withTT.meta.hr_assumption_note).toBe(OBSERVED)
    expect(pred('NT-HR-ASSUMPTION-WRONG').test(withTT, input)).toBeNull()
    const none = plan([week(1, { tue: run({}) })], { hr_assumption_note: OBSERVED, hr_derived_max: 186 })
    expect(pred('NT-HR-ASSUMPTION-WRONG').test(none, input)).toMatch(/time trial/)
    reconcilePlanNotes(none, input)
    expect(none.meta.hr_assumption_note).toMatch(/likely higher\.$/)
    expect(pred('NT-HR-ASSUMPTION-WRONG').test(none, input)).toBeNull()
  })

  it('the HR note\'s figures are the plan\'s and the inputs\'', () => {
    const est = 'Max HR estimated from age (180 bpm using 208 − 0.7 × age). Your true max may differ by ±10 bpm.'
    const i = { ...input, age: 40, resting_hr: 55 } as GeneratorInput
    expect(pred('NT-HR-ASSUMPTION-WRONG').test(plan([week(1, {})], { hr_assumption_note: est, hr_derived_max: 180 }), i)).toBeNull()
    expect(pred('NT-HR-ASSUMPTION-WRONG').test(plan([week(1, {})], { hr_assumption_note: est, hr_derived_max: 175 }), i)).toMatch(/age estimate/)
    const both = 'Both max and resting HR missing: zones estimated from age alone (max ≈ 180 bpm, Zone 2 ceiling ≈ 140 bpm).'
    expect(pred('NT-HR-ASSUMPTION-WRONG').test(plan([week(1, {})], { hr_assumption_note: both, hr_derived_max: 180, zone2_ceiling: 140 }), { ...input, age: 40 } as GeneratorInput)).toBeNull()
    expect(pred('NT-HR-ASSUMPTION-WRONG').test(plan([week(1, {})], { hr_assumption_note: both, hr_derived_max: 180, zone2_ceiling: 138 }), { ...input, age: 40 } as GeneratorInput)).toMatch(/ceiling/)
    expect(pred('NT-HR-ASSUMPTION-WRONG').test(plan([week(1, {})], { hr_assumption_note: both, hr_derived_max: 180, zone2_ceiling: 140 }), { ...input, age: 40, resting_hr: 55 } as GeneratorInput)).toMatch(/both missing/)
  })

  it('the ramp note\'s week, rise and ceiling are what the runner sees', () => {
    const note = 'In week 2 your easy and quality running rises about 50%, above the 5% weekly ceiling your injury history sets. Keep the easy days easy that week.'
    const lr = (km: number) => run({ label: 'Long run', role: 'long_run', distance_km: km } as Partial<Session>)
    // Judged on the sessions (§90 Am. 4). `weekly_km` is set level on purpose: reading it would find no rise.
    const p = (w2: number) => plan([week(1, { tue: run({ distance_km: 20 }), sun: lr(10) }, { weekly_km: 30 }), week(2, { tue: run({ distance_km: w2 - 12 }), sun: lr(12) }, { weekly_km: 30 })], { load_residual_note: note })
    const i = { ...input, race_distance_km: 10 } as GeneratorInput
    expect(pred('NT-LOAD-RESIDUAL-WRONG').test(p(42), i)).toBeNull()   // 20 → 30 km without the long run = +50%
    expect(pred('NT-LOAD-RESIDUAL-WRONG').test(p(36), i)).toMatch(/W2 rises 20\.0%/)
    expect(pred('NT-LOAD-RESIDUAL-WRONG').test(p(42), { ...i, race_distance_km: 21.1 } as GeneratorInput)).toMatch(/race-sets/)
  })

  it('the whole-week ramp note is measured on the sessions placed, as §94 measures it', () => {
    const note = 'Week 2 rises about 50%, above the 10% weekly growth we normally allow. Keep the easy days easy that week.'
    // weekly_km says +0%; the placed sessions say +50%. The note is the checker's, so it is judged the checker's way.
    const p = (km2: number) => plan([week(1, { tue: run({ distance_km: 10 }), sun: run({ distance_km: 10 }) }, { weekly_km: 20 }),
      week(2, { tue: run({ distance_km: km2 }), sun: run({ distance_km: 10 }) }, { weekly_km: 20 })], { load_residual_note: note })
    const i = { ...input, race_distance_km: 10 } as GeneratorInput
    expect(pred('NT-LOAD-RESIDUAL-WRONG').test(p(20), i)).toBeNull()
    expect(pred('NT-LOAD-RESIDUAL-WRONG').test(p(14), i)).toMatch(/W2 rises 20\.0%/)
  })

  it('🔴 "No interval or hill sessions" beside a session the runner reads as one', () => {
    const NOTE = 'No interval or hill sessions this block. You are coming back, so the quality work leads with tempo and threshold.'
    const tempo = plan([week(1, { tue: run({ type: 'quality', label: 'Tempo run' }) })], { intensity_reentry_omission_note: NOTE })
    expect(pred('NT-REENTRY-OMISSION-WRONG').test(tempo, input)).toBeNull()
    for (const label of ['Cruise intervals', '5K-pace reps', '1600m repeats', 'Easy run + hill strides — Zone 2']) {
      const p = plan([week(1, { tue: run({ type: 'quality', label }) })], { intensity_reentry_omission_note: NOTE })
      expect(pred('NT-REENTRY-OMISSION-WRONG').test(p, input), label).toMatch(/named/)
    }
  })

  it('the predicate\'s restated opener is the engine\'s opener', () => {
    expect(REENTRY_OPENER_RESTATED).toBe(REENTRY_OPENER)
  })

  it('the predicate\'s restated VO2max and threshold rows are the catalogue\'s', () => {
    expect([...VO2MAX_ROWS_RESTATED].sort()).toEqual(V1_SESSION_CATALOGUE.filter(r => r.category === 'vo2max').map(r => [r.id, r.name]).sort())
    expect([...THRESHOLD_IDS_RESTATED].sort()).toEqual(V1_SESSION_CATALOGUE.filter(r => r.category === 'threshold').map(r => r.id).sort())
  })

  it('"No all-out intervals" (founder, 2026-12-06) is false only beside VO2max work', () => {
    const NOTE = 'No all-out intervals this block. You are coming back, so the quality work leads with tempo and threshold.'
    const vo2 = V1_SESSION_CATALOGUE.find(r => r.category === 'vo2max')!
    const thr = V1_SESSION_CATALOGUE.find(r => r.id === 'tempo_cruise')!
    const at = (id: string, label: string) => plan([week(1, { tue: run({ type: 'quality', label, catalogue_id: id }) })], { intensity_reentry_omission_note: NOTE })
    expect(pred('NT-REENTRY-OMISSION-WRONG').test(at(thr.id, 'Cruise intervals'), input)).toBeNull()
    expect(pred('NT-REENTRY-OMISSION-WRONG').test(at(vo2.id, vo2.name), input)).toMatch(/1 all-out/)
    // What the runner reads, stamped or not: a legacy session with no catalogue id, and a name with no VO2 word.
    expect(pred('NT-REENTRY-OMISSION-WRONG').test(at('', 'Classic VO2max'), input)).toMatch(/1 all-out/)
    expect(pred('NT-REENTRY-OMISSION-WRONG').test(at('', 'Hill reps'), input)).toMatch(/1 all-out/)
    expect(pred('NT-REENTRY-OMISSION-WRONG').test(at('', 'Submaximal effort reps'), input)).toBeNull()
    for (const label of ['VO2max intervals', '6 x 800m VO2 max'])
      expect(pred('NT-REENTRY-OMISSION-WRONG').test(at('', label), input), label).toMatch(/1 all-out/)
    // How the quality OPENS: a plan with none, and one opening on a race-pace row.
    expect(pred('NT-REENTRY-OMISSION-WRONG').test(plan([week(1, { tue: run({ label: 'Easy run' }) })], { intensity_reentry_omission_note: NOTE }), input)).toMatch(/no quality session/)
    const rp = V1_SESSION_CATALOGUE.find(r => r.category === 'race_specific')!
    expect(pred('NT-REENTRY-OMISSION-WRONG').test(at(rp.id, rp.name), input)).toMatch(/not threshold/)
    for (const label of ['5K-pace reps', 'CV intervals', 'Easy run + hill strides — Zone 2'])
      expect(pred('NT-REENTRY-OMISSION-WRONG').test(at('', label), input), label).toBeNull()
  })

  it('a re-entry note keeps only its opener where the quality does not open on threshold, or there is none', () => {
    const NOTE = 'No all-out intervals this block. You are coming back, so the quality work leads with tempo and threshold.'
    const none = plan([week(1, { tue: run({ label: 'Easy run' }) })], { intensity_reentry_omission_note: NOTE })
    reconcilePlanNotes(none, input)
    expect(none.meta.intensity_reentry_omission_note).toBe('No all-out intervals this block.')
    expect(pred('NT-REENTRY-OMISSION-WRONG').test(none, input)).toBeNull()
    const thr = V1_SESSION_CATALOGUE.find(r => r.id === 'tempo_cruise')!
    const some = plan([week(1, { tue: run({ type: 'quality', label: thr.name, catalogue_id: thr.id }) })], { intensity_reentry_omission_note: NOTE })
    reconcilePlanNotes(some, input)
    expect(some.meta.intensity_reentry_omission_note).toBe(NOTE)
    const rp = V1_SESSION_CATALOGUE.find(r => r.category === 'race_specific')!
    const race = plan([week(1, { tue: run({ type: 'quality', label: rp.name, catalogue_id: rp.id }) })], { intensity_reentry_omission_note: NOTE })
    reconcilePlanNotes(race, input)
    expect(race.meta.intensity_reentry_omission_note).toBe('No all-out intervals this block.')
    // REENTRY-CUT-NOTE-FOLLOWUPS-01: every cause, returning included, keeps the opener alone. A returning
    // runner's tile is labelled "Coming back", so "You are coming back." under it repeated the label.
    for (const cause of ['returning', 'early_onset', 'user_raised']) {
      const ahead = plan([week(1, { tue: run({ label: 'Easy run' }) })], { intensity_reentry_omission_note: NOTE, intensity_reentry_cause: cause })
      reconcilePlanNotes(ahead, input)
      expect(ahead.meta.intensity_reentry_omission_note, cause).toBe('No all-out intervals this block.')
    }
  })

  it('🔴 REENTRY-CUT-NOTE-FOLLOWUPS-01: a reshape that downgrades the first threshold session cuts the note too', () => {
    const NOTE = 'No all-out intervals this block. Your base is solid enough that quality starts earlier than standard, so it opens with tempo and threshold.'
    const thr = V1_SESSION_CATALOGUE.find(r => r.id === 'tempo_cruise')!
    const rp = V1_SESSION_CATALOGUE.find(r => r.category === 'race_specific')!
    const stored = plan([
      week(1, { tue: run({ type: 'quality', label: thr.name, catalogue_id: thr.id }) }),
      week(2, { tue: run({ type: 'quality', label: rp.name, catalogue_id: rp.id }) }),
    ], { intensity_reentry_omission_note: NOTE, intensity_reentry_cause: 'early_onset' })
    // Week 1's threshold session eased to an easy run: the first quality session is now race pace.
    const eased = [undefined, run({ label: 'Easy run' }), undefined, undefined, undefined, undefined, undefined] as unknown as Session[]
    const after = applyAdjustmentToPlan(stored, 1, eased, 'recovery', '2026-12-07T12:00:00Z')
    expect(after.meta.intensity_reentry_omission_note).toBe('No all-out intervals this block.')
    expect(stored.meta.intensity_reentry_omission_note, 'the stored plan is untouched').toBe(NOTE)
    // And an adjustment that leaves threshold first leaves the note whole.
    const same = applyAdjustmentToPlan(stored, 2, [], 'recovery', '2026-12-07T12:00:00Z')
    expect(same.meta.intensity_reentry_omission_note).toBe(NOTE)
  })

  it('a stored note with no cause stamp keeps its "Coming back" tile when the cut removes the words', () => {
    const NOTE = 'No all-out intervals this block. You are coming back, so the quality work leads with tempo and threshold.'
    const rp = V1_SESSION_CATALOGUE.find(r => r.category === 'race_specific')!
    const old = plan([week(1, { tue: run({ type: 'quality', label: rp.name, catalogue_id: rp.id }) })], { intensity_reentry_omission_note: NOTE })
    const after = applyAdjustmentToPlan(old, 1, [], 'recovery', '2026-12-07T12:00:00Z')
    expect(after.meta.intensity_reentry_omission_note).toBe('No all-out intervals this block.')
    expect(after.meta.intensity_reentry_cause).toBe('returning')
    expect(planRationaleNotes(after.meta as never).find(n => n.text === 'No all-out intervals this block.')?.label).toBe('Coming back')
  })

  it('the runway note\'s count is the plan\'s stamp, and it names foundation weeks only where there are some', () => {
    const N = (n: number, where: string) => `You have ${n} weeks ${where}, and we are not going to pretend they are training.`
    const main = [week(1, {})]
    expect(pred('NT-UNCOVERED-RUNWAY-WRONG').test(plan(main, { uncovered_runway_note: N(6, 'before this plan starts'), uncovered_runway_weeks: 6 }), input)).toBeNull()
    expect(pred('NT-UNCOVERED-RUNWAY-WRONG').test(plan(main, { uncovered_runway_note: N(6, 'before this plan starts'), uncovered_runway_weeks: 5 }), input)).toMatch(/stamps 5/)
    expect(pred('NT-UNCOVERED-RUNWAY-WRONG').test(plan(main, { uncovered_runway_note: N(6, 'before your foundation weeks begin'), uncovered_runway_weeks: 6 }), input)).toMatch(/0 foundation/)
    expect(pred('NT-UNCOVERED-RUNWAY-WRONG').test(plan([week(0, {}), ...main], { uncovered_runway_note: N(6, 'before your foundation weeks begin'), uncovered_runway_weeks: 6 }), input)).toBeNull()
  })

  it('the early-recovery note names a recovery week that arrives before a full block', () => {
    const NOTE = (n: number) => `Week ${n} is an early recovery week. You recover every 4 weeks, and where the plan's phases change fixes which weeks that can land on, so this one arrives before a full block.`
    const weeks = [week(1, {}), week(2, {}), week(3, {}, { type: 'deload' }), week(4, {}), week(5, {}), week(6, {}), week(7, {}, { type: 'deload' })]
    expect(pred('NT-SHORT-OPENING-WRONG').test(plan(weeks, { short_opening_block_note: NOTE(3) }), input)).toBeNull()
    expect(pred('NT-SHORT-OPENING-WRONG').test(plan(weeks, { short_opening_block_note: NOTE(2) }), input)).toMatch(/not a recovery week/)
    expect(pred('NT-SHORT-OPENING-WRONG').test(plan(weeks, { short_opening_block_note: NOTE(7) }), input)).toMatch(/full block/)
  })

  it('the terrain note is for an off-road runner with an HR to lead', () => {
    const p = (max?: number) => plan([week(1, {})], { terrain_effort_note: 'Off-road, let effort and HR lead: the pace targets are a road reference, not a number to chase.', hr_derived_max: max })
    expect(pred('NT-TERRAIN-EFFORT-WRONG').test(p(185), { ...input, terrain: 'trail' } as GeneratorInput)).toBeNull()
    expect(pred('NT-TERRAIN-EFFORT-WRONG').test(p(185), { ...input, terrain: 'road' } as GeneratorInput)).toMatch(/terrain road/)
    expect(pred('NT-TERRAIN-EFFORT-WRONG').test(p(undefined), { ...input, terrain: 'mixed' } as GeneratorInput)).toMatch(/no max HR/)
    const short = (max?: number) => plan([week(1, {})], { terrain_effort_note: 'Off-road, let effort lead: the pace targets are a road reference, not a number to chase.', hr_derived_max: max })
    expect(pred('NT-TERRAIN-EFFORT-WRONG').test(short(undefined), { ...input, terrain: 'trail' } as GeneratorInput)).toBeNull()
    expect(pred('NT-TERRAIN-EFFORT-WRONG').test(short(185), { ...input, terrain: 'trail' } as GeneratorInput)).toMatch(/leaves HR out/)
  })

  it('with no max HR the engine writes the note without "and HR", and the predicate accepts it', () => {
    const i = { race_distance_km: 10, race_date: '2027-06-06', goal: 'finish', current_weekly_km: 25, longest_recent_run_km: 8,
      days_available: 4, terrain: 'trail', user_declared_level: 'intermediate' } as unknown as GeneratorInput
    const noMax = generateRulePlan(i, 'trial', '2027-02-01')
    expect(noMax.meta.terrain_effort_note).toBe('Off-road, let effort lead: the pace targets are a road reference, not a number to chase.')
    expect(pred('NT-TERRAIN-EFFORT-WRONG').test(noMax, i)).toBeNull()
    const withMax = generateRulePlan({ ...i, age: 40 } as GeneratorInput, 'trial', '2027-02-01')
    expect(withMax.meta.terrain_effort_note).toMatch(/^Off-road, let effort and HR lead/)
  })
})
