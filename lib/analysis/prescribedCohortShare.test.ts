// COHORT-IN-ZONE-WRONG-BAND-01: the before-run card's "in zone" is each run's own prescribed zone, or it is left off.
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { prescribedInZone as inZone } from './prescribedCohortShare'
import { typedRuns, type AnalysedRunRow } from './typedRuns'
import { summariseCohort, type RunRecord } from './runHistory'
import { fetchRunHistory } from '@/lib/supabase/fetchRunHistory'
import { fetchAnalysedRuns } from '@/lib/supabase/fetchAnalysedRuns'
import type { Plan } from '@/types/plan'
import PreRunBandCard from '@/components/shared/PreRunBandCard'

const SPLIT = { z1: 5, z2: 10, z3: 50, z4_5: 35 }
const STORED = { hr_pct_z1: 5, hr_pct_z2: 10, hr_pct_z3: 50, hr_pct_z4_5: 35 }
const run = (...keys: string[]) =>
  ({ startDate: new Date('2026-12-15T08:00:00Z'), distanceKm: 8, movingTimeSec: 2700, avgHr: 160, hrInZonePct: 10, keys, zoneSplit: SPLIT }) as unknown as RunRecord
const row = (id: string, over: Partial<AnalysedRunRow> = {}): AnalysedRunRow =>
  ({ strava_activity_id: null, apple_health_uuid: id, session_type: 'quality', week_n: 1, session_day: 'tue',
    created_at: '2026-12-15T09:00:00+00:00', superseded_at: null, hr_in_zone_pct: 70, ...STORED, ...over })
/** A plan whose week 1 (from `date`) has this on Tuesday. */
const plan = (tue: Record<string, unknown>, date = '2026-12-14') => ({ weeks: [{ n: 1, date, sessions: { tue } }] }) as unknown as Plan
const prescribedInZone = (rs: RunRecord[], rows: AnalysedRunRow[], role: string) =>
  inZone(typedRuns(rs, rows, [], { live: plan({ type: role }), archived: [] }).filter(t => t.role === role))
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
  it('takes no figure from a run analysed before types were recorded, though its role is known', () => {
    const rows = ['a', 'b', 'c'].map(k => row(k, { session_type: null }))
    expect(typedRuns(runs, rows, [], { live: plan({ type: 'quality' }), archived: [] })).toHaveLength(3)
    expect(prescribedInZone(runs, rows, 'quality')).toBeNull()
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
  q.maybeSingle = async () => ({ data: (data as unknown[])?.[0] ?? null, error })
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
    expect(prescribedInZone(history, analysed!, 'quality')).toEqual({ pct: 70, runs: 3 })
    expect(summariseCohort(history)).not.toHaveProperty('avgInZonePct')
  })
  it('a failed read is not "no analyses"', async () => {
    expect(await fetchAnalysedRuns(client([row('a')], { message: 'no' }), 'u')).toBeNull()
  })
})

const db = vi.hoisted(() => ({ rows: {} as Record<string, unknown[]>, fail: '' }))
vi.mock('@/lib/supabase/getUserFromRequest', () => ({ getUserFromRequest: async () => ({ id: 'u' }) }))
vi.mock('@/lib/trial', () => ({ getUserTier: async () => 'paid' }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: (t: string) => client(db.rows[t], db.fail === t ? { message: 'no' } : null).from() }) }))

