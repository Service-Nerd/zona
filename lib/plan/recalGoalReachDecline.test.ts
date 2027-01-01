// RECAL-GOAL-REACH-DECLINE-01 (Coaching Board 2026-12-19, ruling 3) — a confirmed trial that puts a goal-paced runner
// past §120 Am. 2's line declines IN PLACE: every forward goal-priced pace moves to the runner's own race pace, race day
// opens at it, the decision is recorded from the trial week and the gap is named. Nothing is swapped, lengthened or
// re-sized. Before this a trial could leave a runner training at a goal 8% beyond what they had just run.
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from './ruleGeneration'
import { applyRecalibration } from '@/lib/engine/planner/recalibration'
import { gateViolations } from '@/lib/engine/gate'
import { buildPaceFromVDOT } from './paceBands'
import { estimateRaceSeconds, formatRaceTime } from './aerobicEstimate'
import { benchmarkVdot } from './benchmarkCheck'
import { slowGoalDates } from './slowGoalGrid'
import { quotesGoalPace } from './goalPaceReach'
import { currentRacePaceStr } from '@/lib/engine/planner/paceLevel'
import type { BenchmarkInput, GeneratorInput, Plan, Session } from '@/types/plan'

const NOW = new Date()
const V = benchmarkVdot({ distance_km: 10, time: '0:50:00' })!
const runner = (km: number): GeneratorInput => ({
  athlete_name: 'Test', race_name: 'Spring Race', age: 40, goal: 'time_target', terrain: 'road',
  // 2% slower than the benchmark predicts: inside the line, so the plan is built goal-paced.
  target_time: formatRaceTime(Math.round(estimateRaceSeconds(V, km) * 1.02)),
  max_hr: 185, max_hr_source: 'user_confirmed', resting_hr: 50,
  benchmark: { type: 'race', distance_km: 10, time: '0:50:00', benchmark_date: slowGoalDates(NOW).benchmarkDate },
  race_date: km > 30 ? '2027-04-24' : '2027-03-27', race_distance_km: km, training_age: '2-5yr', days_available: 5,
  current_weekly_km: km > 30 ? 40 : 30, longest_recent_run_km: km > 30 ? 18 : 14,
  user_declared_level: 'experienced', recent_quality_training: 'regular', injury_history: [],
} as unknown as GeneratorInput)
const plan = (i: GeneratorInput): Plan => generateRulePlan(i, 'paid', '2026-12-21', undefined, '2026-12-16')
// A 5K trial 8% below the benchmark's fitness: the runner is now well past the 5% line.
const slower = (pct: number) => ({ type: 'race', distance_km: 5, time: formatRaceTime(Math.round(estimateRaceSeconds(V * (1 - pct), 5))),
  benchmark_date: slowGoalDates(NOW).benchmarkDate } as BenchmarkInput)
const sessions = (p: Plan, from = 0) => p.weeks.filter(w => w.n >= from).flatMap(w =>
  Object.entries(w.sessions).filter((e): e is [string, Session] => !!e[1]).map(([day, s]) => ({ n: w.n, day, s })))
const steps = (s: Session) => (s.derived_set?.blocks ?? []).flatMap(b => b.steps ?? [])
const introduced = (before: Plan, after: Plan, i: GeneratorInput) => {
  const was = new Set(gateViolations(before, i, 'saved').map(v => `${v.code}|${v.week}`))
  return gateViolations(after, i, 'saved').filter(v => !was.has(`${v.code}|${v.week}`)).map(v => `${v.code} wk${v.week}: ${v.message}`)
}
// §125 Am. 3 and 5's accepted residual: reps set in distance take longer at a slower pace and the session keeps its minutes.
// Seen on the half since 2027-01-01, when §8's check learned to time a distance step. Only a session whose minutes did not
// move and whose pace did is excused, so a re-sized session or any other finding still fails.
const keptItsMinutes = (before: Plan, after: Plan) => {
  const was = new Map(sessions(before).map(x => [`${x.n}`+x.day, x.s]))
  return new Set(sessions(after).filter(({ n, day, s }) => { const o = was.get(`${n}`+day)
    return s.catalogue_id === 'hm_pace_intervals' && o?.duration_mins === s.duration_mins && steps(o!).map(x => x.pace).join() !== steps(s).map(x => x.pace).join() })
    .map(x => `INV-PLAN-STRUCTURED-SESSION-DURATION-COHERENT wk${x.n}`))
}
const beyondResidual = (before: Plan, after: Plan, i: GeneratorInput) => {
  const ok = keptItsMinutes(before, after)
  return introduced(before, after, i).filter(f => !ok.has(f.split(':')[0]))
}
const W = 5

