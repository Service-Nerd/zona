// PRERUN-BAND-TYPE-UNUSED-01: which session a past run was, read from the plan it was done on.
import { describe, it, expect } from 'vitest'
import { typedRuns, type AnalysedRunRow, type ArchivedPlan } from './typedRuns'
import { withinCohortWindow, type RunRecord } from './runHistory'
import type { Plan } from '@/types/plan'

const EASY = { type: 'easy' }, LONG = { type: 'easy', role: 'long_run' }, HARD = { type: 'quality' }
const plan = (sun: object, date = '2026-11-02') => ({ weeks: [{ n: 4, date, sessions: { sun } }] }) as unknown as Plan
const run = (iso = '2026-11-08T08:00:00Z', keys = ['h:a']) => ({ startDate: new Date(iso), keys }) as unknown as RunRecord
const row = (over: Partial<AnalysedRunRow> = {}) => ({ apple_health_uuid: 'a', strava_activity_id: null, session_type: 'easy', week_n: 4,
  session_day: 'sun', created_at: '2026-11-08T10:00:00+00:00', superseded_at: null, ...over }) as AnalysedRunRow
const OLD = { superseded_at: '2026-11-20T00:00:00+00:00' }
const arch = (archived_at: string, plan_json: Plan): ArchivedPlan => ({ archived_at, plan_json })
const role = (r: AnalysedRunRow, live: Plan | null, archived: ArchivedPlan[] = [], at = run()) => typedRuns([at], [r], [], { live, archived })[0]?.role

describe('typedRuns', () => {
  it('tells a long run from an easy run on the live plan', () => {
    expect(role(row(), plan(LONG))).toBe('long')
    expect(role(row(), plan(EASY))).toBe('easy')
  })
  it('reads a replaced plan\'s run from the plan archived next after it, never the live one', () => {
    const archived = [arch('2026-12-01T00:00:00Z', plan(EASY)), arch('2026-11-20T00:00:00Z', plan(LONG)), arch('2026-11-01T00:00:00Z', plan(EASY))]
    expect(role(row(OLD), plan(EASY), archived)).toBe('long')
    expect(role(row(OLD), plan(LONG), [])).toBeUndefined()
  })
  it('does not read week 4 of a plan whose week 4 was another week', () => {
    expect(role(row(), plan(LONG, '2026-11-16'))).toBeUndefined()
    expect(role(row(), plan(LONG, '2026-10-19'))).toBeUndefined()
  })
  it('keeps a run on either edge of its week, whatever the runner\'s time zone', () => {
    expect(role(row(), plan(LONG), [], run('2026-11-01T14:00:00Z'))).toBe('long')
    expect(role(row(), plan(LONG), [], run('2026-11-09T08:00:00Z'))).toBe('long')
  })
  it('a recorded type outranks a plan edited since, and an easy run whose session is now hard has no role', () => {
    expect(role(row({ session_type: 'quality' }), plan(EASY))).toBe('quality')
    expect(role(row(), plan(HARD))).toBeUndefined()
  })
  it('a run analysed before types were recorded takes its session\'s role', () => {
    expect(role(row({ session_type: null }), plan(HARD))).toBe('quality')
    expect(role(row({ session_type: null }), null)).toBeUndefined()
  })
  it('counts one run once when two of its copies were analysed', () => {
    const got = typedRuns([run(undefined, ['s:1', 'h:a'])], [row(), row({ apple_health_uuid: 'x', strava_activity_id: 1 })], [], { live: plan(EASY), archived: [] })
    expect(got.map(t => t.analyses.length)).toEqual([2])
  })
  it('a week the rebuilt plan no longer has is read from the archive, though its row was never replaced', () => {
    const rebuilt = { weeks: [{ n: 5, date: '2026-11-09', sessions: { sun: EASY } }] } as unknown as Plan
    expect(role(row(), rebuilt, [arch('2026-11-20T00:00:00Z', plan(LONG))])).toBe('long')
  })
  it('a completion speaks for a run with no analysis, and never overrules one', () => {
    const at = (rows: AnalysedRunRow[], p: Plan) => typedRuns([run()], rows, [row({ session_type: undefined })], { live: p, archived: [] })[0]?.role
    expect(at([], plan(LONG))).toBe('long')
    expect(at([row()], plan(HARD))).toBeUndefined()
  })
  it('a hand log is read from the session its id names, not from when it was typed', () => {
    const log = (manualUuid: string) => ({ startDate: new Date('2026-12-25T08:00:00Z'), keys: [], manualUuid }) as unknown as RunRecord
    const of = (id: string, live: Plan | null, archived: ArchivedPlan[] = []) => typedRuns([log(id)], [], [], { live, archived })[0]?.role
    expect(of('manual-w4-sun-2026-11-02', plan(LONG))).toBe('long')
    expect(of('manual-w4-sun-2026-11-02', plan(EASY, '2026-12-14'), [arch('2026-12-01T00:00:00Z', plan(LONG))])).toBe('long')
    expect(of('manual-w4-sun-2026-11-09', plan(LONG))).toBeUndefined()
    expect(of('manual-offplan-1', plan(LONG))).toBeUndefined()
  })
  it('leaves out a run nobody linked to a session', () => {
    expect(typedRuns([run(undefined, ['h:z'])], [row()], [], { live: plan(EASY), archived: [] })).toEqual([])
  })
})

it('a runner with 30 runs in six months is compared with those, and one with 29 with the year', () => {
  const now = new Date('2026-12-27T12:00:00Z')
  const ago = (d: number) => ({ startDate: new Date(now.getTime() - d * 86_400_000) }) as RunRecord
  const hist = (n: number) => [...Array.from({ length: n }, (_, i) => ago(i + 1)), ago(200), ago(400)]
  expect(withinCohortWindow(hist(30), now)).toHaveLength(30)
  expect(withinCohortWindow(hist(29), now)).toHaveLength(30)
})
