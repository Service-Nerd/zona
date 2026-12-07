import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  UNMATCHED_PROMPT, pickPromptTarget, decidePromptDelivery, sendUnmatchedPrompt, unmatchedPromptUrl, runUrlPattern, promptWasPushed, tooOldToPrompt,
} from './unmatchedPrompt'

vi.mock('@/lib/webpush', () => ({ notifyUser: vi.fn(async () => {}) }))
vi.mock('@/lib/ops/recordOpsEvent', () => ({ recordOpsEvent: vi.fn(async () => {}) }))

// Week starting Monday 2026-11-30 (UTC). The runner ran Friday 2026-12-04.
const day = (n: number) => new Date(Date.UTC(2026, 10, 30 + n))
const easy = (km: number) => ({ type: 'easy', distance_km: km, primary_metric: 'distance' }) as any
const run = (iso: string, km: number, hr?: number) => ({
  id: 'R1', type: 'Run', sport_type: 'Run', start_date: iso, distance: km * 1000, moving_time: 1800, elapsed_time: 1800,
  ...(hr ? { average_heartrate: hr } : {}),
}) as any

describe('RUN-UNMATCHED-PROMPT-01 — which session a prompt opens', () => {
  it('same day, distance far off (the measured 9.3 vs 6 km case): opens that day', () => {
    const planned = [{ session: easy(6), day: 'fri', sessionDate: day(4) }, { session: easy(13), day: 'sun', sessionDate: day(6) }]
    expect(pickPromptTarget(planned, new Set(), run('2026-12-04T19:40:00Z', 9.3))?.day).toBe('fri')
  })

  it('off-day run with a similar session the next day: opens the next day', () => {
    const planned = [{ session: easy(6.5), day: 'thu', sessionDate: day(3) }, { session: easy(6.5), day: 'sat', sessionDate: day(5) }]
    expect(pickPromptTarget(planned, new Set(), run('2026-12-04T17:14:00Z', 5.9))?.day).toBe('sat')
  })

  it('never a session BEFORE the run: its picker could not show this run', () => {
    const planned = [{ session: easy(6), day: 'thu', sessionDate: day(3) }]
    expect(pickPromptTarget(planned, new Set(), run('2026-12-04T08:00:00Z', 6))).toBeNull()
  })

  it('nothing beyond the day window', () => {
    const planned = [{ session: easy(6), day: 'sun', sessionDate: day(6) }]
    expect(UNMATCHED_PROMPT.days_after).toBe(2)
    expect(pickPromptTarget(planned, new Set(), run('2026-12-01T08:00:00Z', 6))).toBeNull()
  })

  it('an extra run nothing resembles gets no prompt (Sierra)', () => {
    const planned = [{ session: easy(18.5), day: 'sun', sessionDate: day(6) }]
    expect(pickPromptTarget(planned, new Set(), run('2026-12-05T08:00:00Z', 3))).toBeNull()
  })

  it('a watch-wearer\'s extra run is not made plausible by heart rate alone (review finding 1)', () => {
    // 3 km at 135 bpm on Saturday; Sunday's 18.5 km long run is typed easy, so the matcher adds "effort match"
    const planned = [{ session: easy(18.5), day: 'sun', sessionDate: day(6) }]
    expect(pickPromptTarget(planned, new Set(), run('2026-12-05T08:00:00Z', 3, 135))).toBeNull()
  })

  it('chooses in the runner\'s local day (review finding 2): UTC+10 Saturday 07:00 is Friday 21:00 UTC', () => {
    const planned = [{ session: easy(6), day: 'fri', sessionDate: day(4) }, { session: easy(6), day: 'sat', sessionDate: day(5) }]
    const r = run('2026-12-04T21:00:00Z', 6)
    expect(pickPromptTarget(planned, new Set(), r)?.day).toBe('fri')            // UTC frame
    expect(pickPromptTarget(planned, new Set(), r, '2026-12-05')?.day).toBe('sat') // runner's frame
  })

  it('the day is judged only in the local frame (fix round): UTC-8 Friday 18:00 is Saturday 02:00 UTC', () => {
    // 3 km matches neither 6 km session on distance, so only the day can decide
    const planned = [{ session: easy(6), day: 'fri', sessionDate: day(4) }, { session: easy(6), day: 'sat', sessionDate: day(5) }]
    expect(pickPromptTarget(planned, new Set(), run('2026-12-05T02:00:00Z', 3), '2026-12-04')?.day).toBe('fri')
  })

  it('heart rate does not break a tie either (fix round)', () => {
    // 3 km at 135 bpm on Saturday: Sat 6 km is the same day, Sun 3 km matches the distance
    const planned = [{ session: easy(6), day: 'sat', sessionDate: day(5) }, { session: easy(3), day: 'sun', sessionDate: day(6) }]
    const withHr = pickPromptTarget(planned, new Set(), run('2026-12-05T08:00:00Z', 3, 135))
    const without = pickPromptTarget(planned, new Set(), run('2026-12-05T08:00:00Z', 3))
    expect(withHr).toEqual(without)
  })

  it('skips a session already logged, and a non-running session', () => {
    const planned = [
      { session: easy(6), day: 'fri', sessionDate: day(4) },
      { session: { type: 'strength' } as any, day: 'sat', sessionDate: day(5) },
    ]
    expect(pickPromptTarget(planned, new Set(['fri']), run('2026-12-04T08:00:00Z', 6))).toBeNull()
  })
})

