// LOG-OFFPLAN-01 — the single owner of "how far did this runner actually run in
// plan week N" (Coaching Board 2026-09-27, CORRECT WITH AMENDMENT).
//
// 🔴 WHY THIS EXISTS, AND IT IS THE DUPLICATION CLASS THIS REPO KEEPS PAYING FOR.
// "Sum actual load per plan week" was written out by hand in FIVE places —
// `weekly-report`, `adjust-plan`, `recalibrate-taper`, `phase-summary` and
// `race-readiness` — and they agreed only by accident. §68 Amendment 1 records
// what that costs: `recalibrate-taper` selected `week_n, actual_load_km` from
// `strava_activities`, which has NEITHER column, so §68 applied to nobody from
// the day it shipped until 2026-09-22. Same shape as DELOAD-OWNER-01 and
// SESSION-KM-01/02.
//
// ── THE TWO FIGURES, AND WHY THERE MUST BE TWO ────────────────────────────
//
// `run_analysis.actual_load_km` only exists for a run MATCHED to a session —
// `/api/analyse-run` 422s without `week_n` + `session_day`. So a run the plan
// did not prescribe contributes zero to it, by construction. Measured on
// production 2026-09-27: of runs that happened while a plan existed, **21 of 78
// (26.9%) were off-plan, carrying 173 km of 848 (20.4%)**.
//
// The board split the consequence in two, and the split is load-bearing:
//
//   • `linkedKm`  — runs matched to a prescribed session. This is what the
//     ACUTE:CHRONIC RATIO reads, because that trigger AUTO-TRIMS sessions at
//     `LOAD_RATIO.watch` without confirmation. **Clause 2: an off-plan run
//     raises the observation, not the adjustment.** Feeding off-plan volume
//     into the ratio would make a runner's own extra easy run silently shrink
//     next week — McMillan's objection, sustained.
//
//   • `totalKm` (= linked + off-plan) — what the runner actually ran. This is
//     what SHADOW LOAD and the weekly report read. **Clause 1: actual load is a
//     measurement of what happened, and excluding real running makes it wrong.**
//     `shadow_load` builds `sessionsAfter` as an exact copy of `sessionsBefore`
//     and says "Flagged — no auto-change applied" — it was already clause 2's
//     shape before the board met.
//
// ⚠️ THE PROFILE SAYS THIS VOLUME IS ORDINARY, WHICH IS WHY IT COUNTS. Measured
// against a same-person on-plan control: off-plan runs are SHORTER (median 7.5
// vs 8.0 km) and MORE disciplined (median 68.8% vs 60.0% in Z2; mean Z4/5 4.7
// vs 7.3). They are easy aerobic volume, not hidden hard sessions — so Seiler's
// grey-zone-drift hypothesis was NOT supported, and Willy's cap argument stands
// on the tonnage rather than the intensity. ⚠️ n=21, 12 of them one runner.
//
// ⚠️ CLAUSE 3 IS NOT IMPLEMENTED HERE. Including off-plan volume in §2's injury
// cap (`INJURY_WEEKLY_INCREASE_CAP_PCT`) was ruled CORRECT and is blocked on
// sample size. `linkedKm` is what the cap still reads. Do not quietly switch it.

import { isAnsweredSame, isUntimedOffPlanLog } from './offPlanLog'
import type { Plan } from '@/types/plan'
import { getWeekIndexForDate, weekNAt } from '@/lib/plan/weekResolution'
import { DUPLICATE_ACTIVITY } from './constants'
import { runDistance } from '@/lib/health/runDistance'