describe.each([42.2, 21.1, 5])('RECAL-GOAL-REACH-DECLINE-01 — %s km', km => {
  const input = runner(km)
  const before = plan(input)
  const after = applyRecalibration(before, slower(0.08), W, NOW)
  const goal = before.meta.goal_pace_per_km!

  it('the fixture is goal-paced inside the line, and the trial flips it', () => {
    expect(before.meta.goal_pace_withheld).toBeUndefined()
    expect(sessions(before, W).some(({ s }) => s.stimulus === 'race_pace')).toBe(true)
    expect(after.meta.goal_pace_withheld).toMatchObject({ basis: 'measured' })
    expect(after.meta.goal_pace_reach).toMatchObject({ from_week: W, vdot: Math.round((after.meta.vdot_training_anchor as number) * 100) / 100 })
  })

  it('nothing is swapped, lengthened or re-sized (§125 Am. 2, 3, 5)', () => {
    const shape = (p: Plan) => sessions(p).map(({ n, day, s }) => `${n}${day}|${s.catalogue_id ?? s.type}|${s.duration_mins}|${s.distance_km}`)
    expect(shape(after)).toEqual(shape(before))
  })

  it('no forward session still rehearses the goal pace, and the weeks before the trial keep it', () => {
    for (const { n, s } of sessions(after, W)) {
      for (const st of steps(s)) expect(st.pace, `wk${n} ${s.catalogue_id}`).not.toBe(goal)
      expect(s.lr_segment_pace, `wk${n}`).not.toBe(goal)
      for (const note of s.coach_notes ?? []) if (note) expect(quotesGoalPace(note, goal), `wk${n}: ${note}`).toBe(false)
      if (s.label) expect(quotesGoalPace(s.label, goal), `wk${n}: ${s.label}`).toBe(false)
      for (const st of steps(s)) if (st.note) expect(quotesGoalPace(st.note, goal), `wk${n} step: ${st.note}`).toBe(false)
    }
    // `hr_band_vdot` excepted: a trial stamps the VDOT an earlier week was priced at, by design (RECAL-HR-BAND-01).
    const past = (p: Plan) => JSON.stringify(p.weeks.filter(w => w.n < W), (k, v) => k === 'hr_band_vdot' ? undefined : v)
    expect(past(after)).toBe(past(before))
  })

  it('race day opens at the runner own race pace (§80 Am. 2)', () => {
    const race = sessions(after).find(({ s }) => s.type === 'race')!.s
    expect(race.race_opening_pace).toBeTruthy()
    expect(race.race_opening_pace).not.toBe(goal)
    expect(race.coach_notes?.[0]).toContain(race.race_opening_pace)
  })

  it('the gap is named and the plan reads as demanding', () => {
    expect(after.meta.difficulty_band).not.toBe('comfortable')
    expect(after.meta.difficulty_note).toMatch(/about \d+% quicker/)
  })

  it('the gate finds nothing the trial introduced', () => {
    expect(introduced(before, after, input)).toEqual([])
  })
})

describe('RECAL-GOAL-REACH-DECLINE-01 — the long-run finish', () => {
  const before = plan(runner(42.2))
  const after = applyRecalibration(before, slower(0.08), W, NOW)
  it('a §25 finish moves to the runner own marathon band with the current-pace voice', () => {
    const band = buildPaceFromVDOT(after.meta.vdot_training_anchor as number, after.meta.vdot as number).marathonPaceStr!
    const forward = sessions(after, W).filter(({ s }) => s.catalogue_id === 'mp_long_run')
    expect(forward.length).toBeGreaterThan(0)
    for (const { s } of forward) {
      expect(s.lr_segment_pace).toBe(band)
      expect(s.coach_notes?.[0]).toBe('Easy first. Finish at the marathon pace you could run today, on tired legs.')
    }
  })
})

