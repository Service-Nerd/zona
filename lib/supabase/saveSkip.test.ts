import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { saveSkip } from './completions'
import { saveSessionEffort } from './sessionEffort'

// SKIP-OVER-DONE-01. One table with the live unique key, honouring the filters the write actually sends.
type Row = Record<string, unknown>
function db(rows: Row[], opts: { user?: string | null; beforeInsert?: (rows: Row[]) => void; updateError?: string; insertError?: string } = {}) {
  const live = (a: Row, b: Row) => ['user_id', 'week_n', 'session_day'].every(k => a[k] === b[k]) && a.superseded_at == null && b.superseded_at == null
  const from = () => ({
    update: (patch: Row) => {
      const tests: ((r: Row) => boolean)[] = []
      const q = {
        eq: (k: string, v: unknown) => { tests.push(r => r[k] === v); return q },
        neq: (k: string, v: unknown) => { tests.push(r => r[k] !== v); return q },
        is: (k: string, v: unknown) => { tests.push(r => (r[k] ?? null) === v); return q },
        select: async () => {
          if (opts.updateError) return { data: null, error: { message: opts.updateError } }
          const hit = rows.filter(r => tests.every(t => t(r))); hit.forEach(r => Object.assign(r, patch))
          return { data: hit, error: null }
        },
      }
      return q
    },
    insert: async (row: Row) => {
      opts.beforeInsert?.(rows)
      if (opts.insertError) return { error: { code: '42501', message: opts.insertError } }
      if (rows.some(r => live(r, row))) return { error: { code: '23505', message: 'session_completions_live_key' } }
      rows.push({ ...row }); return { error: null }
    },
  })
  const rpc = async (_: string, { p }: { p: Row }) => {
    const mine = { user_id: 'me', ...p }; const at = rows.find(r => live(r, mine))
    if (at) Object.assign(at, p); else rows.push(mine)
    return { error: null }
  }
  const user = opts.user === undefined ? 'me' : opts.user
  return { from, rpc, auth: { getUser: async () => ({ data: { user: user && { id: user } } }) } } as never
}
const at = { user_id: 'me', week_n: 2, session_day: 'wed' }
const skip = { week_n: 2, session_day: 'wed', skip_reason: 'Life got busy', apple_health_uuid: null, avg_hr: null }
const done = () => ({ ...at, status: 'complete', apple_health_uuid: 'run', avg_hr: 140, rpe: 4 })

describe('saveSkip', () => {
  it('🔴 a completed session is left exactly as it was', async () => {
    const rows = [done()]
    expect(await saveSkip(db(rows), skip)).toEqual({ outcome: 'already_done', error: null })
    expect(rows).toEqual([done()])
  })
  it('🔴 a run that links between the two writes still wins', async () => {
    const rows: Row[] = []
    expect((await saveSkip(db(rows, { beforeInsert: r => r.push(done()) }), skip)).outcome).toBe('already_done')
    expect(rows).toEqual([done()])
  })
  it('an open session is skipped, and a skipped one takes its reason', async () => {
    const rows: Row[] = []
    expect((await saveSkip(db(rows), { ...skip, skip_reason: null })).outcome).toBe('skipped')
    expect((await saveSkip(db(rows), skip)).outcome).toBe('skipped')
    expect(rows).toHaveLength(1); expect(rows[0]).toMatchObject({ ...at, status: 'skipped', skip_reason: 'Life got busy' })
    expect(rows[0].updated_at, "the server's clock, never the phone's").toBe('now')
  })
  it('a skip saved on another device meanwhile is not mistaken for a run', async () => {
    const rows: Row[] = []
    expect((await saveSkip(db(rows, { beforeInsert: r => r.push({ ...at, status: 'skipped' }) }), skip)).outcome).toBe('skipped')
    expect(rows).toHaveLength(1); expect(rows[0].skip_reason).toBe('Life got busy')
  })
  it('🔴 only this runner, this session, this plan', async () => {
    const others = () => [
      { ...at, status: 'skipped', superseded_at: '2026-10-01' }, { ...at, user_id: 'them', status: 'skipped' },
      { ...at, week_n: 3, status: 'skipped' }, { ...at, session_day: 'fri', status: 'skipped' },
    ]
    const rows: Row[] = others()
    expect((await saveSkip(db(rows), skip)).outcome).toBe('skipped')
    expect(rows.slice(0, 4)).toEqual(others()); expect(rows).toHaveLength(5)
  })
  it('a failure is an error, never "already done"', async () => {
    for (const o of [{ user: null }, { updateError: 'offline' }, { insertError: 'denied' }]) {
      const r = await saveSkip(db([], o), skip)
      expect(r.outcome).toBeNull(); expect(r.error).toBeInstanceOf(Error)
    }
  })
})

describe('the ways a skip reaches the database', () => {
  const rate = (rows: Row[]) => saveSessionEffort(db(rows), async () => {}, { weekN: 2, sessionKey: 'wed', session: { type: 'easy' }, status: 'skipped', rpe: 6 })
  it('🔴 rating from a screen that still says skipped keeps a done session done, and keeps the rating', async () => {
    const rows = [done()]
    expect((await rate(rows)).error).toBeNull()
    expect(rows[0]).toMatchObject({ status: 'complete', apple_health_uuid: 'run', rpe: 6 })
  })
  it('rating a skipped session leaves it skipped, with its reason and tag', async () => {
    const rows: Row[] = [{ ...at, status: 'skipped', skip_reason: 'Too tired', fatigue_tag: 'Heavy' }]
    await rate(rows)
    expect(rows[0]).toMatchObject({ status: 'skipped', skip_reason: 'Too tired', fatigue_tag: 'Heavy', rpe: 6 })
  })
  it('🔴 a refused skip closes the session screen and never reaches the plan', () => {
    const src = readFileSync('components/dashboard/SessionPopupInner.tsx', 'utf8')
    const calls = src.split('await saveSkip(').slice(1)
    expect(calls).toHaveLength(2)
    for (const c of calls) {
      const stop = c.indexOf("if (outcome === 'already_done') { closeAsDone(); return }")
      expect(stop).toBeGreaterThan(-1); expect(stop).toBeLessThan(400)
    }
    expect(src, 'a runner who left is not pulled back').toContain('function closeAsDone() { onSaved?.(); if (onScreen.current) onClose() }')
    expect(src).toContain('return () => { onScreen.current = false }')
    expect(calls[1].indexOf("'/api/adjust-plan'")).toBeGreaterThan(calls[1].indexOf("if (outcome === 'skipped')"))
  })
})
