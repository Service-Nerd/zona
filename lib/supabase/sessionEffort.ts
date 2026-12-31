// TODAY-ONE-TAP-EFFORT-01 — ONE owner for "the runner rated this session's effort". The session screen's effort
// scale and the Today done card both call it, so there is one effort record and one set of consequences.
//
// What it does, in order: writes rpe (+ the coaching flag derived from it) to session_completions; when a fatigue
// tag is passed, writes that too; then asks the plan to adjust on the two signals the session screen always sent
// (a Heavy/Wrecked/Cooked tag, or RPE 8+ on an easy or long run).
//
// ⚠️ `fatigueTag: undefined` leaves the stored tag alone; `null` clears it. Today passes undefined, because a one-tap
// effort must not erase how the runner said their body felt. `upsertCompletion` drops undefined keys.
// ⚠️ The error is RETURNED. The session screen's version swallowed it, so a failed write looked like a saved one.
import type { SupabaseClient } from '@supabase/supabase-js'
import { saveSkip, upsertCompletion } from '@/lib/supabase/completions'
import { getCoachingFlag } from '@/lib/analysis/coachingFlag'
import { hasFastFinish } from '@/lib/analysis/plannedRise'
import { ADJUST_ON_RPE_AT_LEAST, coachingSessionType, isLongRun } from '@/lib/engine/client'

export const ADJUST_ON_TAGS = ['Heavy', 'Wrecked', 'Cooked'] as const

export interface SessionEffortWrite {
  weekN: number
  sessionKey: string
  session: { type: string; role?: string | null; label?: string | null; [k: string]: unknown }
  /** The completion's current status; a rating on an unlogged session marks it complete, as the session screen does. */
  status?: 'complete' | 'skipped' | null
  rpe: number | null
  fatigueTag?: string | null
  avgHr?: number | null
  zone2Ceiling?: number | null
}

type Post = (url: string, body: unknown) => Promise<unknown>

export async function saveSessionEffort(
  supabase: SupabaseClient,
  post: Post,
  w: SessionEffortWrite,
): Promise<{ error: Error | null }> {
  const flag = getCoachingFlag({
    sessionType: coachingSessionType(w.session as never),
    rpe: w.rpe,
    avgHr: w.avgHr ?? null,
    zone2Ceiling: w.zone2Ceiling ?? undefined,
    fastFinish: hasFastFinish(w.session as Parameters<typeof hasFastFinish>[0]),
  })
  const row = {
    week_n: w.weekN,
    session_day: w.sessionKey,
    rpe: w.rpe,
    ...(w.fatigueTag !== undefined ? { fatigue_tag: w.fatigueTag } : {}),
    coaching_flag: flag,
  }
  // A screen that still says skipped must not put a session done since back to skipped (SKIP-OVER-DONE-01).
  const skip = w.status === 'skipped' ? await saveSkip(supabase, row) : null
  const { error } = !skip || skip.outcome === 'already_done'
    ? await upsertCompletion(supabase, { ...row, status: 'complete' })
    : skip
  if (error) return { error }

  if (w.fatigueTag && (ADJUST_ON_TAGS as readonly string[]).includes(w.fatigueTag)) {
    void post('/api/adjust-plan', {})
  }
  if (w.rpe != null && w.rpe >= ADJUST_ON_RPE_AT_LEAST && (w.session.type === 'easy' || isLongRun(w.session as never))) {
    void post('/api/adjust-plan', { rpe: w.rpe, sessionType: coachingSessionType(w.session as never) })
  }
  return { error: null }
}