describe('RECAL-GOAL-REACH-DECLINE-01 — what it leaves alone', () => {
  it('a trial that keeps the runner inside the line declines nothing', () => {
    const before = plan(runner(42.2))
    const after = applyRecalibration(before, slower(0.01), W, NOW)
    expect(after.meta.goal_pace_withheld).toBeUndefined()
    expect(sessions(after, W).some(({ s }) => steps(s).some(st => st.pace === before.meta.goal_pace_per_km))).toBe(true)
  })
})

describe('INV-PLAN-GOAL-PACE-REACHABLE — the trial clause is narrow', () => {
  const input = runner(42.2)
  const after = applyRecalibration(plan(input), slower(0.08), W, NOW)
  const reachable = (p: Plan) => gateViolations(p, input, 'saved').filter(v => v.code === 'INV-PLAN-GOAL-PACE-REACHABLE')
  const rp = sessions(after, W).find(({ s }) => s.stimulus === 'race_pace' && !s.lr_segment_pace)!
  it('a race-pace session put back at the goal pace still fails', () => {
    const broken: Plan = JSON.parse(JSON.stringify(after))
    const s = broken.weeks.find(w => w.n === rp.n)!.sessions[rp.day as keyof Plan['weeks'][number]['sessions']]!
    for (const st of steps(s)) if (st.role === 'work') st.pace = after.meta.goal_pace_per_km!
    expect(reachable(after)).toEqual([])
    expect(reachable(broken).length).toBeGreaterThan(0)
  })
  it('without a trial record (from_week), a race-pace session under a withholding still fails', () => {
    const broken: Plan = JSON.parse(JSON.stringify(after))
    delete broken.meta.goal_pace_reach!.from_week
    expect(reachable(broken).some(v => v.message.includes('race-pace session'))).toBe(true)
  })
})

// Code review 2026-12-19: a second slower trial left the race-pace work at the first trial's race pace, and the gate
// then judged it against the second. Each trial re-prices it, and weeks between the two keep the first trial's pace.
// 5K is absent: its plan carries race-pace work in one week only, so there is nothing between two trials to keep.
describe.each([[42.2, 12], [21.1, 11]])('RECAL-GOAL-REACH-DECLINE-01 — a second slower trial, %s km at week %s', (km, T2) => {
  const input = runner(km)
  const first = applyRecalibration(plan(input), slower(0.08), W, NOW)
  const second = applyRecalibration(first, slower(0.13), T2, NOW)
  const racePaced = (p: Plan, n: number) => sessions(p).filter(x => x.n === n && x.s.stimulus === 'race_pace' && !x.s.lr_segment_pace)
  it('the record keeps the first decline week and moves the trial week', () => {
    expect(second.meta.goal_pace_reach).toMatchObject({ declined_from_week: W, from_week: T2 })
    expect(sessions(first).some(x => x.n >= W && x.n < T2 && x.s.stimulus === 'race_pace' && !x.s.lr_segment_pace)).toBe(true)
  })
  it('race-pace work from the second trial on moves again, and the weeks between keep the first', () => {
    const forward = sessions(second, T2).filter(x => x.s.stimulus === 'race_pace' && !x.s.lr_segment_pace)
    expect(forward.length).toBeGreaterThan(0)
    for (const { n, day, s } of forward) {
      const was = racePaced(first, n).find(x => x.day === day)!.s
      expect(steps(s).map(st => st.pace), `wk${n}`).not.toEqual(steps(was).map(st => st.pace))
    }
    const noStamp = (k: string, v: unknown) => k === 'hr_band_vdot' ? undefined : v   // RECAL-HR-BAND-01's record, by design
    for (let n = W; n < T2; n++) expect(JSON.stringify(racePaced(second, n), noStamp)).toBe(JSON.stringify(racePaced(first, n), noStamp))
  })
  it('no finding after a trial is an error the plan log would report as broken', () => {
    const errors = (p: Plan) => gateViolations(p, input, 'saved').filter(v => v.severity === 'error').map(v => `${v.code} wk${v.week}`)
    expect(errors(second).filter(e => !errors(first).includes(e))).toEqual([])
    const noHistory = structuredClone(second); delete noHistory.meta.prior_pricing   // re-paced before the history was kept
    expect(errors(noHistory).filter(e => e.includes('DURATION-COHERENT'))).toEqual([])
  })
  it('only the minutes it was built with are excused: a session wrong after a trial is still an error', () => {
    const bad = structuredClone(second), reps = sessions(bad).filter(x => x.s.catalogue_id === 'hm_pace_intervals')
    for (const { s } of reps) s.duration_mins = 999
    const errors = gateViolations(bad, input, 'saved').filter(v => v.severity === 'error' && v.message.startsWith('999 min'))
    expect(errors.length).toBe(reps.length)
  })
  it('the gate finds nothing the second trial introduced', () => {
    expect(beyondResidual(first, second, input)).toEqual([])
  })
})

