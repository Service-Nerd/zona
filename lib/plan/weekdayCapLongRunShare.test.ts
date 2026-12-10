// LR-SHARE-WEEKDAY-CAP-01 (Coaching Board 2026-12-10): the weekday-limit note said "the sessions and their balance
// don't [move]". The long run is race-anchored, so when the cap cuts the week it carries MORE of it. The note now says
// so; this holds it true on the case it was filed from, against the same runner with no weekday limit.
import { describe, it, expect } from 'vitest'
import { runEngine } from './engine'
import { slowGoalDates } from './slowGoalGrid'
import { isLongRun } from './sessionRole'
import { sessionKmSelfPaced } from './sessionDistance'

const { planStart, benchmarkDate } = slowGoalDates()
const raceDate = (() => { const d = new Date(`${planStart}T12:00:00`); d.setDate(d.getDate() + 7 * 19 + 5); return d.toISOString().slice(0, 10) })()
const input = (max_weekday_mins?: number) => ({
  athlete_name: 'Runner', age: 44, goal: 'time_target', target_time: '4:00:00', race_name: 'London Marathon',
  race_distance_km: 42.2, race_date: raceDate, terrain: 'road', days_available: 4, days_cannot_train: ['mon', 'wed', 'sat'],
  preferred_long_run_day: 'sun', current_weekly_km: 35, longest_recent_run_km: 16, max_hr: 183, max_hr_source: 'observed',
  resting_hr: 51, training_age: '2-5yr', recent_quality_training: 'occasional', hard_session_relationship: 'love',
  benchmark: { type: 'race', distance_km: 10, time: '51:40', benchmark_date: benchmarkDate },
  ...(max_weekday_mins ? { max_weekday_mins } : {}),
})
const plan = (i: object) => { const o: any = runEngine({ input: i, tier: 'paid', planStart, displayUnits: 'km' } as any); return o.plan ?? o.body?.plan ?? o.body }
const peakShare = (p: any) => {
  let best = 0, share = 0
  for (const w of p.weeks) {
    if (w.n < 1 || w.phase === 'taper' || w.type === 'race' || w.type === 'deload' || w.weekly_km <= best) continue
    best = w.weekly_km
    const lr = Object.values(w.sessions ?? {}).filter((s: any) => s && isLongRun(s)).reduce((a: number, s: any) => Math.max(a, sessionKmSelfPaced(s) ?? 0), 0)
    share = lr / w.weekly_km
  }
  return share
}

describe('LR-SHARE-WEEKDAY-CAP-01: the weekday-limit note tells the truth about the long run', () => {
  it('says the long run carries more of each week, and it does', () => {
    const capped = plan(input(60)), free = plan(input())
    const note: string = capped.meta.volume_shortfall_note ?? ''
    expect(note, 'the note did not fire; the test would prove nothing').toMatch(/^Your weekday limit/)
    expect(note).toContain('So your long run carries more of each week.')
    expect(note).not.toMatch(/balance/)
    expect(peakShare(capped)).toBeGreaterThan(peakShare(free))
  }, 60_000)
})
