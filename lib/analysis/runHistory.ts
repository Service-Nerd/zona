// Cohort similarity and the aerobic trend — CoachingPrinciples §58, past-self comparison.
//
// ⚠️ THE READER LEFT, THE ANALYSIS STAYED (`ADR027-B7-PURITY-PAID`, 2026-12-01). This file was
// one of five engine-directory modules reaching a Supabase client, and the engine is about to
// become a package (ADR-027 B7 step 3) whose contract is "takes inputs, returns a plan". **One of
// its sixteen exports did the fetching; the other fifteen are arithmetic on rows already in hand.**
// `fetchRunHistory`, its row type and its column mapper moved to
// `lib/supabase/fetchRunHistory.ts`; `RunRecord` is still declared HERE, because the shape the
// analysis consumes is the analysis's own vocabulary and the reader is one producer of it.
//
// 🔻 `RunRecord.source` AND `ActivitySource` ARE READ BY NOTHING — measured 2026-12-01, zero
// references repo-wide outside their own declaration. The reader stamps `'strava'` on every row
// regardless of what the table says. Filed as `RUNHISTORY-SOURCE-SYNTHETIC-01`; carried unchanged
// here because a field with no consumer cannot produce a wrong answer, and correcting it is a
// typed change (`strava_activities.source` has THREE values; this union has two).

import { COHORT_SIMILARITY, RUN_HR_PLAUSIBLE, TREND_SERIES, DUPLICATE_ACTIVITY } from '@/lib/engine'

export type ActivitySource = 'apple_health' | 'strava'

export interface RunRecord {
  source: ActivitySource
  startDate: Date
  distanceKm: number
  movingTimeSec: number
  avgHr: number | null
  avgSpeedMs: number | null
  hrInZonePct: number | null
  hrAboveCeilingPct: number | null
  hrBelowFloorPct: number | null
  /** Every stored copy's id (`copyKeys`), to join this run to what was recorded about it. */
  keys: string[]
  /** A hand log's id, which names its session. Null for a device's run. */
  manualUuid: string | null
  /** Share of the run in each zone, under the runner's current zones. Null when it was never split. */
  zoneSplit: { z1: number | null; z2: number | null; z3: number | null; z4_5: number | null } | null
}

export interface CohortSummary {
  cohortSize: number
  avgHr: number | null
  avgPaceSecPerKm: number | null
  medianDistanceKm: number
}

export type HrBand = 'low' | 'mid' | 'high'

/**
 * Is this value a heart rate a human produced while RUNNING?
 *
 * The single gate on every HR average this app computes. Added 2026-09-12
 * after the Coach screen told the founder his easy runs averaged 77 bpm in
 * April and 146 now, and Kit narrated the 69-bpm "rise" as a real loss of
 * aerobic fitness. Both numbers came from `strava_activities.avg_hr` with no
 * check anywhere between the row and the sentence.
 *
 * Excluding a bad row is the right remedy rather than suppressing the whole
 * card: one corrupt activity in a month should cost that activity, not the
 * month. If a bucket ends up with no plausible HR at all, `meanHr` returns
 * null and the trend declines to claim anything — which is the honest result.
 */
export function isPlausibleRunHr(hr: number | null | undefined): hr is number {
  return typeof hr === 'number' && Number.isFinite(hr)
    && hr >= RUN_HR_PLAUSIBLE.MIN_BPM && hr <= RUN_HR_PLAUSIBLE.MAX_BPM
}

/**
 * Mean HR across runs, or null when none of them carry a usable one.
 *
 * NULL, NEVER ZERO. Same rule as `sessionKm` (SESSION-KM-01): a 0 here would
 * assert "these runs averaged no heart rate", which the trend would then read
 * as a real value and compare against.
 */
export function meanHr(runs: { avgHr: number | null }[]): number | null {
  const hrs = runs.map(r => r.avgHr).filter(isPlausibleRunHr)
  if (!hrs.length) return null
  return Math.round(hrs.reduce((s, v) => s + v, 0) / hrs.length)
}

export function classifyHrBand(avgHr: number | null): HrBand | null {
  if (avgHr === null) return null
  if (avgHr < COHORT_SIMILARITY.HR_BAND_BREAKPOINTS.low) return 'low'
  if (avgHr < COHORT_SIMILARITY.HR_BAND_BREAKPOINTS.mid) return 'mid'
  return 'high'
}

/** §58's distance axis, on its own: before a run there is no heart rate to match on. */
export function runsNearDistance(cohort: RunRecord[], distanceKm: number): RunRecord[] {
  const tol = COHORT_SIMILARITY.DISTANCE_TOLERANCE_PCT / 100
  return cohort.filter(r => r.distanceKm >= distanceKm * (1 - tol) && r.distanceKm <= distanceKm * (1 + tol))
}

