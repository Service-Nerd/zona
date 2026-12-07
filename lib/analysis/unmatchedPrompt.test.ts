import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  UNMATCHED_PROMPT, pickPromptTarget, decidePromptDelivery, sendUnmatchedPrompt, unmatchedPromptUrl,
} from './unmatchedPrompt'

vi.mock('@/lib/webpush', () => ({ notifyUser: vi.fn(async () => {}) }))
vi.mock('@/lib/ops/recordOpsEvent', () => ({ recordOpsEvent: vi.fn(async () => {}) }))

// Week starting Monday 2026-11-30 (UTC). The runner ran Friday 2026-12-04.
const day = (n: number) => new Date(Date.UTC(2026, 10, 30 + n))
const easy = (km: number) => ({ type: 'easy', distance_km: km, primary_metric: 'distance' }) as any
const run = (iso: string, km: number) => ({
  id: 'R1', type: 'Run', sport_type: 'Run', start_date: iso, distance: km * 1000, moving_time: 1800, elapsed_time: 1800,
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
  it('nothing when the runner was already prompted', () => {
    expect(decidePromptDelivery({ runEndedAt: ended, now: ended, priorPrompts: 1 })).toBe('none')
  })
})

/** A fake of the four notifications calls the sender makes. */
function fakeDb(opts: { prior?: number; earlierRow?: boolean; readError?: boolean }) {
  const inserted: any[] = []; const deleted: string[] = []
  const chain = (result: any) => {
    const q: any = { eq: () => q, gte: () => q, like: () => q, order: () => q, select: () => q, single: () => q,
      then: (r: any) => Promise.resolve(result).then(r) }
    return q
  }
  let reads = 0
  return {
    inserted, deleted,
    from: () => ({
      select: () => {
        reads++
        if (reads <= 2) return chain(opts.readError ? { data: null, error: { message: 'x' } } : { data: reads === 1 ? Array(opts.prior ?? 0).fill({ id: 'p' }) : [], error: null })
        return chain({ data: [...(opts.earlierRow ? [{ id: 'other' }] : []), { id: 'mine' }], error: null })
      },
      insert: (row: any) => { inserted.push(row); return chain({ data: { id: 'mine' }, error: null }) },
      delete: () => ({ eq: (_: string, id: string) => { deleted.push(id); return Promise.resolve({}) } }),
    }),
  }
}

describe('RUN-UNMATCHED-PROMPT-01 — at most once', () => {
  const args = { runId: 'R1', runEndedAt: new Date('2026-12-04T10:00:00Z'), weekN: 7, day: 'fri', now: new Date('2026-12-04T10:30:00Z') }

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

  it('the matcher calls it on below-threshold only, after recording the reason', () => {
    const src = readFileSync('lib/analysis/autoAnalyse.ts', 'utf8')
    const at = src.indexOf('sendUnmatchedPrompt(')
    const reason = src.lastIndexOf("'below_threshold'", at)
    expect(at).toBeGreaterThan(-1)
    expect(reason).toBeGreaterThan(-1)
    expect(src.slice(reason, at)).toContain('if (withinWeek)')
  })

  it('the copy never names a number (Collins LOST)', async () => {
    const { buildUnmatchedPushCopy } = await import('@/lib/ui/voiceLines')
    const { title, body } = buildUnmatchedPushCopy()
    expect(`${title} ${body}`).not.toMatch(/\d/)
    expect(`${title} ${body}`).not.toContain('—')
  })
})
