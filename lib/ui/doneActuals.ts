// TODAY-DONE-ACTUALS-01 (Design Board 2026-12-10): the Today done card shows the run the runner
// actually did, distance · time · pace, not distance alone. Pure so the node-env suite can reach it.
import { formatClockTime, formatDistance, formatPace, type DistanceUnits } from '@/lib/format'

type Completion = {
  strava_activity_km?: number | null
  apple_health_uuid?: string | null
  strava_activity_id?: string | number | null
}
type Run = {
  apple_health_uuid?: string | null
  strava_activity_id?: string | number | null
  distance?: number | null      // metres
  moving_time?: number | null   // seconds; the loader writes 0 for a missing value
}

/** The run a completion is linked to, by either id. Null for a manual log. */
export function linkedRun(comp: Completion | undefined, runs: Run[] | undefined): Run | null {
  if (!comp || !runs) return null
  return runs.find(r =>
    (comp.apple_health_uuid != null && r.apple_health_uuid === comp.apple_health_uuid)
    || (comp.strava_activity_id != null && r.strava_activity_id != null && String(r.strava_activity_id) === String(comp.strava_activity_id)),
  ) ?? null
}

/** `10.2km · 58:14 · 5:42/km`, or whichever of the three exist. Null when none do. */
export function doneActualsLine(comp: Completion | undefined, runs: Run[] | undefined, units: DistanceUnits): string | null {
  const run = linkedRun(comp, runs)
  const km = comp?.strava_activity_km ?? (run?.distance ? run.distance / 1000 : null)
  // A zero moving time is the loader's stand-in for "not recorded", not a time.
  const secs = run?.moving_time && run.moving_time > 0 ? run.moving_time : null
  const parts = [
    formatDistance(km, units, { exact: true }),
    formatClockTime(secs),
    km && secs ? formatPace(secs / km, units) : null,
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}