const ask = async (type: string) => {
  const { GET } = await import('@/app/api/coaching/prerun-band/route')
  const { NextRequest } = await import('next/server')
  const cohort = (await (await GET(new NextRequest(`https://x.test/api?session_type=${type}&distance_km=8`))).json()).cohort
  return cohort && renderToStaticMarkup(createElement(PreRunBandCard, { state: 'live', cohort, sessionType: type }))
}
describe('GET /api/coaching/prerun-band, and the card it feeds', () => {
  // Read against today, so the runs stay inside the year window whenever this is run.
  const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()
  const recent = (id: string, n: number, hr = 160) => ({ ...act(id, 10), strava_activity_id: null, start_date: day(n), avg_hr: hr })
  const seed = (acts: unknown[], rows: unknown[], live: unknown = null, archived: unknown[] = [], completions: unknown[] = []) => {
    db.rows = { strava_activities: acts, run_analysis: rows, plans: live ? [{ plan_json: live, updated_at: day(0) }] : [], plan_archive: archived, session_completions: completions }
  }
  it('shows the figure for the runs of the type asked about, and no card for a type with too few', async () => {
    seed([2, 4, 6].map(d => recent(`r${d}`, d)), [2, 4, 6].map(d => row(`r${d}`)))
    expect(await ask('quality')).toContain('>160 bpm avg · 70% in zone<')
    expect(await ask('easy')).toBeNull()
  })
  it('leaves runs of another type, and runs of no known type, out of the count and the heart rate', async () => {
    seed([...[2, 4, 6].map(d => recent(`r${d}`, d)), recent('easy', 8, 120), recent('unlinked', 10, 120)],
      [...[2, 4, 6].map(d => row(`r${d}`)), row('easy', { session_type: 'easy' })])
    const html = await ask('quality')
    expect(html).toContain('Last 3 similar')
    expect(html).toContain('>160 bpm avg')
  })
  it('names how many runs the in-zone figure covers when it is not all of them', async () => {
    seed([2, 4, 6, 8].map(d => recent(`r${d}`, d)), [2, 4, 6, 8].map(d => row(`r${d}`, d === 2 ? { hr_in_zone_pct: null } : {})))
    expect(await ask('quality')).toContain('>160 bpm avg · 70% in zone (3 runs)<')
  })
  it('counts runs linked by a runner who had no analysis then', async () => {
    const monday = { weeks: [{ n: 1, date: day(7).slice(0, 10), sessions: { tue: { type: 'easy' } } }] }
    seed([2, 4, 6].map(d => recent(`r${d}`, d)), [], monday, [], [2, 4, 6].map(d => row(`r${d}`, { session_type: undefined })))
    expect(await ask('easy')).toContain('Last 3 similar easy runs')
  })
  it('shows no card when the analyses cannot be read, though completions could name the runs', async () => {
    const monday = { weeks: [{ n: 1, date: day(7).slice(0, 10), sessions: { tue: { type: 'easy' } } }] }
    seed([2, 4, 6].map(d => recent(`r${d}`, d)), [], monday, [], [2, 4, 6].map(d => row(`r${d}`)))
    db.fail = 'run_analysis'
    try { expect(await ask('easy')).toBeNull() } finally { db.fail = '' }
  })
  it('looks back a year when only hand logs make up the 30', async () => {
    const logs = Array.from({ length: 28 }, (_, i) => ({ ...recent('x', i + 1), apple_health_uuid: null, manual_uuid: `m${i}` }))
    const days = [40, 50, 200, 210]
    seed([...logs, ...days.map(d => recent(`r${d}`, d))], days.map(d => row(`r${d}`)))
    expect(await ask('quality')).toContain('Last 4 similar')
  })
  it('leaves last winter out for a runner with 30 runs in the last six months', async () => {
    const days = [...Array.from({ length: 30 }, (_, i) => i + 1), 200]
    seed(days.map(d => recent(`r${d}`, d)), days.map(d => row(`r${d}`)))
    expect(await ask('quality')).toContain('Last 30 similar')
  })
  it('counts long runs as long runs, on the live plan and on a replaced one', async () => {
    const weekOf = (n: number) => day(n + 2).slice(0, 10)
    const long = { type: 'easy', role: 'long_run' }
    const live = { weeks: [2, 9].map((d, i) => ({ n: i + 1, date: weekOf(d), sessions: { sun: long } })) }
    const old = { weeks: [{ n: 1, date: weekOf(40), sessions: { sun: long } }] }
    const stamped = (id: string, week_n: number, n: number, over = {}) => row(id, { session_type: 'easy', week_n, session_day: 'sun', created_at: day(n), ...over })
    seed([recent('l1', 2), recent('l2', 9), recent('l3', 40)],
      [stamped('l1', 1, 2), stamped('l2', 2, 9), stamped('l3', 1, 40, { superseded_at: day(20) })], live, [{ archived_at: day(20), plan_json: old }])
    expect(await ask('long')).toContain('Last 3 similar long runs')
    expect(await ask('easy')).toBeNull()
  })
})

it('Today asks again when a two-session day moves on to a session of another role or distance, by role and never the raw type', () => {
  const src = readFileSync('components/dashboard/TodayScreen.tsx', 'utf8')
  const from = src.indexOf('/api/coaching/prerun-band?')
  expect(src.slice(src.indexOf('const PRE_RUN_TYPES'), from), 'the skeleton must clear when there is nothing to ask').toMatch(/setPreRunBand\(null\)\s+setPreRunBandLoading\(false\)/)
  const deps = /\n  \}, \[([^\]]*)\]\)/.exec(src.slice(from))?.[1] ?? ''
  expect(deps.split(',').map(d => d.trim())).toEqual(expect.arrayContaining(['preRunRole', 'selectedSession?.distance']))
  expect(src).toMatch(/const preRunRole = selectedSession \? coachingSessionType\(selectedSession\)/)
  expect(src.slice(src.indexOf('const PRE_RUN_TYPES'), from)).toMatch(/PRE_RUN_TYPES\.has\(preRunRole\)[\s\S]*session_type: preRunRole/)
  expect(src).toMatch(/<PreRunBandCard state="live" [^>]*sessionType=\{preRunRole\}/)
})
