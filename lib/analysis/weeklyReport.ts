import {
  acuteChronicRatioOrNull,
  coachingSessionType,
  zoneDisciplineScore,
  shadowLoadPct,
  EF_DECLINE_THRESHOLD_PCT,
} from '@/lib/engine'
import type { CoachingFlag } from './coachingFlag'
import { hasFastFinish } from './sessionWords'

type ReportWeek = { sessions: Record<string, { type: string; role?: string; label?: string | null; distance_km?: number | null; lr_segment_pace?: string | null } | null | undefined> }

export type InsightPriority = 'load_spike' | 'zone_drift' | 'shadow_load' | 'ef_decline' | 'solid_week' | 'low_data'

/**
 * A single session selected from the week to be named explicitly in the report
 * body. Either the session that pulled the signal down hardest ('concerning')
 * or — when the week was clean — the standout positive session ('standout').
 * Null when neither applies (week was unremarkable in both directions).
 */
export interface SpotlightSession {
  dayLabel:    string                 // 'Wednesday'
  type:        string                 // `coachingSessionType`: 'easy', 'long', 'quality', etc.
  distanceKm:  number | null
  totalScore:  number | null          // 0–100
  verdict:     string | null          // 'off_target' | 'concerning' | 'nailed' | ...
  hrInZonePct: number | null
  efTrendPct:  number | null          // % vs 4-week baseline
  /** Whether this session is being called out as a problem or a positive anchor. */
  polarity:    'concerning' | 'standout'
}

/** Row shape consumed by pickSpotlightSession. Mirrors run_analysis select. */
export interface RunAnalysisRow {
  session_day:    string              // 'week_3_wednesday'
  total_score:    number | null
  verdict:        string | null
  hr_in_zone_pct: number | null
  ef_trend_pct:   number | null
}

const DAY_TITLE: Record<string, string> = {
  monday:    'Monday',
  tuesday:   'Tuesday',
  wednesday: 'Wednesday',
  thursday:  'Thursday',
  friday:    'Friday',
  saturday:  'Saturday',
  sunday:    'Sunday',
  // What stored rows actually carry.
  mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday',
}

/**
 * Picks one session per week to name explicitly in the report body.
 *
 * Selection logic (in order):
 *   1. Concerning — lowest total_score, gated to verdicts 'off_target' or
 *      'concerning'. The session that pulled the week down hardest.
 *   2. Standout — when no concerning session exists, the HIGHEST total_score,
 *      gated to verdict 'nailed' (the same VERDICT_BANDS.nailed threshold).
 *      Gives the model a positive anchor on clean weeks rather than a generic
 *      "solid week" message.
 *   3. Null — neither bucket has a qualifying session. Week was unremarkable.
 *
 * Reuses VERDICT_BANDS semantics implicitly via the verdict string — never
 * duplicates the numeric threshold (single source of truth in constants.ts).
 */
export function pickSpotlightSession(
  analyses: RunAnalysisRow[],
  week: ReportWeek,
  weekN: number,
): SpotlightSession | null {
  if (!analyses.length) return null

  const scored = analyses.filter(a => a.total_score != null)
  // A long run built to get faster is never singled out: it may have been scored against the easy ceiling it was told to
  // pass, and the stored row does not say which (as in the daily coach note).
  const fastFinish = (a: RunAnalysisRow) => hasFastFinish(week.sessions[a.session_day.replace(`week_${weekN}_`, '')])
  if (!scored.length) return null

  // Try concerning first — the down-pull is the more actionable coaching signal.
  const worst = [...scored].sort(
    (a, b) => (a.total_score as number) - (b.total_score as number),
  )[0]
  if (worst && (worst.verdict === 'off_target' || worst.verdict === 'concerning')) {
    // Nor is the next one down: it is not what pulled the week down hardest.
    return fastFinish(worst) ? null : toSpotlight(worst, week, weekN, 'concerning')
  }

  // Fall back to standout — pick the highest-scoring nailed session as a positive anchor.
  const best = scored.filter(a => !fastFinish(a)).sort(
    (a, b) => (b.total_score as number) - (a.total_score as number),
  )[0]
  if (best && best.verdict === 'nailed') {
    return toSpotlight(best, week, weekN, 'standout')
  }

  return null
}

function toSpotlight(
  row: RunAnalysisRow,
  week: ReportWeek,
  weekN: number,
  polarity: 'concerning' | 'standout',
): SpotlightSession | null {
  const dayKey  = row.session_day.replace(`week_${weekN}_`, '')
  const session = week.sessions[dayKey]
  if (!session) return null

  return {
    dayLabel:    DAY_TITLE[dayKey] ?? dayKey,
    type:        coachingSessionType(session as Parameters<typeof coachingSessionType>[0]),
    distanceKm:  session.distance_km ?? null,
    totalScore:  row.total_score,
    verdict:     row.verdict,
    hrInZonePct: row.hr_in_zone_pct != null ? Number(row.hr_in_zone_pct) : null,
    efTrendPct:  row.ef_trend_pct  != null ? Number(row.ef_trend_pct)  : null,
    polarity,
  }
}

