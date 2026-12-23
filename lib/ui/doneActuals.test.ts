import { describe, it, expect } from 'vitest'
import { linkedRun } from './doneActuals'
import { doneRunFacts } from './doneDay'

const doneActualsLine = (...a: Parameters<typeof doneRunFacts>) => {
  const f = doneRunFacts(...a)
  return [f.distance, f.time, f.pace].filter(Boolean).join(' · ') || null
}

const runs = [
  { apple_health_uuid: 'hk-1', distance: 10230, moving_time: 3494 },
  { strava_activity_id: 987, distance: 5000, moving_time: 0 },
]

describe('TODAY-DONE-ACTUALS-01', () => {
  it('a linked run shows distance, time and pace', () => {
    expect(doneActualsLine({ strava_activity_km: 10.23, apple_health_uuid: 'hk-1' }, runs, 'km')).toBe('10.2km · 58:14 · 5:42/km')
  })
  it('pace follows the runner\'s units', () => {
    expect(doneActualsLine({ strava_activity_km: 10.23, apple_health_uuid: 'hk-1' }, runs, 'mi')).toBe('6.4mi · 58:14 · 9:10/mi')
  })
  it('links by Strava id across number and string', () => {
    expect(linkedRun({ strava_activity_id: '987' }, runs)).toBe(runs[1])
  })
  it('a zero moving time is absent, not 0:00, and gives no pace', () => {
    expect(doneActualsLine({ strava_activity_km: 5, strava_activity_id: 987 }, runs, 'km')).toBe('5km')
  })
  it('a manual log with only a distance shows the distance', () => {
    expect(doneActualsLine({ strava_activity_km: 6.4 }, runs, 'km')).toBe('6.4km')
  })
  it('falls back to the run\'s own distance when the completion has none', () => {
    expect(doneActualsLine({ apple_health_uuid: 'hk-1' }, runs, 'km')).toBe('10.2km · 58:14 · 5:42/km')
  })
  it('nothing known renders nothing', () => {
    expect(doneActualsLine({}, runs, 'km')).toBeNull()
    expect(doneActualsLine(undefined, undefined, 'km')).toBeNull()
  })
})

// 🔴 The SHAPES THE LOADER ACTUALLY PRODUCES (DashboardClient): a Strava-API run's Strava id is `id`, with no
// `strava_activity_id`; a HealthKit run's `id` is its uuid. The fixtures above invented a field the loader never writes.
describe('linkedRun against the loader\'s real run shapes', () => {
  const stravaApiRun = { id: 13377331, distance: 10200, moving_time: 3494, name: 'Canal loop' }
  const hkRun = { id: 'hk-1', source: 'apple_health', apple_health_uuid: 'hk-1', distance: 8000, moving_time: 2880 }
  it('finds a Strava-API run by its id', () => {
    expect(linkedRun({ strava_activity_id: 13377331 }, [hkRun, stravaApiRun])).toBe(stravaApiRun)
    expect(doneActualsLine({ strava_activity_km: 10.2, strava_activity_id: '13377331' }, [stravaApiRun], 'km')).toBe('10.2km · 58:14 · 5:43/km')
  })
  it('never reads a HealthKit uuid as a Strava id', () => {
    expect(linkedRun({ strava_activity_id: 'hk-1' }, [hkRun])).toBeNull()
  })
})

describe('the done line and the run card agree', () => {
  it('works pace from the measured distance, not the rounded stored km', () => {
    const run = { id: 13377331, distance: 11420, moving_time: 5530 }
    // 5530 s over 11.42 km is 8:04/km; over the stored 11.4 it would be 8:05/km.
    expect(doneActualsLine({ strava_activity_km: 11.4, strava_activity_id: 13377331 }, [run], 'km')).toBe('11.4km · 1:32:10 · 8:04/km')
  })
  it('falls back to the stored km when the run has no measured distance', () => {
    const run = { id: 'hk-2', source: 'apple_health', apple_health_uuid: 'hk-2', distance: 0, moving_time: 1800 }
    expect(doneActualsLine({ strava_activity_km: 5, apple_health_uuid: 'hk-2' }, [run], 'km')).toBe('5km · 30:00 · 6:00/km')
  })
})
