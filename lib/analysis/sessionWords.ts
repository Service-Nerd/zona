// WEEKLY-NOTES-LONG-RUN-TYPE-01: how a planned session is described to the model. A long run is stored as
// `type: 'easy'`, so a raw `session.type` in a prompt has the runner told about "Sunday's easy run".

import { coachingSessionType, isLongRun } from '@/lib/engine'
import { isEasedForRecovery } from '@/lib/ui/easedMark'
import { FAST_FINISH_CUT_RULE, FAST_FINISH_DONE_RULE, LONG_RUN_BY_TIME_RULE, LONG_RUN_DONE_RULE, spokenType } from '@/lib/ai/prompts/promptFormat'

type PlannedSession = { type?: string; role?: string; label?: string | null; distance_km?: number | null; primary_metric?: string; lr_segment_pace?: string | null; eased_for?: 'recovery'; trimmed?: boolean; softened_to?: number }
type Classifiable = Parameters<typeof isLongRun>[0]

/** A long run built to get faster later on. The stamp alone is not enough: a long run turned into a recovery run after a
 *  race still carries it. */
export const hasFastFinish = (s: PlannedSession | null | undefined): boolean =>
  !!s && isLongRun(s as Classifiable) && !!s.lr_segment_pace

/** Whether to tell the runner about it: not once the app has cut that run back, when the message is to hold back. A later
 *  week's run shortened as a knock-on carries no mark, and keeps its faster finish here as it does on its card. */
export const saysFastFinish = (s: PlannedSession | null | undefined): boolean => hasFastFinish(s) && !isEasedForRecovery(s) && !s?.trimmed && s?.softened_to == null

/** "long run", "easy", "quality": the session as the runner would say it. */
export const sessionWords = (s: PlannedSession): string => spokenType(coachingSessionType(s as Classifiable))

/** A make-up run was added this week. Its label is the only record of it (`buildSkipAdjustment`); the test reads that producer. */
export const hasMakeUp = (week: { sessions?: Record<string, PlannedSession | null | undefined> | null }): boolean =>
  Object.values(week.sessions ?? {}).some(s => !!s?.label?.startsWith('Make-up '))

/** A long run the plan sets in minutes. It can carry a distance as well, which is an estimate and not a target. */
export const longRunByTime = (s: PlannedSession): boolean =>
  isLongRun(s as Classifiable) && (s.distance_km == null || s.primary_metric === 'duration')

/** The lines naming the session in a prompt written after the run. A cut-back run's name is left out: it can still name the faster pace. */
export function ranSessionLines(s: PlannedSession): string {
  const cutBack = hasFastFinish(s) && !saysFastFinish(s)
  const rules = !isLongRun(s as Classifiable) ? [] : [LONG_RUN_DONE_RULE, ...(longRunByTime(s) ? [LONG_RUN_BY_TIME_RULE] : []), ...(cutBack ? [FAST_FINISH_CUT_RULE] : hasFastFinish(s) ? [FAST_FINISH_DONE_RULE] : [])]
  return [`Session type: ${sessionWords(s)}${cutBack ? '' : ` (${s.label})`}`, ...rules.map(r => `${r}.`)].join('\n')
}
