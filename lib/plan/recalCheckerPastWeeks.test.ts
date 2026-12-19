/**
 * RECAL-CHECKER-PAST-WEEKS-01 (+ RECAL-PAST-WEEK-PACE-RULES-01) and RECAL-TRIAL-UNDATED-01.
 *
 * A time trial re-prices from its week on and keeps every earlier week, and every distance, as it was (§125, Am. 3).
 * The pace rules judged the whole plan at the latest VDOT, so a correct plan read as broken after any trial: past
 * weeks' steps "off-guide", labels "off T", and a peak long run "short" against a floor the faster pace raised.
 * `meta.prior_pricing` records the fitness the earlier weeks kept, and the checker judges each week at its own.
 */
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from './ruleEngine'
import { applyRecalibration } from '@/lib/engine/planner/recalibration'
import { gateViolations } from '@/lib/engine/gate'
import { trialRunDate } from '@/lib/analysis/recalibrationPrompt'
import { benchmarkProblem, localIsoDate } from './benchmarkCheck'
import type { BenchmarkInput, GeneratorInput, Plan } from '@/types/plan'

const BASE = {
  age: 44, goal: 'time_target', max_hr: 185, terrain: 'road', race_date: '2027-04-24', race_name: 'Test', resting_hr: 48,
  target_time: '4:00:00', athlete_name: 'Athlete', training_age: '2-5yr', days_available: 4, race_distance_km: 42.2,
  current_weekly_km: 35, days_cannot_train: ['monday', 'wednesday', 'saturday'], user_declared_level: 'experienced',
  longest_recent_run_km: 17, preferred_long_run_day: 'sun', recent_quality_training: 'regular', hard_session_relationship: 'love',
} as unknown as GeneratorInput
const BENCH: BenchmarkInput = { type: 'race', distance_km: 10, time: '0:50:00' }
const CASES: [string, GeneratorInput][] = [
  ['benchmarked marathon', { ...BASE, benchmark: BENCH } as GeneratorInput],
  ['unbenchmarked marathon', BASE],
  ['benchmarked half', { ...BASE, race_distance_km: 21.1, target_time: '1:50:00', benchmark: BENCH } as GeneratorInput],
]
const NOW = new Date('2026-12-16')
const gen = (i: GeneratorInput): Plan => generateRulePlan(i, 'paid', '2026-12-21', undefined, '2026-12-16')
const tt = (time: string): BenchmarkInput => ({ type: 'race', distance_km: 5, time })
const keys = (p: Plan, i: GeneratorInput) => gateViolations(p, i, 'saved').map(v => `${v.code} wk${v.week}`)
const introduced = (b: Plan, a: Plan, i: GeneratorInput) => { const was = new Set(keys(b, i)); return keys(a, i).filter(k => !was.has(k)) }
// The rules that price a pace or a distance from the plan's VDOT. Two codes are deliberately not here, each a real
// state rather than a misjudgement: STRUCTURED-SESSION-DURATION (a moved session keeps its minutes, §125 Am. 5) and a
// FORWARD PACE-ZONE-COHERENT after a much slower trial (goal-paced work now at interval effort: RECAL-GOAL-REACH-DECLINE-01).
const PRICED = ['INV-PLAN-LABEL-MATCHES-PACE', 'INV-PLAN-STEP-PACE-FROM-GUIDE', 'INV-PLAN-OVER-UNDER-MEAN-NEAR-THRESHOLD',
  'INV-PLAN-PEAK-LR-RACE-RATIO', 'INV-PLAN-HR-MATCHES-PACE']

