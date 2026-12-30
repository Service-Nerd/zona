// WEEKLY-NOTES-LONG-RUN-TYPE-01: how a planned session is described to the model. A long run is stored as
// `type: 'easy'`, so a raw `session.type` in a prompt has the runner told about "Sunday's easy run".

import { coachingSessionType, isLongRun } from '@/lib/engine'
import { spokenType } from '@/lib/ai/prompts/promptFormat'

type PlannedSession = { type?: string; role?: string; label?: string | null; lr_segment_pace?: string | null; eased_for?: string }
type Classifiable = Parameters<typeof isLongRun>[0]

/** A long run built to get faster later on. The stamp alone is not enough: a long run turned into a recovery run after a
 *  race still carries it. */
export const hasFastFinish = (s: PlannedSession | null | undefined): boolean =>
  !!s && isLongRun(s as Classifiable) && !!s.lr_segment_pace

/** Whether to tell the runner about it: not once the run has been eased for recovery, when the message is to hold back. */
export const saysFastFinish = (s: PlannedSession | null | undefined): boolean => hasFastFinish(s) && s?.eased_for !== 'recovery'

/** "long run", "easy", "quality": the session as the runner would say it. */
export const sessionWords = (s: PlannedSession): string => spokenType(coachingSessionType(s as Classifiable))
