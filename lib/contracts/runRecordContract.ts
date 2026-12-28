// DATA-CONTRACT-RUNS-01 (2026-12-20). THE RUN-RECORD DATA CONTRACT: every field of the three tables that hold
// a runner's runs, recovery and session outcomes, with its format, its system of record, how it is produced
// and transformed, and how full it must be.
//
// Why it exists: on 2026-12-20 the founder's last 30 runs had heart rate on 13. The HR retry had failed on every
// attempt since telemetry began (HK-HR-RETRY-DATE-01), and nothing noticed, because nothing said the field
// should be full. A schema says a column EXISTS; only a contract says what it MEANS and how full it should be.
//
// What is DECLARED here (a human decision): format, meaning, system of record, transform, producer files, fill.
// What is DERIVED from code, never typed here: which files read each table, which write it, and which use each
// field. `runRecordDerive.ts` computes those and `docs/contracts/data/run-record.md` is rendered from both.
//
// Checked three ways:
//   1. `runRecordContract.test.ts` (every build, every push): columns match `TABLE_COLUMNS` both ways, every
//      producer file exists and names its field, every table writer is declared, the doc is not stale.
//   2. `npm run check:data-reality` (every push that touches a covered file): production rows against the
//      declared fill and format, plus the gap checks in `runRecordReality.ts`.
//   3. The pre-push hook runs 2 when the pushed range touches anything the contract covers.

import { FATIGUE_TAGS, SKIP_REASONS } from '@/lib/engine'
import { COACHING_FLAGS } from '@/lib/analysis/coachingFlag'

export const RUN_RECORD_TABLES = ['strava_activities', 'health_daily_samples', 'session_completions'] as const
export type RunRecordTable = (typeof RUN_RECORD_TABLES)[number]

/** `strava_activities.source`. A Strava-enriched run keeps `apple_health`: Strava only patches (ADR-011). */
export const RUN_SOURCES = ['apple_health', 'manual'] as const
export type RunSource = (typeof RUN_SOURCES)[number]

/**
 * How full a field must be, among rows old enough to be settled (`SETTLE_HOURS`).
 * - `always`: every row. A null is a defect.
 * - `never`: no row. A value is a defect (a reserved field gaining a producer, or a writer it should not have).
 * - `when_available`: depends on the runner's device or on an optional source. The rate is reported, and a
 *   named gap check (runRecordReality.ts) says when "not available" is really "lost".
 */
export type Fill = 'always' | 'when_available' | 'never'

export interface FieldSpec {
  /** Postgres type, then the wire format a reader receives. */
  format: string
  meaning: string
  /** Where the truth lives (ADR-011 § SOR by data type). */
  sor: string
  /** How the stored value is produced from the source. */
  transform: string
  /** Files that construct or write the value. Each must name the field, in snake_case or camelCase (checked). `DB_DEFAULT` for a column default. */
  producers: string[]
  /** Per source for `strava_activities`; one value for the other two tables. */
  fill: Fill | Record<RunSource, Fill>
}

/** A run is judged only after this long: HR can legitimately arrive late (HR-SYNC-01). */
export const SETTLE_HOURS = 48

const ADAPTER = 'lib/health/adapter.ts'
const INGEST = 'app/api/health/ingest/route.ts'
const CONSOLIDATE = 'lib/supabase/healthkitConsolidate.ts'
const RECAL_HR = 'app/api/recalibrate-hr/route.ts'
const COMPLETIONS = 'lib/supabase/completions.ts'
const AUTO = 'lib/analysis/autoAnalyse.ts'
const EFFORT = 'lib/supabase/sessionEffort.ts'
const SAMPLES = 'app/api/health/samples/route.ts'
const CLIENT_SYNC = 'lib/health/clientSync.ts'
/** A value the database sets itself (a column default). Not a file, so the producer check skips it. */
export const DB_DEFAULT = '(database default)'