describe('the checker judges each week at the fitness it was priced at', () => {
  for (const [name, input] of CASES) {
    const before = gen(input)
    for (const time of ['0:19:30', '0:21:00', '0:23:30', '0:26:00']) for (const from of [4, 8, 12]) {
      it(`${name}, 5K ${time} at week ${from}: a trial introduces no pricing error`, () => {
        const after = applyRecalibration(before, tt(time), from, NOW)
        const intro = introduced(before, after, input)
        expect(intro.filter(k => PRICED.some(c => k.startsWith(c)))).toEqual([])
      })
    }
  }

  // Every distance × level × benchmarked-or-not, every trial from a fifth faster to a quarter slower. Measured before
  // this item: 1,060 past-week errors over this grid (465 LABEL, 536 STEP-PACE, 46 PACE-ZONE, 4 OVER-UNDER, 4 5K10K-CAP,
  // 4 INTENSITY-ORDERING, 1 LONGEST-RUN). Forward-week errors are a different question (what a trial does to the weeks
  // ahead) and are not asserted here: `RECAL-FORWARD-GATE-01`.
  it('across the grid, no rule judges a week before the trial at the new fitness', () => {
    const races: [number, string, string][] = [[5, '0:24:00', '0:24:00'], [10, '0:50:00', '0:50:00'], [21.1, '1:50:00', '0:50:00'], [42.2, '4:00:00', '0:50:00']]
    const past: string[] = []
    let plans = 0
    for (const [km, target, b10] of races) for (const lvl of ['beginner', 'intermediate', 'experienced']) for (const benched of [true, false]) {
      const input = { ...BASE, race_distance_km: km, target_time: target, user_declared_level: lvl,
        ...(lvl === 'beginner' ? { current_weekly_km: 20, longest_recent_run_km: 10, training_age: '<1yr', recent_quality_training: 'none' } : {}),
        ...(benched ? { benchmark: { type: 'race', distance_km: 10, time: b10 } } : {}) } as GeneratorInput
      let b: Plan
      try { b = gen(input) } catch { continue }
      plans++
      for (const time of ['0:19:30', '0:22:00', '0:26:00', '0:30:00', '0:36:00']) for (const from of [4, 8, 11]) {
        for (const k of introduced(b, applyRecalibration(b, tt(time), from, NOW), input)) {
          const wk = Number(k.split(' wk')[1])
          // A plan-level violation (week null) has no week to place: a pricing rule among them is a failure too.
          if (Number.isNaN(wk) ? PRICED.some(c => k.startsWith(c)) : wk > 0 && wk < from) past.push(`${km} ${lvl} ${benched ? 'B' : 'U'} ${time}@${from}: ${k}`)
        }
      }
    }
    expect(plans).toBeGreaterThanOrEqual(20)
    // ⚠️ One declared residual: a duration-anchored long run is measured at its own pace, so after a trial a quarter
    // slower a base week's run (old pace) out-measures a later one (new pace) of the same minutes. Fixing it would
    // re-price every past long run; not done.
    expect(past).toEqual(['10 beginner B 0:36:00@4: INV-PLAN-LONGEST-RUN-NOT-IN-BASE wk3'])
  })

  it('records the fitness each earlier stretch kept, oldest first; a trial that moves nothing records nothing', () => {
    const before = gen(CASES[0][1])
    const once = applyRecalibration(before, tt('0:21:00'), 6, NOW)
    expect(once.meta.prior_pricing).toEqual([{ until_week: 5, vdot: before.meta.vdot, vdot_training_anchor: before.meta.vdot_training_anchor }])
    const twice = applyRecalibration(once, tt('0:20:00'), 11, NOW)
    expect(twice.meta.prior_pricing).toEqual([...once.meta.prior_pricing!,
      { until_week: 10, vdot: once.meta.vdot, vdot_training_anchor: once.meta.vdot_training_anchor }])
    // An unbenchmarked plan's earlier weeks were priced from the level table: recorded as null, and judged as before.
    const un = applyRecalibration(gen(CASES[1][1]), tt('0:21:00'), 6, NOW)
    expect(un.meta.prior_pricing).toEqual([{ until_week: 5, vdot: null, vdot_training_anchor: null }])
    const same = applyRecalibration(twice, tt('0:20:00'), 13, NOW)
    expect(same.meta.prior_pricing).toEqual(twice.meta.prior_pricing)
  })

  it('a trial from an EARLIER week than the last one leaves the record, and the gate, describing what was priced', () => {
    const input = CASES[0][1]
    const before = gen(input)
    const late = applyRecalibration(before, tt('0:21:00'), 10, NOW)
    const early = applyRecalibration(late, tt('0:20:00'), 6, NOW)
    // Weeks 6–9 still carry the generation paces (only the latest fitness's bands are re-priced), so the record is unchanged.
    expect(early.meta.prior_pricing).toEqual(late.meta.prior_pricing)
    expect(introduced(before, early, input).filter(k => PRICED.some(c => k.startsWith(c)))).toEqual([])
  })

  it('a first re-test at the same fitness keeps the history known for the next trial', () => {
    const input = CASES[0][1]
    const before = gen(input)
    const same = applyRecalibration(before, BENCH, 4, NOW)
    expect(same.meta.prior_pricing).toEqual([])
    const real = applyRecalibration({ ...same, meta: { ...same.meta, recalibrations_applied: [4] } }, tt('0:21:00'), 8, NOW)
    expect(real.meta.prior_pricing).toEqual([{ until_week: 7, vdot: before.meta.vdot, vdot_training_anchor: before.meta.vdot_training_anchor }])
    expect(introduced(before, real, input).filter(k => PRICED.some(c => k.startsWith(c)))).toEqual([])
  })

  it('a plan re-priced before the record existed gets none, rather than a first entry that is not its sizing', () => {
    const before = gen(CASES[0][1])
    const legacy = applyRecalibration(before, tt('0:21:00'), 6, NOW)
    delete legacy.meta.prior_pricing   // as a plan recalibrated before this change is stored
    expect(applyRecalibration(legacy, tt('0:20:00'), 10, NOW).meta.prior_pricing).toBeUndefined()
  })

  it('still catches a past week whose pace is wrong for the fitness it kept', () => {
    const input = CASES[0][1]
    const after = applyRecalibration(gen(input), tt('0:21:00'), 8, NOW)
    expect(keys(after, input).filter(k => k.startsWith('INV-PLAN-STEP-PACE-FROM-GUIDE'))).toEqual([])
    // Corrupt one past week's work steps 20% slower: off any guide, old or new.
    const broken: Plan = JSON.parse(JSON.stringify(after))
    const wk = broken.weeks.find(w => w.n < 8 && Object.values(w.sessions).some(s => s?.type === 'quality' && s.derived_set))!
    for (const s of Object.values(wk.sessions)) if (s?.type === 'quality' && s.derived_set)
      for (const b of s.derived_set.blocks) for (const st of b.steps) if (st.role === 'work' && st.pace) st.pace = '9:30–9:45 /km'
    expect(keys(broken, input)).toContain(`INV-PLAN-STEP-PACE-FROM-GUIDE wk${wk.n}`)
  })
})

