import { describe, it, expect } from 'vitest'
import { savePlanForUser } from './plan'
import { WEEK_KEYED_TABLES } from './supabase/supersedeWeekKeyedRows'
import type { Plan } from '@/types/plan'

// ADR-013 follow-on: the race→maintenance handoff fired savePlanForUser 3×
// near-simultaneously and archived the completed race plan 3× (every concurrent
// read saw the pre-handoff plan). The guard now skips an archive when an
// identical prior snapshot was archived within the recency window. These tests
// exercise that guard with a minimal in-memory Supabase fake.

type ArchiveRow = { race_name: string | null; race_date: string | null; archived_at: string; plan_json?: unknown }

// PLAN-WEEK-COLLISION-01 — `savePlanForUser` now also stamps the outgoing
// plan's week-keyed rows, so the fake needs `.update()`. `superseded` records
// which tables were stamped, which lets these tests assert the OTHER half of
// the archive decision: a plan archived without its rows stamped is the
// 94%-pre-completed defect returning.
function makeClient(state: { plans: Plan | null; archive: ArchiveRow[]; superseded?: string[]; stampedWeeks?: Record<string, number[] | 'all'> }) {
  state.superseded ??= []
  state.stampedWeeks ??= {}
  return {
    from(table: string) {
      const ctx: { table: string; op: 'select' | 'delete' | 'update'; gte?: { col: string; val: string } } = { table, op: 'select' }
      const builder: any = {
        select() { if (ctx.op !== 'update') ctx.op = 'select'; return builder },
        eq() { return builder },
        gte(col: string, val: string) { ctx.gte = { col, val }; return builder },
        maybeSingle() {
          if (ctx.table === 'plans') return Promise.resolve({ data: state.plans ? { plan_json: state.plans } : null })
          return Promise.resolve({ data: null })
        },
        insert(row: ArchiveRow) {
          if (ctx.table === 'plan_archive') state.archive.push({ ...row, archived_at: new Date().toISOString() })
          return Promise.resolve({ error: null })
        },
        upsert(row: { plan_json: Plan }) {
          if (ctx.table === 'plans') state.plans = row.plan_json
          return Promise.resolve({ error: null })
        },
        delete() { ctx.op = 'delete'; return builder },
        update() { ctx.op = 'update'; state.superseded!.push(ctx.table); state.stampedWeeks![ctx.table] = 'all'; return builder },
        // PLAN-REBUILD-SUPERSEDE-01 — a scoped stamp names its weeks.
        in(col: string, vals: number[]) { if (ctx.op === 'update' && col === 'week_n') state.stampedWeeks![ctx.table] = vals; return builder },
        is() { return builder },
        // Terminal for the awaited recent-archive read + the notes delete.
        then(resolve: (v: unknown) => unknown) {
          if (ctx.op === 'update') return resolve({ data: [], error: null })
          if (ctx.table === 'plan_archive' && ctx.op === 'select') {
            let rows = state.archive
            if (ctx.gte) rows = rows.filter(r => (r as any)[ctx.gte!.col] >= ctx.gte!.val)
            return resolve({ data: rows.map(r => ({ race_name: r.race_name, race_date: r.race_date })) })
          }
          return resolve({ error: null })
        },
      }
      return builder
    },
  } as any
}

const racePlan = {
  meta: { race_name: 'Race to the Stones', race_date: '2026-07-11' },
  weeks: [{ n: 1, date: '2026-01-05' }],
} as unknown as Plan

const maintenancePlan = {
  meta: { race_name: 'After Race to the Stones', race_date: '' },
  weeks: [{ n: 26, date: '2026-07-13' }],
} as unknown as Plan

