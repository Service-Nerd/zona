import { describe, it, expect, vi, beforeEach } from 'vitest'

// BROWSER-PLAN-WRITES-01 — `/api/plan/save`, the browser's one door to `plan_json`. The real route
// runs; only I/O is faked. What matters: it refuses without a user, a plan or a known flow; it
// hands the browser's version to `savePlanForUser` as a compare-and-set when it has one and says
// `unchecked` when it does not; a failed write is a 500, never a silent 200.

const S = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  saveThrows: false,
  calls: [] as Array<{ userId: string; concurrency: Record<string, unknown> }>,
  version: 'v-after' as string | null,
}))

vi.mock('@/lib/supabase/getUserFromRequest', () => ({ getUserFromRequest: async () => S.user }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({}) }))
vi.mock('@/lib/plan', () => ({
  savePlanForUser: async (userId: string, _p: unknown, _s: unknown, concurrency: Record<string, unknown>) => {
    if (S.saveThrows) throw new Error('upsert failed')
    S.calls.push({ userId, concurrency })
    return S.version
  },
  // A later writer's version, which the route must NOT return: it returns what the writer wrote.
  readPlanJson: async () => ({ plan: null, version: 'v-someone-else', error: null }),
}))

import { POST } from '@/app/api/plan/save/route'
import { expectedVersionFor } from '@/lib/supabase/savePlanViaServer'

const PLAN = { meta: { race_name: 'x' }, weeks: [] }
const req = (body: unknown) => ({ json: async () => body }) as never

beforeEach(() => { S.user = { id: 'u1' }; S.saveThrows = false; S.calls = []; S.version = 'v-after' })

describe('BROWSER-PLAN-WRITES-01 — /api/plan/save', () => {
  it('refuses without a signed-in user', async () => {
    S.user = null
    expect((await POST(req({ plan: PLAN, flow: 'modify_accept' }))).status).toBe(401)
    expect(S.calls).toHaveLength(0)
  })

  it('refuses a body that is not a plan, and a flow it does not know', async () => {
    expect((await POST(req({ plan: { weeks: 'no' }, flow: 'modify_accept' }))).status).toBe(422)
    expect((await POST(req({ plan: PLAN, flow: 'anything' }))).status).toBe(422)
    expect(S.calls).toHaveLength(0)
  })

  it('a version in hand becomes a compare-and-set, and the new version comes back', async () => {
    const res = await POST(req({ plan: PLAN, flow: 'modify_accept', expect_version: 'v-before' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, version: 'v-after' })
    expect(S.calls).toEqual([{ userId: 'u1', concurrency: { expect_version: 'v-before' } }])
  })

  it('no version says unchecked, with the flow named', async () => {
    await POST(req({ plan: PLAN, flow: 'handover_seen', expect_version: null }))
    expect(Object.keys(S.calls[0]!.concurrency)).toEqual(['unchecked'])
    expect(String(S.calls[0]!.concurrency.unchecked)).toContain('handover_seen')
  })

  it('a failed write is a 500, not a 200', async () => {
    S.saveThrows = true
    expect((await POST(req({ plan: PLAN, flow: 'wizard_save' }))).status).toBe(500)
  })
})

describe('BROWSER-PLAN-WRITES-01 — which version the browser expects', () => {
  const a = { meta: {}, weeks: [] } as never
  const b = { meta: {}, weeks: [] } as never
  it('only the exact plan object the version belongs to', () => {
    expect(expectedVersionFor({ plan: a, version: 'v1' }, a)).toBe('v1')
    // An equal-looking but different object is a plan that arrived some other way: unknown.
    expect(expectedVersionFor({ plan: a, version: 'v1' }, b)).toBeNull()
    expect(expectedVersionFor(null, a)).toBeNull()
    expect(expectedVersionFor({ plan: a, version: 'v1' }, null)).toBeNull()
  })
})
