// REST-DAY-RUN-UNSEEN-01 — a run on a day with no planned run is shown, and "Same run?" is asked when it should be.
import { describe, it, expect } from 'vitest'
import { dedupeRuns } from '@/lib/coaching/weeklyActualLoad'
import { isOffPlanLog, sameRunAnswers, withSameRunAnswer } from '@/lib/coaching/offPlanLog'
import { consolidateIncomingHealthKitRow, recordSameRunAnswer } from '@/lib/supabase/healthkitConsolidate'
import { extraRunLine, extraRunsLead, extraRunsOn, offPlanLogDate, sameRunLine, withSavedAnswers, type LogRow } from './extraRuns'

const DAY = new Date(2026, 11, 26)
const at = (h: number, m = 0) => new Date(2026, 11, 26, h, m).toISOString()
const LOG = `manual-offplan-${new Date(2026, 11, 26, 11, 41).getTime()}-dft94j`, LOG2 = `manual-offplan-${new Date(2026, 11, 26, 11, 50).getTime()}-zzzzzz`
const device = (km: number, mins: number, over: Partial<LogRow> = {}): LogRow => ({
  start_date: at(9, 20), distance_m: km * 1000, moving_time_s: mins * 60, elapsed_time_s: mins * 60, activity_type: 'Run', sport_type: 'Run',
  strava_activity_id: null, apple_health_uuid: 'HK-1', manual_uuid: null, avg_hr: 135, ...over })
const hand = (km: number, mins: number, over: Partial<LogRow> = {}): LogRow =>
  device(km, mins, { start_date: at(11, 41), apple_health_uuid: null, manual_uuid: LOG, avg_hr: null, ...over })
const on = (rows: LogRow[], linked: string[] = [], day = DAY) => extraRunsOn(rows, day, new Set(linked), 'km')
const total = (rows: LogRow[]) => dedupeRuns(rows).reduce((s, r) => s + (r.distance_m ?? 0), 0) / 1000

describe('what a rest day shows', () => {
  it("the founder's run, with its facts", () => {
    const [r, ...rest] = on([device(10.7644, 4768 / 60)])
    expect(rest).toEqual([])
    expect(r).toMatchObject({ distance: '10.8km', time: '1:19:28', avgHr: 135, at: '09:20', typed: false, ask: null })
    expect(r.pace).toContain('7:23')
    expect(extraRunsLead([r], 'distance')).toBe('10.8km')
    expect(extraRunsLead([r], 'duration')).toBe('1h 19')
  })
  it('nothing for another day, a run a session holds, a session\'s own hand log, or a stray fragment', () => {
    expect(on([device(5, 30)], [], new Date(2026, 11, 25))).toEqual([])
    expect(on([device(5, 30)], ['h:HK-1'])).toEqual([])
    expect(on([hand(5, 30, { manual_uuid: 'manual-w1-sat-2026-12-21' })])).toEqual([])
    expect(on([device(0, 0.45)])).toEqual([])
    expect(on([device(5, 30, { activity_type: 'Walk', sport_type: 'Walk' })])).toEqual([])
  })
  it('a run with no distance is not said to count', () => {
    const [r] = on([device(0, 31)])
    expect(extraRunLine(r)).not.toContain('Counts')
    expect(extraRunsLead([r], 'distance')).toBe('31 min')
    expect(extraRunLine(on([device(5, 30)])[0])).toContain('Counts')
  })
  it('a hand log alone shows as typed, with no start time and no pace', () => {
    expect(on([hand(5, 36)])[0]).toMatchObject({ distance: '5km', typed: true, at: null, pace: null, ask: null })
  })
  it('two watch copies of one run are one run', () => {
    expect(on([device(8.55, 60), device(9, 60, { apple_health_uuid: 'HK-2' })])).toHaveLength(1)
  })
})

