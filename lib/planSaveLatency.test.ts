import { describe, it, expect } from 'vitest'
import { savePlanForUser } from './plan'
import { WEEK_KEYED_TABLES } from './supabase/supersedeWeekKeyedRows'
import type { Plan } from '@/types/plan'

/**
 * 🔴 SAVE-PATTERN-01 — how many network round trips does the runner WAIT ON, in sequence, when a plan saves?
 *
 * The founder watched "Saving…" on a phone for long enough to ask what it was doing. On a phone each sequential call
 * costs a round trip; independent calls run together cost one. This fake gives every call a LEVEL: one more than the
 * deepest call that had finished before it started. The deepest level is the number of waits in series.
 * Measured before the change: 4 on a same-calendar edit, 13 on a new calendar (the stamp alone was 7, one table at a
 * time).
 */
/**
 * ⚠️ `version` TEACHES THE FAKE ABOUT THE CONDITIONAL UPDATE (ADR-027 B4b). Without it the probe can
 * never match, so the arm written to bound the MATCH path silently measured the CONFLICT path and
 * reported 5 where it expected 3. **A fixture that cannot produce the case is not measuring it.**
 */
function makeClient(prior: Plan, version = 'v1') {
  let finishedLevel = 0
  let maxLevel = 0
  const calls: string[] = []
  const call = (label: string, result: unknown) => {
    const level = finishedLevel + 1
    maxLevel = Math.max(maxLevel, level)
    calls.push(label)
    return new Promise(resolve => setTimeout(() => { finishedLevel = Math.max(finishedLevel, level); resolve(result) }, 5))
  }
  const client = {
    from(table: string) {
      let op = 'select'
      let expectedVersion: string | undefined
      const b: any = {
        select() { return b },
        eq(col: string, val: unknown) { if (col === 'updated_at') expectedVersion = val as string; return b },
        gte() { return b }, is() { return b }, in() { return b },
        update() { op = 'update'; return b }, delete() { op = 'delete'; return b },
        maybeSingle() { return call(`${table}.read`, { data: table === 'plans' ? { plan_json: prior, updated_at: version } : null, error: null }) },
        insert() { return call(`${table}.insert`, { error: null }) },
        upsert() { return call(`${table}.upsert`, { error: null }) },
        then(resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) {
          // The compare-and-set probe: `plans` + update + an `updated_at` equality.
          const matched = table === 'plans' && op === 'update' && expectedVersion === version
          return call(`${table}.${op}`, { data: matched ? [{ user_id: 'u' }] : [], error: null }).then(resolve, reject)
        },
      }
      return b
    },
  }
  return { client: client as any, depth: () => maxLevel, calls }
}

const weeks = (start: string) => [0, 1, 2].map(i => ({ n: i + 1, date: new Date(Date.parse(start) + i * 7 * 86_400_000).toISOString().slice(0, 10), sessions: {} }))
const plan = (start: string) => ({ meta: { race_name: 'Brighton', race_date: '2027-04-11' }, weeks: weeks(start) } as unknown as Plan)

describe('savePlanForUser — round trips the runner waits on', () => {
  it('a same-calendar edit (a day swap): read, write, then the notes clear beside the grant check', async () => {
    const f = makeClient(plan('2026-11-02'))
    await savePlanForUser('u', plan('2026-11-02'), f.client, { unchecked: 'test fixture: this suite asserts validate/archive/latency behaviour, not concurrency' })
    expect(f.depth()).toBe(3)
  })

  // 🔴 ADDED BY CODE REVIEW (ADR-027 B4b): the two arms around this one only ever exercised
  // `unchecked`, so the round-trip budget was unasserted on the path 10 of 23 call sites now take —
  // and the conflict path adds two sequential trips (the probe, then the re-read) that nothing
  // bounded. **A latency gate whose population excludes the new hot path is measuring the old one.**
  it('the compare-and-set path costs NO extra round trip when the version MATCHES', async () => {
    const f = makeClient(plan('2026-11-02'), 'v1')
    // The conditional update IS the write, so it replaces the upsert rather than preceding it.
    await savePlanForUser('u', plan('2026-11-02'), f.client, { expect_version: 'v1' })
    expect(f.depth(), 'a matching version must not cost the runner a round trip').toBe(3)
  })

  it('📐 a CONFLICT costs two extra sequential trips, and that is the price of knowing', async () => {
    // The probe misses, the re-read establishes row-exists-but-moved, then the upsert. Bounded here
    // so the cost is a number rather than a surprise — and it is only paid on the rare path.
    const f = makeClient(plan('2026-11-02'), 'v-someone-else')
    await savePlanForUser('u', plan('2026-11-02'), f.client, { expect_version: 'v1' })
    expect(f.depth(), 'the conflict path: probe + re-read + upsert, then the notes clear').toBe(5)
  })

  it('a new calendar: the archive and all seven stamps run together, so it costs two more, not ten', async () => {
    const f = makeClient(plan('2026-11-02'))
    await savePlanForUser('u', plan('2026-11-09'), f.client, { unchecked: 'test fixture: this suite asserts validate/archive/latency behaviour, not concurrency' })
    expect(f.calls.filter(c => c.endsWith('.update'))).toHaveLength(WEEK_KEYED_TABLES.length)
    expect(f.depth()).toBe(5)
  })
})