/** One physical run, as the activity log stores it. Source-agnostic (ADR-011). */
export interface ActivityLogRow {
  start_date:          string
  distance_m:          number | null
  /** UNMEASURED-DISTANCE-01: what the runner typed for a run the device left at nothing. Read via `runDistance`. */
  reported_distance_m?: number | null
  activity_type:       string | null
  sport_type:          string | null
  strava_activity_id:  number | string | null
  apple_health_uuid:   string | null
  /**
   * 🔴 LOAD-DEDUPE-MANUAL-01 — REQUIRED BY `dedupeRuns`, not decoration.
   *
   * A manual log's uuid is `manual-w{n}-{day}-{week.date}` (`planWeekDate`), deterministic per SESSION. So
   * two rows carrying DIFFERENT manual uuids are two different logged sessions
   * by construction, whatever their timestamps say — and their timestamps lie
   * (see below). Without this column the time+distance heuristic eats one of
   * them and the week is under-counted.
   */
  manual_uuid?:        string | null
  /**
   * DATA-DUPLICATE-RUN-01 — the run's clock span, for the overlap rule in `dedupeRuns`. Optional so hand-built rows
   * stay valid, but every query that feeds `dedupeRuns` selects both (`ACTIVITY_LOG_DEDUPE_COLUMNS`, held by
   * `duplicateRun.test.ts`): a row without them can only be merged by the older time-and-distance rule.
   */
  elapsed_time_s?:     number | null
  moving_time_s?:      number | null
  /**
   * DATA-DUPLICATE-RUN-01 — set by `dedupeRuns` on a row that stands for several stored copies: the `activityKey` of
   * every copy. A session may be linked to the copy that was not kept (measured: the Apple Watch copy linked, the
   * longer Strava copy kept), so "is this run linked?" must ask about all of them (`isLinked`).
   */
  merged_keys?:        string[]
}

/** The columns `dedupeRuns` reads. Every run-log query that feeds it names each of them in a LITERAL select, so the
 *  column-exists gate and the run-record contract can read it (`duplicateRun.test.ts` holds the feeders to this).
 *  `reported_distance_m` is deliberately NOT required: a load reader selects it, a fitness reader must not
 *  (UNMEASURED-DISTANCE-01: a typed distance never feeds a fitness estimate), and without it `runDistance` reads the
 *  measured distance alone. */
export const ACTIVITY_LOG_DEDUPE_COLUMNS = [
  'start_date', 'distance_m', 'activity_type', 'sport_type', 'strava_activity_id',
  'apple_health_uuid', 'manual_uuid', 'elapsed_time_s', 'moving_time_s',
] as const

/** A device run's clock span in ms, or null when it has no usable duration. A manual log has no real clock: its
 *  start is the session date or the moment it was typed, so it never takes part in the overlap rule. */
function spanOf(r: ActivityLogRow): [number, number] | null {
  if (r.manual_uuid) return null
  // The SHORTER of elapsed and moving. Measured 2026-12-22: a long run saved as "Part 1" (18.2 km, 1h54 moving) and
  // "Part 2" (6.9 km); Part 1's clock ran on through a stop to 3h16 elapsed, so its elapsed span swallowed Part 2 and
  // the merge deleted 6.9 km of real running. A paused clock must not reach over the next run.
  const durs = [r.elapsed_time_s, r.moving_time_s].filter((x): x is number => typeof x === 'number' && x > 0)
  const secs = durs.length ? Math.min(...durs) : null
  const t = new Date(r.start_date).getTime()
  if (!secs || secs <= 0 || Number.isNaN(t)) return null
  return [t, t + secs * 1000]
}

/**
 * DATA-DUPLICATE-RUN-01 — two device rows describing one run: starts within `WINDOW_MINS`, distances within
 * `MAX_DISTANCE_RATIO` (unless one has none), and clock spans overlapping by at least `OVERLAP_SHARE` of the shorter.
 * Catches a 0 km Whoop copy beside the real run, which has the same start and length.
 */
function sameDeviceRun(a: ActivityLogRow, b: ActivityLogRow): boolean {
  const sa = spanOf(a), sb = spanOf(b)
  if (!sa || !sb) return false
  if (Math.abs(sa[0] - sb[0]) >= DUPLICATE_ACTIVITY.WINDOW_MINS * 60_000) return false
  const da = runDistance(a)?.km ?? 0, db = runDistance(b)?.km ?? 0
  if (da > 0 && db > 0 && Math.max(da, db) > DUPLICATE_ACTIVITY.MAX_DISTANCE_RATIO * Math.min(da, db)) return false
  const overlap = Math.min(sa[1], sb[1]) - Math.max(sa[0], sb[0])
  if (overlap <= 0) return false
  // No exception for a copy with no distance: a real treadmill run with HR and no distance must not vanish into a
  // run whose clock it touched (code review). A short 0 km fragment barely overlapping a run therefore stays a row.
  return overlap >= DUPLICATE_ACTIVITY.OVERLAP_SHARE * Math.min(sa[1] - sa[0], sb[1] - sb[0])
}