describe('"Same run?"', () => {
  // The six same-day pairs in production, 2026-12-26: hand log km, recorded km, asked or not.
  const cases: [number, number, boolean][] = [[10.7, 10.8, true], [3, 3, true], [8.5, 8.5, true], [5, 5.6, true], [7.5, 16.1, false], [8.5, 2.3, false]]
  for (const [h, d, asks] of cases) it(`${h}km by hand beside ${d}km recorded: ${asks ? 'asked' : 'two runs'}`, () => {
    const runs = on([device(d, 40), hand(h, 40)])
    expect(runs).toHaveLength(asks ? 1 : 2)
    expect(runs.filter(r => r.ask)).toHaveLength(asks ? 1 : 0)
    if (asks) expect(runs[0].ask).toMatchObject({ manualUuid: LOG, appleHealthUuid: 'HK-1' })
  })
  it('🔴 unanswered counts both, "same" counts the recorded one, "two" counts both, and neither asks again', () => {
    const rows = (key: string) => [device(5.6, 41), hand(5, 30, { manual_uuid: key })]
    expect(total(rows(LOG))).toBeCloseTo(10.6)
    const same = rows(withSameRunAnswer(LOG, 'same', 'HK-1')), two = rows(withSameRunAnswer(LOG, 'two', 'HK-1'))
    expect(total(same)).toBeCloseTo(5.6)
    expect(total(two)).toBeCloseTo(10.6)
    expect(on(same)).toHaveLength(1); expect(on(two)).toHaveLength(2)
    for (const r of [...on(same), ...on(two)]) expect(r.ask).toBeNull()
  })
  it('🔴 "same" never lets the hand log stand in when a reader filtered the recorded run out', () => {
    expect(dedupeRuns([hand(5, 30, { manual_uuid: withSameRunAnswer(LOG, 'same', 'HK-1') })], { fitness: true })).toEqual([])
  })
  it('🔴 a recorded run a session holds is still asked about, on the hand log\'s card', () => {
    const [r, ...rest] = on([device(8, 45), hand(8, 45)], ['h:HK-1'])
    expect(rest).toEqual([])
    expect(r).toMatchObject({ typed: true, ask: { onLog: true, distance: '8km', appleHealthUuid: 'HK-1' } })
    expect(sameRunLine(r)).toBe('You also recorded 8km that day.')
    expect(on([device(8, 45), hand(8, 45, { manual_uuid: withSameRunAnswer(LOG, 'same', 'HK-1') })], ['h:HK-1'])).toEqual([])
  })
  it('🔴 "two" about one run still asks about the other', () => {
    const rows = (key: string) => [device(5, 30), device(5.3, 32, { apple_health_uuid: 'HK-2', start_date: at(18) }), hand(5.1, 31, { manual_uuid: key })]
    expect(on(rows(LOG)).map(r => r.ask?.appleHealthUuid ?? null)).toEqual(['HK-1', null])
    const once = withSameRunAnswer(LOG, 'two', 'HK-1')
    expect(on(rows(once)).map(r => r.ask?.appleHealthUuid ?? null)).toEqual([null, 'HK-2'])
    expect(on(rows(withSameRunAnswer(once, 'two', 'HK-2'))).filter(r => r.ask)).toEqual([])
  })
  it('🔴 a log put on a past day is asked about, never merged on its time', () => {
    const rows = [device(5.04, 30, { start_date: at(12, 10) }), hand(5, 30, { start_date: at(12), manual_uuid: `manual-offplan-${new Date(2026, 11, 28, 9).getTime()}-late1` })]
    expect(on(rows)[0].ask).not.toBeNull(); expect(total(rows)).toBeCloseTo(10.04)
  })
  it('a short run typed as it finished still merges by itself, unless the runner said two', () => {
    const rows = (key: string) => [device(2, 12, { start_date: at(11, 28) }), hand(2, 12, { manual_uuid: key })]
    expect(total(rows(LOG))).toBeCloseTo(2)
    // Whichever copy is longer is the one kept, and it is on screen either way.
    for (const d of [1.98, 2.02]) {
      const shown = on([device(d, 12, { start_date: at(11, 28) }), hand(2, 12)])
      expect(shown).toHaveLength(1); expect(shown[0]).toMatchObject({ typed: d < 2, ask: null })
    }
    expect(total(rows(withSameRunAnswer(LOG, 'two', 'HK-1')))).toBeCloseTo(4)
  })
  it('🔴 a second copy of a run already answered about is not a new question', () => {
    const rows = [device(8.55, 60), device(9, 60, { apple_health_uuid: 'HK-2' }), hand(8.6, 60, { manual_uuid: withSameRunAnswer(LOG, 'two', 'HK-1') })]
    expect(on(rows).filter(r => r.ask)).toEqual([])
  })
  it('🔴 a hand log a watch has since claimed is the recorded run, whatever was answered before', () => {
    const claimed = hand(5, 30, { apple_health_uuid: 'HK-7', manual_uuid: withSameRunAnswer(LOG, 'same', 'HK-1') })
    expect(total([claimed])).toBeCloseTo(5)
  })
  it('🔴 a saved answer shows before the log is read back, and does not touch a row that was', () => {
    const rows = [device(10.76, 79), hand(10.7, 79)], a = { manualUuid: LOG, appleHealthUuid: 'HK-1' }
    expect(on(withSavedAnswers(rows, [{ ...a, same: true }]) as LogRow[]).map(r => r.ask)).toEqual([null])
    expect(on(withSavedAnswers(rows, [{ ...a, same: false }]) as LogRow[]).map(r => r.ask)).toEqual([null, null])
    const reread = [hand(10.7, 79, { manual_uuid: withSameRunAnswer(LOG, 'two', 'HK-1') })]
    expect(withSavedAnswers(reread, [{ ...a, same: true }])).toEqual(reread)
    expect(withSavedAnswers(null, [{ ...a, same: true }])).toBeNull()
  })
  it('two hand logs: one question, the closest', () => {
    const runs = on([device(10, 60), hand(9, 55), hand(10.1, 60, { manual_uuid: LOG2 })])
    expect(runs.filter(r => r.ask).map(r => r.ask!.manualUuid)).toEqual([LOG2])
    expect(runs).toHaveLength(2)
  })
})

