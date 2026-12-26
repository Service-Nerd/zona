// DATA-DUPLICATE-RUN-01 — the shapes measured on production 2026-12-22, each a real pair (ids removed).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { plannedTypeOf } from '@/lib/analysis/runEffort'
import { runDistance } from '@/lib/health/runDistance'
import { fetchRunHistory } from '@/lib/supabase/fetchRunHistory'
import { findSimilarRuns } from '@/lib/analysis/runHistory'
import { execSync } from 'node:child_process'
import { dedupeRuns, isLinked, bucketLoadByPlanWeek, ACTIVITY_LOG_DEDUPE_COLUMNS, type ActivityLogRow } from './weeklyActualLoad'

const hk = (start: string, km: number, secs: number, uuid: string): ActivityLogRow => ({
  start_date: start, distance_m: km * 1000, activity_type: 'Run', sport_type: 'Run',
  strava_activity_id: null, apple_health_uuid: uuid, manual_uuid: null, elapsed_time_s: secs, moving_time_s: secs,
})
const manual = (start: string, km: number, secs: number, key: string): ActivityLogRow => ({
  start_date: start, distance_m: km * 1000, activity_type: 'Run', sport_type: 'Run',
  strava_activity_id: null, apple_health_uuid: null, manual_uuid: key, elapsed_time_s: secs, moving_time_s: secs,
})
const km = (rows: ActivityLogRow[]) => +(dedupeRuns(rows).reduce((s, r) => s + (r.distance_m ?? 0), 0) / 1000).toFixed(2)

describe('dedupeRuns — one run, two device copies (DATA-DUPLICATE-RUN-01)', () => {
  it('Garmin writing one run as 8.55 and 9.00 km counts once, the longer', () => {
    const rows = [hk('2026-12-16T18:59:35Z', 8.55, 3851, 'a'), hk('2026-12-16T18:59:35Z', 9.0, 3851, 'b')]
    expect(dedupeRuns(rows)).toHaveLength(1)
    expect(km(rows)).toBe(9)
  })
  it('Strava and an Apple Watch 33 s apart, 7.19 and 6.67 km, count once', () => {
    expect(km([hk('2026-11-24T09:38:34Z', 7.19, 3098, 'a'), hk('2026-11-24T09:39:07Z', 6.67, 3086, 'b')])).toBe(7.19)
  })
  it('a 0 km Whoop copy beside the real run is dropped, the real one kept', () => {
    const rows = [hk('2026-10-28T19:39:32Z', 0, 3186, 'whoop'), hk('2026-10-28T19:39:32Z', 9.03, 3168, 'watch')]
    const kept = dedupeRuns(rows)
    expect(kept.map(r => r.apple_health_uuid)).toEqual(['watch'])
  })
  it('a 27 s 0 km fragment that barely overlaps the run stays a row (no km); a no-distance run is not swallowed by a touch', () => {
    expect(dedupeRuns([hk('2026-10-23T06:38:18Z', 0, 27, 'f'), hk('2026-10-23T06:38:42Z', 3.84, 1800, 'r')])).toHaveLength(2)
    expect(dedupeRuns([hk('2026-12-01T07:00:00Z', 0, 2400, 'treadmill'), hk('2026-12-01T07:39:30Z', 5, 1800, 'out')])).toHaveLength(2)
  })
  it('Peloton and a watch, 2 min apart and 3.94 vs 3.74 km, count once', () => {
    expect(km([hk('2026-11-02T07:49:27Z', 3.94, 1829, 'p'), hk('2026-11-02T07:51:46Z', 3.74, 1717, 'w')])).toBe(3.94)
  })

  // ── what must NOT merge ────────────────────────────────────────────────
  it('two runs back to back are two runs', () => {
    expect(km([hk('2026-12-01T07:00:00Z', 3, 1200, 'a'), hk('2026-12-01T07:20:00Z', 5, 1800, 'b')])).toBe(8)
  })
  it('a warm-up whose clock runs 30 s into the main run is still its own run', () => {
    expect(km([hk('2026-12-01T07:00:00Z', 2, 630, 'a'), hk('2026-12-01T07:10:00Z', 8, 2400, 'b')])).toBe(10)
  })
  it('a long run saved in two parts stays two, though the first part\'s paused clock runs past the second\'s start', () => {
    const part1 = { ...hk('2026-06-21T07:50:56Z', 18.19, 6843, 'p1'), elapsed_time_s: 11801 }
    const part2 = { ...hk('2026-06-21T09:54:53Z', 6.86, 3322, 'p2'), elapsed_time_s: 3329 }
    expect(km([part1, part2])).toBe(25.05)
  })
  it('a HealthKit run whose one duration ran on through a stop does not swallow the part started two hours later', () => {
    // HealthKit stores elapsed == moving, so the span alone cannot tell; the start window does.
    expect(km([hk('2026-06-21T07:50:56Z', 18.19, 11801, 'p1'), hk('2026-06-21T09:54:53Z', 6.86, 3329, 'p2')])).toBe(25.05)
  })
  it('two similar parts two hours apart stay two, though the first part\'s one HealthKit duration covers the second', () => {
    expect(km([hk('2026-06-21T07:00:00Z', 10, 10800, 'p1'), hk('2026-06-21T09:00:00Z', 9, 3000, 'p2')])).toBe(19)
  })
  it('a GPS-glitched copy at twice the distance does not replace the real run', () => {
    expect(km([hk('2026-12-01T07:00:00Z', 6, 1800, 'watch'), hk('2026-12-01T07:00:00Z', 12, 1800, 'glitch')])).toBe(18)
  })
  it('a double day is two runs', () => {
    expect(km([hk('2026-12-01T07:00:00Z', 8, 2800, 'a'), hk('2026-12-01T18:00:00Z', 8, 2800, 'b')])).toBe(16)
  })
  it('a row with no duration falls back to the time-and-distance rule (5% apart stays two)', () => {
    const a = { ...hk('2026-12-16T18:59:35Z', 8.55, 3851, 'a'), elapsed_time_s: null, moving_time_s: null }
    const b = { ...hk('2026-12-16T18:59:35Z', 9.0, 3851, 'b'), elapsed_time_s: null, moving_time_s: null }
    expect(dedupeRuns([a, b])).toHaveLength(2)
  })
  it('a manual log never takes part in the overlap rule (its clock is the session date)', () => {
    expect(km([manual('2026-12-07T05:00:00Z', 7.6, 3900, 'manual-w1-fri'), hk('2026-12-07T05:10:00Z', 5, 1800, 'h')])).toBe(12.6)
  })
})