// A runner who tests slower and then back at their old fitness keeps the declined pace (ruling 4: no in-place remedy for
// improvement), so the gate judges that work at the fitness it was priced at, not the latest trial's.
describe('RECAL-GOAL-REACH-DECLINE-01 — slower, then back', () => {
  const input = runner(5)
  const first = applyRecalibration(plan(input), slower(0.08), 3, NOW)
  const back = applyRecalibration(first, slower(0), 7, NOW)
  it('the race-pace work keeps the declined pace and the gate finds nothing new', () => {
    expect(back.meta.goal_pace_withheld).toBeTruthy()
    // The WORK keeps its pace; the recovery jog follows the new easy band like every easy pace.
    const rp = (p: Plan) => JSON.stringify(sessions(p, 7).filter(x => x.s.stimulus === 'race_pace').map(x => steps(x.s).filter(st => st.role === 'work').map(st => st.pace)))
    expect(rp(back)).toBe(rp(first))
    expect(introduced(first, back, input)).toEqual([])
  })
})

// Code review 2026-12-19, second round: one test per finding.
describe('RECAL-GOAL-REACH-DECLINE-01 — review round 2', () => {
  const input = runner(5)
  const rpWork = (p: Plan, from: number) => sessions(p, from).filter(x => x.s.stimulus === 'race_pace')
    .map(x => steps(x.s).filter(st => st.role === 'work').map(st => st.pace).join())

  it('slower, back inside, then slower again: the third trial re-prices the work the first one priced', () => {
    const a = applyRecalibration(plan(input), slower(0.08), 3, NOW)
    const b = applyRecalibration(a, slower(0), 5, NOW)
    const c = applyRecalibration(b, slower(0.13), 7, NOW)
    expect(b.meta.goal_pace_reach?.from_week).toBe(3)
    expect(rpWork(c, 7)).not.toEqual(rpWork(b, 7))
    expect(introduced(b, c, input)).toEqual([])
  })

  it('a race-pace session priced at the goal in its header only still moves, and passes', () => {
    const before: Plan = JSON.parse(JSON.stringify(plan(input)))
    const target = sessions(before).filter(x => x.s.stimulus === 'race_pace' && x.n >= W)
    expect(target.length).toBeGreaterThan(0)
    for (const { s } of target) { delete s.derived_set; s.pace_target = before.meta.goal_pace_per_km! }
    const after = applyRecalibration(before, slower(0.08), W, NOW)
    for (const { n, day } of target) {
      const s = after.weeks.find(w => w.n === n)!.sessions[day as keyof Plan['weeks'][number]['sessions']]!
      expect(s.pace_target, `wk${n}`).not.toBe(before.meta.goal_pace_per_km)
    }
    expect(gateViolations(after, input, 'saved').filter(v => v.message?.includes('race-pace session'))).toEqual([])
  })

  it('a note is renamed, not dropped, and a note quoting the band moves with it', () => {
    const before: Plan = JSON.parse(JSON.stringify(plan(input)))
    const rp = sessions(before, W).find(x => x.s.stimulus === 'race_pace')!.s
    rp.coach_notes = ['Crisp at goal pace. Even splits.', `Reps at ${rp.pace_target}.`]
    const after = applyRecalibration(before, slower(0.08), W, NOW)
    const s = sessions(after, W).find(x => x.s.id === rp.id)!.s
    expect(s.coach_notes).toEqual(['Crisp at 5K pace. Even splits.', `Reps at ${s.pace_target}.`])
  })

  it('a decline replaces a goal-paced plan note saying race-pace sessions will bite harder, as generation would', () => {
    const faster = { ...input, target_time: formatRaceTime(Math.round(estimateRaceSeconds(V, 5) * 0.98)) } as GeneratorInput
    const before = plan(faster)
    expect(before.meta.difficulty_note).toContain('bite harder')
    const after = applyRecalibration(before, slower(0.08), W, NOW)
    expect(after.meta.goal_pace_withheld).toBeTruthy()
    expect(after.meta.difficulty_note).not.toContain('bite harder')
    expect(after.meta.difficulty_note).toMatch(/^Your target is about \d+% quicker/)
  })

  it('a step near the goal that is one of the runner own bands is not goal rehearsal', () => {
    const after = applyRecalibration(plan(input), slower(0.08), W, NOW)
    const broken: Plan = JSON.parse(JSON.stringify(after))
    const s = sessions(broken, W).find(x => x.s.stimulus === 'race_pace')!.s
    const own = buildPaceFromVDOT(after.meta.vdot_training_anchor as number, after.meta.vdot as number).qualityPaceStr
    s.derived_set!.blocks[0].steps.push({ ...s.derived_set!.blocks[0].steps[0], pace: own })
    const centre = (own.match(/\d+:\d{2}/g) ?? []).map(t => { const [m, x] = t.split(':').map(Number); return m * 60 + x })
    const mid = Math.round(centre.reduce((a, b) => a + b, 0) / centre.length)
    broken.meta.goal_pace_per_km = `${Math.floor(mid / 60)}:${String(mid % 60).padStart(2, '0')} /km`
    const rehearses = (p: Plan) => gateViolations(p, input, 'saved').filter(v => v.message === 'still rehearses goal pace: race-pace session')
    // Falsified by removing the own-band exemption from `ownPriced` (this goes red); the goal step itself is an own band
    // here by construction, so the opposite case is held by the session-put-back-at-goal test above.
    expect(rehearses(broken)).toEqual([])
  })
})