describe('the stored answer', () => {
  it('reads back, and only off-plan logs can carry one', () => {
    const twice = withSameRunAnswer(withSameRunAnswer(LOG, 'two', 'HK-1'), 'two', 'HK-2')
    expect(sameRunAnswers(twice)).toEqual([{ answer: 'two', of: 'HK-1' }, { answer: 'two', of: 'HK-2' }])
    expect(sameRunAnswers(withSameRunAnswer(twice, 'same', 'HK-1'))).toEqual([{ answer: 'two', of: 'HK-2' }, { answer: 'same', of: 'HK-1' }])
    for (const k of [null, undefined, LOG, 'manual-w1-wed-2026-12-21', 'manual-w1-wed~same~HK-1', 'manual-offplan-x~same~HK-1']) expect(sameRunAnswers(k)).toEqual([])
    expect(isOffPlanLog('manual-w1-wed')).toBe(false)
  })
  // A stand-in for the queries: every filter is recorded, so the test can hold that all three are the runner's own.
  function db(rows: { run?: unknown[]; log?: { id: number; manual_uuid: string }[]; error?: boolean }) {
    const calls: { op: string; patch?: any; filters: any[] }[] = []
    return { calls, from: () => {
      const c = { op: 'select', filters: [] as any[] } as (typeof calls)[number]; calls.push(c)
      const f = (k: string, v: any) => { c.filters.push([k, v]); return q }
      const q: any = { select: () => q, limit: () => q, update: (p: any) => { c.op = 'update'; c.patch = p; return q }, eq: f, like: f,
        then: (done: any) => done(c.op === 'update' ? { data: [{ id: 2 }], error: rows.error ? { message: 'x' } : null }
          : { data: c.filters.some(([k]) => k === 'manual_uuid') ? rows.log ?? [] : rows.run ?? [], error: null }) }
      return q } }
  }
  const run = [{ id: 1 }]
  it('🔴 writes only the runner\'s own hand log, and only the key', async () => {
    const d = db({ run, log: [{ id: 2, manual_uuid: LOG }] })
    expect(await recordSameRunAnswer(d, 'me', LOG, 'HK-1', 'same')).toBe('ok')
    expect(d.calls.map(c => c.op)).toEqual(['select', 'select', 'update'])
    for (const c of d.calls) expect(c.filters).toContainEqual(['user_id', 'me'])
    expect(d.calls[0].filters).toContainEqual(['apple_health_uuid', 'HK-1']); expect(d.calls[1].filters).toContainEqual(['source', 'manual'])
    expect(d.calls[2].filters).toContainEqual(['id', 2]); expect(d.calls[2].patch).toEqual({ manual_uuid: `${LOG}~same~HK-1` })
  })
  it('🔴 an answer can be changed from a screen still holding the old key', async () => {
    const d = db({ run, log: [{ id: 2, manual_uuid: `${LOG}~two~HK-1` }] })
    expect(await recordSameRunAnswer(d, 'me', LOG, 'HK-1', 'same')).toBe('ok')
    expect(d.calls[2].patch).toEqual({ manual_uuid: `${LOG}~same~HK-1` })
  })
  it('refuses a session log, a run that is not theirs, a log that is not there, and a failed write', async () => {
    const log = [{ id: 2, manual_uuid: LOG }], none = db({})
    for (const k of ['manual-w1-wed', 'manual-offplan-1-%']) expect(await recordSameRunAnswer(none, 'me', k, 'HK-1', 'same')).toBe('not_found')
    expect(none.calls).toEqual([])
    expect(await recordSameRunAnswer(db({ log }), 'me', LOG, 'HK-9', 'same')).toBe('not_found')
    expect(await recordSameRunAnswer(db({ run, log: [{ id: 3, manual_uuid: `${LOG}x` }] }), 'me', LOG, 'HK-1', 'two')).toBe('not_found')
    expect(await recordSameRunAnswer(db({ run, log, error: true }), 'me', LOG, 'HK-1', 'two')).toBe('failed')
  })
  it('🔴 ingest stores a watch run beside a hand log instead of turning the log into it', async () => {
    const row = { apple_health_uuid: 'HK-3', distance_m: 5100, start_date: at(12, 3), hr_in_zone_pct: null } as never
    const near = (manual_uuid: string) => ({ from: () => { const q: any = { select: () => q, eq: () => q, gte: () => q, lte: () => q, update: () => q, then: (d: any) => d({ data: [{ id: 9, apple_health_uuid: null, strava_activity_id: null, manual_uuid, distance_m: 5000, start_date: at(12), hr_in_zone_pct: null }], error: null }) }; return q } })
    expect((await consolidateIncomingHealthKitRow(near(LOG), 'me', row)).skipped).toBe(false)
    expect((await consolidateIncomingHealthKitRow(near('manual-w1-sat-2026-12-21'), 'me', row)).skipped).toBe(true)
  })
})

it('an extra run is logged on the past day being looked at, else now', () => {
  const now = new Date(2026, 11, 26, 13, 7, 30)
  expect(offPlanLogDate(new Date(2026, 11, 22), now)).toEqual(new Date(2026, 11, 22, 12, 7, 30))
  for (const d of [DAY, new Date(2026, 11, 27), null]) expect(offPlanLogDate(d, now)).toBeNull()
})
