// RECAL-MP-SEGMENT-01 — a confirmed recalibration re-prices §25's marathon-pace finish when that finish is the runner's
// own band (goal withheld, §120 Am. 2), and only while the withholding still holds at the new fitness. Found on a real
// London plan: the time trial re-priced every easy and quality pace and left the MP finish at the old fitness.
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from './ruleGeneration'
import { applyRecalibration } from '@/lib/engine/planner/recalibration'
import { buildPaceFromVDOT } from './paceBands'
import { gateViolations } from '@/lib/engine/gate'
import { goalPaceReach } from './goalPaceReach'
import { GENERATION_CONFIG } from './generationConfig'
import { paceStrToMins } from '@/lib/engine/planner/paceString'
import { slowGoalDates } from './slowGoalGrid'
import type { BenchmarkInput, GeneratorInput, Plan, Session } from '@/types/plan'

const LONDON = {
  athlete_name: 'Test', race_name: 'Spring Marathon', age: 44, goal: 'time_target', target_time: '4:00:00',
  max_hr: 185, max_hr_source: 'user_confirmed', resting_hr: 48, terrain: 'road',
  benchmark: { type: 'race', distance_km: 10, time: '0:53:00', benchmark_date_unknown: 'declared' },
  race_date: '2027-04-24', race_distance_km: 42.2, training_age: '2-5yr', days_available: 4,
  current_weekly_km: 35, longest_recent_run_km: 18, days_cannot_train: ['monday', 'wednesday', 'saturday'],
  user_declared_level: 'experienced', preferred_long_run_day: 'sun', recent_quality_training: 'regular',
  hard_session_relationship: 'love',
} as unknown as GeneratorInput
// The trial is dated from today, never pinned (PINNED-CLOCK-01): the staleness ramp measures it against `NOW`.
const NOW = new Date()
const tt = (time: string) => ({ type: 'race', distance_km: 5, time, benchmark_date: slowGoalDates(NOW).benchmarkDate } as BenchmarkInput)
const plan = (i: GeneratorInput): Plan => generateRulePlan(i, 'paid', '2026-12-21', undefined, '2026-12-16')
const finishes = (p: Plan) => p.weeks.flatMap(w => Object.values(w.sessions)
  .filter((s): s is Session => !!s?.lr_segment_pace).map(s => ({ n: w.n, s })))
// A DECLARED REGISTER, not a tolerance: both are the checker judging a recalibrated plan, both were there before this
// item (measured against HEAD's applyRecalibration), and both are filed as RECAL-CHECKER-PAST-WEEKS-01. Exact equality,
// so anything this change introduces still fails. Week 3 is before the trial and keeps the pace it was priced at; the
// peak long run's distance is never re-derived (§125 Am. 3's veto), so a faster pace moves the classifier's floor.
// RECAL-CHECKER-PAST-WEEKS-01 cleared the two the gate used to raise here (a past week judged at the new VDOT, a peak
// long run's floor priced at it); a time trial now introduces nothing. Its own suite: recalCheckerPastWeeks.test.ts.
const PRE_EXISTING = { slower: [] as string[], fitter: [] as string[] }
// The note rounds the raw gap and the record stores it to 0.1, so they agree to within rounding, never by string.
const noteGap = (n?: string) => Number(/about (\d+)% quicker/.exec(n ?? '')?.[1])
const agrees = (n: string | undefined, gap: number) => Math.abs(noteGap(n) - gap) <= 0.55
const introduced = (before: Plan, after: Plan, i: GeneratorInput) => {
  const was = new Set(gateViolations(before, i, 'saved').map(v => `${v.code}|${v.week}`))
  return gateViolations(after, i, 'saved').filter(v => !was.has(`${v.code}|${v.week}`)).map(v => `${v.code} wk${v.week}`)
}

