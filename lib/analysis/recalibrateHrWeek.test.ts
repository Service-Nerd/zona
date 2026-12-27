// RECAL-HR-WRONG-WEEK-01: a correction re-scores each run against ITS week's session, never week 1's.
import { describe, it, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, updates: [] as [string, unknown, unknown][] }))
vi.mock('@/lib/supabase/getUserFromRequest', () => ({ getUserFromRequest: async () => ({ id: 'u' }) }))
vi.mock('@/lib/strava', async o => ({ ...(await o<object>()), getUserHRZones: async () => ({ zone2Ceiling: 145 }) }))
vi.mock('@/lib/plan', () => ({
  fetchPlanForUser: async () => ({ weeks: [{ n: 1, sessions: { fri: { type: 'easy' } } }, { n: 8, sessions: { fri: { type: 'quality' } } }] }),
}))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (t: string) => {
      let rows = h.tables[t] ?? [], patch: unknown = null
      const q: any = { then: (ok: any) => Promise.resolve({ data: rows, error: null }).then(ok), single: async () => ({ data: rows[0], error: null }) }
      q.select = (c: string) => { rows = rows.map(r => Object.fromEntries(c.split(',').map(k => [k.trim(), r[k.trim()]]))); return q }
      q.update = (p: unknown) => { patch = p; return q }
      q.eq = (_: string, v: unknown) => { if (patch) h.updates.push([t, v, patch]); return q }
      q.is = q.gte = q.order = () => q
      return q
    },
  }),
}))

describe('POST /api/recalibrate-hr', () => {
  const act = { source: 'apple_health', strava_activity_id: null, hr_pct_z1: 10, hr_pct_z2: 70, hr_pct_z3: 15, hr_pct_z4_5: 5, hr_bpm_histogram: null }
  it('scores a week 8 tempo as a tempo, though week 1 had an easy run that day, and leaves a run whose session is gone or changed alone', async () => {
    h.tables = {
      strava_activities: [{ id: 'a1', apple_health_uuid: 'x', ...act }, { id: 'a2', apple_health_uuid: 'y', ...act }, { id: 'a3', apple_health_uuid: 'z', ...act },
        { id: 'a4', apple_health_uuid: 'w', ...act }],
      run_analysis: [
        { id: 'r1', apple_health_uuid: 'x', week_n: 8, session_day: 'fri', session_type: 'quality' },
        { id: 'r2', apple_health_uuid: 'y', week_n: 1, session_day: 'fri' },
        { id: 'r3', apple_health_uuid: 'z', week_n: 5, session_day: 'fri' },
        // Done as a tempo; the plan now says easy that day.
        { id: 'r4', apple_health_uuid: 'w', week_n: 1, session_day: 'fri', session_type: 'quality' },
      ],
      user_settings: [{ strava_refresh_token: null }],
    }
    const { POST } = await import('@/app/api/recalibrate-hr/route')
    await POST(new NextRequest('https://x.test/api/recalibrate-hr', { method: 'POST' }))
    const scored = Object.fromEntries(h.updates.filter(([t]) => t === 'run_analysis').map(([, id, p]) => [id, (p as { hr_in_zone_pct: number }).hr_in_zone_pct]))
    expect(scored).toEqual({ r1: 15, r2: 80 })
    // The split it was scored on goes with it, or the before-run card reads the fresh score as stale.
    expect(h.updates.find(([, id]) => id === 'r1')?.[2]).toMatchObject({ hr_pct_z1: 10, hr_pct_z2: 70, hr_pct_z3: 15, hr_pct_z4_5: 5 })
  })
})
