// RACE-ESTIMATE-AGE-DRIFT-01 (Coaching Board + Design Board 2026-12-11).
//
// The race-times card is a race estimate, not a training pace. §10's discount exists because race-day pace is a peak
// output, not a training pace, and its staleness ramp is a declared prior with no citation (VDOT-STALENESS-CURVE-01).
// Shown on the card, that ramp told a runner their 49:00 10K was 49:17, then 49:43, then 50:08, with no new run.
// So the card projects from the runner's own result, shows the result itself at its own distance, and says its age.

/** A projected row this close to the benchmark's distance is the benchmark: HM is 21.0975 km, a benchmark says 21.1. */
const SAME_DISTANCE_KM = 0.15

/** The benchmark's own time on its own distance, else the projection. A result is never re-estimated as itself. */
export function anchoredSeconds(projectedSeconds: number, distanceKm: number, benchmark: { distance_km: number; timeSeconds: number }): number {
  return Math.abs(distanceKm - benchmark.distance_km) <= SAME_DISTANCE_KM ? benchmark.timeSeconds : projectedSeconds
}

/** Whole days between a YYYY-MM-DD date and today, in local time. Null for a missing or unreadable date. */
export function benchmarkAgeDays(benchmarkDate: string | null | undefined, today: Date): number | null {
  if (!benchmarkDate) return null
  const [y, m, d] = benchmarkDate.split('-').map(Number)
  if (!y || !m || !d) return null
  const then = new Date(y, m - 1, d)
  const now = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const days = Math.round((now.getTime() - then.getTime()) / 86_400_000)
  return days >= 0 ? days : null
}

/** The card's source line: where the numbers come from and how old that is. Undated says nothing it cannot know. */
export function benchmarkSourceLabel(ageDays: number | null): string {
  if (ageDays === null) return 'From your benchmark'
  if (ageDays < 7) return 'From your benchmark, this week'
  const weeks = Math.floor(ageDays / 7)
  return `From your benchmark, ${weeks} ${weeks === 1 ? 'week' : 'weeks'} old`
}
