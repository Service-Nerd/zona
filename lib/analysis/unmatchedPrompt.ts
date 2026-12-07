// RUN-UNMATCHED-PROMPT-01 — the one prompt a runner gets when a run could not be linked, and the rules
// that decide whether it is sent. Design Board 2026-12-07 (`ui-patterns.md` § 28a,
// `docs/decisions/design-2026-12-07-run-unmatched-prompt-01.md`).
//
// Pure: no I/O. `autoAnalyse.ts` calls `pickPromptTarget` on the sessions it already resolved and
// `decidePromptDelivery` with what it read; `sendUnmatchedPrompt` (below) does the writes.
import { findMatchCandidates } from './sessionMatch'
import { isRunningSession } from '@/lib/plan/qualityCounts'
import type { Session, StravaActivity } from '@/types/plan'

export const UNMATCHED_PROMPT = {
  /** A run that ended longer ago than this gets an inbox row and no push: it is no longer a moment. */
  fresh_hours: 3,
  /** At most one prompt per runner in this window. Two misses in a day are one decision. */
  per_runner_window_hours: 24,
  /** A target session may sit on the run's day or this many days after it, never before: the picker's
   *  link pool holds runs from BEFORE a past session and none after it (`isInLinkPool`). */
  days_after: 2,
} as const

const DAY_MS = 24 * 60 * 60 * 1000

function utcDay(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
}

export interface PromptCandidate<S = Session> {
  session: S
  day: string
  sessionDate: Date
}

/**
 * The session this run most plausibly was, or null when none is near and similar enough.
 * Null is the common, correct answer for an extra run the plan never asked for (Sierra).
 */
export function pickPromptTarget(
  planned: readonly PromptCandidate[],
  done: ReadonlySet<string>,
  run: StravaActivity,
): { day: string; sessionDate: Date } | null {
  const runDay = utcDay(new Date(run.start_date))
  if (!Number.isFinite(runDay)) return null
  const rank = { high: 2, medium: 1, low: 0 } as const
  let best: { day: string; sessionDate: Date; score: number } | null = null
  for (const c of planned) {
    if (!isRunningSession(c.session) || done.has(c.day)) continue
    const offset = Math.round((utcDay(c.sessionDate) - runDay) / DAY_MS)
    if (offset < 0 || offset > UNMATCHED_PROMPT.days_after) continue
    const cand = findMatchCandidates(c.session, c.sessionDate, [run])[0]
    if (!cand || cand.reasons.length === 0) continue
    // confidence first, then how many things agreed, then the nearest day
    const score = rank[cand.confidence] * 100 + cand.reasons.length * 10 - offset
    if (!best || score > best.score) best = { day: c.day, sessionDate: c.sessionDate, score }
  }
  return best && { day: best.day, sessionDate: best.sessionDate }
}

export type PromptDelivery = 'push' | 'inbox' | 'none'

/** Whether to push, only record an inbox row, or do nothing. */
export function decidePromptDelivery(args: {
  runEndedAt: Date
  now: Date
  /** Prompts already recorded for this runner inside the window, or for this run ever. */
  priorPrompts: number
}): PromptDelivery {
  if (args.priorPrompts > 0) return 'none'
  const ageMs = args.now.getTime() - args.runEndedAt.getTime()
  if (!Number.isFinite(ageMs)) return 'inbox'
  return ageMs <= UNMATCHED_PROMPT.fresh_hours * 60 * 60 * 1000 ? 'push' : 'inbox'
}

/** The deep link. Carries the run id so a second ingest of the same run can see it was prompted. */
export function unmatchedPromptUrl(weekN: number, day: string, runId: string): string {
  return `/dashboard?screen=session&weekN=${weekN}&sessionDay=${day}&run=${encodeURIComponent(runId)}`
}

/**
 * Sends the prompt, at most once. Never throws: a failed prompt must not break the ingest.
 *
 * ⚠️ EXACTLY-ONCE WITHOUT A NEW COLUMN. The same run is ingested several times, sometimes
 * concurrently (`RUN-UNMATCHED-RESEND-STORM-01`), so read-then-write would race exactly as the
 * link push once did ("3× notification"). The inbox row IS the claim: insert it, then re-read this
 * runner's prompts in the window, and if ours is not the earliest, delete ours and stop. Only the
 * earliest row pushes.
 */
export async function sendUnmatchedPrompt(
  supabase: any,
  userId: string,
  args: { runId: string; runEndedAt: Date; weekN: number; day: string; now?: Date },
): Promise<PromptDelivery> {
  try {
    const now = args.now ?? new Date()
    const since = new Date(now.getTime() - UNMATCHED_PROMPT.per_runner_window_hours * 3_600_000).toISOString()
    const url = unmatchedPromptUrl(args.weekN, args.day, args.runId)
    // Two reads, not one `.or()`: the url carries `?`, `&` and `=`, which PostgREST's or-filter would
    // have to quote. One read for the runner's window, one for this run ever.
    const inWindow = await supabase
      .from('notifications').select('id')
      .eq('user_id', userId).eq('type', 'run_unmatched').gte('created_at', since)
    const forRun = await supabase
      .from('notifications').select('id')
      .eq('user_id', userId).eq('type', 'run_unmatched').like('url', `%&run=${encodeURIComponent(args.runId)}`)
    if (inWindow.error || forRun.error) return 'none'   // cannot prove it was not sent: fail closed
    const priorPrompts = (inWindow.data ?? []).length + (forRun.data ?? []).length
    const delivery = decidePromptDelivery({ runEndedAt: args.runEndedAt, now, priorPrompts })
    if (delivery === 'none') return 'none'

    const { buildUnmatchedPushCopy } = await import('@/lib/ui/voiceLines')
    const { title, body } = buildUnmatchedPushCopy()
    const { data: mine, error: insErr } = await supabase
      .from('notifications').insert({ user_id: userId, type: 'run_unmatched', title, body, url })
      .select('id').single()
    if (insErr || !mine) return 'none'

    const { data: rows } = await supabase
      .from('notifications').select('id, created_at')
      .eq('user_id', userId).eq('type', 'run_unmatched').gte('created_at', since)
      .order('created_at', { ascending: true }).order('id', { ascending: true })
    if (!rows?.length || rows[0].id !== mine.id) {
      await supabase.from('notifications').delete().eq('id', mine.id)
      return 'none'
    }

    if (delivery === 'push') {
      const { notifyUser } = await import('@/lib/webpush')
      void notifyUser(userId, { title, body, tag: 'run-unmatched', data: { url } })
    }
    const { recordOpsEvent } = await import('@/lib/ops/recordOpsEvent')
    await recordOpsEvent('run_unmatched_prompted', {
      activity_id: args.runId, delivery, week_n: args.weekN, session_day: args.day,
    }, userId)
    return delivery
  } catch (err) {
    console.warn('[unmatched-prompt] failed', err)
    return 'none'
  }
}
