// RACE-ESTIMATE-AGE-DRIFT-01: the card shows the runner's own result at its own distance, and its age, never a
// prediction that slows down while nothing happens.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { anchoredSeconds, benchmarkAgeDays, benchmarkSourceLabel } from './benchmarkRaceTimes'

describe('RACE-ESTIMATE-AGE-DRIFT-01', () => {
  const bench = { distance_km: 10, timeSeconds: 49 * 60 }
  it('a 49:00 10K reads 49:00 on the 10K row, at any age', () => {
    const projected = 48 * 60 + 7 // the fixed 10K fraction's projection of a 49:00 10K (RACE-ESTIMATE-ROUNDTRIP-01)
    expect(anchoredSeconds(projected, 10, bench)).toBe(49 * 60)
  })
  it('a half-marathon benchmark entered as 21.1 anchors the 21.0975 row', () => {
    expect(anchoredSeconds(6000, 21.0975, { distance_km: 21.1, timeSeconds: 6300 })).toBe(6300)
  })
  it('other distances keep the projection', () => {
    expect(anchoredSeconds(1400, 5, bench)).toBe(1400)
  })
  it('says how old the result is, and nothing for an undated one', () => {
    const today = new Date(2026, 11, 11)
    expect(benchmarkSourceLabel(benchmarkAgeDays('2026-10-18', today))).toBe('From your benchmark, 7 weeks old')
    expect(benchmarkSourceLabel(benchmarkAgeDays('2026-12-09', today))).toBe('From your benchmark, this week')
    expect(benchmarkSourceLabel(benchmarkAgeDays('2026-12-01', today))).toBe('From your benchmark, 1 week old')
    expect(benchmarkSourceLabel(benchmarkAgeDays(undefined, today))).toBe('From your benchmark')
    expect(benchmarkSourceLabel(benchmarkAgeDays('2027-01-01', today))).toBe('From your benchmark')
  })
  it('the route wires it: state 1 never projects or labels from the discounted VDOT', () => {
    const route = readFileSync('app/api/race-times/route.ts', 'utf8')
    expect(route).not.toContain('projectRaceTimes(discountedVdot)')
    expect(route).not.toContain('buildTarget(discountedVdot')
    expect(route).toContain('anchoredSeconds(r.timeSeconds, r.distanceKm, bench)')
    expect(route).toContain('benchmarkSourceLabel(benchmarkAgeDays(')
  })
})