// Code review 2026-12-19, third round.
describe('RECAL-GOAL-REACH-DECLINE-01 — review round 3', () => {
  it('a plan generation withheld keeps the strict rule after a trial: a race-pace session there still fails', () => {
    const input = { ...runner(42.2), target_time: formatRaceTime(Math.round(estimateRaceSeconds(V, 42.2) * 0.9)) } as GeneratorInput
    const gen = plan(input)
    expect(gen.meta.goal_pace_withheld).toBeTruthy()
    const after = applyRecalibration(gen, slower(0.04), W, NOW)
    expect(after.meta.goal_pace_reach?.from_week).toBe(W)
    expect(after.meta.goal_pace_reach?.declined_from_week).toBeUndefined()
    const broken: Plan = JSON.parse(JSON.stringify(after))
    // A race-pace session priced at the runner's OWN race pace: the exact case the trial clause admits on a declined plan.
    const own = sessions(after).find(x => x.s.type === 'race')!.s.race_opening_pace!
    const q = sessions(broken, W).find(x => x.s.type === 'quality' && steps(x.s).some(st => st.role === 'work'))!.s
    q.stimulus = 'race_pace'
    for (const st of steps(q)) if (st.role === 'work') st.pace = own
    expect(gateViolations(broken, input, 'saved').some(v => v.message === 'still rehearses goal pace: race-pace session')).toBe(true)
  })

  it('with no pricing history, a later slower trial still re-prices the declined work', () => {
    const input = runner(5)
    const a = applyRecalibration(plan(input), slower(0.08), 3, NOW)
    const b: Plan = JSON.parse(JSON.stringify(applyRecalibration(a, slower(0), 5, NOW)))
    delete b.meta.prior_pricing
    const c = applyRecalibration(b, slower(0.13), 7, NOW)
    const work = (p: Plan) => sessions(p, 7).filter(x => x.s.stimulus === 'race_pace').map(x => steps(x.s).filter(st => st.role === 'work').map(st => st.pace).join())
    expect(work(c)).not.toEqual(work(b))
  })
})

