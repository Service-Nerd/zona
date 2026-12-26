// TODAY-DONE-ACTUALS-01 (Design Board 2026-12-10): the run the runner actually did. Pure so the node-env suite can
// reach it. `lib/ui/doneDay.ts` turns it into what Today's done card says.
import { formatClockTime, formatDate, formatDistance, formatPace, formatTimeOfDay, type DistanceUnits } from '@/lib/format'

type Completion = {
  strava_activity_km?: number | null
  apple_health_uuid?: string | null
  strava_activity_id?: string | number | null
}
type Run = {
  /** The loader's id: the HealthKit uuid for an `apple_health` run, the STRAVA id for a run from the Strava API. */
  id?: string | number | null
  source?: string | null
  apple_health_uuid?: string | null
  strava_activity_id?: string | number | null
  distance?: number | null      // metres
  moving_time?: number | null   // seconds; the loader writes 0 for a missing value
}

/** A run's Strava id. 🔴 Runs from the Strava API carry it as `id` and have NO `strava_activity_id`, so matching
 *  on that field alone missed every Strava-linked run (found 2026-12-10 rendering the done card). A HealthKit run's
 *  `id` is its uuid, so it never counts as a Strava id. */
export function stravaIdOf(r: Run): string | number | null {
  if (r.strava_activity_id != null) return r.strava_activity_id
  return r.source === 'apple_health' ? null : (r.id ?? null)
}

/** The run a completion is linked to, by either id. Null for a manual log. */
export function linkedRun(comp: Completion | undefined, runs: Run[] | undefined): Run | null {
  if (!comp || !runs) return null
  return runs.find(r =>
    (comp.apple_health_uuid != null && r.apple_health_uuid === comp.apple_health_uuid)
    || (comp.strava_activity_id != null && stravaIdOf(r) != null && String(stravaIdOf(r)) === String(comp.strava_activity_id)),
  ) ?? null
}

/** CTA-STANDARD-01 — the kicker on a recorded run that is not linked to a session yet. ONE owner: Today's unlinked
 *  card (TODAY-UNLINKED-RUN-CARD-01) and the link picker's run cards say the same thing, so they cannot drift. */
export const UNLINKED_RUN_KICKER = 'Not linked yet'

/** The kicker line, with the time of day when there is one: "Not linked yet · 07:12". */
export function unlinkedRunKicker(timeOfDay: string | null | undefined): string {
  return [UNLINKED_RUN_KICKER, timeOfDay].filter(Boolean).join(' · ')
}

/** When an unlinked run was run: the time, with the day in front when it is not the session's own day. */
export function unlinkedRunWhen(startIso: string | null | undefined, sessionDay: Date | null | undefined): string | null {
  const time = formatTimeOfDay(startIso)
  if (!startIso || !sessionDay || new Date(startIso).toDateString() === sessionDay.toDateString()) return time
  return [formatDate(startIso, 'weekday-name'), time].filter(Boolean).join(' ')
}

/** The edge of an unlinked run, the same on Today and in the picker. 1px, so picking it (1px solid moss) moves nothing. */
export const UNLINKED_RUN_EDGE = '1px dashed var(--line-strong)'

/** The three numbers a runner recognises a run by, each null when unknown. Shared by the done card and RunStatCard. */
export function runStatParts(km: number | null | undefined, secs: number | null | undefined, units: DistanceUnits) {
  const s = secs && secs > 0 ? secs : null
  const k = km && km > 0 ? km : null
  return {
    distance: formatDistance(k, units, { exact: true }),
    time: formatClockTime(s),
    pace: k && s ? formatPace(s / k, units) : null,
  }
}

/** DS-07 Part B — read the effort count off a composite log's name ("3 efforts · …"). The whole prefix: a runner's own Strava title can start "6 efforts". */
export function parseEffortCount(name?: string | null): number {
  const m = name?.match(/^(\d+) efforts · /)
  return m ? parseInt(m[1], 10) : 1
}