describe('RUN-UNMATCHED-PROMPT-01 — how loud', () => {
  const ended = new Date('2026-12-04T10:00:00Z')
  it('push while fresh', () => {
    expect(decidePromptDelivery({ runEndedAt: ended, now: new Date('2026-12-04T12:59:00Z'), priorPrompts: 0 })).toBe('push')
  })
  it('inbox only once stale', () => {
    expect(decidePromptDelivery({ runEndedAt: ended, now: new Date('2026-12-04T13:01:00Z'), priorPrompts: 0 })).toBe('inbox')
  })
  it('nothing at all for a run older than max_age_hours (review finding 6: a reinstall reposts 30 days)', () => {
    expect(decidePromptDelivery({ runEndedAt: ended, now: new Date(ended.getTime() + (UNMATCHED_PROMPT.max_age_hours * 3600 + 60) * 1000), priorPrompts: 0 })).toBe('none')
  })
  it('the early age cut and the pushed-or-inbox test use the same thresholds', () => {
    const h = 3_600_000
    expect(tooOldToPrompt(ended, new Date(ended.getTime() + UNMATCHED_PROMPT.max_age_hours * h + 1))).toBe(true)
    expect(tooOldToPrompt(ended, new Date(ended.getTime() + UNMATCHED_PROMPT.max_age_hours * h))).toBe(false)
    expect(promptWasPushed(new Date(ended.getTime() + UNMATCHED_PROMPT.fresh_hours * h), ended)).toBe(true)
    expect(promptWasPushed(new Date(ended.getTime() + UNMATCHED_PROMPT.fresh_hours * h + 1), ended)).toBe(false)
  })
  it('nothing when the runner was already prompted', () => {
    expect(decidePromptDelivery({ runEndedAt: ended, now: ended, priorPrompts: 1 })).toBe('none')
  })
})

/** A fake of the reads and writes the sender makes, keyed by table. */
function fakeDb(opts: { prior?: number; earlierRow?: boolean; readError?: boolean; logged?: boolean; loggedAfterClaim?: boolean; insertError?: boolean }) {
  const inserted: any[] = []; const deleted: string[] = []
  const chain = (result: any) => {
    const q: any = { eq: () => q, gte: () => q, like: () => q, is: () => q, order: () => q, select: () => q, single: () => q,
      then: (r: any) => Promise.resolve(result).then(r) }
    return q
  }
  let notifReads = 0; let completionReads = 0
  return {
    inserted, deleted,
    from: (table: string) => ({
      select: () => {
        if (table === 'session_completions') {
          completionReads++
          const logged = completionReads === 1 ? opts.logged : (opts.logged || opts.loggedAfterClaim)
          return chain({ data: logged ? [{ id: 'c' }] : [], error: null })
        }
        notifReads++
        if (notifReads <= 2) return chain(opts.readError ? { data: null, error: { message: 'x' } } : { data: notifReads === 1 ? Array(opts.prior ?? 0).fill({ id: 'p' }) : [], error: null })
        return chain({ data: [...(opts.earlierRow ? [{ id: 'other' }] : []), { id: 'mine' }], error: null })
      },
      insert: (row: any) => { inserted.push(row); return chain(opts.insertError ? { data: null, error: { code: '23505' } } : { data: { id: 'mine' }, error: null }) },
      delete: () => ({ eq: (_: string, id: string) => { deleted.push(id); return Promise.resolve({}) } }),
    }),
  }
}