describe('RECAL-GOAL-REACH-DECLINE-01 — a header that was not at the goal', () => {
  it('is left as it was, not scaled by own pace over goal', () => {
    const input = runner(42.2)
    const before: Plan = JSON.parse(JSON.stringify(plan(input)))
    const rp = sessions(before, W).find(x => x.s.stimulus === 'race_pace' && !x.s.lr_segment_pace)!.s
    rp.pace_target = '4:00–4:10 /km'   // a header nothing prices: centred on no band of this runner and not on the goal
    const after = applyRecalibration(before, slower(0.08), W, NOW)
    expect(sessions(after, W).find(x => x.s.id === rp.id)!.s.pace_target).toBe('4:00–4:10 /km')
  })
})

// Code review 2026-12-19, fourth round.
describe.each([42.2, 21.1])('RECAL-GOAL-REACH-DECLINE-01 — slower, back inside, slower again: %s km', km => {
  it('the third trial moves the race-pace work, the finishes and the record', () => {
    const input = runner(km)
    const a = applyRecalibration(plan(input), slower(0.08), 3, NOW)
    const b = applyRecalibration(a, slower(0), 5, NOW)
    const c = applyRecalibration(b, slower(0.13), 7, NOW)
    const work = (p: Plan) => sessions(p, 7).filter(x => x.s.stimulus === 'race_pace' && !x.s.lr_segment_pace)
      .map(x => steps(x.s).filter(st => st.role === 'work').map(st => st.pace).join())
    const finishes = (p: Plan) => sessions(p, 7).map(x => x.s.lr_segment_pace).filter(Boolean)
    expect(work(c)).not.toEqual(work(b))
    expect(finishes(c)).not.toEqual(finishes(b))
    expect(c.meta.goal_pace_reach!.vdot).not.toBe(b.meta.goal_pace_reach!.vdot)
    expect(beyondResidual(b, c, input)).toEqual([])
  })
})

describe('RECAL-GOAL-REACH-DECLINE-01 — all or nothing', () => {
  it('a forward finish the re-pricing cannot read leaves the whole plan as it was', () => {
    const input = runner(42.2)
    const before: Plan = JSON.parse(JSON.stringify(plan(input)))
    const lr = sessions(before, W).find(x => x.s.catalogue_id === 'mp_long_run')!.s
    lr.lr_segment_pace = '9:99 /km'   // not the goal string, so nothing can tell what it was priced at
    const after = applyRecalibration(before, slower(0.08), W, NOW)
    expect(after.meta.goal_pace_withheld).toBeUndefined()
    expect(sessions(after, W).some(x => steps(x.s).some(st => st.pace === before.meta.goal_pace_per_km))).toBe(true)
  })
  it('a legacy session with no catalogue id keeps its label, so its row still resolves by it', () => {
    const input = runner(5)
    const before: Plan = JSON.parse(JSON.stringify(plan(input)))
    const rp = sessions(before, W).find(x => x.s.stimulus === 'race_pace' && /goal/i.test(x.s.label ?? ''))!.s
    delete rp.catalogue_id
    const after = applyRecalibration(before, slower(0.08), W, NOW)
    expect(sessions(after, W).find(x => x.s.id === rp.id)!.s.label).toBe(rp.label)
  })
})

