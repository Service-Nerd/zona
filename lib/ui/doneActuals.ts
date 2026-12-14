// TODAY-DONE-ACTUALS-01 (Design Board 2026-12-10): the Today done card shows the run the runner
// actually did, distance · time · pace, not distance alone. Pure so the node-env suite can reach it.
import { formatClockTime, formatDistance, formatPace, type DistanceUnits } from '@/lib/format'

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
function stravaIdOf(r: Run): string | number | null {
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

/** The edge of an unlinked run, the same on Today and in the picker. 1px, so picking it (1px solid moss) moves nothing. */
export const UNLINKED_RUN_EDGE = '1px dashed var(--line-strong)'

/** The three numbers a runner recognises a run by, each null when unknown. Shared by the done line and RunStatCard. */

export function runStatParts(km: number | null | undefined, secs: number | null | undefined, units: DistanceUnits) {
  const s = secs && secs > 0 ? secs : null
  const k = km && km > 0 ? km : null
  return {
    distance: formatDistance(k, units, { exact: true }),
    time: formatClockTime(s),
    pace: k && s ? formatPace(s / k, units) : null,
  }
}

/** `10.2km · 58:14 · 5:42/km`, or whichever of the three exist. Null when none do. */
export function doneActualsLine(comp: Completion | undefined, runs: Run[] | undefined, units: DistanceUnits): string | null {
  const run = linkedRun(comp, runs)
  // The run's MEASURED distance first. `strava_activity_km` is stored rounded to 0.1, and a pace worked from it
  // disagreed with the session screen's card for the same run (8:05 against 8:04, seen 2026-12-10).
  const km = (run?.distance && run.distance > 0 ? run.distance / 1000 : null) ?? comp?.strava_activity_km ?? null
  // A zero moving time is the loader's stand-in for "not recorded", not a time.
  const p = runStatParts(km, run?.moving_time, units)
  const parts = [p.distance, p.time, p.pace].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}
