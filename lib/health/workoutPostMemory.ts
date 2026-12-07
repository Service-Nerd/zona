// RUN-UNMATCHED-RESEND-STORM-01 — the client remembers which workouts it has already posted, so an
// unchanged run is not posted again on every wake.
//
// 📐 Measured 2026-12-07: `run_unmatched` held 2,036 rows for 48 distinct runs since 2026-11-25,
// about 42 posts per run. The sweep looks back at least 24 hours on purpose (a run must never be
// stranded behind an advanced watermark), and of the 1,000 sweeps sampled since 2026-12-01, 541
// were `observer_recovery` wakes: a sleep or resting-HR sample woke the app and the sweep posted
// the day's runs again. Every repost re-ran the matcher and wrote another ops row.
//
// ⚠️ IT FORGETS ON PURPOSE. A repost is also how a run links after the runner makes a plan or
// moves a session later the same day, so a remembered post expires after
// `WORKOUT_POST_MEMORY_MS` and the run is posted again. That caps a run at about six posts in the
// 24-hour window instead of one per wake, and keeps the late-link path.
//
// ⚠️ A CHANGED workout always posts: the fingerprint carries the start and end, distance, duration,
// heart-rate sample count, energy and elevation, so any of them arriving late is a new fingerprint. Only a SUCCESSFUL
// post is remembered, so a rejected run is retried on the next wake exactly as before.

export const WORKOUT_POST_MEMORY_MS = 4 * 60 * 60 * 1000
export const WORKOUT_POST_MEMORY_CAP = 200

export interface WorkoutFingerprintInput {
  uuid: string
  totalDistanceMeters: number
  durationSeconds: number
  hrSamples?: readonly unknown[]
  startDate?: string
  endDate?: string
  totalEnergyKcal?: number | null
  elevationGainMeters?: number | null
}

export type WorkoutPostMemory = Record<string, { fp: string; at: number }>

export function workoutFingerprint(p: WorkoutFingerprintInput): string {
  // Every field the ingest writes that HealthKit can fill in late, so a late value is a new fingerprint.
  return [
    p.startDate ?? '', p.endDate ?? '', Math.round(p.totalDistanceMeters), Math.round(p.durationSeconds),
    p.hrSamples?.length ?? 0, p.totalEnergyKcal ?? '', p.elevationGainMeters ?? '',
  ].join('|')
}

/** True when this workout must be posted: never posted, changed since, or the memory has expired. */
export function shouldPostWorkout(
  uuid: string,
  fp: string,
  memory: WorkoutPostMemory,
  now: number,
): boolean {
  const seen = memory[uuid]
  if (!seen) return true
  if (seen.fp !== fp) return true
  return now - seen.at >= WORKOUT_POST_MEMORY_MS
}

/** The storage key, per signed-in user: a memory keyed by device would skip runs for the next account. */
export function workoutPostedKey(userId: string | null | undefined): string | null {
  return userId ? `workout_posted_v1:${userId}` : null
}

/** The memory after a successful post, with expired entries dropped and the size capped. */
export function rememberPosted(
  memory: WorkoutPostMemory,
  uuid: string,
  fp: string,
  now: number,
): WorkoutPostMemory {
  const live = Object.entries({ ...memory, [uuid]: { fp, at: now } })
    .filter(([, v]) => now - v.at < WORKOUT_POST_MEMORY_MS)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, WORKOUT_POST_MEMORY_CAP)
  return Object.fromEntries(live)
}

/** Reads stored memory defensively: anything malformed is treated as "nothing remembered". */
export function parseWorkoutPostMemory(raw: string | null): WorkoutPostMemory {
  if (!raw) return {}
  try {
    const v = JSON.parse(raw)
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
    const out: WorkoutPostMemory = {}
    for (const [k, e] of Object.entries(v as Record<string, any>)) {
      if (e && typeof e.fp === 'string' && typeof e.at === 'number') out[k] = { fp: e.fp, at: e.at }
    }
    return out
  } catch {
    return {}
  }
}