/** §58's window: a runner with plenty of recent runs is compared with the last six months, everyone else with the year. */
export function withinCohortWindow(history: RunRecord[], now: Date): RunRecord[] {
  const since = (days: number) => history.filter(r => r.startDate.getTime() >= now.getTime() - days * 86_400_000)
  return since(pickWindowDays(since(COHORT_SIMILARITY.WINDOW_DAYS_DENSE).length))
}

/**
 * Two-axis similarity (cut #1): distance band + HR band.
 * Excludes the run being analysed (matched by start-date timestamp).
 */
export function findSimilarRuns(
  cohort: RunRecord[],
  target: { distanceKm: number; avgHr: number | null },
  excludeStartDate: Date,
): RunRecord[] {
  const targetBand = classifyHrBand(target.avgHr)
  const excludeMs  = excludeStartDate.getTime()

  return runsNearDistance(cohort, target.distanceKm).filter(r => {
    // DATA-DUPLICATE-RUN-01: the run under analysis can sit in history as another device's copy, a few seconds or
    // minutes off (or merged under that copy's start). Nobody starts a second run inside the duplicate window.
    if (Math.abs(r.startDate.getTime() - excludeMs) < DUPLICATE_ACTIVITY.WINDOW_MINS * 60_000) return false
    if (targetBand && classifyHrBand(r.avgHr) !== targetBand) return false
    return true
  })
}

/** No time-in-zone here: `hrInZonePct` is the EASY-zone share of every run. See `prescribedCohortShare.ts`. */
export function summariseCohort(cohort: RunRecord[]): CohortSummary | null {
  if (!cohort.length) return null

  // meanHr is the owner; this local is kept only for the count below it.
  const hrs     = cohort.map(r => r.avgHr).filter(isPlausibleRunHr)
  const paces   = cohort
    .filter(r => r.movingTimeSec > 0 && r.distanceKm > 0)
    .map(r => r.movingTimeSec / r.distanceKm)
  const dists   = cohort.map(r => r.distanceKm).slice().sort((a, b) => a - b)

  return {
    cohortSize:       cohort.length,
    avgHr:            meanHr(cohort),
    avgPaceSecPerKm:  paces.length   ? Math.round(paces.reduce((s, v) => s + v, 0) / paces.length)     : null,
    medianDistanceKm: dists[Math.floor(dists.length / 2)],
  }
}

/** Dense-user window selection — see CoachingPrinciples §58. */
export function pickWindowDays(runsInLastSixMonths: number): number {
  return runsInLastSixMonths >= COHORT_SIMILARITY.DENSE_THRESHOLD
    ? COHORT_SIMILARITY.WINDOW_DAYS_DENSE
    : COHORT_SIMILARITY.WINDOW_DAYS_DEFAULT
}

// ──────────────────────────────────────────────────────────────────────────
// Multi-month trend (AI-DEPTH-03)
// ──────────────────────────────────────────────────────────────────────────
//
// Same-effort runs bucketed by month, producing an HR-over-time series at a
// fixed distance band. Surfaces the "engine getting stronger" evidence that
// the reframe (and the Coach screen, when wired) leans on for Tier A claims.
//
// Methodology: filter history to runs matching the anchor distance ±tolerance,
// bucket by year-month, compute per-bucket avg HR + avg pace. Only return a
// series when MIN_BUCKETS, MIN_RUNS_PER_BUCKET, and MIN_TOTAL_RUNS all clear.

export interface TrendBucket {
  /** First day of the bucket month (UTC). */
  monthStart: Date
  /** 'YYYY-MM' bucket key — stable for serialisation. */
  monthKey: string
  /** Short label for prompts — e.g. 'Mar', 'May'. */
  shortLabel: string
  cohortSize: number
  avgHr: number | null
  avgPaceSecPerKm: number | null
}

