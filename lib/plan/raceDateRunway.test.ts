import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { raceDateRunway, raceDateRefused } from './raceDateRunway'
import { cohortGrid } from './cohortGrid'
import { formatDate, nextMonday, addDays, parseDateLocal } from './length'
import { validatePrepTime } from './inputs'
import { runEngine } from './engine'
import type { GeneratorInput } from '@/types/plan'

// SHORT-RUNWAY-HANDLING-01 (Design Board 2026-12-11). Dates are derived from today, never pinned.
const TODAY = new Date()
const UTC_TODAY = new Date(TODAY.getUTCFullYear(), TODAY.getUTCMonth(), TODAY.getUTCDate())
const START = formatDate(nextMonday(UTC_TODAY))
const raceIn = (days: number) => formatDate(addDays(parseDateLocal(START), days))
const input = (km: number, race: string): GeneratorInput => ({
  athlete_name: 'X', age: 35, race_name: 'R', primary_metric: 'distance', race_distance_km: km, race_date: race,
  goal: 'finish', resting_hr: 55, max_hr: 185, current_weekly_km: 40, longest_recent_run_km: 16,
  user_declared_level: 'intermediate', recent_quality_training: 'occasional', hard_session_relationship: 'neutral',
  training_age: '2-5yr', days_available: 5, days_cannot_train: [], injury_history: [], max_weekday_mins: 75, terrain: 'mixed',
} as unknown as GeneratorInput)

describe('the refusal agrees with §44 to the day', () => {
  it('too_close exactly where validatePrepTime blocks a non-returner, at every distance', () => {
    for (const km of [5, 10, 21.1, 42.2]) for (let d = 7; d <= 120; d++) {
      const race = raceIn(d)
      const blocked = validatePrepTime(input(km, race), START).status === 'block'
      expect(raceDateRunway(km, race, TODAY).kind === 'too_close', `${km} km, race ${race}`).toBe(blocked)
    }
  })
  it('and the earliest date it offers is the first date §44 does not block', () => {
    for (const km of [5, 10, 21.1, 42.2]) {
      const r = raceDateRunway(km, raceIn(7), TODAY)
      if (r.kind !== 'too_close') throw new Error('expected too_close')
      expect(validatePrepTime(input(km, r.earliestRaceIso), START).status).not.toBe('block')
      const dayBefore = formatDate(addDays(parseDateLocal(r.earliestRaceIso), -1))
      expect(validatePrepTime(input(km, dayBefore), START).status).toBe('block')
    }
  })
})

describe('the weeks shown are the plan the runner gets', () => {
  it('when stated, the count and start equal the generated plan', () => {
    let stated = 0
    for (const km of [10, 21.1, 42.2]) for (const d of [76, 90, 104, 118, 134]) {
      const race = raceIn(d)
      const r = raceDateRunway(km, race, TODAY)
      if (r.kind !== 'plan') continue
      const o: any = runEngine({ input: input(km, race), tier: 'paid', displayUnits: 'km', planStart: START, clock: TODAY } as any)
      if (o.kind !== 'plan') continue
      stated++
      expect(o.plan.weeks.length, `${km} km, race ${race}`).toBe(r.weeks)
      expect(o.plan.meta.plan_start).toBe(r.startIso)
    }
    expect(stated, 'the arm must reach generated plans').toBeGreaterThan(5)
  })
  it('and across varied runners, since the step speaks before level, volume, goal or injuries are known', () => {
    let stated = 0
    for (const x of (cohortGrid() as any[]).filter((_, i) => i % 1009 === 0)) for (const d of [69, 97, 125]) {
      const race = raceIn(d); const r = raceDateRunway(x.race_distance_km, race, TODAY)
      if (r.kind !== 'plan') continue
      const o: any = runEngine({ input: { ...x, race_date: race }, tier: 'paid', displayUnits: 'km', planStart: START, clock: TODAY } as any)
      if (o.kind !== 'plan') continue
      stated++
      expect(o.plan.weeks.length, `${x.race_distance_km} km, race ${race}`).toBe(r.weeks)
      expect(o.plan.meta.plan_start).toBe(r.startIso)
    }
    expect(stated).toBeGreaterThan(20)
  })
  it('counts from the UTC calendar, so a browser either side of midnight names the server\'s Monday', () => {
    // 23:30 on Sunday in a timezone 2h behind UTC is already Monday in UTC.
    const lateSundayWest = new Date(Date.UTC(2027, 0, 4, 1, 30)) // Mon 4 Jan 01:30 UTC
    const r = raceDateRunway(21.1, '2027-04-25', lateSundayWest)
    expect(r.kind === 'plan' && r.startIso).toBe('2027-01-11')
  })
  it('a date already passed is refused as passed, not as too close', () => {
    const yesterday = formatDate(addDays(UTC_TODAY, -1))
    expect(raceDateRunway(10, yesterday, TODAY).kind).toBe('past')
    expect(raceDateRefused(raceDateRunway(10, yesterday, TODAY))).toBe(true)
    expect(raceDateRefused(raceDateRunway(10, raceIn(90), TODAY))).toBe(false)
  })
  it('a race beyond the plan cap states nothing rather than a number that would be wrong', () => {
    expect(raceDateRunway(10, raceIn(300), TODAY).kind).toBe('unstated')
  })
  it('no distance or no date states nothing', () => {
    expect(raceDateRunway(0, raceIn(90), TODAY).kind).toBe('unstated')
    expect(raceDateRunway(21.1, '', TODAY).kind).toBe('unstated')
  })
})

describe('the wizard wires it', () => {
  const src = readFileSync('app/dashboard/GeneratePlanScreen.tsx', 'utf8').replace(/^[ \t]*\/\/.*$/gm, '')
  it('Continue is refused on the race-details step when the race is refused', () => {
    expect(src).toMatch(/case 'race-details':\s+return raceDate !== '' && !raceDateRefused\(raceDateRunway\(distanceKm \?\? 0, raceDate, new Date\(\)\)\)/)
  })
  it('and submit sends a restored draft back to the step (every exit is gated)', () => {
    expect(src).toMatch(/if \(raceDateRefused\(raceDateRunway\(distanceKm \?\? 0, raceDate, new Date\(\)\)\)\) \{ setAppStep\('race-details'\); return \}/)
  })
  it('the readback renders the weeks and the refusal as an alert', () => {
    expect(src).toMatch(/<FieldReadback alert=\{!!runway && raceDateRefused\(runway\)\}>/)
    expect(src).toMatch(/\{runway\.weeks\} weeks of training from/)
  })
})
