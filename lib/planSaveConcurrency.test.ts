// ARCH-ENG-016 (B4b step 1) — the optimistic-concurrency probe in `savePlanForUser`.
//
// 🔴 THE RESIDUAL HOTFIX 7 NAMED AND LEFT OPEN: "the PLAN write is still last-writer-wins across
// two devices". Two readers, two writers, one row: the second upsert silently discarded the first,
// and **a lost update leaves no trace** — so the live data cannot show its rate, and an event is
// the only way to learn it.
//
// ⚠️ OBSERVE-ONLY, AND THESE ARMS ARE WHAT PROVE THAT. A refused save is a runner-facing error
// state ARCH-ENG-016 does not specify and the Design Board owns, so a conflict records and then
// writes anyway — exactly as the validator above it logs rather than blocks, for the reason written
// there. **Every arm below therefore asserts the write LANDED**, conflict or not. The day that
// becomes a refusal, these arms are the ones that must change, deliberately.
//
// 📐 Live, before any of this was built: 44 `plans` rows, `updated_at` NULL on 0, all 44 values
// DISTINCT, sub-second precision on 36 of 44.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { savePlanForUser } from './plan'
import type { Plan } from '@/types/plan'

const recorded: Array<{ kind: string; detail: Record<string, unknown> }> = []
vi.mock('./ops/recordOpsEvent', () => ({
  recordOpsEvent: (kind: string, detail: Record<string, unknown>) => {
    recorded.push({ kind, detail }); return Promise.resolve()
  },
}))

const PLAN = { meta: { race_name: 'R', race_date: '2027-04-25' }, weeks: [{ n: 1, date: '2026-12-07' }] } as unknown as Plan

interface Calls { conditionalUpdates: number; upserts: number; notesDeleted: number; writtenAt: unknown[] }

/**
 * A `plans` row with a version, and a client that honours the conditional update.
 * `stored === null` models "no row yet".
 */
function makeClient(stored: { version: string } | null, calls: Calls, opts: { probeError?: string; notesFailures?: number } = {}) {
  let notesFailuresLeft = opts.notesFailures ?? 0
  return {
    from(table: string) {
      const ctx: { table: string; op: 'select' | 'update' | 'delete'; eqs: Record<string, unknown> } =
        { table, op: 'select', eqs: {} }
      const builder: Record<string, unknown> = {}
      Object.assign(builder, {
        select() { return builder },
        eq(col: string, val: unknown) { ctx.eqs[col] = val; return builder },
        gte() { return builder },
        in() { return builder },
        is() { return builder },
        insert() { return Promise.resolve({ error: null }) },
        update(row: { updated_at?: unknown }) { ctx.op = 'update'; if (ctx.table === 'plans') calls.writtenAt.push(row.updated_at); return builder },
        delete() { ctx.op = 'delete'; return builder },
        upsert(row: { updated_at?: unknown }) {
          if (ctx.table === 'plans') { calls.upserts++; calls.writtenAt.push(row.updated_at); if (stored) stored.version = 'written' }
          return Promise.resolve({ error: null })
        },
        maybeSingle() {
          if (ctx.table === 'plans') {
            return Promise.resolve({ data: stored ? { plan_json: PLAN, updated_at: stored.version } : null, error: null })
          }
          return Promise.resolve({ data: null, error: null })
        },
        then(resolve: (v: unknown) => unknown) {
          // The conditional update: `plans` + update + an `updated_at` equality is the probe.
          if (ctx.table === 'plans' && ctx.op === 'update' && 'updated_at' in ctx.eqs) {
            calls.conditionalUpdates++
            if (opts.probeError) return resolve({ data: null, error: { message: opts.probeError } })
            const matched = stored !== null && ctx.eqs.updated_at === stored.version
            if (matched) stored!.version = 'written'
            return resolve({ data: matched ? [{ user_id: 'u' }] : [], error: null })
          }
          if (ctx.table === 'plan_weekly_notes' && ctx.op === 'delete') {
            calls.notesDeleted++
            if (notesFailuresLeft > 0) { notesFailuresLeft--; return resolve({ error: { message: 'notes delete failed' } }) }
            return resolve({ error: null })
          }
          if (ctx.table === 'plan_archive' && ctx.op === 'select') return resolve({ data: [] })
          return resolve({ data: [], error: null })
        },
      })
      return builder
    },
  } as never
}

const fresh = (): Calls => ({ conditionalUpdates: 0, upserts: 0, notesDeleted: 0, writtenAt: [] })
const conflicts = () => recorded.filter(r => r.kind === 'plan_save_conflict')