describe('RECAL-TRIAL-UNDATED-01: the in-plan trial is dated on the server', () => {
  const plan = gen(CASES[0][1])
  const week = plan.weeks.find(w => Object.values(w.sessions).some(s => s?.type === 'hard'))!
  const day = Object.entries(week.sessions).find(([, s]) => s?.type === 'hard')![0]

  it('dates the trial to its scheduled day once that day has passed', () => {
    const d = trialRunDate(plan, week.n, '2027-06-01')!
    expect(d >= (week as { date: string }).date).toBe(true)
    const offset = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].indexOf(day)
    const start = new Date(`${(week as { date: string }).date}T12:00:00`)
    start.setDate(start.getDate() + offset)
    expect(d).toBe(`${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`)
  })

  it('never dates it later than today, so the plausibility check can never refuse it', () => {
    const today = new Date(`${(week as { date: string }).date}T08:00:00`)   // the week's first day: the trial is days away
    const d = trialRunDate(plan, week.n, localIsoDate(today))!
    expect(d).toBe((week as { date: string }).date)
    expect(benchmarkProblem({ ...tt('0:21:00'), benchmark_date: d }, today)).toBeNull()
  })

  it('returns null for a week the plan does not hold, and leaves the benchmark undated', () => {
    expect(trialRunDate(plan, 999, '2026-12-16')).toBeNull()
  })

  it('a dated trial reads as fresh: the gap sentence drops the retest lever', () => {
    const input = { ...BASE, benchmark: { type: 'race', distance_km: 10, time: '0:53:00' } } as GeneratorInput
    const b = gen(input)
    expect(b.meta.goal_pace_withheld).toBeTruthy()   // withheld, so the note carries a lever
    expect(b.meta.difficulty_note).toContain('A fresh 5K time trial updates them;')
    const w = b.weeks.find(x => Object.values(x.sessions).some(s => s?.type === 'hard'))!
    const date = trialRunDate(b, w.n, localIsoDate(NOW))!
    const after = applyRecalibration(b, { ...tt('0:27:30'), benchmark_date: date }, w.n + 1, NOW)
    expect(after.meta.difficulty_note).not.toContain('A fresh 5K time trial updates them;')
  })
})