export interface WeeklyLoad {
  /** Runs matched to a prescribed session. What the ratio and §2's cap read. */
  linkedKm:  number
  /** Runs the plan did not prescribe. */
  offPlanKm: number
  /** What the runner actually ran. `linkedKm + offPlanKm`. */
  totalKm:   number
  /** NO-RUNNER-TURNED-AWAY-01, C2 — the longest single run that week, linked or not. The base-build checkpoint's
   *  long run is the longest of these, never the figure typed at signup. Optional so the many hand-built loads in
   *  tests and fixtures stay valid; `bucketLoadByPlanWeek` always sets it. */
  longestKm?: number
}

export const EMPTY_LOAD: WeeklyLoad = { linkedKm: 0, offPlanKm: 0, totalKm: 0, longestKm: 0 }

/**
 * The activity-log identity of a run, for the linked-set lookup. Mirrors the
 * ingest gateway's two id columns (ADR-011) and returns null when a row carries
 * neither — such a row can never be matched, so it is counted as off-plan.
 */
export function activityKey(r: {
  strava_activity_id?: number | string | null
  apple_health_uuid?:  string | null
}): string | null {
  if (r.strava_activity_id != null) return `s:${r.strava_activity_id}`
  if (r.apple_health_uuid  != null) return `h:${r.apple_health_uuid}`
  return null
}

export const isRun = (r: ActivityLogRow) => r.activity_type === 'Run' || r.sport_type === 'Run'

/** Heart-rate fields, each group copied whole so a kept row never mixes one copy's zones with another's. */
const HR_FIELD_GROUPS = [
  ['hr_pct_z1', 'hr_pct_z2', 'hr_pct_z3', 'hr_pct_z4_5', 'hr_in_zone_pct', 'hr_above_ceiling_pct', 'hr_below_floor_pct'],
  ['avg_hr'],
  ['max_hr'],
] as const

type RunIds = Pick<ActivityLogRow, 'strava_activity_id' | 'apple_health_uuid' | 'merged_keys'>
/** Every stored copy's `activityKey` for a (possibly merged) run. A lookup keyed on a copy, such as "which session
 *  was this run linked to", must try all of them: the copy that was linked may be the one not kept. */
export const copyKeys = (r: RunIds): string[] => r.merged_keys ?? ownKeys(r)
/** Both ids of one stored row. `activityKey` prefers the Strava id, but a HealthKit row Strava enriched carries both,
 *  and a link may name either (code review, DATA-DUPLICATE-RUN-01). */
const ownKeys = (r: RunIds): string[] => [
  r.strava_activity_id != null ? `s:${r.strava_activity_id}` : null,
  r.apple_health_uuid != null ? `h:${r.apple_health_uuid}` : null,
].filter((k): k is string => k != null)
const keysOf = copyKeys

/**
 * DATA-DUPLICATE-RUN-01 — one row standing for two copies of one run. Distance and identity come from `keep` (the
 * longer); a heart-rate group `keep` lacks comes from `other`, because the longer copy is often the one with no HR
 * (Strava's Apple Health write carries none, ADR-011) and dropping the watch copy would erase the run from the zone
 * rings. A NEW object: callers must not tell survivors by identity.
 */
function mergeCopies<T extends ActivityLogRow>(keep: T, other: T): T {
  const out = { ...keep } as unknown as Record<string, unknown>
  const k = keep as unknown as Record<string, unknown>, o = other as unknown as Record<string, unknown>
  for (const group of HR_FIELD_GROUPS) {
    if (group.every(f => k[f] == null) && group.some(f => o[f] != null)) for (const f of group) out[f] = o[f] ?? null
  }
  out.merged_keys = Array.from(new Set([...keysOf(keep), ...keysOf(other)]))
  return out as unknown as T
}