describe('savePlanForUser archive guard', () => {
  it('archives the prior race plan on a race-identity change', async () => {
    const state = { plans: racePlan, archive: [] as ArchiveRow[] }
    await savePlanForUser('u', maintenancePlan, makeClient(state), { unchecked: 'test fixture: this suite asserts validate/archive/latency behaviour, not concurrency' })
    expect(state.archive).toHaveLength(1)
    expect(state.archive[0].race_name).toBe('Race to the Stones')
  })

  it('does NOT re-archive when the same prior was archived seconds ago (the 3× handoff bug)', async () => {
    const state = {
      plans: racePlan,
      archive: [{ race_name: 'Race to the Stones', race_date: '2026-07-11', archived_at: new Date().toISOString() }],
    }
    await savePlanForUser('u', maintenancePlan, makeClient(state), { unchecked: 'test fixture: this suite asserts validate/archive/latency behaviour, not concurrency' })
    expect(state.archive).toHaveLength(1) // skipped — no duplicate
  })

  it('still archives when the only matching row is older than the recency window', async () => {
    const state = {
      plans: racePlan,
      archive: [{
        race_name: 'Race to the Stones', race_date: '2026-07-11',
        archived_at: new Date(Date.now() - 20 * 60_000).toISOString(), // 20 min ago
      }],
    }
    await savePlanForUser('u', maintenancePlan, makeClient(state), { unchecked: 'test fixture: this suite asserts validate/archive/latency behaviour, not concurrency' })
    expect(state.archive).toHaveLength(2) // old row is outside the window → genuine re-archive
  })

  it('does not archive when the race identity is unchanged (reshape/recalibrate)', async () => {
    const state = { plans: racePlan, archive: [] as ArchiveRow[] }
    const sameRaceReshape = { ...racePlan, weeks: [{ n: 1, date: '2026-01-05' }, { n: 2, date: '2026-01-12' }] } as unknown as Plan
    await savePlanForUser('u', sameRaceReshape, makeClient(state), { unchecked: 'test fixture: this suite asserts validate/archive/latency behaviour, not concurrency' })
    expect(state.archive).toHaveLength(0)
  })
})


// ── PLAN-WEEK-COLLISION-01 ─────────────────────────────────────────────────
//
// The archive and the supersede stamp are ONE decision made by ONE predicate
// (`isRaceIdentityChange`). These tests pin both halves together, because the
// dangerous state is a plan archived with its rows left live — that is exactly
// how a new plan arrives 94% pre-completed.
describe('savePlanForUser supersedes week-keyed rows with the archive', () => {
  // IMPORTED, never restated. This exact list was hardcoded here on the first
  // write and went stale within the hour when the completion pass added
  // `weekly_reports` and `plan_adjustments` — the second hand-written copy of
  // the same list to be wrong in one session.
  //
  // Self-referential on purpose: this test asks "does savePlanForUser stamp
  // every table the OWNER declares?". Whether the owner's list is COMPLETE is a
  // different question with a different authority — `scripts/check-db-drift.ts`
  // asks it against the live schema, because a test cannot see the database.
  const WEEK_KEYED = WEEK_KEYED_TABLES

  it('stamps every week-keyed table on a race-identity change', async () => {
    const state = { plans: racePlan, archive: [] as ArchiveRow[], superseded: [] as string[] }
    await savePlanForUser('u', maintenancePlan, makeClient(state), { unchecked: 'test fixture: this suite asserts validate/archive/latency behaviour, not concurrency' })
    expect(Array.from(new Set(state.superseded)).sort()).toEqual([...WEEK_KEYED].sort())
  })

  // The dangerous asymmetry, as a test. The 3x-handoff dedup skips the archive
  // INSERT; it must not skip the stamp, or a plan ends up archived with its
  // completions live.
  it('stamps even when the archive INSERT is deduped by the recency window', async () => {
    const state = {
      plans: racePlan,
      archive: [{ race_name: 'Race to the Stones', race_date: '2026-07-11', archived_at: new Date().toISOString() }],
      superseded: [] as string[],
    }
    await savePlanForUser('u', maintenancePlan, makeClient(state), { unchecked: 'test fixture: this suite asserts validate/archive/latency behaviour, not concurrency' })
    expect(state.archive).toHaveLength(1)                       // archive deduped
    expect(Array.from(new Set(state.superseded))).toHaveLength(WEEK_KEYED_TABLES.length)   // stamp still ran
  })

  // The inverse, and the more destructive failure if it ever regressed: a
  // reshape, recalibration or auto-apply keeps the same week sequence, so
  // stamping there would wipe a runner's progress MID-BLOCK.
  it('does NOT stamp on a same-race mutation (reshape / recalibration)', async () => {
    const reshaped = {
      meta: { race_name: 'Race to the Stones', race_date: '2026-07-11' },
      weeks: [{ n: 1, date: '2026-01-05' }, { n: 2, date: '2026-01-12' }],
    } as unknown as Plan
    const state = { plans: racePlan, archive: [] as ArchiveRow[], superseded: [] as string[] }
    await savePlanForUser('u', reshaped, makeClient(state), { unchecked: 'test fixture: this suite asserts validate/archive/latency behaviour, not concurrency' })
    expect(state.archive).toHaveLength(0)
    expect(state.superseded).toEqual([])
  })

  it('does NOT stamp on a first-ever plan (nothing to supersede)', async () => {
    const state = { plans: null, archive: [] as ArchiveRow[], superseded: [] as string[] }
    await savePlanForUser('u', racePlan, makeClient(state), { unchecked: 'test fixture: this suite asserts validate/archive/latency behaviour, not concurrency' })
    expect(state.superseded).toEqual([])
  })
})


