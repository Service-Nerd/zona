// PEAK-JUMP-NO-CUTBACK-01 / §94 Am. 7 (Coaching Board 2026-12-10): the week after a §47 step-back is measured against
// the higher of the step-back and the week before it, for runners the injury cap does not own.
// Fixture: the London dry run (scripts/.tmp/london.mts), the case the item was filed from.
import { describe, it, expect } from 'vitest'
import { runEngine } from './engine'
import { cohortGrid, COHORT_PLAN_START } from './cohortGrid'
import { slowGoalDates } from './slowGoalGrid'

// Dates move with today (PINNED-CLOCK-01): the London plan's 20 weeks, started next Monday.
const { planStart, benchmarkDate } = slowGoalDates()
const raceDate = (() => { const d = new Date(`${planStart}T12:00:00`); d.setDate(d.getDate() + 7 * 19 + 5); return d.toISOString().slice(0, 10) })()
const london = (injury?: string) => ({
  athlete_name: 'Runner', age: 44, goal: 'time_target', target_time: '4:00:00',
  race_name: 'London Marathon', race_distance_km: 42.2, race_date: raceDate,
  terrain: 'road', days_available: 4, days_cannot_train: ['mon', 'wed', 'sat'],
  preferred_long_run_day: 'sun', current_weekly_km: 35, longest_recent_run_km: 16,
  max_hr: 183, max_hr_source: 'observed', resting_hr: 51, training_age: '2-5yr',
  recent_quality_training: 'occasional', hard_session_relationship: 'love', max_weekday_mins: 60,
  benchmark: { type: 'race', distance_km: 10, time: '51:40', benchmark_date: benchmarkDate },
  ...(injury ? { injury_history: [injury] } : {}),
})
const plan = (input: object) => {
  const out: any = runEngine({ input, tier: 'paid', planStart, displayUnits: 'km' } as any)
  return out.plan ?? out.body?.plan ?? out.body
}

describe('§94 Am. 7: a return after a peak step-back is not a spike', () => {
  it('London: a return after a step-back that is within the cap of the week before it carries no ramp note', () => {
    const p = plan(london())
    const warned = new Set((p.meta.load_residual_weeks ?? []).map((x: any) => x.week))
    const returns = p.weeks.flatMap((w: any, k: number) => {
      const step = p.weeks[k - 1], pre = p.weeks[k - 2]
      if (!step?.peak_stepback || !pre || w.phase === 'taper') return []
      // over the cap on the step-back week (the old base), inside it on the week before (the right one)
      return w.weekly_km > step.weekly_km * 1.1 && w.weekly_km <= pre.weekly_km * 1.1 ? [w.n] : []
    })
    expect(returns.length, 'no such return in the London plan; the test would prove nothing').toBeGreaterThan(0)
    for (const n of returns) expect(warned.has(n), `week ${n} is warned`).toBe(false)
  }, 60_000)
  it('a genuine rise after a step-back still warns: measured against the HIGHER week, never exempt', () => {
    // cohortGrid()[259]: W8 16 · W9 21 (step-back, heavier) · W10 24 (+14% on W9). Found by the 2026-12-10 cohort run.
    const out: any = runEngine({ input: cohortGrid()[259], tier: 'paid', planStart: COHORT_PLAN_START, today: COHORT_PLAN_START, displayUnits: 'km' } as any)
    const p = out.plan ?? out.body?.plan ?? out.body
    const at = p.weeks.findIndex((w: any) => w.peak_stepback && (p.meta.load_residual_weeks ?? []).some((x: any) => x.week === p.weeks[p.weeks.indexOf(w) + 1]?.n))
    expect(at, 'no step-back followed by a warned week; the case moved').toBeGreaterThan(0)
    expect(p.weeks[at].weekly_km).toBeGreaterThan(p.weeks[at - 1].weekly_km)
  }, 60_000)
})