export interface WeeklyReportInput {
  weekN:                  number
  sessionsCompleted:      number
  sessionsPlanned:        number
  sessionsPlannedToDate:  number       // sessions due by today (mid-week context)
  /** Runs matched to a prescribed session (LOG-OFFPLAN-01). */
  linkedKm:               number
  /** Runs the plan did not prescribe. Clause 1: the report states what the
   *  runner ACTUALLY ran, so this is added in below. */
  offPlanKm:              number
  plannedKm:              number
  plannedKmToDate:        number       // km due by today (mid-week context)
  priorWeeksKm:           number[]     // last 4 weeks LINKED km, most-recent first
  sessionFlagCounts:      Record<CoachingFlag, number>
  hrInZoneData:           { hrInZonePct: number | null; actualLoadKm: number | null }[]
  efTrendPct:             number | null // % change vs baseline
  /** A long run with a faster finish is inside `hrInZoneData`, so the zone score cannot choose the insight. */
  zoneScoreMixed?:        boolean
}

export interface WeeklyReportData {
  sessionsCompleted:   number
  sessionsPlanned:     number
  totalKmActual:       number
  totalKmPlanned:      number
  /** NULL when there is no normal yet (LOAD-SHAPE-NO-HISTORY-01): the tile then says so, never "right on your normal". */
  acuteChronicRatio:   number | null
  zoneDisciplineScore: number | null   // null when no Strava-analysed HR data
  /** The score stands (the tile and share card show it), but the report's words leave it out this week. */
  zoneScoreMixed?:     boolean
  avgRpe:              number | null   // not computed here — passed in from session_completions
  dominantFlag:        CoachingFlag
  primaryInsight:      InsightPriority
}

/** Computes deterministic weekly report data. AI prompt templates consume this. */
export function computeWeeklyReportData(input: WeeklyReportInput): WeeklyReportData {
  // LOG-OFFPLAN-01 — TWO figures, deliberately.
  //   ratio  ← LINKED only. Clause 2: the acute:chronic trigger auto-trims, and
  //            a runner's own extra easy run must not shrink next week.
  //   shadow ← TOTAL. Clause 1: "actual load" is a measurement of what happened,
  //            and excluding real running makes it wrong.
  const totalKm = input.linkedKm + input.offPlanKm
  const ratio   = acuteChronicRatioOrNull(input.linkedKm, input.priorWeeksKm)
  const zdScore = zoneDisciplineScore(input.hrInZoneData)
  const shadow  = shadowLoadPct(totalKm, input.plannedKm)
  const dominant = dominantFlag(input.sessionFlagCounts)

  return {
    sessionsCompleted:   input.sessionsCompleted,
    sessionsPlanned:     input.sessionsPlanned,
    totalKmActual:       totalKm,
    totalKmPlanned:      input.plannedKm,
    acuteChronicRatio:   ratio,
    zoneDisciplineScore: zdScore,
    zoneScoreMixed:      input.zoneScoreMixed ?? false,
    avgRpe:              null,
    dominantFlag:        dominant,
    // No history is no spike: 1 keeps the insight exactly as it chose before.
    primaryInsight:      selectPrimaryInsight(ratio ?? 1, input.zoneScoreMixed ? null : zdScore, shadow, input.efTrendPct, input.sessionsCompleted, input.sessionsPlannedToDate),
  }
}

function dominantFlag(counts: Record<CoachingFlag, number>): CoachingFlag {
  if (counts.flag > 0)  return 'flag'
  if (counts.watch > 1) return 'watch'
  return 'ok'
}

/**
 * Priority order for insight selection:
 * 1. Load spike (acute:chronic > 1.3)
 * 2. Zone drift (discipline < 70)
 * 3. Shadow load (>15% over plan)
 * 4. EF decline (>8% drop)
 * 5. Low data (< 2 sessions completed)
 * 6. Solid week
 */
function selectPrimaryInsight(
  ratio: number,
  zdScore: number | null,
  shadowPct: number,
  efTrend: number | null,
  sessionsCompleted: number,
  sessionsPlannedToDate: number,
): InsightPriority {
  // low_data: only fire when 2+ sessions were due by today but fewer than 2 logged.
  // Early-week (0–1 sessions due) never counts as low data — there's nothing to have done yet.
  if (sessionsCompleted < 2 && sessionsPlannedToDate >= 2) return 'low_data'
  if (ratio >= 1.3)                        return 'load_spike'
  if (zdScore !== null && zdScore < 70)    return 'zone_drift'
  if (shadowPct > 15)                      return 'shadow_load'
  if (efTrend !== null && efTrend < EF_DECLINE_THRESHOLD_PCT) return 'ef_decline'
  return 'solid_week'
}