// ── PLAN-REBUILD-SUPERSEDE-01 (2026-10-18) ──────────────────────────────────
//
// The twin the race test left open: the founder's plan for the SAME race, rebuilt on a new start date, kept the old
// plan's completions on its new weeks (week 3, 2–8 Nov, "done" with runs from 7–11 Oct). A plan on a new calendar is
// a new plan; an edit that keeps the calendar is not.
describe('savePlanForUser — same race, new calendar', () => {
  const dorney = (start: string, n = 3) => ({
    meta: { race_name: 'Dorney Lake', race_date: '2026-12-12' },
    weeks: Array.from({ length: n }, (_, i) => {
      const d = new Date(start + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + i * 7)
      return { n: i + 1, date: d.toISOString().slice(0, 10) }
    }),
  }) as unknown as Plan

  it('🔴 a rebuild on a new start date stamps the moved weeks in every week-keyed table, and archives the old plan', async () => {
    const state = { plans: dorney('2026-09-21'), archive: [] as ArchiveRow[], superseded: [] as string[], stampedWeeks: {} as Record<string, number[] | 'all'> }
    await savePlanForUser('u', dorney('2026-10-19'), makeClient(state), { unchecked: 'test fixture: this suite asserts validate/archive/latency behaviour, not concurrency' })
    expect(Array.from(new Set(state.superseded)).sort()).toEqual([...WEEK_KEYED_TABLES].sort())
    for (const t of WEEK_KEYED_TABLES) expect(state.stampedWeeks[t]).toEqual([1, 2, 3])
    expect(state.archive).toHaveLength(1)
  })
  it('🔴 control: an edit that keeps the calendar stamps nothing and archives nothing', async () => {
    const state = { plans: dorney('2026-09-21'), archive: [] as ArchiveRow[], superseded: [] as string[], stampedWeeks: {} as Record<string, number[] | 'all'> }
    const edited = { ...dorney('2026-09-21'), weeks: dorney('2026-09-21').weeks.map(w => ({ ...w, label: 'changed' })) } as unknown as Plan
    await savePlanForUser('u', edited, makeClient(state), { unchecked: 'test fixture: this suite asserts validate/archive/latency behaviour, not concurrency' })
    expect(state.superseded).toEqual([])
    expect(state.archive).toHaveLength(0)
  })
  it('appending weeks (a maintenance block) moves no existing week, so nothing is stamped', async () => {
    const state = { plans: dorney('2026-09-21'), archive: [] as ArchiveRow[], superseded: [] as string[], stampedWeeks: {} as Record<string, number[] | 'all'> }
    const longer = dorney('2026-09-21', 5)
    await savePlanForUser('u', longer, makeClient(state), { unchecked: 'test fixture: this suite asserts validate/archive/latency behaviour, not concurrency' })
    expect(state.superseded).toEqual([])
  })
  it('a race change still stamps EVERY live row (no week filter)', async () => {
    const state = { plans: racePlan, archive: [] as ArchiveRow[], superseded: [] as string[], stampedWeeks: {} as Record<string, number[] | 'all'> }
    await savePlanForUser('u', maintenancePlan, makeClient(state), { unchecked: 'test fixture: this suite asserts validate/archive/latency behaviour, not concurrency' })
    for (const t of WEEK_KEYED_TABLES) expect(state.stampedWeeks[t]).toBe('all')
  })
})