// Code review 2026-12-19, fifth round.
describe('RECAL-GOAL-REACH-DECLINE-01 — all or nothing, read as the decline reads it', () => {
  it('a later trial that cannot re-price one race-pace session moves neither the work nor the record', () => {
    const input = runner(5)
    const a: Plan = JSON.parse(JSON.stringify(applyRecalibration(plan(input), slower(0.08), 3, NOW)))
    const s = sessions(a, 7).find(x => x.s.stimulus === 'race_pace' && x.s.type === 'quality')!.s
    for (const st of steps(s)) if (st.role === 'work') st.pace = '3:01 /km'   // priced at nothing a re-pricing can read
    const c = applyRecalibration(a, slower(0.13), 7, NOW)
    expect(c.meta.goal_pace_reach).toEqual(a.meta.goal_pace_reach)
  })
  it('a goal step the ordinary re-pricing already moved is not counted as declinable', () => {
    // A marathon: its threshold band is quicker than its race pace, so a goal written as that band is past the line.
    const input = runner(42.2)
    const before: Plan = JSON.parse(JSON.stringify(plan(input)))
    const band = before.meta.vdot_training_anchor != null
      ? buildPaceFromVDOT(before.meta.vdot_training_anchor as number, before.meta.vdot as number).qualityPaceStr : null
    expect(band).toBeTruthy()
    // The goal written as the old threshold band: the ordinary re-pricing moves every step at it before the decline runs.
    const goal0 = before.meta.goal_pace_per_km
    before.meta.goal_pace_per_km = band!
    for (const { s } of sessions(before, W)) {
      if (s.lr_segment_pace === goal0) s.lr_segment_pace = band!   // the finishes read the goal too, so only the steps decide
      if (s.stimulus === 'race_pace') for (const st of steps(s)) if (st.role === 'work') st.pace = band!
    }
    const after = applyRecalibration(before, slower(0.08), W, NOW)
    expect(after.meta.goal_pace_withheld).toBeUndefined()
    // and it is the check that holds it: with the goal at a figure nothing re-prices, the same plan declines
    const control: Plan = JSON.parse(JSON.stringify(before))
    for (const { s } of sessions(control, W)) {
      if (s.lr_segment_pace === band) s.lr_segment_pace = '4:30 /km'
      if (s.stimulus === 'race_pace') for (const st of steps(s)) if (st.pace === band) st.pace = '4:30 /km'
    }
    control.meta.goal_pace_per_km = '4:30 /km'
    expect(applyRecalibration(control, slower(0.08), W, NOW).meta.goal_pace_withheld).toBeTruthy()
  })
})

// Code review 2026-12-19, sixth round.
describe('RECAL-GOAL-REACH-DECLINE-01 — review round 6', () => {
  it('"Goal Pace" in capitals is renamed in a label and a note, not dropped', () => {
    const input = runner(5)
    const before: Plan = JSON.parse(JSON.stringify(plan(input)))
    const rp = sessions(before, W).find(x => x.s.stimulus === 'race_pace' && x.s.catalogue_id)!.s
    rp.label = 'Goal Pace Reps'
    rp.coach_notes = ['Hold Goal Pace and stay smooth.']
    const s = sessions(applyRecalibration(before, slower(0.08), W, NOW), W).find(x => x.s.id === rp.id)!.s
    expect(s.label).toBe('5K Pace Reps')
    expect(s.coach_notes).toEqual(['Hold 5K Pace and stay smooth.'])
  })
  it('a step note is swapped and renamed with its step', () => {
    const input = runner(5)
    const before: Plan = JSON.parse(JSON.stringify(plan(input)))
    const rp = sessions(before, W).find(x => x.s.stimulus === 'race_pace')!.s
    const step = steps(rp).find(st => st.pace === before.meta.goal_pace_per_km)!
    step.note = `Goal-pace reps at ${before.meta.goal_pace_per_km}`
    const s = sessions(applyRecalibration(before, slower(0.08), W, NOW), W).find(x => x.s.id === rp.id)!.s
    const after = steps(s).find(st => st.note?.startsWith('5K-pace reps at '))!
    expect(after.note).toBe(`5K-pace reps at ${after.pace}`)
  })
  it('with no pricing history, two slower trials on a marathon leave nothing for the gate to find', () => {
    const input = runner(42.2)
    const a: Plan = JSON.parse(JSON.stringify(applyRecalibration(plan(input), slower(0.08), 9, NOW)))
    delete a.meta.prior_pricing
    const c = applyRecalibration(a, slower(0.13), 12, NOW)
    // Review round 6 predicted findings in weeks 9–11 here; measured, none: kept as the regression that says so.
    expect(introduced(a, c, input)).toEqual([])
  })
  it('race day opens at the runner own pace when its distance is the race rounded differently', () => {
    const input = runner(42.2)
    const before: Plan = JSON.parse(JSON.stringify(plan(input)))
    const race = sessions(before).find(x => x.s.type === 'race')!.s
    race.distance_km = 42.195
    const after = applyRecalibration(before, slower(0.08), W, NOW)
    expect(sessions(after).find(x => x.s.type === 'race')!.s.race_opening_pace).toBeTruthy()
  })
})

