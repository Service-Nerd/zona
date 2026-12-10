import { describe, it, expect } from 'vitest'
import { saveSessionEffort } from './sessionEffort'

// A fake Supabase that records what reaches the database: the RPC `upsertCompletion` calls.
function fakeDb(error: { code?: string; message: string } | null = null) {
  const calls: Array<Record<string, unknown>> = []
  const supabase = { rpc: async (_fn: string, args: { p: Record<string, unknown> }) => { calls.push(args.p); return { error } } }
  return { supabase: supabase as never, calls }
}
function fakePost() {
  const posts: Array<{ url: string; body: unknown }> = []
  return { post: async (url: string, body: unknown) => { posts.push({ url, body }) }, posts }
}
const easy = { type: 'easy', label: 'Easy run' }
const tempo = { type: 'quality', label: 'Tempo' }

describe('TODAY-ONE-TAP-EFFORT-01 — saveSessionEffort writes the one effort record', () => {
  it('writes rpe, status and a coaching flag to the session row', async () => {
    const { supabase, calls } = fakeDb(); const { post } = fakePost()
    const r = await saveSessionEffort(supabase, post, { weekN: 3, sessionKey: 'thu', session: easy, status: 'complete', rpe: 4 })
    expect(r.error).toBeNull()
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ week_n: 3, session_day: 'thu', status: 'complete', rpe: 4 })
    expect('coaching_flag' in calls[0]).toBe(true)
  })
  it('a one-tap rating leaves the stored fatigue tag alone (key absent, not null)', async () => {
    const { supabase, calls } = fakeDb(); const { post } = fakePost()
    await saveSessionEffort(supabase, post, { weekN: 3, sessionKey: 'thu', session: easy, rpe: 5 })
    expect('fatigue_tag' in calls[0]).toBe(false)
  })
  it('the session screen can still clear a tag with null', async () => {
    const { supabase, calls } = fakeDb(); const { post } = fakePost()
    await saveSessionEffort(supabase, post, { weekN: 3, sessionKey: 'thu', session: easy, rpe: 5, fatigueTag: null })
    expect(calls[0].fatigue_tag).toBeNull()
  })
  it('RPE 8+ on an easy run asks the plan to adjust; on a tempo it does not', async () => {
    const a = fakeDb(); const pa = fakePost()
    await saveSessionEffort(a.supabase, pa.post, { weekN: 3, sessionKey: 'thu', session: easy, rpe: 8 })
    expect(pa.posts).toEqual([{ url: '/api/adjust-plan', body: { rpe: 8, sessionType: expect.any(String) } }])
    const b = fakeDb(); const pb = fakePost()
    await saveSessionEffort(b.supabase, pb.post, { weekN: 3, sessionKey: 'tue', session: tempo, rpe: 9 })
    expect(pb.posts).toEqual([])
  })
  it('RPE 7 on an easy run does not adjust', async () => {
    const { supabase } = fakeDb(); const { post, posts } = fakePost()
    await saveSessionEffort(supabase, post, { weekN: 3, sessionKey: 'thu', session: easy, rpe: 7 })
    expect(posts).toEqual([])
  })
  it('a Heavy tag asks the plan to adjust', async () => {
    const { supabase } = fakeDb(); const { post, posts } = fakePost()
    await saveSessionEffort(supabase, post, { weekN: 3, sessionKey: 'tue', session: tempo, rpe: 6, fatigueTag: 'Heavy' })
    expect(posts.map(p => p.url)).toEqual(['/api/adjust-plan'])
  })
  it('a failed write is returned, and nothing downstream fires', async () => {
    const { supabase } = fakeDb({ message: 'permission denied' }); const { post, posts } = fakePost()
    const r = await saveSessionEffort(supabase, post, { weekN: 3, sessionKey: 'thu', session: easy, rpe: 9 })
    expect(r.error?.message).toBe('permission denied')
    expect(posts).toEqual([])
  })
})
