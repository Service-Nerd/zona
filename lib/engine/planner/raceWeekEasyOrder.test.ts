// RACE-WEEK-EASY-PLACE-01 — §39 Amendment 2 (Coaching Board 2026-12-08).
//
// The case that found it: no Monday, Wednesday or Saturday before a Sunday marathon. §30's
// shakeouts took Tuesday and Thursday, so §39 Am. 1's earliest legal day was Friday and the longest
// run of race week landed two days out, after the "pre-race shakeout". And §39's scope is
// time-targeted plans, which the engine never checked.
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from '@/lib/plan/ruleGeneration'
import { gateViolations } from '@/lib/engine/gate'
import { slowGoalDates } from '@/lib/plan/slowGoalGrid'
import type { GeneratorInput, Plan, Session } from '@/types/plan'

const ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

// Dates derived from today, never pinned (CLAUDE.md: a pinned benchmark date ages under §10's ramp).
const { planStart, benchmarkDate } = slowGoalDates()
const raceOn = (offsetFromStart: number) => {
  const [y, m, d] = planStart.split('-').map(Number)
  const r = new Date(y, m - 1, d + offsetFromStart)
  return `${r.getFullYear()}-${String(r.getMonth() + 1).padStart(2, '0')}-${String(r.getDate()).padStart(2, '0')}`
}
// planStart is a Monday: +132 is the Sunday of week 19, +131 the Saturday, +129 the Thursday.
const SUNDAY = raceOn(132), SATURDAY = raceOn(131), THURSDAY = raceOn(129)

const base = (over: Partial<GeneratorInput>): GeneratorInput => ({
  athlete_name: 'Test', age: 44, race_name: 'Spring Marathon', race_date: SUNDAY,
  race_distance_km: 42.2, terrain: 'road', resting_hr: 48, max_hr: 185, training_age: '2-5yr',
  user_declared_level: 'experienced',
  benchmark: { type: 'race', distance_km: 10, time: '0:49:00', date: benchmarkDate },
  current_weekly_km: 30, longest_recent_run_km: 16, preferred_long_run_day: 'sun',
  recent_quality_training: 'regular', max_weekday_mins: 60, injuries: [],
  days_available: 4, days_cannot_train: ['monday', 'wednesday', 'saturday'],
  goal: 'time_target', target_time: '3:59:00',
  ...over,
} as GeneratorInput)

const plan = (over: Partial<GeneratorInput>) => generateRulePlan(base(over), 'paid', planStart)

const raceWeekRuns = (p: Plan) => {
  const w = p.weeks.find(x => x.type === 'race')!
  return ORDER.map(d => ({ d, s: w.sessions[d] as Session | undefined }))
    .filter(x => x.s && x.s.type !== 'rest' && x.s.type !== 'race')
}

const orderViolations = (p: Plan, over: Partial<GeneratorInput>) =>
  gateViolations(p, base(over), 'saved').filter(v => v.code === 'INV-PLAN-RACE-WEEK-EASY-ORDER')

const UNCONSTRAINED = { days_cannot_train: [], days_available: 5, max_weekday_mins: undefined } as Partial<GeneratorInput>

describe('§39 Am. 2 — the race-week easy run comes before the shakeouts', () => {
  it('Mon/Wed/Sat blocked: Tuesday easy, Thursday stride shakeout, Friday minimal shakeout', () => {
    const p = plan({})
    const runs = raceWeekRuns(p)
    expect(runs.map(x => x.d)).toEqual(['tue', 'thu', 'fri'])
    expect(runs[0].s!.role).not.toBe('shakeout')
    expect(runs[1].s!.role).toBe('shakeout')
    expect(runs[1].s!.coach_notes?.join(' ')).toMatch(/strides/)
    expect(runs[2].s!.role).toBe('shakeout')
    // A session's id carries its day; a moved session carries its new one.
    for (const r of runs) expect(r.s!.id).toBe(`w${p.weeks.length}-${r.d}`)
  })

  it('an unconstrained week is unchanged: the easy run already sits first', () => {
    const runs = raceWeekRuns(plan({ days_cannot_train: [] }))
    expect(runs[0].d).toBe('mon')
    expect(runs[0].s!.role).not.toBe('shakeout')
  })

  it('a finish-goal plan carries only the shakeouts (§39 scope)', () => {
    const runs = raceWeekRuns(plan({ goal: 'finish', target_time: undefined }))
    expect(runs.length).toBeGreaterThan(0)
    expect(runs.every(x => x.s!.role === 'shakeout')).toBe(true)
  })

  // No blocked days at all: a Saturday or Thursday race puts Amendment 1's day after a shakeout too.
  it('a Saturday race, no blocked days: Monday run, Tuesday stride shakeout, Wednesday minimal shakeout', () => {
    const runs = raceWeekRuns(plan({ ...UNCONSTRAINED, race_date: SATURDAY }))
    expect(runs.map(x => [x.d, x.s!.role === 'shakeout'])).toEqual([['mon', false], ['tue', true], ['wed', true]])
    expect(runs[1].s!.coach_notes?.join(' ')).toMatch(/strides/)
  })

  it('a Thursday race, no blocked days: the run on Monday, the stride shakeout on Tuesday', () => {
    const runs = raceWeekRuns(plan({ ...UNCONSTRAINED, race_date: THURSDAY }))
    expect(runs.map(x => [x.d, x.s!.role === 'shakeout'])).toEqual([['mon', false], ['tue', true]])
  })

  // Code review: the weekday cap runs after the re-seat, so a tighter earlier day would cut the run to shakeout size.
  it('does not re-seat the run onto a day whose own budget is tighter', () => {
    const over = { day_budgets: { tue: 30, thu: 30, fri: 90 } } as Partial<GeneratorInput>
    const runs = raceWeekRuns(plan(over))
    const run = runs.find(x => x.s!.role !== 'shakeout')!
    expect(run.d).toBe('fri')
    expect(run.s!.distance_km).toBe(9)
  })

  it('the gate passes the producer on every case above', () => {
    for (const over of [{}, { days_cannot_train: [] }, { goal: 'finish', target_time: undefined },
      { ...UNCONSTRAINED, race_date: SATURDAY }, { ...UNCONSTRAINED, race_date: THURSDAY },
      { day_budgets: { tue: 30, thu: 30, fri: 90 } }] as Partial<GeneratorInput>[])
      expect(orderViolations(plan(over), over)).toEqual([])
  })

  // Falsification, kept as cases: the check fires on the two shapes it exists for.
  it('the check fires when the easy run follows a shakeout', () => {
    const p = plan({})
    const w = p.weeks.find(x => x.type === 'race')!
    const tue = w.sessions.tue!, fri = w.sessions.fri!
    w.sessions.tue = fri; w.sessions.fri = tue
    expect(orderViolations(p, {}).map(v => v.day)).toEqual(['fri'])
  })

  it('the check fires when a finish-goal plan carries the extra run', () => {
    const p = plan({})
    expect(orderViolations(p, { goal: 'finish' }).length).toBe(1)
  })
})
