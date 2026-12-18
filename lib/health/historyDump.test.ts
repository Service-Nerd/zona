import { describe, it, expect } from 'vitest'
import { summariseHr } from './historyDump'

describe('HK-HISTORY-DUMP-01 summariseHr', () => {
  it('weights each sample by the time it holds, capped at 30 s', () => {
    const t = (s: number) => new Date(Date.UTC(2025, 0, 1, 8, 0, s)).toISOString()
    // 140 bpm held 10 s, 160 bpm held 60 s but capped to 30 s, then end.
    const r = summariseHr([{ value: 140, startDate: t(0) }, { value: 160, startDate: t(10) }], t(70))
    expect(r.hist).toEqual({ '140': 10, '160': 30 })
    expect(r.avg).toBe(Math.round((140 * 10 + 160 * 30) / 40))
    expect(r.max).toBe(160)
  })
  it('returns nulls for a run with no heart rate', () => {
    expect(summariseHr([], '2025-01-01T09:00:00Z')).toEqual({ avg: null, max: null, hist: null })
  })
})

import { nightKey, unionMinutes } from './historyDump'

describe('HK-HISTORY-DUMP-01 sleep', () => {
  it('puts the evening and the early-morning halves of one night on the same night', () => {
    const evening = new Date(2025, 2, 10, 22, 30).toISOString()
    const morning = new Date(2025, 2, 11, 6, 0).toISOString()
    expect(nightKey(evening)).toBe(nightKey(morning))
    expect(nightKey(evening)).toBe('2025-03-10')
  })
  it('counts two overlapping sources once', () => {
    const h = (x: number) => x * 3600_000
    expect(unionMinutes([[h(0), h(8)], [h(1), h(7)]])).toBe(480)
    expect(unionMinutes([[h(0), h(2)], [h(3), h(4)]])).toBe(180)
  })
})
