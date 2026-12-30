// WEEKLY-NOTES-LONG-RUN-TYPE-01: how a planned session is described to the model. A long run is stored as
// `type: 'easy'`, so a raw `session.type` in a prompt has the runner told about "Sunday's easy run".

import { coachingSessionType, isLongRun } from '@/lib/engine'
import { isEasedForRecovery } from '@/lib/ui/easedMark'
import { spokenType } from '@/lib/ai/prompts/promptFormat'

type PlannedSession = { type?: string; role?: string; label?: string | null; lr_segment_pace?: string | null; eased_for?: 'recovery'; trimmed?: boolean; softened_to?: number }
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
