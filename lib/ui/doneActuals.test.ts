import { describe, it, expect } from 'vitest'
import { doneActualsLine, linkedRun } from './doneActuals'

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
