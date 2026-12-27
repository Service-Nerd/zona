// COHORT-IN-ZONE-WRONG-BAND-01: the before-run card's "in zone" is each run's own prescribed zone, or it is left off.
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { prescribedInZone, type AnalysedRunRow } from './prescribedCohortShare'
import { summariseCohort, type RunRecord } from './runHistory'
import { fetchRunHistory } from '@/lib/supabase/fetchRunHistory'
import { fetchAnalysedRuns } from '@/lib/supabase/fetchAnalysedRuns'
import PreRunBandCard from '@/components/shared/PreRunBandCard'

const SPLIT = { z1: 5, z2: 10, z3: 50, z4_5: 35 }
const STORED = { hr_pct_z1: 5, hr_pct_z2: 10, hr_pct_z3: 50, hr_pct_z4_5: 35 }
const run = (...keys: string[]) =>
  ({ distanceKm: 8, movingTimeSec: 2700, avgHr: 160, hrInZonePct: 10, keys, zoneSplit: SPLIT }) as unknown as RunRecord
const row = (id: string, over: Partial<AnalysedRunRow> = {}): AnalysedRunRow =>
  ({ strava_activity_id: null, apple_health_uuid: id, session_type: 'quality', hr_in_zone_pct: 70, ...STORED, ...over })
const runs = ['a', 'b', 'c'].map(k => run(`h:${k}`))

describe('prescribedInZone', () => {
  it('averages the share of the zone each run was meant to be in, and says how many runs that is', () => {
    const rows = [row('a', { hr_in_zone_pct: 60 }), row('b'), row('c', { hr_in_zone_pct: 81 })]
    expect(prescribedInZone([...runs, run('h:never')], rows, 'quality')).toEqual({ pct: 70, runs: 3 })
  })
  it('leaves it off when a run was another type, has no type, no figure, or was scored on zones since corrected', () => {
    const bads: Partial<AnalysedRunRow>[] = [{ session_type: 'easy' }, { session_type: null }, { hr_in_zone_pct: null },
      { hr_pct_z1: 7 }, { hr_pct_z2: 12 }, { hr_pct_z2: null }, { hr_pct_z3: 48 }, { hr_pct_z4_5: 33 }]
    for (const bad of bads)
      expect(prescribedInZone(runs, [row('a'), row('b'), row('c', bad)], 'quality'), JSON.stringify(bad)).toBeNull()
  })
  it('leaves it off when a run was never analysed or never split', () => {
    expect(prescribedInZone(runs, [row('a'), row('b')], 'quality')).toBeNull()
    const unsplit = { ...run('h:c'), zoneSplit: null }
    expect(prescribedInZone([runs[0], runs[1], unsplit], ['a', 'b', 'c'].map(k => row(k)), 'quality')).toBeNull()
  })
  it('keeps a run whose split differs only by rounding', () => {
    expect(prescribedInZone(runs, [row('a'), row('b'), row('c', { hr_pct_z2: 10.02, hr_pct_z3: 49.98 })], 'quality')?.runs).toBe(3)
  })
  it('counts a genuine 0', () => {
    const zero = runs.map(r => ({ ...r, zoneSplit: { z1: 0, z2: 0, z3: 0, z4_5: 100 } }))
    const rows = ['a', 'b', 'c'].map(k => row(k, { hr_in_zone_pct: 0, hr_pct_z1: 0, hr_pct_z2: 0, hr_pct_z3: 0, hr_pct_z4_5: 100 }))
    expect(prescribedInZone(zero, rows, 'quality')).toEqual({ pct: 0, runs: 3 })
  })
  it('an easy run scored before time under the easy zone counted is not marked down for it', () => {
    const split = { z1: 60, z2: 35, z3: 5, z4_5: 0 }
    const old = ['a', 'b', 'c'].map(k => row(k, { session_type: 'easy', hr_in_zone_pct: 35, hr_pct_z1: 60, hr_pct_z2: 35, hr_pct_z3: 5, hr_pct_z4_5: 0 }))
    expect(prescribedInZone(runs.map(r => ({ ...r, zoneSplit: split })), old, 'easy')).toEqual({ pct: 95, runs: 3 })
  })
  it('counts one run once when two of its copies were analysed', () => {
    expect(prescribedInZone([run('s:1', 'h:a'), run('h:b')], [row('a'), row('x', { strava_activity_id: 1 }), row('b')], 'quality')).toBeNull()
  })
})

