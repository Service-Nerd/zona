// MANUAL-UUID-PLAN-SCOPE-01 — a session's manual log is stored under the current plan's week (2026-12-22).
//
// Was `manual-w{n}-{day}`: week 1 Wednesday in a new plan replaced the last plan's week 1 Wednesday
// run (3 rows, one runner). Ingest now scopes the id from the plan. The owner, then the real ingest
// route against in-memory tables, both directions.

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { legacyManualSessionUuid, parseLegacyManualSessionUuid, scopeManualSessionUuid, planWeekSpan, unplacedManualSessionUuid } from './manualSessionUuid'

const WEEKS = [{ n: -1, date: '2026-11-30' }, { n: 1, date: '2026-12-07' }, { n: 2, date: '2026-12-14' }]

describe('the owner', () => {
  it('scopes a session id with the plan\'s date for that week', () => {
    expect(scopeManualSessionUuid('manual-w1-wed', WEEKS)).toBe('manual-w1-wed-2026-12-07')
    expect(scopeManualSessionUuid('manual-w2-sun', WEEKS)).toBe('manual-w2-sun-2026-12-14')
  })
  it('a foundation week (numbered 0 and below) scopes too', () => {
    expect(scopeManualSessionUuid('manual-w-1-mon', WEEKS)).toBe('manual-w-1-mon-2026-11-30')
  })
  it('the same week and day in another plan is another id (the defect)', () => {
    expect(scopeManualSessionUuid('manual-w1-wed', [{ n: 1, date: '2026-09-28' }]))
      .not.toBe(scopeManualSessionUuid('manual-w1-wed', WEEKS))
  })
  it.each([
    ['a week the plan does not have', 'manual-w9-wed', WEEKS],
    ['no plan', 'manual-w1-wed', null],
    ['a malformed week date', 'manual-w1-wed', [{ n: 1, date: '7 Dec' }]],
    ['an off-plan key', 'manual-offplan-1797031141385-f9dw96', WEEKS],
    ['an already-scoped id', 'manual-w1-wed-2026-12-07', WEEKS],
  ])('null for %s', (_, id, weeks) => expect(scopeManualSessionUuid(id, weeks as never)).toBeNull())
  it('parses only unscoped session ids', () => {
    expect(parseLegacyManualSessionUuid(legacyManualSessionUuid(-1, 'mon'))).toEqual({ weekN: -1 })
    expect(parseLegacyManualSessionUuid('manual-w1-wed-2026-12-07')).toBeNull()
    expect(parseLegacyManualSessionUuid('manual-offplan-1-x')).toBeNull()
  })
  it.each([
    ['UTC−5', 'America/New_York', '2026-12-06T15:00:00.000Z', '2026-12-14T05:00:00.000Z'],
    ['UTC+5:30', 'Asia/Kolkata', '2026-12-06T04:30:00.000Z', '2026-12-13T18:30:00.000Z'],
    ['UTC+13', 'Pacific/Auckland', '2026-12-05T21:00:00.000Z', '2026-12-13T11:00:00.000Z'],
    ['no zone reads as UTC', null, '2026-12-06T10:00:00.000Z', '2026-12-14T00:00:00.000Z'],
    ['an unknown zone reads as UTC', 'Mars/Olympus', '2026-12-06T10:00:00.000Z', '2026-12-14T00:00:00.000Z'],
  ])('the plan week spans local Monday midnight (reaching 14h back, for a device east of the stored zone) to the next: %s', (_, tz, fromIso, toIso) => {
    expect(planWeekSpan('2026-12-07', tz)).toEqual({ fromIso, toIso })
  })
  it('a week the clocks change is 167 hours, not 168', () => {
    expect(planWeekSpan('2026-03-23', 'Europe/London')).toEqual({ fromIso: '2026-03-22T10:00:00.000Z', toIso: '2026-03-29T23:00:00.000Z' })
  })
  it('an unplaced log is keyed by its own date, so no plan session can share it', () => {
    expect(unplacedManualSessionUuid('manual-w9-wed', '2026-12-09T05:00:00Z')).toBe('manual-w9-wed-on-2026-12-09')
  })
})