describe('RUN-UNMATCHED-PROMPT-01 — at most once', () => {
  const args = { runId: 'R1', source: 'apple_health' as const, runEndedAt: new Date('2026-12-04T10:00:00Z'), weekN: 7, day: 'fri', now: new Date('2026-12-04T10:30:00Z') }

  it('pushes and records the inbox row with the deep link', async () => {
    const db = fakeDb({})
    expect(await sendUnmatchedPrompt(db, 'u', args)).toBe('push')
    expect(db.inserted[0].url).toBe(unmatchedPromptUrl(7, 'fri', 'R1'))
    expect(db.inserted[0].type).toBe('run_unmatched')
  })

  it('a concurrent ingest that lost the claim deletes its row and sends nothing', async () => {
    const db = fakeDb({ earlierRow: true })
    expect(await sendUnmatchedPrompt(db, 'u', args)).toBe('none')
    expect(db.deleted).toEqual(['mine'])
  })

  it('sends nothing when already prompted inside the window', async () => {
    const db = fakeDb({ prior: 1 })
    expect(await sendUnmatchedPrompt(db, 'u', args)).toBe('none')
    expect(db.inserted).toHaveLength(0)
  })

  it('fails closed when it cannot read prior prompts', async () => {
    const db = fakeDb({ readError: true })
    expect(await sendUnmatchedPrompt(db, 'u', args)).toBe('none')
    expect(db.inserted).toHaveLength(0)
  })

  it('sends nothing for a run already logged (review finding 4)', async () => {
    const db = fakeDb({ logged: true })
    expect(await sendUnmatchedPrompt(db, 'u', args)).toBe('none')
    expect(db.inserted).toHaveLength(0)
  })

  it('a run linked by a concurrent ingest after the first check: the claim row is removed, no push (fix round)', async () => {
    const db = fakeDb({ loggedAfterClaim: true })
    expect(await sendUnmatchedPrompt(db, 'u', args)).toBe('none')
    expect(db.deleted).toEqual(['mine'])
  })

  it('sends nothing when the unique index refuses a second row for the run (review finding 5)', async () => {
    const db = fakeDb({ insertError: true })
    expect(await sendUnmatchedPrompt(db, 'u', args)).toBe('none')
    const sql = readFileSync('supabase/migrations/20261207_notifications_run_unmatched_unique.sql', 'utf8')
    expect(sql).toMatch(/create unique index[\s\S]*\(user_id, url\)[\s\S]*where type = 'run_unmatched'/)
  })

  it('the per-run pattern escapes LIKE wildcards in the id (review finding 10)', () => {
    expect(runUrlPattern('2026-12-04T10:00:00.000Z-1800')).toBe('%&run=2026-12-04T10\\%3A00\\%3A00.000Z-1800')
    expect(runUrlPattern('a_b')).toBe('%&run=a\\_b')
  })

  it('a run that links after being prompted clears the prompt and sends no second push (review finding 3)', () => {
    const src = readFileSync('lib/analysis/autoAnalyse.ts', 'utf8')
    const clear = src.indexOf("eq('type', 'run_unmatched').like('url', runUrlPattern(runId))")
    const push = src.indexOf("if (!promptedBefore) void notifyUser(userId, { title, body, tag: 'run-linked'")
    expect(clear).toBeGreaterThan(-1)
    // suppressed only when the earlier prompt was actually PUSHED (fix round)
    expect(src.slice(clear, push)).toContain('promptWasPushed(r.created_at, endedAt)')
    expect(push).toBeGreaterThan(clear)
  })

  it('the matcher calls it on below-threshold only, after recording the reason', () => {
    const src = readFileSync('lib/analysis/autoAnalyse.ts', 'utf8')
    const at = src.indexOf('sendUnmatchedPrompt(')
    const reason = src.lastIndexOf("'below_threshold'", at)
    expect(at).toBeGreaterThan(-1)
    expect(reason).toBeGreaterThan(-1)
    expect(src.slice(reason, at)).toContain('if (withinWeek && !tooOldToPrompt(runEndedAt))')
  })

  it('the copy never names a number (Collins LOST)', async () => {
    const { buildUnmatchedPushCopy } = await import('@/lib/ui/voiceLines')
    const { title, body } = buildUnmatchedPushCopy()
    expect(`${title} ${body}`).not.toMatch(/\d/)
    expect(`${title} ${body}`).not.toContain('—')
  })
})
