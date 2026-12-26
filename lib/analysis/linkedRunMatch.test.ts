import { describe, it, expect } from 'vitest'
import { linkedRunKeys, matchContext, resolveAutoMatch } from './sessionAutoMatch'
import { unlinkedRunWhen } from '@/lib/ui/doneActuals'

/** 🔴 MATCH-LINKED-RUN-01: Today offered yesterday's run as "Not linked yet" while yesterday's session held it. */
const WEEK = '2026-10-05', session = { type: 'easy', distance_km: 8 }
const run = (id: string, day: number, over = {}) => ({ id, source: 'apple_health', apple_health_uuid: id, type: 'Run', sport_type: 'Run', start_date: new Date(2026, 9, day, 9, 5).toISOString(), distance: 8000, moving_time: 3400, average_heartrate: 135, ...over })
const row = (r: ReturnType<typeof run>, over = {}) => ({ start_date: r.start_date, distance_m: r.distance, moving_time_s: r.moving_time, elapsed_time_s: r.moving_time, activity_type: 'Run', sport_type: 'Run', strava_activity_id: null, apple_health_uuid: r.id, manual_uuid: null, avg_hr: 135, ...over })
const log = (linked: ReadonlySet<string> = new Set()) => ({ linked, settledOn: () => true })
const offered = (runs: unknown[], linked: ReadonlySet<string>) => (resolveAutoMatch(session, WEEK, 'wed', runs, log(linked))?.activity as { id: unknown } | undefined)?.id ?? null
const tue = run('T', 6), wed = run('W', 7)

describe('a run another session holds', () => {
  it('🔴 is never offered, by either id', () => {
    expect(offered([tue], new Set())).toBe('T')
    expect(offered([tue], linkedRunKeys({ 1: { tue: { apple_health_uuid: 'T' } } }, null))).toBeNull()
    const strava = { ...tue, id: 77, source: undefined, apple_health_uuid: undefined }
    expect(offered([strava], new Set())).toBe(77)
    expect(offered([strava], linkedRunKeys({ 1: { tue: { strava_activity_id: '77' } } }, null))).toBeNull()
  })
  it('🔴 counts through a second stored copy, and through the Strava id on an Apple Health run', () => {
    const copy = row(run('T2', 6), { distance_m: 8050 })
    expect(offered([tue], linkedRunKeys({ 1: { tue: { apple_health_uuid: 'T2' } } }, [row(tue), copy] as never))).toBeNull()
    expect(offered([tue], linkedRunKeys({ 1: { tue: { strava_activity_id: 5 } } }, [row(tue, { strava_activity_id: 5 })] as never))).toBeNull()
  })
  it('🔴 counts through a live Strava copy that no log row knows about', () => {
    const live = { ...run('x', 6, { distance: 8060 }), id: 77, source: undefined, apple_health_uuid: undefined }
    expect(offered([live], new Set(['h:T']))).toBe(77)
    expect(offered([live, tue], new Set(['h:T']))).toBeNull()
  })
  it('control: a free run is still offered beside a held one', () => {
    expect(offered([tue, wed], linkedRunKeys({ 1: { tue: { apple_health_uuid: 'T' }, mon: null }, 2: null }, null))).toBe('W')
  })
})

it("🔴 the day's own run comes before a better-scoring one from another day", () => {
  const byTime = { type: 'easy', distance_km: 8, primary_metric: 'duration', duration_mins: 57 }
  const short = run('W', 7, { distance: 3000, moving_time: 1200, average_heartrate: 170 })
  expect((resolveAutoMatch(byTime, WEEK, 'wed', [tue], log()))!.confidence).toBe('high')
  expect((resolveAutoMatch(byTime, WEEK, 'wed', [tue, short], log())!.activity as { id: string }).id).toBe('W')
})

describe("a run from another day belongs to that day first", () => {
  const weeks = [{ n: 1, date: WEEK, sessions: { mon: session, tue: session, wed: session } }] as never
  const pick = (tueLog: object | undefined, runs = [tue], overrides: object[] = [], rows: unknown = []) =>
    (resolveAutoMatch(session, WEEK, 'wed', runs, matchContext({ completions: tueLog ? { 1: { tue: tueLog } } : {}, rows: rows as never, weeks, overrides: overrides as never }))?.activity as { id: string } | undefined)?.id ?? null
  it('🔴 not offered while its own day is open, logged by hand, or topped up with a second run', () => {
    expect(pick(undefined)).toBeNull()
    expect(pick({ status: 'complete' })).toBeNull()
    expect(pick({ status: 'complete', apple_health_uuid: 'other', strava_activity_name: '2 efforts · 11.0km' })).toBeNull()
  })
  it('offered once that day is skipped, holds another run, or its session moved away', () => {
    expect(pick({ status: 'skipped' })).toBe('T')
    expect(pick({ status: 'complete', apple_health_uuid: 'other' })).toBe('T')
    expect(pick(undefined, [tue], [{ week_n: 1, original_day: 'tue', new_day: 'fri' }])).toBe('T')
  })
  it('🔴 not offered before the log has been read, nor held back by the session asking', () => {
    expect(pick({ status: 'skipped' }, [tue], [], null)).toBeNull()
    // A notification opens a moved session by its original day and no date: Tuesday's session, run on Wednesday.
    const moved = matchContext({ completions: { 1: { wed: { status: 'skipped' } } }, rows: [], weeks, overrides: [{ week_n: 1, original_day: 'tue', new_day: 'wed' }] as never })
    expect((resolveAutoMatch(session, WEEK, 'tue', [wed], moved)!.activity as { id: string }).id).toBe('W')
  })
  it("🔴 another week's session with the same day key is not the session asking", () => {
    // Week 1's Monday moved to Sunday and not logged: Sunday's run is its evidence, not week 2 Monday's.
    const two = [{ n: 1, date: WEEK, sessions: { mon: session } }, { n: 2, date: '2026-10-12', sessions: { mon: session } }] as never
    const at = (c: object) => resolveAutoMatch(session, '2026-10-12', 'mon', [run('S', 11)], matchContext({ completions: c as never, rows: [], weeks: two, overrides: [{ week_n: 1, original_day: 'mon', new_day: 'sun' }] as never }))
    expect(at({})).toBeNull()
    expect(at({ 1: { mon: { status: 'skipped' } } })).not.toBeNull()
  })
  it("a runner's own title is not a run count, and a strength day is offered no run", () => {
    expect(pick({ status: 'complete', apple_health_uuid: 'other', strava_activity_name: '6 efforts up the hill' })).toBe('T')
    expect(resolveAutoMatch({ type: 'strength' }, WEEK, 'wed', [wed], log())).toBeNull()
  })
  it('its own day is always offered it', () => { expect(pick(undefined, [tue, wed])).toBe('W') })
  it('🔴 a stray fragment is not a run', () => {
    expect(pick({ status: 'skipped' }, [tue, run('F', 7, { distance: 0, moving_time: 27 })])).toBe('T')
    expect(pick(undefined, [run('M', 7, { distance: 0, moving_time: 1900 })]), 'a treadmill run with no distance is').toBe('M')
  })
})

it('a run from another day names its day', () => {
  const day = new Date(2026, 9, 7)
  expect(unlinkedRunWhen(wed.start_date, day)).toBe('09:05')
  expect(unlinkedRunWhen(tue.start_date, day)).toBe('Tuesday 09:05')
  expect(unlinkedRunWhen(null, day)).toBeNull()
})