// ── The route, against in-memory strava_activities and plans ─────────────────────────────
type Row = Record<string, any>
const S: { rows: Row[]; plan: Row | null; tz: string | null; user: { id: string }; failWrite: boolean; failPlan: boolean; failTz: boolean; ops: string[] } =
  { rows: [], plan: null, tz: null, user: { id: 'u1' }, failWrite: false, failPlan: false, failTz: false, ops: [] }

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (table: string) => {
      const preds: ((r: Row) => boolean)[] = []
      let mode: 'select' | 'update' | 'delete' = 'select'
      let patch: Row = {}
      const run = () => {
        const hit = S.rows.filter(r => preds.every(p => p(r)))
        if (mode !== 'select' && S.failWrite) return { data: null, error: { message: 'boom' } }
        if (mode === 'delete') { S.rows = S.rows.filter(r => !hit.includes(r)); return { data: null, error: null } }
        if (mode === 'update') {
          if (patch.manual_uuid && hit.length && S.rows.some(r => r.user_id === hit[0].user_id && r.manual_uuid === patch.manual_uuid)) {
            return { data: null, error: { code: '23505', message: 'duplicate key' } }
          }
          for (const r of hit) Object.assign(r, patch)
          return { data: null, error: null }
        }
        return { data: hit, error: null }
      }
      const q: any = {
        select: () => q,
        update: (p: Row) => { mode = 'update'; patch = p; return q },
        delete: () => { mode = 'delete'; return q },
        eq: (k: string, v: unknown) => { preds.push(r => r[k] === v); return q },
        gte: (k: string, v: string) => { preds.push(r => Date.parse(r[k]) >= Date.parse(v)); return q },
        lt: (k: string, v: string) => { preds.push(r => Date.parse(r[k]) < Date.parse(v)); return q },
        maybeSingle: async () => table === 'plans'
          ? (S.failPlan ? { data: null, error: { message: 'timeout' } } : { data: S.plan, error: null })
          : table === 'user_settings'
            ? (S.failTz ? { data: null, error: { message: 'timeout' } } : { data: S.tz ? { timezone: S.tz } : null, error: null })
            : { data: null, error: null },
        then: (res: (x: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
        upsert: async (row: Row) => {
          const i = S.rows.findIndex(r => r.user_id === row.user_id && r.manual_uuid === row.manual_uuid)
          if (i >= 0) S.rows[i] = { ...S.rows[i], ...row }; else S.rows.push({ ...row, created_at: '2026-12-22T12:00:00Z' })
          return { error: null }
        },
      }
      return q
    },
  }),
}))
vi.mock('@/lib/supabase/getUserFromRequest', () => ({ getUserFromRequest: async () => S.user }))
vi.mock('@/lib/ops/recordOpsEvent', () => ({ recordOpsEvent: async (k: string) => { S.ops.push(k) } }))

async function log(manualUuid: string, km: number) {
  const { POST } = await import('@/app/api/health/ingest/route')
  const { NextRequest } = await import('next/server')
  return POST(new NextRequest('https://www.zonna.run/api/health/ingest', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer t' },
    body: JSON.stringify({ source: 'manual', manualUuid, startDate: '2026-12-09T05:00:00Z', distanceMeters: km * 1000, durationSeconds: km * 360 }),
  }))
}
const row = (manual_uuid: string, km: number, start_date: string, created_at = start_date): Row =>
  ({ user_id: 'u1', source: 'manual', manual_uuid, start_date, created_at, distance_m: km * 1000 })

