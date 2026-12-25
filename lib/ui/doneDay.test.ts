import { describe, it, expect } from 'vitest'
import { doneEffortLine, doneHeroLead, doneKicker, doneRunFacts, doneTitle, nextUp } from './doneDay'

// Real shape of a HealthKit run and its completion.
const run = { id: 'hk-1', source: 'apple_health', apple_health_uuid: 'hk-1', distance: 6021.67, moving_time: 2720, average_heartrate: 112.4, start_date: '2026-12-22T08:51:54+00:00' }
const comp = { apple_health_uuid: 'hk-1', strava_activity_km: 6, avg_hr: null, rpe: 3, fatigue_tag: 'Fine' }
const now = new Date(2026, 11, 23, 18, 46)

describe('TODAY-DONE-STATE-01: the facts', () => {
  it('reads what was measured, and takes heart rate from the run when the completion has none', () => {
    expect(doneRunFacts(comp, [run], 'km')).toMatchObject({ distance: '6km', time: '45:20', pace: '7:32/km', avgHr: 112 })
  })
  it('🔴 nothing measured is null everywhere, never 0', () => {
    expect(doneRunFacts({}, [], 'km')).toEqual({ distance: null, time: null, pace: null, avgHr: null, mins: null, ranOn: null, reported: false })
    expect(doneRunFacts({ avg_hr: 0 }, [], 'km').avgHr).toBeNull()
  })
  it('🔴 a run added on top: the total, without the first run\'s time, pace or pulse', () => {
    expect(doneRunFacts({ ...comp, avg_hr: 112, strava_activity_km: 10 }, [run], 'km')).toMatchObject({ distance: '10km', time: null, pace: null, avgHr: null })
  })
  it('🔴 a treadmill run the device left at nothing: the distance the runner typed', () => {
    const tread = { ...run, distance: 0, reported_distance: 5200, moving_time: 2700 }
    expect(doneRunFacts({ apple_health_uuid: 'hk-1', strava_activity_km: 0 }, [tread], 'km')).toMatchObject({ distance: '5.2km', time: '45:00', pace: null, reported: true })
    // Added runs sit on top of the typed distance: the stored total holds the device's 0, not the 5.2.
    expect(doneRunFacts({ apple_health_uuid: 'hk-1', strava_activity_km: 3, strava_activity_name: '2 efforts · 3.0km' }, [tread], 'km')).toMatchObject({ distance: '8.2km', time: null, reported: true })
    // Entered by hand over the same run: that figure, never the two added together.
    expect(doneRunFacts({ apple_health_uuid: 'hk-1', strava_activity_km: 5.4, strava_activity_name: 'Manual log · 5.4km · 45:00' }, [tread], 'km')).toMatchObject({ distance: '5.4km', time: '45:00', reported: true })
  })
  it('the hero leads with the metric the runner reads, and falls back rather than inventing', () => {
    const f = doneRunFacts(comp, [run], 'km')
    expect(doneHeroLead(f, 'distance')).toBe('6km')
    expect(doneHeroLead(f, 'duration')).toBe('45 min')
    expect(doneHeroLead(doneRunFacts({ strava_activity_km: 5 }, [], 'km'), 'duration')).toBe('5km')
    expect(doneHeroLead(doneRunFacts({}, [], 'km'), 'distance')).toBe('Run')
  })
})

describe('the words', () => {
  it('names the day it was done', () => {
    expect(doneKicker(now, now)).toBe('Done today')
    expect(doneKicker(new Date(run.start_date), now)).toBe('Done Tuesday')
    expect(doneKicker(now, now, 'Skipped')).toBe('Skipped today')
    expect(doneKicker(new Date(run.start_date), now, 'Skipped')).toBe('Skipped Tuesday')
    expect(doneKicker(new Date(2026, 11, 16), now)).toBe('Done 16 Dec')   // the same weekday a week ago is ambiguous
  })
  it('drops the zone instruction from the title and nothing else', () => {
    expect(doneTitle('Easy run — Zone 2')).toBe('Easy run')
    expect(doneTitle('Tempo — Zone 3–4')).toBe('Tempo')
    expect(doneTitle('Easy run + hill strides')).toBe('Easy run + hill strides')
  })
  it('effort shows whichever half exists', () => {
    expect(doneEffortLine(comp)).toBe('3 / 10 · Fine')
    expect(doneEffortLine({ rpe: 6 })).toBe('6 / 10')
    expect(doneEffortLine({})).toBeNull()
  })
})

describe('nextUp', () => {
  const e = (d: number, title: string, settled = false) => ({ date: new Date(2026, 11, d), title, colour: 'c', settled })
  it('is the soonest unsettled session after today', () => {
    expect(nextUp([e(27, 'Long run'), e(23, 'Now'), e(24, 'Easy run — Zone 2')], now)).toEqual({ title: 'Easy run', colour: 'c', when: 'Tomorrow' })
    expect(nextUp([e(24, 'Easy run', true), e(27, 'Long run')], now)?.when).toBe('Sunday')
    expect(nextUp([e(30, 'Long run')], now)?.when).toBe('Wed 30 Dec')   // "Wednesday" would read as today
  })
  it('nothing ahead renders nothing', () => { expect(nextUp([e(22, 'Past')], now)).toBeNull() })
})
