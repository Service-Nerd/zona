// COHORT-IN-ZONE-WRONG-BAND-01: "73% in zone" on the before-run card, read from the zone each past run was MEANT to be in.
//
// `strava_activities.hr_in_zone_pct` is the easy-zone share of every run, so an average of it is wrong before a tempo.
// `run_analysis.hr_in_zone_pct` is the share of the session's own zones, but only where the row carries the zone split:
// without one it is the easy-zone share again (`prescribedZoneFigures`' fallback).

import { COHORT_SIMILARITY } from '@/lib/engine'
import { copyKeys } from '@/lib/engine/client'
import type { RunRecord } from '@/lib/analysis/runHistory'
import { prescribedZoneFigures } from '@/lib/analysis/prescribedZoneFigures'

/** One analysed run: what it was meant to be, how much of it was in that session's zones, and the split it was read from. */
export interface AnalysedRunRow {
  strava_activity_id: number | string | null
  apple_health_uuid:  string | null
  session_type:       string | null
  hr_in_zone_pct:     number | null
  hr_pct_z1:          number | null
  hr_pct_z2:          number | null
  hr_pct_z3:          number | null
  hr_pct_z4_5:        number | null
}

export interface PrescribedShare { pct: number; runs: number }

/** Within a point in every zone: two copies of one run round differently, and a shift that small barely moves the score. */
const sameSplit = (a: (number | null)[], b: (number | null)[]) =>
  a.every((v, i) => v != null && b[i] != null && Math.abs(v - b[i]!) <= 1)

/** One run's share, or null when the stored score can't be trusted to describe it. */
function shareOf(run: RunRecord, a: AnalysedRunRow): number | null {
  const s = run.zoneSplit
  if (!s || a.hr_in_zone_pct == null) return null
  // The run is re-split when a runner corrects their heart-rate numbers; the analysis keeps the split it was scored on.
  // Different splits mean the score is against zones they no longer have.
  if (!sameSplit([a.hr_pct_z1, a.hr_pct_z2, a.hr_pct_z3, a.hr_pct_z4_5], [s.z1, s.z2, s.z3, s.z4_5])) return null
  // A session's zones always include its type's, so its share is never below this. Easy runs scored before 2026-10-30 are:
  // time under the easy zone did not count as in zone then (§12 Am. 1).
  const floor = prescribedZoneFigures(s, { type: a.session_type ?? undefined }, NONE).hrInZonePct
  return floor == null ? null : Math.max(a.hr_in_zone_pct, floor)
}
const NONE = { hrInZonePct: null, hrAboveCeilingPct: null, hrBelowFloorPct: null }

/**
 * Mean share in the prescribed zone, and how many runs it covers, over the cohort's runs that were the same type as
 * today's session. Null, never a guess, when fewer than `MIN_COHORT_SIZE` of them can say.
 */
export function prescribedInZone(
  cohort: readonly RunRecord[], analyses: readonly AnalysedRunRow[], sessionType: string,
): PrescribedShare | null {
  const byKey = new Map<string, AnalysedRunRow>()
  for (const a of analyses) if (a.session_type === sessionType) for (const k of copyKeys(a)) byKey.set(k, a)
  const shares = cohort
    .map(r => r.keys.map(k => byKey.get(k)).map(a => a ? shareOf(r, a) : null).find(v => v != null))
    .filter((v): v is number => v != null)
  if (shares.length < COHORT_SIMILARITY.MIN_COHORT_SIZE) return null
  return { pct: Math.round(shares.reduce((s, v) => s + v, 0) / shares.length), runs: shares.length }
}