describe('ingest — a session log never replaces another plan\'s run, and never doubles its own', () => {
  beforeEach(() => {
    S.rows = []; S.failWrite = false; S.failPlan = false; S.failTz = false; S.ops = []; S.tz = 'Europe/Berlin'
    S.plan = { weeks: WEEKS }
  })

  it("a new plan's week 1 Wednesday keeps the last plan's week 1 Wednesday run", async () => {
    S.rows.push(row('manual-w1-wed', 8, '2026-10-01T04:00:00Z'))   // the older plan's week 1
    expect((await log('manual-w1-wed', 5)).status).toBe(200)
    expect(S.rows.map(r => [r.manual_uuid, r.distance_m]).sort()).toEqual([['manual-w1-wed', 8000], ['manual-w1-wed-2026-12-07', 5000]])
  })

  it('an edit of a log saved unscoped in this plan\'s week replaces it: one row, not two', async () => {
    S.rows.push(row('manual-w1-wed', 8, '2026-12-09T05:00:00Z'))
    expect((await log('manual-w1-wed', 9)).status).toBe(200)
    expect(S.rows).toHaveLength(1)
    expect(S.rows[0]).toMatchObject({ manual_uuid: 'manual-w1-wed-2026-12-07', distance_m: 9000 })
  })

  it('a second save of the same session is one row', async () => {
    await log('manual-w2-sat', 10)
    await log('manual-w2-sat', 11)
    expect(S.rows).toHaveLength(1)
    expect(S.rows[0]).toMatchObject({ manual_uuid: 'manual-w2-sat-2026-12-14', distance_m: 11000 })
  })

  it('a row the old defect overwrote keeps its first created_at, and is still renamed (review round 11)', async () => {
    S.rows.push(row('manual-w1-wed', 8, '2026-12-09T05:00:00Z', '2026-10-01T04:00:00Z'))
    expect((await log('manual-w1-wed', 9)).status).toBe(200)
    expect(S.rows).toHaveLength(1)
    expect(S.rows[0]).toMatchObject({ manual_uuid: 'manual-w1-wed-2026-12-07', distance_m: 9000 })
  })

  it('a session moved within its week keeps its day key: a row dated on the day it moved to is renamed', async () => {
    S.rows.push(row('manual-w2-sat', 9, '2026-12-16T23:00:00Z'))   // Sat session moved to Thu 17 Dec, Berlin
    await log('manual-w2-sat', 10)
    expect(S.rows).toHaveLength(1)
    expect(S.rows[0]).toMatchObject({ manual_uuid: 'manual-w2-sat-2026-12-14', distance_m: 10000 })
  })

  it('a failed zone read falls back to UTC and still writes (review round 12)', async () => {
    S.failTz = true
    S.rows.push(row('manual-w2-sat', 9, '2026-12-19T05:00:00Z'))
    expect((await log('manual-w2-sat', 10)).status).toBe(200)
    expect(S.rows).toHaveLength(1)
  })

  it("with no zone, a Berlin Monday (dated Sunday in UTC) is still this week's (review round 13)", async () => {
    S.tz = null
    S.rows.push(row('manual-w2-mon', 7, '2026-12-13T23:00:00Z'))
    S.rows.push(row('manual-w2-mon', 8, '2026-12-12T23:00:00Z'))   // Sun 13 Dec, Berlin: a day earlier, another plan's
    await log('manual-w2-mon', 6)
    expect(S.rows.map(r => [r.manual_uuid, r.distance_m]).sort()).toEqual([['manual-w2-mon', 8000], ['manual-w2-mon-2026-12-14', 6000]])
  })

  it('a row stamped at local midnight east of UTC (the day before, in UTC) is renamed', async () => {
    S.rows.push(row('manual-w2-mon', 7, '2026-12-13T23:00:00Z'))   // Mon 14 Dec 00:00 Berlin
    await log('manual-w2-mon', 6)
    expect(S.rows).toHaveLength(1)
    expect(S.rows[0]).toMatchObject({ manual_uuid: 'manual-w2-mon-2026-12-14', distance_m: 6000 })
  })

  it("the same weekday a week earlier is another plan's session, and is left alone", async () => {
    S.rows.push(row('manual-w2-mon', 7, '2026-12-06T23:00:00Z'))   // week 1's Monday, Berlin
    await log('manual-w2-mon', 6)
    expect(S.rows.map(r => r.manual_uuid).sort()).toEqual(['manual-w2-mon', 'manual-w2-mon-2026-12-14'])
  })

  it("the same weekday a week later is another plan's session, and is left alone", async () => {
    S.rows.push(row('manual-w1-wed', 8, '2026-12-16T05:00:00Z'))   // week 2's Wednesday
    await log('manual-w1-wed', 5)
    expect(S.rows.map(r => r.manual_uuid).sort()).toEqual(['manual-w1-wed', 'manual-w1-wed-2026-12-07'])
  })

  it('a scoped row and a stale unscoped copy from this plan: the copy is deleted', async () => {
    S.rows.push(row('manual-w1-wed', 8, '2026-12-09T05:00:00Z'))
    S.rows.push(row('manual-w1-wed-2026-12-07', 9, '2026-12-09T05:00:00Z'))
    await log('manual-w1-wed', 10)
    expect(S.rows).toHaveLength(1)
    expect(S.rows[0]).toMatchObject({ manual_uuid: 'manual-w1-wed-2026-12-07', distance_m: 10000 })
  })

  it('a failed rename refuses the write rather than storing the run twice', async () => {
    S.rows.push(row('manual-w1-wed', 8, '2026-12-09T05:00:00Z'))
    S.failWrite = true
    expect((await log('manual-w1-wed', 9)).status).toBe(500)
    expect(S.ops).toEqual(['health_ingest_failed'])
    expect(S.rows).toEqual([row('manual-w1-wed', 8, '2026-12-09T05:00:00Z')])
  })

  it('a failed plan read refuses with 500 and leaves a trace, not "no such week" (review rounds 10, 13)', async () => {
    S.failPlan = true
    expect((await log('manual-w1-wed', 9)).status).toBe(500)
    expect(S.ops).toEqual(['health_ingest_failed'])
    expect(S.rows).toHaveLength(0)
  })

  it('a week the plan does not have is stored under its own date and recorded, never unscoped (review round 11)', async () => {
    S.rows.push(row('manual-w9-wed', 8, '2026-10-01T04:00:00Z'))
    expect((await log('manual-w9-wed', 5)).status).toBe(200)
    expect(S.ops).toEqual(['manual_log_week_not_in_plan'])
    expect(S.rows.map(r => [r.manual_uuid, r.distance_m]).sort()).toEqual([['manual-w9-wed', 8000], ['manual-w9-wed-on-2026-12-09', 5000]])
  })

  it('an off-plan key is stored as sent, with no plan read needed', async () => {
    S.plan = null
    expect((await log('manual-offplan-1797031141385-f9dw96', 5)).status).toBe(200)
    expect(S.rows[0].manual_uuid).toBe('manual-offplan-1797031141385-f9dw96')
  })
})

describe('the log sheet sends the unscoped id through the owner', () => {
  it('no hand-written `manual-w${…}` id outside the owner', async () => {
    const { execSync } = await import('node:child_process')
    const hits = execSync("git grep -n 'manual-w\\${' -- app components lib", { encoding: 'utf8' }).trim().split('\n')
      .filter(l => l && !l.includes('.test.') && !l.startsWith('lib/health/manualSessionUuid.ts'))
    expect(hits).toEqual([])
    const modal = (await import('node:fs')).readFileSync('components/dashboard/ManualRunModal.tsx', 'utf8')
    expect(modal).toMatch(/manualUuid:\s+legacyManualSessionUuid\(weekN, key\)/)
  })
})
