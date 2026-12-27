// Source-agnostic run history READER — the abstraction layer R25 reads through.
//
// Why this exists: R25 (and any future feature) must not query `strava_activities` directly with
// Strava-shaped column names. The mapper below is the only place that knows about source-specific
// columns, so a schema change lands here and nowhere else.
//
// ⚠️ IT LIVES IN `lib/supabase/` AND NOT BESIDE THE ANALYSIS IT FEEDS, and that is a boundary
// rather than a filing preference: `ADR027-B7-PURITY-PAID` (2026-12-01) took the five
// engine-directory modules that reach a Supabase client out of the engine, because
// `packages/engine` (ADR-027 B7 step 3) is a function of its inputs and who reads the rows is the
// caller's (ADR-003, CLAUDE.md § *Auth at the Route Boundary*). The fifteen pure functions it
// shared a file with stayed in `lib/analysis/runHistory.ts`.
//
// 🔴 THE COMMENT HERE USED TO PROMISE A MIGRATION THAT HAD ALREADY HAPPENED: *"stamps
// `source: 'strava'` synthetically until the HealthKit migration adds the column."*
// `20260501_healthkit_primary.sql` added it, ADR-011 made HealthKit the SOR, and this reader still
// does not SELECT it. 🔻 **Latent, not live: `RunRecord.source` is read by nothing** — 0 references
// repo-wide outside its own declaration, measured 2026-12-01. Filed as
// `RUNHISTORY-SOURCE-SYNTHETIC-01`; not fixed here, because correcting it is a typed change
// (the column carries `'apple_health' | 'strava' | 'manual'`; `ActivitySource` has two of the three).

import type { SupabaseClient } from '@supabase/supabase-js'
import type { RunRecord } from '@/lib/analysis/runHistory'
import { copyKeys, dedupeRuns, type ActivityLogRow } from '@/lib/engine'

/**
 * Reads the runner's run history. Source-agnostic interface; the current
 * implementation reads `strava_activities` and stamps `source: 'strava'` on every
 * row regardless of the table's own `source` column (see the header).
 */
export async function fetchRunHistory(
  supabase: SupabaseClient,
  userId: string,
  windowDays: number,
): Promise<RunRecord[]> {
  const since = new Date()
  since.setDate(since.getDate() - windowDays)

  const { data, error } = await supabase
    .from('strava_activities')
    .select('start_date, distance_m, activity_type, sport_type, strava_activity_id, apple_health_uuid, manual_uuid, elapsed_time_s, moving_time_s, avg_hr, avg_speed, hr_in_zone_pct, hr_above_ceiling_pct, hr_below_floor_pct, hr_pct_z1, hr_pct_z2, hr_pct_z3, hr_pct_z4_5')
    .eq('user_id', userId)
    .gte('start_date', since.toISOString())
    .order('start_date', { ascending: false })

  if (error || !data) return []

  // DATA-DUPLICATE-RUN-01: one run stored as two copies counts once here too (trend, pre-run band, cohorts).
  return dedupeRuns((data as RawActivityRow[]).filter(a => a.activity_type === 'Run' || a.sport_type === 'Run'), { fitness: true })
    .sort((a, b) => b.start_date.localeCompare(a.start_date))
    .map(mapStravaRowToRunRecord)
}

interface RawActivityRow extends ActivityLogRow {
  start_date: string
  distance_m: number | null
  moving_time_s: number | null
  avg_hr: number | null
  avg_speed: number | null
  hr_in_zone_pct: number | null
  hr_above_ceiling_pct: number | null
  hr_below_floor_pct: number | null
  hr_pct_z1: number | null
  hr_pct_z2: number | null
  hr_pct_z3: number | null
  hr_pct_z4_5: number | null
  activity_type: string | null
  sport_type: string | null
}

function mapStravaRowToRunRecord(row: RawActivityRow): RunRecord {
  return {
    source: 'strava',
    startDate: new Date(row.start_date),
    distanceKm: (row.distance_m ?? 0) / 1000,
    movingTimeSec: row.moving_time_s ?? 0,
    avgHr: row.avg_hr,
    avgSpeedMs: row.avg_speed,
    hrInZonePct: row.hr_in_zone_pct,
    hrAboveCeilingPct: row.hr_above_ceiling_pct,
    hrBelowFloorPct: row.hr_below_floor_pct,
    keys: copyKeys(row),
    manualUuid: row.manual_uuid ?? null,
    zoneSplit: row.hr_pct_z2 == null ? null : { z1: row.hr_pct_z1, z2: row.hr_pct_z2, z3: row.hr_pct_z3, z4_5: row.hr_pct_z4_5 },
  }
}
