// LOG-ONE-INTENTION-01 — the single owner of "which run is this session?"
// asked CLIENT-SIDE, before the runner is made to choose.
//
// 🔴 WHY THIS IS A MODULE AND NOT A SECOND `useMemo`.
// `DashboardClient` computed this inline for the SESSION screen only, keyed on
// `activeSessionData` — so Today, which already holds `stravaRuns` and today's
// session, could not answer the same question and offered the runner a choice
// instead: "Log this session" or "Log manually", two words for one intention.
//
// Copying the twelve lines into `TodayScreen` would have made a second
// classifier of the same thing, which is this repo's most expensive recorded
// duplication class — the tier order written three times, the deload cadence in
// five places, `sumWeeklyKm` by hand in six. A classifier that drifts from its
// twin is worse than either, because both look right in isolation.
//
// ⚠️ IT IS NOT THE SERVER'S MATCHER, AND MUST NOT BECOME IT. The ingest path
// (`autoMatchAndAnalyse`) auto-LINKS silently and is deliberately gated at HIGH
// confidence only — POST-RUN-01: "wrong link is worse than a picker tap". This
// one only decides what to SHOW a runner who is standing in front of the
// screen, so medium is allowed: the run's name, distance and time are all
// visible and tapping is consent (AUTO-MATCH-02). Same source data, different
// consequence, and the confidence gates differ for that reason.

import { copyKeys, dedupeRuns, getSessionsForDate, isLinked, isRun, isRunSessionType, parseLocalDate, type ActivityLogRow } from '@/lib/engine/client'
import { findMatchCandidates } from '@/lib/analysis/sessionMatch'
import { parseEffortCount, stravaIdOf } from '@/lib/ui/doneActuals'
import { isRealRun } from '@/lib/ui/extraRuns'

export interface AutoMatch {
  activity: unknown
  confidence: 'high' | 'medium'
}

const DAY_OFFSET: Record<string, number> = {
  mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6,
}

/**
 * The calendar date a session falls on. Exported because getting this wrong is
 * silent: a Sunday-night run read against the wrong week's date simply fails to
 * match, and the runner is shown a picker for a run we already had.
 */
export function sessionDateFor(weekStartDate: string, dayKey: string): Date | null {
  if (!weekStartDate) return null
  const d = parseLocalDate(weekStartDate)
  if (!d || Number.isNaN(d.getTime())) return null
  d.setDate(d.getDate() + (DAY_OFFSET[dayKey] ?? 0))
  return d
}

type Link = { status?: string | null; strava_activity_id?: string | number | null; strava_activity_name?: string | null; apple_health_uuid?: string | null } | null | undefined
type Completions = Record<string, Record<string, Link> | null | undefined>

/** What the runner's log already says about the runs being offered. Both screens build it here, so they cannot disagree. */
export interface MatchContext {
  /** Keys of every run a session holds. */
  linked: ReadonlySet<string>
  /** Every planned run on this date is skipped or holds its recording, so any other run that day is free. False until
   *  the log has been read. `except` leaves out the session asking: its week's
   *  start and its day key, because another week's session can share the key. */
  settledOn: (date: Date, except?: { weekStart: string; dayKey: string }) => boolean
}

export function matchContext({ completions, rows, weeks, overrides }: {
  completions: Completions
  rows: readonly ActivityLogRow[] | null | undefined
  weeks: Parameters<typeof getSessionsForDate>[0]
  overrides: Parameters<typeof getSessionsForDate>[2]
}): MatchContext {
  return {
    linked: linkedRunKeys(completions, rows),
    settledOn: (date, except) => !!rows && getSessionsForDate(weeks, new Date(date.getFullYear(), date.getMonth(), date.getDate()), overrides)
      .filter(e => isRunSessionType(e.session.type) && !(except && e.originalDay === except.dayKey && e.week.date === except.weekStart))
      .every(e => settled(completions[e.weekN]?.[e.originalDay])),
  }
}

/** A run logged by hand, or topped up with "Add a run", names no recording for part of itself: a recording left over
 *  that day may be that part, so the day is not settled. */
const settled = (c: Link) => c?.status === 'skipped'
  || (c?.status === 'complete' && (c.apple_health_uuid != null || c.strava_activity_id != null) && parseEffortCount(c.strava_activity_name) === 1)

/** Every key of every run a session holds (`h:` / `s:`). A run stored twice counts through any copy, so `rows` (the
 *  activity log) widens the set from the copy that was linked to the ones that were not. */
export function linkedRunKeys(completions: Completions, rows: readonly ActivityLogRow[] | null | undefined): Set<string> {
  const keys = new Set(Object.values(completions).flatMap(w => Object.values(w ?? {})).flatMap(c => [
    c?.strava_activity_id != null && `s:${c.strava_activity_id}`, c?.apple_health_uuid && `h:${c.apple_health_uuid}`,
  ]).filter((k): k is string => !!k))
  return withCopies(keys, rows ?? [])
}

function withCopies(held: ReadonlySet<string>, rows: readonly ActivityLogRow[]): Set<string> {
  const keys = new Set(held)
  for (const r of dedupeRuns(rows.filter(isRun))) if (isLinked(r, keys)) copyKeys(r).forEach(k => keys.add(k))
  return keys
}