describe('a merged run keeps what each copy knew (code review, DATA-DUPLICATE-RUN-01)', () => {
  const strava = { ...hk('2026-11-24T09:38:34Z', 7.19, 3098, 's'), apple_health_uuid: null, strava_activity_id: 123 }
  const watch = { ...hk('2026-11-24T09:39:07Z', 6.67, 3086, 'w'), hr_pct_z1: 5, hr_pct_z2: 80, hr_pct_z3: 10, hr_pct_z4_5: 5, max_hr: 171 } as ActivityLogRow
  it('keeps the longer distance and takes the watch copy\'s heart rate', () => {
    const [m] = dedupeRuns([strava, watch]) as Array<ActivityLogRow & Record<string, unknown>>
    expect(m.distance_m).toBe(7190)
    expect(m.strava_activity_id).toBe(123)
    expect([m.hr_pct_z2, m.max_hr]).toEqual([80, 171])
  })
  it('never mixes one copy\'s zones with another\'s', () => {
    const partial = { ...strava, hr_pct_z2: 60 } as ActivityLogRow
    const [m] = dedupeRuns([partial, watch]) as Array<ActivityLogRow & Record<string, unknown>>
    expect([m.hr_pct_z1, m.hr_pct_z2]).toEqual([undefined, 60])
  })
  it('is linked when the copy linked to a session is the one not kept', () => {
    const [m] = dedupeRuns([strava, watch])
    expect(isLinked(m, new Set(['h:w']))).toBe(true)
    expect(isLinked(m, new Set(['h:other']))).toBe(false)
  })
  it('finds the planned session through the copy that was not kept (effort record, Kit receipts)', () => {
    const [m] = dedupeRuns([strava, watch])
    expect(plannedTypeOf(m, new Map([['a:w', 'quality']]))).toBe('quality')
    expect(plannedTypeOf(m, new Map([['s:123', 'easy']]))).toBe('easy')
    expect(plannedTypeOf(m, new Map())).toBeNull()
  })
  it('a distance the runner typed for a treadmill run survives a merge with a copy that measured nothing', () => {
    const whoop = hk('2026-12-01T07:00:00Z', 0, 2400, 'whoop')
    const typed = { ...hk('2026-12-01T07:00:05Z', 0, 2400, 'watch'), reported_distance_m: 8000 }
    for (const rows of [[whoop, typed], [typed, whoop]]) {
      const kept = dedupeRuns(rows)
      expect(kept).toHaveLength(1)
      expect(runDistance(kept[0])?.km).toBe(8)
    }
  })
  it('a typed-distance treadmill run brushing a separate outdoor run by 30 s stays two runs', () => {
    const treadmill = { ...hk('2026-12-01T07:00:00Z', 0, 2400, 't'), reported_distance_m: 8000 }
    const outdoor = hk('2026-12-01T07:39:30Z', 5, 1800, 'o')
    expect(dedupeRuns([treadmill, outdoor])).toHaveLength(2)
  })
  it('finds the planned session by the HealthKit id of a row Strava enriched (both ids on one row)', () => {
    const enriched = { ...hk('2026-12-02T07:00:00Z', 8, 2800, 'hk1'), strava_activity_id: 999 }
    expect(plannedTypeOf(enriched, new Map([['a:hk1', 'quality']]))).toBe('quality')
    expect(isLinked(enriched, new Set(['h:hk1']))).toBe(true)
  })
  it('counts as linked load in the week, not off-plan', () => {
    const plan = { weeks: [{ n: 1, date: '2026-11-23', sessions: {} }] } as any
    const load = bucketLoadByPlanWeek(plan, [strava, watch], new Set(['h:w'])).get(1)!
    expect([load.linkedKm, load.offPlanKm]).toEqual([7.19, 0])
  })
})