describe('ARCH-ENG-016 — savePlanForUser optimistic concurrency', () => {
  beforeEach(() => { recorded.length = 0 })

  it('a MATCHING version writes through the conditional update and never upserts', async () => {
    const calls = fresh()
    await savePlanForUser('u', PLAN, makeClient({ version: 'v1' }, calls), { expect_version: 'v1' })
    expect(calls.conditionalUpdates, 'the probe must run').toBe(1)
    expect(calls.upserts, 'the conditional update IS the write — a second write would be a double save').toBe(0)
    expect(conflicts()).toEqual([])
  })

  it('🔴 it RETURNS the version it wrote, on both paths (BROWSER-PLAN-WRITES-01)', async () => {
    // `/api/plan/save` hands this back to the browser. A re-read could return a later writer's
    // version and hide a lost update on the next save, so it must be the value this call wrote.
    const probe = fresh()
    const v1 = await savePlanForUser('u', PLAN, makeClient({ version: 'v1' }, probe), { expect_version: 'v1' })
    expect(v1).toBe(probe.writtenAt[0])
    const up = fresh()
    const v2 = await savePlanForUser('u', PLAN, makeClient({ version: 'other' }, up), { expect_version: 'v1' })
    expect(up.writtenAt).toHaveLength(2)   // the missed probe, then the upsert
    expect(v2).toBe(up.writtenAt[1])
  })

  it('🔴 a MATCHING version still runs the post-write steps', async () => {
    // The early return on this path is the whole reason `invalidateAfterPlanWrite` was extracted.
    // Had it been skipped, every ordinary save would stop clearing cached weekly notes and stop
    // re-anchoring a charity grant — on the path that now does most of the saving, and silently.
    const calls = fresh()
    await savePlanForUser('u', PLAN, makeClient({ version: 'v1' }, calls), { expect_version: 'v1' })
    expect(calls.notesDeleted, 'the weekly-notes invalidation must run on the early-return path').toBe(1)
  })

  it('🔴 a STALE version records a conflict AND still writes', async () => {
    const calls = fresh()
    await savePlanForUser('u', PLAN, makeClient({ version: 'v2-someone-else-wrote' }, calls), { expect_version: 'v1' })
    expect(conflicts().length, 'the lost update must be recorded').toBe(1)
    expect(conflicts()[0]!.detail.outcome).toBe('conflict')
    expect(conflicts()[0]!.detail.expected).toBe('v1')
    expect(conflicts()[0]!.detail.found).toBe('v2-someone-else-wrote')
    expect(calls.upserts, 'OBSERVE-ONLY: the runner still gets their save').toBe(1)
    expect(calls.notesDeleted).toBe(1)
  })

  it('🔴 NO ROW is a first write, not a conflict', async () => {
    // `0 rows matched` alone cannot tell "nobody else wrote" from "there is nothing to write over".
    // Reporting it as a conflict would make every first save look like a lost update — absence
    // written as a value, which this repo has a named class for.
    const calls = fresh()
    await savePlanForUser('u', PLAN, makeClient(null, calls), { expect_version: 'v1' })
    expect(conflicts(), 'a first write is not a lost update').toEqual([])
    expect(calls.upserts, 'and it must still be written').toBe(1)
  })

  it('`unchecked` skips the probe entirely and behaves exactly as before', async () => {
    const calls = fresh()
    await savePlanForUser('u', PLAN, makeClient({ version: 'v1' }, calls), { unchecked: 'a stated reason' })
    expect(calls.conditionalUpdates, 'no version, no probe').toBe(0)
    expect(calls.upserts).toBe(1)
    expect(conflicts()).toEqual([])
  })

  it('a FAILED probe costs the runner nothing — it records and falls through to the upsert', async () => {
    const calls = fresh()
    await savePlanForUser('u', PLAN, makeClient({ version: 'v1' }, calls, { probeError: 'connection reset' }),
      { expect_version: 'v1' })
    expect(conflicts().length).toBe(1)
    expect(conflicts()[0]!.detail.outcome).toBe('probe_failed')
    expect(calls.upserts, 'a transport failure must not swallow the save').toBe(1)
  })

  // ── SAVEPLAN-PARTIAL-THROW-01 — the notes clear runs AFTER the save, so it must not report a failed save ──
  const followups = () => recorded.filter(r => r.kind === 'plan_save_followup_failed')

  it('🔴 a notes clear that fails TWICE records plan_save_followup_failed and still returns the saved version', async () => {
    recorded.length = 0
    for (const [stored, concurrency] of [
      [{ version: 'v1' }, { expect_version: 'v1' }],          // the probe path (the one that saves most plans)
      [{ version: 'v1' }, { unchecked: 'a stated reason' }],  // the upsert path
    ] as const) {
      const calls = fresh()
      const before = followups().length
      const written = await savePlanForUser('u', PLAN, makeClient({ ...stored }, calls, { notesFailures: 2 }), concurrency as never)
      expect(typeof written, 'the plan saved, so the save is reported').toBe('string')
      expect(calls.notesDeleted, 'one retry').toBe(2)
      expect(followups().length - before).toBe(1)
      expect(followups().at(-1)!.detail).toEqual({ step: 'weekly_notes_invalidation', detail: 'notes delete failed' })
    }
  })

  it('a notes clear that fails ONCE is retried and records nothing', async () => {
    recorded.length = 0
    const calls = fresh()
    await savePlanForUser('u', PLAN, makeClient({ version: 'v1' }, calls, { notesFailures: 1 }), { expect_version: 'v1' })
    expect(calls.notesDeleted).toBe(2)
    expect(followups()).toEqual([])
  })
})
