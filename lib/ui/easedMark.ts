// READINESS-SURFACE-01 item 3 (Design Board, 2026-10-17) — the "Eased for recovery" record.
//
// One owner for the words and for the question "was this session eased for recovery?", so the
// session card, the Plan row and the session screen cannot disagree. The fact lives ON the session
// (`eased_for`, stamped by the readiness producer), so it reaches the plan only when the runner
// confirms the ease and leaves it when they revert.

import type { Session } from '@/types/plan'

/** The mark's words (Design Board ruling). A TEXT mark: never a colour, a tile or a count. */
export const EASED_FOR_RECOVERY_LABEL = 'Eased for recovery'

export function isEasedForRecovery(s: Pick<Session, 'eased_for'> | { eased_for?: 'recovery' } | null | undefined): boolean {
  return s?.eased_for === 'recovery'
}

/** §112 Am. 5: said ahead of a run's own notes while it is still to do, when a run this week was skipped for injury and this one
 *  was left at its length. The words of the note a shortened quality session carries. */
export const INJURY_LINE = 'Injury concern flagged. If pain persists, skip and rest.'
export function injuryLineFor(s: { injury_flag?: true } | null | undefined, answered: boolean): string | null {
  return s?.injury_flag && !answered ? INJURY_LINE : null
}

/**
 * "Changed this week" (PlanAdjustmentsScreen) lists what the plan changed without a fresh decision:
 * silent `auto_applied` changes, and recovery eases the runner confirmed (READINESS-SURFACE-01).
 * A PostgREST `or` filter, owned here so the query and its test read one string.
 */
export const RECENT_CHANGES_FILTER =
  'status.eq.auto_applied,and(status.eq.confirmed,trigger_type.eq.readiness_signal)'