describe('RECAL-MP-SEGMENT-01', () => {
  const before = plan(LONDON)
  it('the fixture is a goal-withheld plan with marathon-pace finishes', () => {
    expect(before.meta.goal_pace_withheld).toBeTruthy()
    expect(finishes(before).length).toBeGreaterThanOrEqual(3)
  })

  it('a slower time trial re-prices every forward finish, and the note that quotes it', () => {
    const after = applyRecalibration(before, tt('0:26:30'), 5, NOW)
    const want = buildPaceFromVDOT(after.meta.vdot_training_anchor as number, after.meta.vdot as number).marathonPaceStr!
    const was = finishes(before)[0].s.lr_segment_pace!
    expect(want).not.toBe(was)
    for (const { n, s } of finishes(after)) {
      expect(s.lr_segment_pace, `week ${n}`).toBe(n >= 5 ? want : was)
      expect(s.coach_notes?.join(' '), `week ${n}`).toContain(s.lr_segment_pace)
      if (n >= 5) expect(s.coach_notes?.join(' ')).not.toContain(was)
    }
    expect(introduced(before, after, LONDON)).toEqual(PRE_EXISTING.slower)
    // The decision is re-recorded at the fitness the finishes now describe, from the trial's week, and the sentence that
    // names the gap states the new gap with the lever it already carried.
    expect(after.meta.goal_pace_withheld).toBeTruthy()
    expect(after.meta.goal_pace_reach).toMatchObject({ vdot: after.meta.vdot_training_anchor, from_week: 5 })
    expect(after.meta.goal_pace_reach!.gap_pct).toBeGreaterThan(before.meta.goal_pace_reach!.gap_pct)
    expect(agrees(after.meta.difficulty_note, after.meta.goal_pace_reach!.gap_pct)).toBe(true)
    // The lever follows the new benchmark's freshness (GOALPACE-GAP-LEVER-COPY-01): a trial two weeks old needs no retest.
    expect(after.meta.difficulty_note).toContain('Nothing to retest: run the race you trained for.')
    expect(after.meta.difficulty_note).not.toContain('A fresh 5K time trial updates them;')
    expect(after.meta.goal_pace_withheld?.gap_pct).toBe(after.meta.goal_pace_reach!.gap_pct)
  })

  it('a fitter time trial that closes the gap inside the line leaves the finish for the Coaching Board', () => {
    const after = applyRecalibration(before, tt('0:25:00'), 5, NOW)
    expect(after.meta.vdot_training_anchor as number).toBeGreaterThan(before.meta.vdot_training_anchor as number)
    expect(finishes(after).map(f => f.s.lr_segment_pace)).toEqual(finishes(before).map(f => f.s.lr_segment_pace))
    expect(after.meta.goal_pace_reach).toEqual(before.meta.goal_pace_reach)
    expect(after.meta.difficulty_note).toBe(before.meta.difficulty_note)
    expect(introduced(before, after, LONDON)).toEqual(PRE_EXISTING.fitter)
  })

  it('a goal-paced finish (not withheld) is not the runner\'s band and is never re-priced', () => {
    const inside = { ...LONDON, target_time: '4:20:00' } as GeneratorInput
    const b = plan(inside)
    expect(b.meta.goal_pace_withheld).toBeUndefined()
    const goal = finishes(b).map(f => f.s.lr_segment_pace)
    expect(goal.length).toBeGreaterThan(0)
    expect(finishes(applyRecalibration(b, tt('0:26:30'), 5, NOW)).map(f => f.s.lr_segment_pace)).toEqual(goal)
  })

  it('a kept week stays history: its finish is not re-priced and the record keeps it', () => {
    const b: Plan = JSON.parse(JSON.stringify(before))
    b.meta.goal_pace_reach = { ...b.meta.goal_pace_reach!, kept_weeks: [9] }
    const after = applyRecalibration(b, tt('0:26:30'), 5, NOW)
    const at = (p: Plan, n: number) => finishes(p).find(f => f.n === n)!.s.lr_segment_pace
    expect(at(after, 9)).toBe(at(b, 9))
    expect(at(after, 12)).not.toBe(at(b, 12))
    expect(after.meta.goal_pace_reach!.kept_weeks).toEqual([9])
  })

  it('a 5K/10K finish moves every band its note quotes, so the MP middle never ends up quicker than the HM finish', () => {
    const d = slowGoalDates(NOW)
    // Twelve weeks from a start derived from today, so the arm never ages into a race that has passed.
    const race = new Date(`${d.planStart}T12:00:00Z`); race.setUTCDate(race.getUTCDate() + 12 * 7 - 1)
    const ten = { ...LONDON, race_name: 'Spring 10K', race_distance_km: 10, race_date: race.toISOString().slice(0, 10), target_time: '0:47:00',
      benchmark: { type: 'race', distance_km: 10, time: '0:50:00', benchmark_date: d.benchmarkDate },
      longest_recent_run_km: 14, days_cannot_train: [] } as unknown as GeneratorInput
    const b = generateRulePlan(ten, 'paid', d.planStart, undefined, d.planStart)
    const after = applyRecalibration(b, tt('0:26:30'), 3, NOW)
    const old = buildPaceFromVDOT(b.meta.vdot_training_anchor as number, b.meta.vdot as number)
    const fresh = buildPaceFromVDOT(after.meta.vdot_training_anchor as number, after.meta.vdot as number)
    const f = finishes(after).filter(x => x.n >= 3)
    expect(f.length).toBeGreaterThan(0)
    for (const { s } of f) {
      const text = s.coach_notes?.join(' ') ?? ''
      expect(text).toContain(fresh.marathonPaceStr!)
      expect(text).toContain(fresh.hmPaceStr!)
      expect(text).not.toContain(old.marathonPaceStr!)
      expect(text).not.toContain(old.hmPaceStr!)
    }
  })

  it('a note built before the lever existed still has its gap re-stated', () => {
    const b: Plan = JSON.parse(JSON.stringify(before))
    b.meta.difficulty_note = b.meta.difficulty_note!.replace(/ (A fresh 5K time trial updates them; close the gap and a new plan trains you at your target\.|Nothing to retest: run the race you trained for\.)$/, '')
    expect(b.meta.difficulty_note).toMatch(/so sessions are set to what you can run now\.$/)
    const after = applyRecalibration(b, tt('0:26:30'), 5, NOW)
    expect(agrees(after.meta.difficulty_note, after.meta.goal_pace_reach!.gap_pct)).toBe(true)
  })

  it('a finish the old guide cannot account for keeps the old record, so the record never describes a finish the plan lacks', () => {
    const b: Plan = JSON.parse(JSON.stringify(before))
    for (const { s } of finishes(b)) s.lr_segment_pace = '5:50–6:12 /km'   // priced one second off the rebuilt band
    const after = applyRecalibration(b, tt('0:26:30'), 5, NOW)
    expect(finishes(after).map(f => f.s.lr_segment_pace)).toEqual(finishes(b).map(f => f.s.lr_segment_pace))
    expect(after.meta.goal_pace_reach).toEqual(b.meta.goal_pace_reach)
    expect(after.meta.difficulty_note).toBe(b.meta.difficulty_note)
  })

  it('a 5K/10K finish follows a trial that crosses the line: it is the runner\'s band whatever the goal decision', () => {
    const d = slowGoalDates(NOW)
    const race = new Date(`${d.planStart}T12:00:00Z`); race.setUTCDate(race.getUTCDate() + 12 * 7 - 1)
    const ten = { ...LONDON, race_name: 'Spring 10K', race_distance_km: 10, race_date: race.toISOString().slice(0, 10), target_time: '0:47:00',
      benchmark: { type: 'race', distance_km: 10, time: '0:50:00', benchmark_date: d.benchmarkDate },
      longest_recent_run_km: 14, days_cannot_train: [] } as unknown as GeneratorInput
    const b = generateRulePlan(ten, 'paid', d.planStart, undefined, d.planStart)
    expect(b.meta.goal_pace_withheld).toBeTruthy()
    const after = applyRecalibration(b, tt('0:22:30'), 3, NOW)
    expect(after.meta.goal_pace_reach).toEqual(b.meta.goal_pace_reach)   // inside the line: the board's question
    const fresh = buildPaceFromVDOT(after.meta.vdot_training_anchor as number, after.meta.vdot as number)
    const f = finishes(after).filter(x => x.n >= 3)
    expect(f.length).toBeGreaterThan(0)
    for (const { s } of f) expect(s.lr_segment_pace).toBe(fresh.hmPaceStr)
  })

  it('the §25 finishes move all together or not at all, so the record never describes a finish the plan lacks', () => {
    const b: Plan = JSON.parse(JSON.stringify(before))
    finishes(b).filter(f => f.n >= 5)[0].s.lr_segment_pace = '5:50–6:12 /km'   // one finish priced one second off
    const after = applyRecalibration(b, tt('0:26:30'), 5, NOW)
    expect(finishes(after).map(f => f.s.lr_segment_pace)).toEqual(finishes(b).map(f => f.s.lr_segment_pace))
    expect(after.meta.goal_pace_reach).toEqual(b.meta.goal_pace_reach)
    expect(introduced(b, after, LONDON).filter(c => c.includes('GOAL-PACE-REACHABLE'))).toEqual([])
  })

  it('a note quoting an old band is re-derived even where its finish does not move', () => {
    const d = slowGoalDates(NOW)
    const race = new Date(`${d.planStart}T12:00:00Z`); race.setUTCDate(race.getUTCDate() + 12 * 7 - 1)
    const ten = { ...LONDON, race_name: 'Spring 10K', race_distance_km: 10, race_date: race.toISOString().slice(0, 10), target_time: '0:47:00',
      benchmark: { type: 'race', distance_km: 10, time: '0:50:00', benchmark_date: d.benchmarkDate },
      longest_recent_run_km: 14, days_cannot_train: [] } as unknown as GeneratorInput
    const b = generateRulePlan(ten, 'paid', d.planStart, undefined, d.planStart)
    const target = finishes(b).filter(x => x.n >= 3)[0].s
    target.lr_segment_pace = 'held'   // a finish the old guide cannot account for: it stays, its notes still follow the guide
    const after = applyRecalibration(b, tt('0:26:30'), 3, NOW)
    const s = finishes(after).filter(x => x.n >= 3)[0].s
    const fresh = buildPaceFromVDOT(after.meta.vdot_training_anchor as number, after.meta.vdot as number)
    expect(s.lr_segment_pace).toBe('held')
    expect(s.coach_notes?.join(' ')).toContain(fresh.marathonPaceStr!)
  })

  it('a trial inside the generation line (gap ≤ 5%) is the board\'s question, even inside the checker\'s tolerance', () => {
    // Searched rather than pinned, so the arm cannot drift into testing nothing: it fails if no trial lands in the band.
    const line = GENERATION_CONFIG.GOAL_PACE_MAX_STRETCH_PCT, tol = GENERATION_CONFIG.INTENSITY_ORDERING_TOLERANCE_PCT
    const hit = Array.from({ length: 150 }, (_, k) => 24 * 60 + 30 + k).map(sec => {
      const t = `0:${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`
      const after = applyRecalibration(before, tt(t), 5, NOW)
      const gap = goalPaceReach({ vdot: Math.round((after.meta.vdot_training_anchor as number) * 100) / 100,
        raceDistanceKm: after.meta.race_distance_km, goalPaceMinPerKm: paceStrToMins(before.meta.goal_pace_per_km!) })?.gapPct
      return { after, gap }
    }).find(r => r.gap != null && r.gap > line - tol && r.gap <= line)
    expect(hit, 'no 5K trial landed between line − tolerance and the line').toBeTruthy()
    expect(finishes(hit!.after).map(f => f.s.lr_segment_pace)).toEqual(finishes(before).map(f => f.s.lr_segment_pace))
    expect(hit!.after.meta.goal_pace_reach).toEqual(before.meta.goal_pace_reach)
  })

  it('an undated trial (the in-plan tile posts none) re-states the gap and keeps the lever the note carries', () => {
    // Start from the OTHER lever, so keeping it and recomputing it cannot look the same.
    const b: Plan = JSON.parse(JSON.stringify(before))
    b.meta.difficulty_note = b.meta.difficulty_note!.replace('A fresh 5K time trial updates them; close the gap and a new plan trains you at your target.', 'Nothing to retest: run the race you trained for.')
    expect(b.meta.difficulty_note).toContain('Nothing to retest')
    const after = applyRecalibration(b, { type: 'race', distance_km: 5, time: '0:26:30' } as BenchmarkInput, 5, NOW)
    expect(agrees(after.meta.difficulty_note, after.meta.goal_pace_reach!.gap_pct)).toBe(true)
    expect(after.meta.difficulty_note).toContain('Nothing to retest: run the race you trained for.')
  })

  it('a kept week exempts only the goal-pace finish: a §24b finish there is still re-derived', () => {
    const d = slowGoalDates(NOW)
    const race = new Date(`${d.planStart}T12:00:00Z`); race.setUTCDate(race.getUTCDate() + 12 * 7 - 1)
    const ten = { ...LONDON, race_name: 'Spring 10K', race_distance_km: 10, race_date: race.toISOString().slice(0, 10), target_time: '0:47:00',
      benchmark: { type: 'race', distance_km: 10, time: '0:50:00', benchmark_date: d.benchmarkDate },
      longest_recent_run_km: 14, days_cannot_train: [] } as unknown as GeneratorInput
    const b = generateRulePlan(ten, 'paid', d.planStart, undefined, d.planStart)
    const wk = finishes(b).filter(x => x.n >= 3)[0].n
    b.meta.goal_pace_reach = { ...b.meta.goal_pace_reach!, kept_weeks: [wk] }
    const after = applyRecalibration(b, tt('0:26:30'), 3, NOW)
    const fresh = buildPaceFromVDOT(after.meta.vdot_training_anchor as number, after.meta.vdot as number)
    expect(finishes(after).find(x => x.n === wk)!.s.lr_segment_pace).toBe(fresh.hmPaceStr)
  })

  it('a §25 finish counts as priced by the old guide only at its own race\'s band', () => {
    const b: Plan = JSON.parse(JSON.stringify(before))
    const old = buildPaceFromVDOT(b.meta.vdot_training_anchor as number, b.meta.vdot as number)
    finishes(b).filter(f => f.n >= 5)[0].s.lr_segment_pace = old.hmPaceStr!   // a marathon finish at the HM band
    const after = applyRecalibration(b, tt('0:26:30'), 5, NOW)
    expect(after.meta.goal_pace_reach).toEqual(b.meta.goal_pace_reach)
    expect(finishes(after).map(f => f.s.lr_segment_pace)).toEqual(finishes(b).map(f => f.s.lr_segment_pace))
  })

  it('with no §25 finish to move (a 10K plan), the record and the gap sentence still follow a trial past the line', () => {
    const d = slowGoalDates(NOW)
    const race = new Date(`${d.planStart}T12:00:00Z`); race.setUTCDate(race.getUTCDate() + 12 * 7 - 1)
    const ten = { ...LONDON, race_name: 'Spring 10K', race_distance_km: 10, race_date: race.toISOString().slice(0, 10), target_time: '0:47:00',
      benchmark: { type: 'race', distance_km: 10, time: '0:50:00', benchmark_date: d.benchmarkDate },
      longest_recent_run_km: 14, days_cannot_train: [] } as unknown as GeneratorInput
    const b = generateRulePlan(ten, 'paid', d.planStart, undefined, d.planStart)
    expect(b.meta.goal_pace_reach).toBeTruthy()
    const after = applyRecalibration(b, tt('0:27:30'), 3, NOW)
    expect(after.meta.goal_pace_reach).toMatchObject({ vdot: after.meta.vdot_training_anchor, from_week: 3 })
    expect(agrees(after.meta.difficulty_note, after.meta.goal_pace_reach!.gap_pct)).toBe(true)
    expect(introduced(b, after, ten).filter(c => c.includes('GOAL-PACE'))).toEqual([])
  })
})