const client = (data: unknown, error: unknown = null) => {
  const q: any = { then: (ok: any) => Promise.resolve({ data, error }).then(ok) }
  // Only the columns asked for come back, so a column dropped from a select fails here.
  q.select = (cols: string) => {
    const want = cols.split(',').map(c => c.trim())
    data = (data as Record<string, unknown>[]).map(r => Object.fromEntries(want.map(c => [c, r[c]])))
    return q
  }
  for (const m of ['eq', 'gte', 'order', 'not', 'is']) q[m] = () => q
  return { from: () => q } as any
}
const act = (id: string, day: number) => ({
  start_date: `2026-12-${day}T08:00:00Z`, distance_m: 8000, activity_type: 'Run', sport_type: 'Run', strava_activity_id: 900 + day,
  apple_health_uuid: id, manual_uuid: null, elapsed_time_s: 2700, moving_time_s: 2700, avg_hr: 160, avg_speed: 3,
  hr_in_zone_pct: 10, hr_above_ceiling_pct: 80, hr_below_floor_pct: 10, ...STORED,
})

describe('from the stored rows to the figure', () => {
  it('joins a run to its analysis by either id, so a tempo reads 70% and never the 10% easy share', async () => {
    const history = await fetchRunHistory(client([act('a', 10), act('b', 12), act('c', 14)]), 'u', 365)
    const analysed = await fetchAnalysedRuns(client([row('a'), row('b'), row('other', { strava_activity_id: 914 })]), 'u')
    expect(prescribedInZone(history, analysed, 'quality')).toEqual({ pct: 70, runs: 3 })
    expect(summariseCohort(history)).not.toHaveProperty('avgInZonePct')
  })
  it('a failed read leaves the figure off', async () => {
    expect(await fetchAnalysedRuns(client([row('a')], { message: 'no' }), 'u')).toEqual([])
  })
})

const db = vi.hoisted(() => ({ rows: {} as Record<string, unknown[]> }))
vi.mock('@/lib/supabase/getUserFromRequest', () => ({ getUserFromRequest: async () => ({ id: 'u' }) }))
vi.mock('@/lib/trial', () => ({ getUserTier: async () => 'paid' }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: (t: string) => client(db.rows[t]).from() }) }))

describe('GET /api/coaching/prerun-band, and the card it feeds', () => {
  const ask = async (type: string) => {
    const { GET } = await import('@/app/api/coaching/prerun-band/route')
    const { NextRequest } = await import('next/server')
    const cohort = (await (await GET(new NextRequest(`https://x.test/api?session_type=${type}&distance_km=8`))).json()).cohort
    return renderToStaticMarkup(createElement(PreRunBandCard, { state: 'live', cohort, sessionType: type }))
  }
  it('shows the figure for the type asked about, and heart rate alone for a type it cannot answer for', async () => {
    const days = [10, 12, 14]
    db.rows = { strava_activities: days.map(d => act(`r${d}`, d)), run_analysis: days.map(d => row(`r${d}`)) }
    expect(await ask('quality')).toContain('>160 bpm avg · 70% in zone<')
    expect(await ask('easy')).toContain('>160 bpm avg<')
  })
  it('names how many runs the figure covers when it is not all of them', async () => {
    const days = [10, 12, 14, 16]
    db.rows = { strava_activities: days.map(d => act(`r${d}`, d)), run_analysis: days.slice(1).map(d => row(`r${d}`)) }
    expect(await ask('quality')).toContain('>160 bpm avg · 70% in zone (3 runs)<')
  })
})

it('Today asks again when a two-session day moves on to a session of another type or distance', () => {
  const src = readFileSync('components/dashboard/TodayScreen.tsx', 'utf8')
  const from = src.indexOf('/api/coaching/prerun-band?')
  expect(src.slice(src.indexOf('const PRE_RUN_TYPES'), from), 'the skeleton must clear when there is nothing to ask').toMatch(/setPreRunBand\(null\)\s+setPreRunBandLoading\(false\)/)
  const deps = /\n  \}, \[([^\]]*)\]\)/.exec(src.slice(from))?.[1] ?? ''
  expect(deps.split(',').map(d => d.trim())).toEqual(expect.arrayContaining(['selectedSession?.type', 'selectedSession?.distance']))
})