// Code review 2026-12-19, seventh round.
describe('RECAL-GOAL-REACH-DECLINE-01 — review round 7', () => {
  const legacy = (km: number) => {
    const input = runner(km)
    // A trial applied before the pricing record existed: no `prior_pricing`, history unknown.
    const L: Plan = JSON.parse(JSON.stringify(applyRecalibration(plan(input), slower(0), 2, NOW)))
    delete L.meta.prior_pricing
    return { input, L }
  }
  it('a legacy half marathon declined, then slowed again: the weeks between are judged at the first trial', () => {
    const { input, L } = legacy(21.1)
    const a = applyRecalibration(L, slower(0.08), 8, NOW)
    const c = applyRecalibration(a, slower(0.13), 12, NOW)
    expect(c.meta.goal_pace_reach?.declined_vdots).toHaveLength(2)
    // DURATION is RECAL-DECLINE-REP-DURATION-01's, filed for the board.
    expect(introduced(a, c, input).filter(x => !x.includes('DURATION'))).toEqual([])
  })
  it('a note quoting a band that ends at the goal figure is never rewritten into a different band', () => {
    const input = runner(5)
    const before: Plan = JSON.parse(JSON.stringify(plan(input)))
    const rp = sessions(before, W).find(x => x.s.stimulus === 'race_pace')!.s
    const goal = before.meta.goal_pace_per_km!
    const fig = goal.replace(' /km', '')
    const [m, sec] = fig.split(':').map(Number)
    const lower = `${m}:${String(sec - 10).padStart(2, '0')}`
    rp.coach_notes = [`Recoveries at ${lower}–${goal}.`]
    const s = sessions(applyRecalibration(before, slower(0.08), W, NOW), W).find(x => x.s.id === rp.id)!.s
    // Never rewritten into a band nobody prescribed; it still names the goal figure, so the drop rule takes it.
    expect((s.coach_notes ?? []).filter(n => n !== `Recoveries at ${lower}–${goal}.`)).toEqual([])
  })
  it('a race that already opens at the goal leaves the whole plan as it was', () => {
    const input = runner(5)
    const before: Plan = JSON.parse(JSON.stringify(plan(input)))
    sessions(before).find(x => x.s.type === 'race')!.s.race_opening_pace = before.meta.goal_pace_per_km
    expect(applyRecalibration(before, slower(0.08), W, NOW).meta.goal_pace_withheld).toBeUndefined()
  })
})

describe('RECAL-GOAL-REACH-DECLINE-01 — the previous race pace as the work carries it', () => {
  it('a record VDOT whose race pace rounds a second away still finds, and swaps, the notes quoting the work', () => {
    const input = runner(5)
    const a: Plan = JSON.parse(JSON.stringify(applyRecalibration(plan(input), slower(0.08), 3, NOW)))
    delete a.meta.prior_pricing
    const reach = a.meta.goal_pace_reach!
    const own = currentRacePaceStr(reach.vdot, 5)
    // A record VDOT no recorded fitness matches, whose race pace is one second off what the work carries (1.31% of
    // VDOTs round this way): the shape a legacy plan's rounded record produces.
    let v = reach.vdot
    for (let d = 0.01; d < 0.5 && currentRacePaceStr(v, 5) === own; d += 0.001) v = reach.vdot + d
    expect(currentRacePaceStr(v, 5)).not.toBe(own)
    a.meta.goal_pace_reach = { ...reach, vdot: Math.round(v * 1000) / 1000, declined_vdots: [Math.round(v * 1000) / 1000] }
    const rp = sessions(a, 7).find(x => x.s.stimulus === 'race_pace' && steps(x.s).some(st => st.pace === own))!.s
    rp.coach_notes = [`Hold ${own}.`]
    const c = applyRecalibration(a, slower(0.13), 7, NOW)
    expect(sessions(c, 7).find(x => x.s.id === rp.id)!.s.coach_notes).not.toContain(`Hold ${own}.`)
  })
})