export interface TrendSeries {
  sessionType: string
  /** Anchor distance the cohort was matched to. */
  distanceKm: number
  windowMonths: number
  buckets: TrendBucket[]  // chronological, oldest first
  /** Convenience: HR delta from first bucket to last (signed; negative = drop). */
  hrDeltaBpm: number | null
  /** Pace delta from first to last bucket (signed; negative = faster). */
  paceDeltaSec: number | null
  /** True when HR delta passes the MIN_HR_DELTA_BPM threshold — the prompt
   *  should only cite the HR direction when this is true. */
  hrIsTrending: boolean
  /** Same for pace. */
  paceIsTrending: boolean
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * The runs a trend is built from: within ±`COHORT_SIMILARITY.DISTANCE_TOLERANCE_PCT` of the anchor distance, inside the
 * window, bucketed by calendar month. ONE owner, read by `buildHrTrendSeries` and `trendReadiness`, so the card's
 * "4 of 6" can never count a different set of runs from the series it is waiting for (COACH-TREND-PENDING-01).
 */
function trendCohort(history: RunRecord[], anchor: { distanceKm: number }, windowMonths: number) {
  const tol = COHORT_SIMILARITY.DISTANCE_TOLERANCE_PCT / 100
  const lo = anchor.distanceKm * (1 - tol)
  const hi = anchor.distanceKm * (1 + tol)
  const cutoff = new Date()
  cutoff.setMonth(cutoff.getMonth() - windowMonths)
  const matching = history.filter(r => r.distanceKm >= lo && r.distanceKm <= hi && r.startDate >= cutoff)
  const bucketMap = new Map<string, RunRecord[]>()
  for (const r of matching) {
    const key = `${r.startDate.getUTCFullYear()}-${String(r.startDate.getUTCMonth() + 1).padStart(2, '0')}`
    if (!bucketMap.has(key)) bucketMap.set(key, [])
    bucketMap.get(key)!.push(r)
  }
  return { matching, bucketMap }
}

/** How close a runner is to a trend: matching runs toward `MIN_TOTAL_RUNS`, and months holding `MIN_RUNS_PER_BUCKET`. */
export interface TrendReadiness { runs: number; needRuns: number; months: number; needMonths: number }

export function trendReadiness(
  history: RunRecord[],
  anchor: { distanceKm: number },
  windowMonths: number = TREND_SERIES.DEFAULT_WINDOW_MONTHS,
): TrendReadiness {
  const base = { needRuns: TREND_SERIES.MIN_TOTAL_RUNS, needMonths: TREND_SERIES.MIN_BUCKETS }
  if (!history.length || anchor.distanceKm <= 0) return { runs: 0, months: 0, ...base }
  const { matching, bucketMap } = trendCohort(history, anchor, windowMonths)
  const months = Array.from(bucketMap.values()).filter(r => r.length >= TREND_SERIES.MIN_RUNS_PER_BUCKET).length
  return { runs: matching.length, months, ...base }
}

/**
 * Build a trend series from a runner's history, anchored to a specific
 * session type + distance. Returns null when there isn't enough data to
 * make a non-noisy claim (threshold-gated).
 *
 * `history` is expected to be pre-filtered to the relevant window. The
 * function does its own month-bucket aggregation.
 */
export function buildHrTrendSeries(
  history: RunRecord[],
  anchor: { sessionType: string; distanceKm: number },
  windowMonths: number = TREND_SERIES.DEFAULT_WINDOW_MONTHS,
): TrendSeries | null {
  if (!history.length || anchor.distanceKm <= 0) return null

  const { matching, bucketMap } = trendCohort(history, anchor, windowMonths)
  if (matching.length < TREND_SERIES.MIN_TOTAL_RUNS) return null

  const sortedKeys = Array.from(bucketMap.keys()).sort()
  const buckets: TrendBucket[] = []
  for (const key of sortedKeys) {
    const runs = bucketMap.get(key)!
    if (runs.length < TREND_SERIES.MIN_RUNS_PER_BUCKET) continue
    const paces = runs
      .filter(r => r.movingTimeSec > 0 && r.distanceKm > 0)
      .map(r => r.movingTimeSec / r.distanceKm)
    const [yStr, mStr] = key.split('-')
    const monthIdx = Number(mStr) - 1
    buckets.push({
      monthStart: new Date(Date.UTC(Number(yStr), monthIdx, 1)),
      monthKey: key,
      shortLabel: SHORT_MONTHS[monthIdx] ?? key,
      cohortSize: runs.length,
      avgHr: meanHr(runs),
      avgPaceSecPerKm: paces.length ? Math.round(paces.reduce((s, v) => s + v, 0) / paces.length) : null,
    })
  }

  if (buckets.length < TREND_SERIES.MIN_BUCKETS) return null

  const first = buckets[0]
  const last = buckets[buckets.length - 1]
  const hrDeltaBpm = (first.avgHr !== null && last.avgHr !== null) ? last.avgHr - first.avgHr : null
  const paceDeltaSec = (first.avgPaceSecPerKm !== null && last.avgPaceSecPerKm !== null)
    ? last.avgPaceSecPerKm - first.avgPaceSecPerKm
    : null
  const hrIsTrending = hrDeltaBpm !== null && Math.abs(hrDeltaBpm) >= TREND_SERIES.MIN_HR_DELTA_BPM
  const paceIsTrending = paceDeltaSec !== null && Math.abs(paceDeltaSec) >= TREND_SERIES.MIN_PACE_DELTA_SEC

  return {
    sessionType: anchor.sessionType,
    distanceKm: anchor.distanceKm,
    windowMonths,
    buckets,
    hrDeltaBpm,
    paceDeltaSec,
    hrIsTrending,
    paceIsTrending,
  }
}