export interface DedupeOptions {
  /**
   * DATA-DUPLICATE-RUN-01 (code review round 8) — for a FITNESS reader (pace at a heart rate: race times, the
   * benchmark estimate, run history). Keep one copy WHOLE, preferring the one with heart rate, then the longer;
   * never borrow a field from the other copy, because one device's speed beside another's heart rate is a reading
   * neither device took. Load and zone readers leave it off: they want the longer distance and any heart rate.
   */
  fitness?: boolean
}

/** The copy a fitness reader keeps: the one with heart rate, else the longer. Carries every copy's key, nothing else. */
function fitnessKeep<T extends ActivityLogRow>(a: T, b: T): T {
  const hr = (r: T) => (r as unknown as { avg_hr?: number | null }).avg_hr != null
  // The heart-rate copy wins only if it measured a distance: a 0 km Whoop write with HR is not the run (round 9).
  const ok = (r: T) => hr(r) && (runDistance(r)?.km ?? 0) > 0
  const keep = ok(a) !== ok(b) ? (ok(a) ? a : b) : ((runDistance(b)?.km ?? 0) > (runDistance(a)?.km ?? 0) ? b : a)
  const other = keep === a ? b : a
  return { ...keep, merged_keys: Array.from(new Set([...keysOf(keep), ...keysOf(other)])) }
}

/** Whether a (possibly merged) run is matched to a session: any of its copies' keys is linked. */
export function isLinked(r: ActivityLogRow, linkedKeys: ReadonlySet<string>): boolean {
  return keysOf(r).some(k => linkedKeys.has(k))
}

/**
 * Collapse rows that describe the SAME physical run, keeping the longest.
 *
 * 🔴 NOT OPTIONAL, AND NOT MASKING. Measured on production 2026-09-27: the same
 * run is ingested twice as "Run (Strava)" and "Run (Connect)" — and once three
 * times — accounting for **63 km, 4.2% of the whole activity log**. Summing raw
 * rows is a provably wrong answer to "how far did they run", so a load figure
 * built on them is wrong on day one.
 *
 * ⚠️ The INGEST defect is filed separately (`ACTIVITY-DUPLICATE-01`). This is
 * the read side refusing to double-count history that already exists; it is not
 * a substitute for consolidation at write time, and this comment is here so the
 * next reader does not mistake it for one (SC-10's lesson: masked reads green).
 */
export function dedupeRuns<T extends ActivityLogRow>(rows: readonly T[], opts: DedupeOptions = {}): T[] {
  const out: T[] = []
  // REST-DAY-RUN-UNSEEN-01 — a hand log the runner said is a recorded run is not a second run. Dropped even when the
  // recorded copy is not in `rows`: a fitness reader filters some of those out, and the hand log must not stand in.
  for (const r of rows.filter(r => !isAnsweredSame(r)).sort((a, b) => a.start_date.localeCompare(b.start_date))) {
    const t = new Date(r.start_date).getTime()
    const d = r.distance_m ?? 0
    const dup = out.find(o => {
      // 🔴 LOAD-DEDUPE-MANUAL-01 — TWO DIFFERENT MANUAL UUIDS ARE TWO DIFFERENT
      // RUNS, FULL STOP. The uuid is `manual-w{n}-{day}-{week.date}` (`planWeekDate`), deterministic per
      // session, so this is exact where the rest of this function is a
      // heuristic — and the heuristic is WRONG here, because a manual log
      // stamps the moment it was ENTERED, not when the run happened. Measured
      // on production: two 7.5 km logs entered in one sitting for `w1-mon` and
      // `w1-wed` grouped as one run. **That silently deletes real volume from
      // the load model**, which is the opposite of what this function is for.
      // An off-plan log's key is unique per opening of the log sheet (DATA-DUPLICATE-RUN-01), so a retried save
      // upserts one row and two different keys are two runs here too. Merging identical off-plan logs by time was
      // tried and refused in review: two real runs backfilled with the sheet's defaults look identical.
      if (o.manual_uuid && r.manual_uuid && o.manual_uuid !== r.manual_uuid) return false
      // A log put on a past day carries no real time, so time cannot say it is this run. The runner is asked instead.
      if (isUntimedOffPlanLog(o) || isUntimedOffPlanLog(r)) return false
      if (sameDeviceRun(o, r)) return true
      const od = o.distance_m ?? 0
      return Math.abs(new Date(o.start_date).getTime() - t) < DUPLICATE_ACTIVITY.WINDOW_MINS * 60_000
        && Math.abs(od - d) <= DUPLICATE_ACTIVITY.DISTANCE_TOLERANCE_PCT / 100 * Math.max(od, d, 1)
    })
    // Keep the longer record — a truncated duplicate must not shrink the week.
    if (!dup) out.push(r)
    // Longer by what the run counts as (`runDistance`), so a typed distance outranks a copy that measured nothing.
    else if (opts.fitness) out[out.indexOf(dup)] = fitnessKeep(dup, r)
    else out[out.indexOf(dup)] = (runDistance(r)?.km ?? 0) > (runDistance(dup)?.km ?? 0) ? mergeCopies(r, dup) : mergeCopies(dup, r)
  }
  return out
}

