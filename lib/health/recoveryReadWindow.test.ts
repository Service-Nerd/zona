// HK-RECOVERY-STALE-01 — a capped recovery read must never drop the newest days, or post a cut day as empty.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { recoveryCutoffDay, readNewestFirst, RECOVERY_READ_LIMIT, RECOVERY_READ_MAX_PAGES } from './recoveryReadWindow'

const day = (iso: string) => iso.slice(0, 10)
const at = (d: string, n: number) => Array.from({ length: n }, (_, i) => ({ startDate: `${d}T0${i % 10}:00:00Z` }))

describe('recoveryCutoffDay', () => {
  it('no read filled its cap: nothing is cut', () => {
    expect(recoveryCutoffDay([{ samples: at('2026-12-10', 3), limit: 10 }, { samples: [], limit: 10 }], day)).toBeNull()
  })
  it('a capped read cuts its oldest day and everything before it', () => {
    const hrv = [...at('2026-12-20', 4), ...at('2026-12-21', 4), ...at('2026-12-19', 2)]   // newest first, cap 10
    expect(recoveryCutoffDay([{ samples: hrv, limit: 10 }], day)).toBe('2026-12-19')
  })
  it('the latest boundary across types wins, so every posted day is complete for every type', () => {
    expect(recoveryCutoffDay([
      { samples: [...at('2026-12-15', 5), ...at('2026-12-16', 5)], limit: 10 },
      { samples: [...at('2026-12-18', 5), ...at('2026-12-19', 5)], limit: 10 },
      { samples: at('2026-12-08', 3), limit: 10 },
    ], day)).toBe('2026-12-18')
  })
})

describe('readNewestFirst', () => {
  // A fake HealthKit: `all` newest first; returns up to `limit` samples starting at or before `end`.
  const store = (n: number) => Array.from({ length: n }, (_, i) => ({ startDate: new Date(Date.UTC(2026, 11, 22) - i * 60_000).toISOString(), value: i }))
  // HealthKit's end bound is exclusive.
  const fake = (all: ReturnType<typeof store>) => async (end: string, limit: number) => ({ samples: all.filter(x => Date.parse(x.startDate) < Date.parse(end)).slice(0, limit) })
  const START = '2026-01-01T00:00:00Z'
  it('a read under the cap is complete', async () => {
    const r = await readNewestFirst(fake(store(10)), START, '2026-12-23T00:00:00Z')
    expect(r.samples).toHaveLength(10)
    expect(recoveryCutoffDay([r], day)).toBeNull()
  })
  it('a full page is followed back until a page comes back short: nothing is dropped', async () => {
    const r = await readNewestFirst(fake(store(RECOVERY_READ_LIMIT * 2 + 7)), START, '2026-12-23T00:00:00Z')
    expect(r.samples).toHaveLength(RECOVERY_READ_LIMIT * 2 + 7)
    expect(recoveryCutoffDay([r], day)).toBeNull()
  })
  it('samples sharing the instant a page ends on are all read (the end bound is exclusive)', async () => {
    const t = '2026-12-22T00:00:00.000Z'
    // Page 1 is full and ends inside a pair of samples at instant t: one is on it, the other was cut by the cap.
    const newer = Array.from({ length: RECOVERY_READ_LIMIT - 1 }, (_, i) => ({ startDate: new Date(Date.parse(t) + (RECOVERY_READ_LIMIT - 1 - i) * 1000).toISOString(), value: i }))
    const all = [...newer, { startDate: t, value: -1 }, { startDate: t, value: -2 }, { startDate: '2026-12-21T00:00:00.000Z', value: -3 }]
    const r = await readNewestFirst(fake(all), START, '2026-12-23T00:00:00Z')
    expect(r.samples.map(x => x.value)).toEqual(expect.arrayContaining([-1, -2, -3]))
    expect(r.samples).toHaveLength(all.length)
  })
  it('a full page that reaches the window start is complete, and never pages to an end before the start', async () => {
    const ends: string[] = []
    const all = store(RECOVERY_READ_LIMIT + 50)
    const start = all[RECOVERY_READ_LIMIT - 10].startDate
    const r = await readNewestFirst(async (end, limit) => { ends.push(end); return fake(all)(end, limit) }, start, '2026-12-23T00:00:00Z')
    expect(ends).toHaveLength(1)
    expect(recoveryCutoffDay([r], day)).toBeNull()
  })
  it('past the page limit it reports itself capped, so the cut day is not posted', async () => {
    const r = await readNewestFirst(fake(store(RECOVERY_READ_LIMIT * (RECOVERY_READ_MAX_PAGES + 1))), START, '2026-12-23T00:00:00Z')
    expect(recoveryCutoffDay([r], day)).not.toBeNull()
  })
})

describe('the sync reads newest first and posts only complete days', () => {
  const src = readFileSync('lib/health/clientSync.ts', 'utf8')
  const fn = src.slice(src.indexOf('async function syncRecoverySamples'), src.indexOf('// ─── Helpers'))
  it('every recovery read pages newest first (the defect: oldest first, 100 HRV)', () => {
    const reads = fn.match(/readNewestFirst\(\(end, limit\) => Health\.readSamples\(\{[^}]*\}\), startDate, endDate\)/g) ?? []
    expect(reads).toHaveLength(3)
    for (const r of reads) expect(r).toMatch(/endDate: end, limit, ascending: false/)
    expect(fn.match(/Health\.readSamples\(/g)).toHaveLength(3)
    expect(RECOVERY_READ_LIMIT).toBeGreaterThanOrEqual(1000)
  })
  it('posts only days after the cutoff', () => {
    expect(fn).toMatch(/recoveryCutoffDay\(/)
    expect(fn).toMatch(/samples\.filter\(x => x\.sampleDate > cutoff\)/)
    expect(fn).toMatch(/postSamples\(complete\)/)
  })
})