describe('off-plan manual logs are never merged by the time they were typed', () => {
  // Refused in review: two real runs backfilled with the sheet's defaults (5.0 km, 30:00) look identical. The double
  // save is fixed at its source instead: the sheet keeps one key per opening, so a retried save upserts one row.
  it('two different off-plan keys stay two runs, however identical and close', () => {
    expect(km([manual('2026-12-11T23:19:01Z', 5, 1800, 'manual-offplan-1-a'), manual('2026-12-11T23:19:09Z', 5, 1800, 'manual-offplan-2-b')])).toBe(10)
  })
  it('two different SESSION logs stay two, however identical (LOAD-DEDUPE-MANUAL-01)', () => {
    expect(km([manual('2026-12-09T05:00:00Z', 9, 1800, 'manual-w1-wed'), manual('2026-12-09T05:00:00Z', 9, 1800, 'manual-w1-thu')])).toBe(18)
  })
})

describe('every query feeding dedupeRuns selects its columns', () => {
  // Population: every LITERAL select in the tree that names `manual_uuid`, the column only the dedupe needs. Literal
  // on purpose: the column-exists gate and the run-record contract read only literal selects (code review round 4),
  // so a select built from a constant is refused here rather than hidden from them.
  const files = execSync(`grep -rlE "manual_uuid" app lib components --include=*.ts --include=*.tsx`, { encoding: 'utf8' })
    .split('\n').filter(f => f && !/\.test\.|weeklyActualLoad\.ts$/.test(f))
  const selects = files.flatMap(f => Array.from(readFileSync(f, 'utf8').matchAll(/\.select\(([^)]*)\)/g)).map(m => ({ f, sel: m[1] })))
  // Not feeders: this file looks a row up by its identity (ingest consolidation, the "Same run?" answer) and never counts.
  const IDENTITY_LOOKUPS = 'lib/supabase/healthkitConsolidate.ts'
  const feeders = selects.filter(x => x.sel.includes('manual_uuid') && x.f !== IDENTITY_LOOKUPS)
  it('the exempt file still reads the key and still never dedupes', () => {
    expect(selects.some(x => x.f === IDENTITY_LOOKUPS && x.sel.includes('manual_uuid'))).toBe(true)
    expect(readFileSync(IDENTITY_LOOKUPS, 'utf8')).not.toContain('dedupeRuns')
  })
  it('finds the six known feeders', () => {
    // Three counted runs from the start; three more (run history, race times, the wizard's benchmark estimate) read
    // the log raw until code review round 7, and weighed a stored copy twice.
    expect(feeders.map(x => x.f).sort()).toEqual([
      'app/api/race-times/route.ts', 'app/api/wizard-benchmark-estimate/route.ts', 'app/dashboard/DashboardClient.tsx',
      'lib/supabase/fetchRunHistory.ts', 'lib/supabase/fetchRunnerFacts.ts', 'lib/supabase/fetchWeeklyLoad.ts',
    ])
  })
  it('each is a literal select naming every column dedupeRuns reads', () => {
    for (const x of feeders) {
      expect(x.sel, x.f).toMatch(/^'[^'$`]*'$/)
      for (const c of ACTIVITY_LOG_DEDUPE_COLUMNS) expect(x.sel, `${x.f} lacks ${c}`).toMatch(new RegExp(`\\b${c}\\b`))
    }
  })
  it('no run-log select is built from the column list', () => {
    expect(selects.filter(x => x.sel.includes('ACTIVITY_LOG_DEDUPE_COLUMNS'))).toEqual([])
  })
})

describe('the raw run-log readers merge copies too (code review round 7)', () => {
  it('run history (trend, pre-run band, cohorts) returns one record for one run stored twice', async () => {
    const rows = [
      { ...hk('2026-12-16T18:59:35Z', 8.55, 3851, 'a'), avg_hr: 150, avg_speed: 2.2, hr_in_zone_pct: null, hr_above_ceiling_pct: null, hr_below_floor_pct: null },
      { ...hk('2026-12-16T18:59:35Z', 9.0, 3851, 'b'), avg_hr: 150, avg_speed: 2.3, hr_in_zone_pct: null, hr_above_ceiling_pct: null, hr_below_floor_pct: null },
      { ...hk('2026-12-14T08:00:00Z', 5, 1800, 'c'), avg_hr: 140, avg_speed: 2.8, hr_in_zone_pct: null, hr_above_ceiling_pct: null, hr_below_floor_pct: null },
    ]
    const q: any = { select: () => q, eq: () => q, gte: () => q, order: () => Promise.resolve({ data: rows, error: null }) }
    const recs = await fetchRunHistory({ from: () => q } as any, 'u', 30)
    expect(recs.map(r => r.distanceKm)).toEqual([9, 5])
  })
  it('race times and the wizard benchmark estimate merge the rows they fetch before estimating', () => {
    for (const f of ['app/api/race-times/route.ts', 'app/api/wizard-benchmark-estimate/route.ts'])
      expect(readFileSync(f, 'utf8'), f).toMatch(/dedupeRuns\(\(stravaRuns|dedupeRuns\(\(runs/)
  })
})

describe('fitness readers keep one copy whole (code review round 8)', () => {
  const strava = { ...hk('2026-11-24T09:38:34Z', 7.19, 3098, 's'), apple_health_uuid: null, strava_activity_id: 123, avg_hr: null, avg_speed: 2.32 }
  const watch = { ...hk('2026-11-24T09:39:07Z', 6.67, 3086, 'w'), avg_hr: 145, avg_speed: 2.16 }
  it('keeps the copy with heart rate, its own speed and distance, and borrows nothing', () => {
    const [m] = dedupeRuns([strava, watch], { fitness: true }) as Array<ActivityLogRow & { avg_hr: number | null; avg_speed: number }>
    expect([m.distance_m, m.avg_hr, m.avg_speed]).toEqual([6670, 145, 2.16])
    expect(isLinked(m, new Set(['s:123']))).toBe(true)
  })
  it('a 0 km copy with heart rate does not replace the measured run', () => {
    const whoop = { ...hk('2026-10-28T19:39:32Z', 0, 3186, 'whoop'), avg_hr: 150 }
    const real = { ...hk('2026-10-28T19:39:32Z', 9.03, 3168, 'real'), avg_hr: null }
    expect(dedupeRuns([whoop, real], { fitness: true }).map(r => r.distance_m)).toEqual([9030])
  })
  it('with heart rate on both, keeps the longer, whole', () => {
    const both = { ...strava, avg_hr: 150 }
    const [m] = dedupeRuns([both, watch], { fitness: true }) as Array<ActivityLogRow & { avg_hr: number | null; avg_speed: number }>
    expect([m.distance_m, m.avg_hr, m.avg_speed]).toEqual([7190, 150, 2.32])
  })
})

describe('post-run analysis never compares a run with its own other copy', () => {
  const rec = (iso: string, km: number) => ({ source: 'strava' as const, startDate: new Date(iso), distanceKm: km, movingTimeSec: 3000, avgHr: 145, avgSpeedMs: 2.2, hrInZonePct: null, hrAboveCeilingPct: null, hrBelowFloorPct: null })
  it('excludes a history row 33 s from the run under analysis, keeps a run from another day', () => {
    const cohort = [rec('2026-11-24T09:38:34Z', 7), rec('2026-11-20T09:00:00Z', 7)] as never[]
    const out = findSimilarRuns(cohort, { distanceKm: 7, avgHr: 145 }, new Date('2026-11-24T09:39:07Z')) as Array<{ startDate: Date }>
    expect(out.map(r => r.startDate.toISOString())).toEqual(['2026-11-20T09:00:00.000Z'])
  })
})