/** A loaded run (HealthKit row or live Strava API run) as a log row. */
type Offered = Parameters<typeof stravaIdOf>[0] & { start_date: string; elapsed_time?: number | null; reported_distance?: number | null; type?: string | null; sport_type?: string | null }
const asRow = (r: Offered): ActivityLogRow => ({
  start_date: r.start_date, distance_m: r.distance ?? null, activity_type: r.type ?? null, sport_type: r.sport_type ?? null,
  strava_activity_id: stravaIdOf(r), apple_health_uuid: r.apple_health_uuid ?? null, manual_uuid: null,
  elapsed_time_s: r.elapsed_time ?? r.moving_time ?? null, moving_time_s: r.moving_time ?? null,
})

/**
 * The run this session most likely is, or null.
 *
 * MATCH-LINKED-RUN-01 — `log` is required: without it a run another session holds was offered as "Not linked yet".
 * A run from the session's own day comes before any other, whatever its score; one from another day is offered only when
 * that day's own planned runs are settled, because until then it is evidence for that day (Design Board 2026-12-26).
 *
 * Pure and synchronous — `findMatchCandidates` is pure, which is what makes it
 * safe to ask on render rather than behind a round trip. `null` means "we do
 * not know", never "there was no run": the caller opens manual entry, it does
 * not tell the runner we looked and found nothing.
 */
export function resolveAutoMatch(
  session: unknown,
  weekStartDate: string | undefined,
  dayKey: string | undefined,
  activities: readonly unknown[],
  log: MatchContext,
): AutoMatch | null {
  if (!session || !weekStartDate || !dayKey || !activities?.length) return null
  if (!isRunSessionType((session as { type?: string }).type)) return null
  // 🔴 AUTOMATCH-MOVED-DATE-01 — match against the day the session SITS on. Callers pass
  // `session.key`, which is the ORIGINAL day (the completion key), so a run moved from Tuesday
  // to Wednesday was matched against Tuesday's activities. Plan and Today both hand over
  // `rawDate`, the date the runner sees; only a path without it (a deep link to a run that is
  // already linked) falls back to the week start + day key.
  const raw = (session as { rawDate?: unknown }).rawDate
  const fromRaw = raw instanceof Date ? new Date(raw) : typeof raw === 'string' ? new Date(raw) : null
  const when = fromRaw && !Number.isNaN(fromRaw.getTime())
    ? new Date(fromRaw.getFullYear(), fromRaw.getMonth(), fromRaw.getDate())
    : sessionDateFor(weekStartDate, dayKey)
  if (!when) return null
  // 🔴 THIS WAS A LAZY `require('@/lib/coaching/sessionMatch')` INSIDE A try/catch, AND
  // IT MADE THIS OWNER UNPROVABLE (found 2026-10-08 while gating
  // LOG-UPDATE-SILENT-RELINK-01).
  //
  // Under `environment: 'node'` the aliased `require` throws, the catch swallowed it,
  // and the function returned `null` — which is indistinguishable from "no match".
  // So `findMatchCandidates` reported `confidence: 'high'` on the same inputs where
  // this returned null, and **all four existing arms in `logOneIntention.test.ts`
  // asserted only null-returning cases, so every one of them passed VACUOUSLY.** They
  // would pass against `() => null`. The single owner created to stop two classifiers
  // drifting had no arm proving it can match at all.
  //
  // ⚠️ THERE WAS NO CIRCULARITY TO JUSTIFY IT — `sessionMatch.ts` does not import this
  // module, verified. A static import changes WHEN the module loads, never WHETHER:
  // webpack resolved the aliased require in the Next build and resolves the import
  // the same way. The catch is gone with it, because a silent catch over a pure
  // function has nothing to fail on and was hiding a resolution error, not a data one.
  type Args = Parameters<typeof findMatchCandidates>
  // The matcher looks two days either way. A live Strava copy of a held run is in no log row, so copies are found here too.
  const near = (activities as Offered[]).filter(r => Math.abs(new Date(r.start_date).getTime() - when.getTime()) <= 3 * 86_400_000)
  const held = withCopies(log.linked, near.map(asRow))
  const free = near.filter(r => {
    const s = stravaIdOf(r), start = new Date(r.start_date)
    return !(r.apple_health_uuid && held.has(`h:${r.apple_health_uuid}`)) && !(s != null && held.has(`s:${s}`))
      && isRealRun((r.distance || r.reported_distance || 0) / 1000, r.moving_time)
      && (start.toDateString() === when.toDateString() || log.settledOn(start, { weekStart: weekStartDate, dayKey }))
  })
  const found = findMatchCandidates(session as Args[0], when, free as unknown as Args[2])
  const top = found.find(c => new Date(c.activity.start_date).toDateString() === when.toDateString()) ?? found[0]
  if (!top) return null
  if (top.confidence === 'high' || top.confidence === 'medium') {
    return { activity: top.activity, confidence: top.confidence }
  }
  return null
}

/** The offered run, only when it is this session's own: run on its day, and not one that may belong to the other half
 *  of a double. A half logged by hand names no recording, so one found that day may be that half. Today's "You ran." and
 *  the sheet on opening both ask here (MISSED-SHEET-HAS-RUN-01). */
export function ownDayRun(match: AutoMatch | null, day: Date, otherAnswered: boolean, log: MatchContext, self: { weekStart: string; dayKey: string }): AutoMatch | null {
  if (!match || (otherAnswered && !log.settledOn(day, self))) return null
  return new Date((match.activity as { start_date: string }).start_date).toDateString() === day.toDateString() ? match : null
}
