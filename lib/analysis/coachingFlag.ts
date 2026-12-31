// Extracted from DashboardClient.tsx — canonical location going forward.
// DashboardClient imports from here; do not duplicate.
import { ADJUST_ON_RPE_AT_LEAST, isHardEffortType } from '@/lib/engine/client'

export const COACHING_FLAGS = ['ok', 'watch', 'flag'] as const
export type CoachingFlag = typeof COACHING_FLAGS[number]

/** Pure function — no side effects. Returns null for session types without effort targets. */
export function getCoachingFlag({
  sessionType,
  rpe,
  avgHr,
  zone2Ceiling,
  fastFinish,
}: {
  sessionType: string
  rpe: number | null
  avgHr: number | null
  zone2Ceiling: number | undefined
  /** A long run planned to get faster (`hasFastFinish`). Required, so no caller can forget it. */
  fastFinish: boolean
}): CoachingFlag | null {
  const isEasy  = ['easy', 'run', 'long', 'recovery'].includes(sessionType)
  const isHard  = isHardEffortType(sessionType)
  const isRace  = sessionType === 'race'

  if (!isEasy && !isHard && !isRace) return null
  if (rpe === null && avgHr === null) return null

  if (isEasy) {
    // §60 Am. 1: its average heart rate is meant to pass the easy ceiling, and 7 is a fair score for it.
    if (fastFinish && rpe === null) return null
    if (!fastFinish && avgHr !== null && zone2Ceiling !== undefined && avgHr > zone2Ceiling) return 'flag'
    if (rpe !== null && rpe >= (fastFinish ? ADJUST_ON_RPE_AT_LEAST : 7)) return 'flag'
    if (rpe !== null && rpe >= 5) return 'watch'
    return 'ok'
  }

  if (isHard) {
    if (rpe !== null && rpe <= 3) return 'watch'
    return 'ok'
  }

  // race
  if (rpe !== null && rpe <= 4) return 'watch'
  return 'ok'
}