const TS = 'timestamptz; PostgREST returns ISO 8601 with an offset and NO fractional seconds when they are zero (`2026-12-20T09:43:19+00:00`). Not accepted by the HealthKit plugin: convert with `toHealthKitDate`'
const HK_ONLY: Record<RunSource, Fill> = { apple_health: 'always', manual: 'never' }
const HK_MAYBE: Record<RunSource, Fill> = { apple_health: 'when_available', manual: 'never' }
const BOTH: Record<RunSource, Fill> = { apple_health: 'always', manual: 'always' }
const STRAVA_ONLY: Record<RunSource, Fill> = { apple_health: 'when_available', manual: 'never' }
const HR_ZONE = (z: string): FieldSpec => ({
  format: 'numeric, percent 0–100',
  meaning: `Share of HR samples in ${z} of the runner's zones`,
  sor: 'HealthKit HR samples',
  transform: 'bucketHRSamples over the samples, against the zones held at ingest time; re-bucketed by /api/recalibrate-hr when zones change',
  producers: [ADAPTER, CONSOLIDATE, RECAL_HR],
  fill: HK_MAYBE,
})

export const RUN_RECORD_CONTRACT: Record<RunRecordTable, { meaning: string; deleters?: string[]; fields: Record<string, FieldSpec> }> = {
  strava_activities: {
    meaning: 'The run log, one row per run, whatever its source. The table name is a v1 misnomer (CLAUDE.md § Data Sources).',
    /** Removes legacy Strava-canonical rows on a Strava delete; never a HealthKit row (STRAVA-WEBHOOK-SOR-01). */
    deleters: ['lib/strava/stravaSor.ts'],
    fields: {
      id: { format: 'uuid', meaning: 'Row id', sor: 'Database', transform: 'gen_random_uuid() default', producers: [INGEST], fill: BOTH },
      user_id: { format: 'uuid', meaning: 'Owner', sor: 'Supabase Auth', transform: 'From the bearer token', producers: [ADAPTER], fill: BOTH },
      source: { format: "text: 'apple_health' | 'manual'", meaning: 'Provenance, not authority', sor: 'Ingest path', transform: 'Set by the adapter for the request shape', producers: [ADAPTER], fill: BOTH },
      apple_health_uuid: { format: 'text, HKWorkout UUID', meaning: 'HealthKit identity; the upsert key with user_id', sor: 'HealthKit', transform: 'Copied', producers: [ADAPTER], fill: HK_ONLY },
      manual_uuid: { format: 'text', meaning: 'Identity of a hand-logged run', sor: 'The runner', transform: 'A session log is sent as manual-w{n}-{day} and stored by ingest as manual-w{n}-{day}-{week.date} from the current plan (planWeekDate), or -on-{date} for a week the plan lacks; an off-plan log is one key per sheet opening, plus ~same~{apple_health_uuid} or ~two~{…} once the runner answers "Same run?" (lib/coaching/offPlanLog.ts); a ~same~ log is never counted', producers: [ADAPTER, CONSOLIDATE], fill: { apple_health: 'never', manual: 'always' } },
      strava_activity_id: { format: 'bigint', meaning: 'Strava id when a Strava activity enriched this run', sor: 'Strava', transform: 'Patched onto a matching HealthKit row (±15 min, ±15%)', producers: [CONSOLIDATE], fill: STRAVA_ONLY },
      activity_type: { format: "text, 'Run'", meaning: 'Activity kind', sor: 'Ingest', transform: 'Constant; only running workouts are ingested', producers: [ADAPTER], fill: BOTH },
      sport_type: { format: "text, 'Run'", meaning: 'Activity kind (Strava naming)', sor: 'Ingest', transform: 'Constant', producers: [ADAPTER], fill: BOTH },
      name: { format: 'text', meaning: "Run title. 'Run' for HealthKit, the runner's own for manual or a Strava title when enriched", sor: 'The runner / Strava', transform: 'Never synthesised from provenance (ACTIVITY-NAME-WRITER-01)', producers: [ADAPTER, CONSOLIDATE], fill: BOTH },
      start_date: { format: TS, meaning: 'When the run started', sor: 'HealthKit / the runner', transform: 'Copied', producers: [ADAPTER], fill: BOTH },
      distance_m: { format: 'numeric, metres, 2 dp', meaning: 'Measured distance. 0 when the device measured none', sor: 'HealthKit / the runner', transform: 'Rounded to 2 dp. Read through lib/health/runDistance.ts, which falls back to reported_distance_m', producers: [ADAPTER], fill: BOTH },
      moving_time_s: { format: 'integer, seconds', meaning: 'Duration. HealthKit gives one duration, so it equals elapsed', sor: 'HealthKit / the runner', transform: 'Rounded', producers: [ADAPTER], fill: BOTH },
      elapsed_time_s: { format: 'integer, seconds', meaning: 'Duration including pauses; HealthKit cannot tell them apart', sor: 'HealthKit / the runner', transform: 'Rounded; equals moving_time_s for every current source', producers: [ADAPTER], fill: BOTH },
      avg_speed: { format: 'numeric, m/s, 4 dp', meaning: 'Average speed', sor: 'Derived', transform: 'distance / duration; null when duration is 0', producers: [ADAPTER], fill: { apple_health: 'when_available', manual: 'when_available' } },
      elevation_gain: { format: 'numeric, metres', meaning: 'Climb', sor: 'HealthKit workout metadata (HKElevationAscended)', transform: 'Rounded to 2 dp. Garmin and Strava do not write it to Apple Health', producers: [ADAPTER], fill: HK_MAYBE },
      avg_hr: { format: 'integer, bpm', meaning: 'Average heart rate', sor: 'HealthKit HR samples (any device that writes them)', transform: 'Mean of samples in the workout window; filled late by the HR retry when the workout arrived before its HR', producers: [ADAPTER], fill: { apple_health: 'when_available', manual: 'when_available' } },
      max_hr: { format: 'integer, bpm', meaning: 'Peak heart rate', sor: 'HealthKit HR samples', transform: 'Max of samples', producers: [ADAPTER], fill: HK_MAYBE },
      hr_in_zone_pct: { ...HR_ZONE('the target band'), meaning: 'Share of HR samples inside the easy band' },
      hr_above_ceiling_pct: { ...HR_ZONE('above the easy ceiling'), meaning: 'Share of HR samples above the easy ceiling' },
      hr_below_floor_pct: { ...HR_ZONE('below the easy floor'), meaning: 'Share of HR samples below the easy floor' },
      hr_pct_z1: HR_ZONE('Z1'),
      hr_pct_z2: HR_ZONE('Z2'),
      hr_pct_z3: HR_ZONE('Z3'),
      hr_pct_z4_5: HR_ZONE('Z4 and Z5'),
      hr_bpm_histogram: { format: 'jsonb, number[] (bpm deciles)', meaning: 'HR distribution, zone-independent, so zones can be re-applied later', sor: 'HealthKit HR samples', transform: 'bpmHistogramFromSamples', producers: [ADAPTER], fill: HK_MAYBE },
      hr_present_at_first_query: { format: 'boolean', meaning: 'Whether HR was there when the run first arrived; null means unknown', sor: 'Ingest', transform: 'Set on first insert only; null on the native background path by design (HK-NATIVE-BG-INGEST-01)', producers: [INGEST], fill: { apple_health: 'when_available', manual: 'never' } },
      hr_arrived_late_at: { format: TS, meaning: 'When HR arrived for a run first stored without it', sor: 'Ingest', transform: 'Stamped when a resync brings HR to an HR-less row', producers: [INGEST], fill: HK_MAYBE },
      calories_kcal: { format: 'numeric, kcal, 1 dp', meaning: 'Active energy', sor: 'HealthKit workout', transform: 'Rounded', producers: [ADAPTER], fill: { apple_health: 'when_available', manual: 'never' } },
      suffer_score: { format: 'integer', meaning: 'Strava relative effort', sor: 'Strava', transform: 'Patched on enrichment', producers: [CONSOLIDATE], fill: STRAVA_ONLY },
      avg_temp_c: { format: 'numeric, °C', meaning: 'Temperature', sor: 'Strava (HealthKit cannot provide it, ADR-011 §3)', transform: 'Patched on enrichment', producers: [CONSOLIDATE], fill: STRAVA_ONLY },
      splits_metric: { format: 'jsonb, Strava per-km splits', meaning: 'Per-km splits', sor: 'Strava', transform: 'Patched on enrichment', producers: [CONSOLIDATE], fill: STRAVA_ONLY },
      reported_distance_m: { format: 'numeric, metres', meaning: 'A distance the runner typed in for a run the device did not measure', sor: 'The runner', transform: 'Fill-only when distance_m is 0 (UNMEASURED-DISTANCE-01). Never used for fitness', producers: [INGEST], fill: HK_MAYBE },
      reported_at: { format: TS, meaning: 'When reported_distance_m was entered', sor: 'Ingest', transform: 'now()', producers: [INGEST], fill: HK_MAYBE },
      raw_payload: { format: 'jsonb, the request body as received (incl. hrSamples, sourceName)', meaning: 'Audit copy of what the device sent', sor: 'The device', transform: 'Stored as received', producers: [ADAPTER], fill: BOTH },
      processed_at: { format: TS, meaning: 'Last write by the pipeline', sor: 'Ingest', transform: 'now() on each write', producers: [ADAPTER, CONSOLIDATE], fill: BOTH },
      created_at: { format: TS, meaning: 'First stored', sor: 'Database', transform: 'now() default', producers: [DB_DEFAULT], fill: BOTH },
    },
  },

  health_daily_samples: {
    meaning: 'One row per runner per local day of recovery signals. HealthKit only (ADR-011).',
    fields: {
      user_id: { format: 'uuid', meaning: 'Owner', sor: 'Supabase Auth', transform: 'From the bearer token', producers: [SAMPLES], fill: 'always' },
      sample_date: { format: 'date, the device-local day (sleep is credited to the night it started)', meaning: 'Day the signals belong to', sor: 'HealthKit', transform: 'localDateKey of each sample', producers: [CLIENT_SYNC], fill: 'always' },
      rhr_bpm: { format: 'integer, bpm', meaning: 'Resting heart rate', sor: 'HealthKit restingHeartRate', transform: 'Daily mean, rounded', producers: [CLIENT_SYNC, SAMPLES], fill: 'when_available' },
      hrv_ms: { format: 'numeric, ms', meaning: 'HRV (SDNN)', sor: 'HealthKit heartRateVariability', transform: 'Daily mean, 1 dp, read newest first in pages (readNewestFirst); a day a capped read may have cut is not posted (recoveryCutoffDay)', producers: [CLIENT_SYNC, SAMPLES], fill: 'when_available' },
      sleep_hours: { format: 'numeric, hours, 2 dp', meaning: 'Time asleep (not in bed)', sor: 'HealthKit sleep', transform: 'Sum of asleep/rem/deep/light, by start night', producers: [CLIENT_SYNC, SAMPLES], fill: 'when_available' },
      sleep_stages: { format: 'jsonb, minutes per stage {deep, rem, light, awake}', meaning: 'Sleep breakdown', sor: 'HealthKit sleep', transform: 'Summed per stage', producers: [CLIENT_SYNC, SAMPLES], fill: 'when_available' },
      vo2_max: { format: 'numeric', meaning: 'RESERVED. The plugin does not expose VO2 max, so nothing writes it; /api/race-times reads it and always finds null', sor: 'None', transform: 'clientSync sends null', producers: [SAMPLES], fill: 'never' },
      source: { format: "text, 'apple_health'", meaning: 'Provenance', sor: 'Ingest', transform: 'Constant', producers: [SAMPLES], fill: 'always' },
      created_at: { format: TS, meaning: 'First stored', sor: 'Database', transform: 'now() default', producers: [DB_DEFAULT], fill: 'always' },
    },
  },

  session_completions: {
    meaning: 'What happened to each planned session: done, skipped, and how it felt. Keyed (user_id, week_n, session_day) among live rows.',
    fields: {
      id: { format: 'uuid', meaning: 'Row id', sor: 'Database', transform: 'gen_random_uuid() default', producers: [COMPLETIONS], fill: 'always' },
      user_id: { format: 'uuid', meaning: 'Owner', sor: 'Supabase Auth', transform: 'From the session', producers: [COMPLETIONS], fill: 'always' },
      week_n: { format: 'integer, the plan week number (week.n, not array position; ADR-013)', meaning: 'Plan week', sor: 'The plan', transform: 'Copied from the session the run matched or the runner tapped', producers: [COMPLETIONS, AUTO], fill: 'always' },
      session_day: { format: "text, 'mon'…'sun'", meaning: 'Plan day', sor: 'The plan', transform: 'Copied', producers: [COMPLETIONS, AUTO], fill: 'always' },
      status: { format: "text: 'complete' | 'skipped'", meaning: 'Outcome', sor: 'The runner, or the auto-link', transform: 'Set on link or tap', producers: [COMPLETIONS, AUTO], fill: 'always' },
      apple_health_uuid: { format: 'text', meaning: 'The HealthKit run this session was done as', sor: 'strava_activities', transform: 'Copied on link; nulled on unlink', producers: [AUTO, 'app/api/strava/unlink-activity/route.ts'], fill: 'when_available' },
      strava_activity_id: { format: 'bigint', meaning: 'The Strava activity, when the linked run was enriched', sor: 'strava_activities', transform: 'Patched on enrichment', producers: [CONSOLIDATE], fill: 'when_available' },
      strava_activity_name: { format: 'text', meaning: 'Linked run title, copied for display', sor: 'strava_activities.name', transform: 'Copied on link (a snapshot: not updated if the run is renamed)', producers: [AUTO], fill: 'when_available' },
      strava_activity_km: { format: 'numeric, km', meaning: 'Linked run distance, copied for display', sor: 'strava_activities.distance_m', transform: 'distance_m / 1000 at link time (a snapshot)', producers: [AUTO], fill: 'when_available' },
      avg_hr: { format: 'integer, bpm', meaning: 'Linked run average HR, copied', sor: 'strava_activities.avg_hr', transform: 'Copied at link; filled later only where NULL (completionHrMirror)', producers: [AUTO, 'lib/supabase/completionHrMirror.ts'], fill: 'when_available' },
      rpe: { format: 'integer 1–10', meaning: 'How hard it felt', sor: 'The runner (never overridden by device data, ADR-011)', transform: 'As entered; null clears', producers: [COMPLETIONS, EFFORT], fill: 'when_available' },
      fatigue_tag: { format: `text: ${FATIGUE_TAGS.join(' | ')} (FATIGUE_TAGS)`, meaning: 'How the legs felt', sor: 'The runner', transform: 'As entered', producers: [EFFORT], fill: 'when_available' },
      coaching_flag: { format: `text: ${COACHING_FLAGS.join(' | ')} (COACHING_FLAGS)`, meaning: 'How the effort compared with the session\'s intent', sor: 'Derived', transform: 'getCoachingFlag from session type, rpe and HR', producers: [EFFORT], fill: 'when_available' },
      skip_reason: { format: `text: one of SKIP_REASONS (${SKIP_REASONS.length})`, meaning: 'Why a session was skipped', sor: 'The runner', transform: 'As chosen', producers: [COMPLETIONS], fill: 'when_available' },
      superseded_at: { format: TS, meaning: 'Set when a new plan retires the row; only rows where it is null are live', sor: 'Plan lifecycle', transform: 'Stamped on regenerate (PLAN-WEEK-COLLISION-01)', producers: ['lib/supabase/supersedeWeekKeyedRows.ts'], fill: 'when_available' },
      created_at: { format: TS, meaning: 'First stored', sor: 'Database', transform: 'now() default', producers: [DB_DEFAULT], fill: 'always' },
      updated_at: { format: TS, meaning: 'Last change', sor: 'Writer', transform: 'now() default; set explicitly by the auto-link, unlink, skip and HR mirror', producers: [DB_DEFAULT, COMPLETIONS, AUTO, 'app/api/strava/unlink-activity/route.ts', 'lib/supabase/completionHrMirror.ts'], fill: 'always' },
    },
  },
}

/** RPC writers the `.from()` scan cannot see. */
export const RPC_WRITERS: Record<string, { table: RunRecordTable; file: string }> = {
  claim_session_completion: { table: 'session_completions', file: AUTO },
}
