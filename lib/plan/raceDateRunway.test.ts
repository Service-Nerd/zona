import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { raceDateRunway, raceDateRefused, foundationChoiceNeeded, FOUNDATION_DECISIONS } from './raceDateRunway'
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
      expect(o.plan.weeks[0].date).toBe(r.startIso)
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
      expect(o.plan.weeks[0].date).toBe(r.startIso)
    }
    expect(stated).toBeGreaterThan(20)
  })
  it('on a Monday the engine adds a week starting today, and the count includes it', () => {
    // Clock = the coming Monday (derived, never pinned); `check:clock` found this at +30d, which fell on a Monday.
    const monday = parseDateLocal(START)
    const clock = new Date(Date.UTC(monday.getFullYear(), monday.getMonth(), monday.getDate(), 12))
    const planStart = formatDate(nextMonday(monday))
    let stated = 0
    for (const km of [5, 10, 21.1, 42.2]) for (const d of [76, 90, 104]) {
      const race = formatDate(addDays(parseDateLocal(START), d))
      const r = raceDateRunway(km, race, clock)
      if (r.kind !== 'plan') continue
      const o: any = runEngine({ input: input(km, race), tier: 'paid', displayUnits: 'km', planStart, clock } as any)
      if (o.kind !== 'plan') continue
      stated++
      expect(o.plan.weeks.length, `${km} km, race ${race}, from a Monday`).toBe(r.weeks)
      expect(o.plan.weeks[0].date).toBe(r.startIso)
    }
    expect(stated).toBeGreaterThan(5)
  })
  it('counts from the UTC calendar, so a browser either side of midnight names the server\'s Monday', () => {
    // 23:30 on Sunday in a timezone 2h behind UTC is already Monday in UTC.
    const lateSundayWest = new Date(Date.UTC(2027, 0, 4, 1, 30)) // Mon 4 Jan 01:30 UTC
    const r = raceDateRunway(21.1, '2027-04-25', lateSundayWest)
    // The server's day is Monday 4 Jan, so the main plan starts Monday 11 Jan and the engine puts a foundation week in
    // front of it starting 4 Jan (FOUNDATION-AT-DATE-STEP-01). Read from the browser's Sunday it would be 4 Jan with
    // no foundation week and one week fewer, so the WEEK COUNT is what tells the two calendars apart.
    const o: any = runEngine({ input: input(21.1, '2027-04-25'), tier: 'paid', displayUnits: 'km', planStart: '2027-01-11', clock: lateSundayWest } as any)
    expect(o.plan.meta.plan_start).toBe('2027-01-11')
    expect(r.kind === 'plan' && r.weeks).toBe(o.plan.weeks.length)
    expect(r.kind === 'plan' && r.startIso).toBe(o.plan.weeks[0].date)
  })
  it('a date already passed is refused as passed, not as too close', () => {
    const yesterday = formatDate(addDays(UTC_TODAY, -1))
    expect(raceDateRunway(10, yesterday, TODAY).kind).toBe('past')
    expect(raceDateRefused(raceDateRunway(10, yesterday, TODAY))).toBe(true)
    expect(raceDateRefused(raceDateRunway(10, raceIn(90), TODAY))).toBe(false)
  })
  it('FOUNDATION-AT-DATE-STEP-01: a race beyond the cap with a choice gap is `long`, and asks', () => {
    const r = raceDateRunway(10, raceIn(300), TODAY)
    expect(r.kind).toBe('long')
    expect(foundationChoiceNeeded(r)).toBe(true)
    expect(foundationChoiceNeeded(raceDateRunway(10, raceIn(90), TODAY))).toBe(false)
  })
  it('and both answers build exactly what the step said: the start, the gap, and the foundation weeks', () => {
    let long = 0
    for (const km of [5, 10, 21.1, 42.2]) for (const d of [130, 160, 200, 260, 330]) {
      const race = raceIn(d); const r = raceDateRunway(km, race, TODAY)
      if (r.kind !== 'long') continue
      for (const decision of FOUNDATION_DECISIONS) {
        const o: any = runEngine({ input: { ...input(km, race), foundation_decision: decision }, tier: 'paid', displayUnits: 'km', planStart: START, clock: TODAY } as any)
        if (o.kind !== 'plan') continue
        long++
        const f = o.plan.weeks.filter((w: any) => w.n <= 0).length
        expect(o.plan.meta.plan_start, `${km} km, race ${race}`).toBe(r.mainStartIso)
        expect(o.plan.weeks.length - f).toBe(r.mainWeeks)
        expect(f, `${km} km, race ${race}, ${decision}`).toBe(decision === 'add' ? r.foundationWeeks : 0)
        expect(o.plan.weeks[0].date).toBe(decision === 'add' ? r.foundationStartIso : r.mainStartIso)
      }
      expect(r.weeksToStart).toBeGreaterThanOrEqual(4)
    }
    expect(long, 'the arm must reach generated long-runway plans').toBeGreaterThan(20)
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
  it('FOUNDATION-AT-DATE-STEP-01: Continue waits for the foundation answer, and every exit asks it', () => {
    expect(src).toMatch(/&& \(!foundationChoiceNeeded\(raceDateRunway\(distanceKm \?\? 0, raceDate, new Date\(\)\)\) \|\| foundationChoice !== null\)/)
    expect(src).toMatch(/if \(foundationChoiceNeeded\(exitRunway\) && foundationChoice === null\) \{ setAppStep\('race-details'\); return \}/)
  })
  it('an answer the runway no longer needs is cleared and the step shown again (time only shrinks the gap)', () => {
    expect(src).toMatch(/if \(!foundationChoiceNeeded\(exitRunway\) && foundationChoice !== null\) \{ setFoundationChoice\(null\); setAppStep\('race-details'\); return \}/)
  })
  it('a new race date or distance clears the answer, so nothing is ever preselected', () => {
    expect(src).toMatch(/onChange=\{v => \{ setRaceDate\(v\); setFoundationChoice\(null\) \}\}/)
    expect(src).toMatch(/if \(!locked\) setFoundationChoice\(null\); locked \? onUpgrade\?\.\(\) : setDistanceKm\(d\.value\)/)
  })
  it('with the block chosen, the readback names the block\'s start', () => {
    expect(src).toMatch(/foundationChoice === 'add' \? runway\.foundationStartIso : runway\.mainStartIso/)
  })
  it('the answer is sent with the plan request, and only for a choice gap', () => {
    expect(src).toMatch(/foundation_decision:\s+foundationChoiceNeeded\(raceDateRunway\(distanceKm!, raceDate, new Date\(\)\)\) \? foundationChoice \?\? undefined : undefined/)
  })
  it('the two choices render only on a long runway, with nothing preselected', () => {
    const block = src.slice(src.indexOf("{runway?.kind === 'long' && ("), src.indexOf('data-foundation-choice') + 2000)
    expect(block).toContain("active={foundationChoice === 'add'}")
    expect(block).toContain("active={foundationChoice === 'skip'}")
    expect(src).toMatch(/useState<FoundationDecision \| null>\(null\)/)
  })
  it('the post-generation foundation sheet and its follow-up call are gone', () => {
    expect(src).not.toContain('/api/generate-plan/foundation')
    expect(src).not.toContain('foundation_gap_class')
    expect(src).not.toMatch(/<Sheet[^>]*Foundation/)
  })
})
