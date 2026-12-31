// REFRAME-DRIFT-FAST-FINISH-01 (Coaching Board 2026-12-31, §60 Am. 1): which sessions the plan itself makes harder as they
// go. Client-safe, because the effort write runs in the browser.
import { isHardEffortType, isLongRun } from '@/lib/engine/client'
import { isEasedForRecovery } from '@/lib/ui/easedMark'

type Planned = { type?: string; role?: string; label?: string | null; lr_segment_pace?: string | null; eased_for?: 'recovery'; trimmed?: boolean; softened_to?: number }

/** A long run built to get faster later on. The stamp alone is not enough: a long run turned into a recovery run after a
 *  race still carries it. */
export const hasFastFinish = (s: Planned | null | undefined): boolean =>
  !!s && isLongRun(s as Parameters<typeof isLongRun>[0]) && !!s.lr_segment_pace

/** Whether to tell the runner about it: not once the app has cut that run back, when the message is to hold back. A later
 *  week's run shortened as a knock-on carries no mark, and keeps its faster finish here as it does on its card. */
export const saysFastFinish = (s: Planned | null | undefined): boolean => hasFastFinish(s) && !isEasedForRecovery(s) && !s?.trimmed && s?.softened_to == null

/** Heart rate rising through this session is what was asked for, so the rise says nothing about the runner. */
export const riseIsPlanned = (s: Planned): boolean => hasFastFinish(s) || isHardEffortType(s.type) || s.type === 'race'