/**
 * Bucket the activity log into plan weeks, splitting linked from off-plan.
 *
 * Pure — the caller fetches. Keyed by `week.n` (NOT array position), per
 * ADR-013 and PLAN-WEEK-COLLISION-01.
 *
 * @param linkedKeys `activityKey()` of every run already matched to a session.
 *                   Build it from `run_analysis` AND `session_completions`: a
 *                   manual log writes a completion without ever reaching
 *                   `run_analysis`, so either alone under-counts `linkedKm`.
 */
export function bucketLoadByPlanWeek(
  plan:        Pick<Plan, 'weeks'>,
  rows:        readonly ActivityLogRow[],
  linkedKeys:  ReadonlySet<string>,
): Map<number, WeeklyLoad> {
  const out = new Map<number, WeeklyLoad>()
  if (!plan?.weeks?.length) return out

  for (const row of dedupeRuns(rows.filter(isRun))) {
    const idx  = getWeekIndexForDate(plan.weeks, new Date(row.start_date))
    const week = plan.weeks[idx]
    if (!week) continue
    // ⚠️ `getWeekIndexForDate` FALLS BACK to the nearest past week (or week 0)
    // for a date outside the plan. A run from before the plan started would
    // otherwise land in week 1 and read as off-plan volume the runner never did
    // during the block. Measured: 78 of 99 unlinked runs in production PREDATE
    // their user's plan — HealthKit history backfill, 79% of the raw figure.
    // Dropping them is the difference between 63.5% and the true 26.9%.
    if (!isInsidePlanWeek(week, row.start_date)) continue

    const n   = weekNAt(plan.weeks, idx)
    // UNMEASURED-DISTANCE-01 (Coaching Board 2026-10-22): a runner-reported distance counts for VOLUME; counting it is
    // safer for load than counting zero (Willy). Unknown stays 0 here, as before.
    const km  = runDistance(row)?.km ?? 0
    const cur = out.get(n) ?? { ...EMPTY_LOAD }
    if (isLinked(row, linkedKeys)) cur.linkedKm += km
    else cur.offPlanKm += km
    cur.totalKm = cur.linkedKm + cur.offPlanKm
    cur.longestKm = Math.max(cur.longestKm ?? 0, km)
    out.set(n, cur)
  }
  return out
}

/** Is this date inside the week's own 7-day window? Guards the fallback above. */
export function isInsidePlanWeek(week: { date?: string }, isoDate: string): boolean {
  if (!week?.date) return false
  const start = new Date(`${String(week.date).slice(0, 10)}T00:00:00`)
  if (Number.isNaN(start.getTime())) return false
  const end = new Date(start); end.setDate(end.getDate() + 7)
  const d = new Date(isoDate)
  return d >= start && d < end
}

/** The prior weeks' figures the acute:chronic ratio compares against, most-recent first. */
export function priorWeeks(
  loads: ReadonlyMap<number, WeeklyLoad>,
  weekN: number,
  count: number,
  pick: (w: WeeklyLoad) => number = w => w.linkedKm,
): number[] {
  return Array.from(loads.entries())
    .filter(([n]) => n < weekN)
    .sort(([a], [b]) => b - a)
    .slice(0, count)
    .map(([, w]) => pick(w))
}
