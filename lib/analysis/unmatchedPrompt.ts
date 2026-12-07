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
  /** A run older than this gets nothing at all: a reinstall reposts 30 days of runs, and a prompt about a
   *  session three weeks gone is noise (code review, 2026-12-07). */
  max_age_hours: 48,
} as const

/** The matcher reasons that can make a session the target, and their weight. Only distance and duration
 *  are taken from the matcher. `effort match` is not one: any easy or long session (a long run is typed
 *  `easy`) earns it under 155 bpm, so it would make every extra run with a watch "plausibly" a session,
 *  and it must not break ties either. The matcher's `same day` is not used: it compares weekdays in the
 *  server's clock, so the day is judged here, in the runner's (code review, 2026-12-07). */
const SHAPE_REASONS = new Set(['distance match', 'duration match'])
const SAME_DAY_WEIGHT = 40
const SHAPE_WEIGHT = 30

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
  /** The run's calendar date in the RUNNER's timezone (`YYYY-MM-DD`), because the picker's link pool
   *  works in local days. Omitted → the UTC date, which is right for a runner on UTC/GMT only. */
  runLocalDate?: string | null,
): { day: string; sessionDate: Date } | null {
  const runDay = runLocalDate ? Date.parse(`${runLocalDate}T00:00:00Z`) : utcDay(new Date(run.start_date))
  if (!Number.isFinite(runDay)) return null
  let best: { day: string; sessionDate: Date; score: number } | null = null
  for (const c of planned) {
    if (!isRunningSession(c.session) || done.has(c.day)) continue
    const offset = Math.round((utcDay(c.sessionDate) - runDay) / DAY_MS)
    if (offset < 0 || offset > UNMATCHED_PROMPT.days_after) continue
    // Dated at the run itself so the matcher's own ±2-day window can never drop it; only its shape
    // reasons are read.
    const cand = findMatchCandidates(c.session, new Date(run.start_date), [run])[0]
    const shape = (cand?.reasons ?? []).filter(r => SHAPE_REASONS.has(r)).length
    const sameDay = offset === 0
    if (!sameDay && shape === 0) continue
    // what agreed first, then the nearest day
    const score = (sameDay ? SAME_DAY_WEIGHT : 0) + shape * SHAPE_WEIGHT - offset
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
  if (!Number.isFinite(ageMs) || ageMs > UNMATCHED_PROMPT.max_age_hours * 3_600_000) return 'none'
  return ageMs <= UNMATCHED_PROMPT.fresh_hours * 3_600_000 ? 'push' : 'inbox'
}

/** True when a prompt row created at `createdAt` was pushed, not only put in the inbox: the same rule
 *  `decidePromptDelivery` used, so the link path can tell without a second record. */
export function promptWasPushed(createdAt: string | Date, runEndedAt: Date): boolean {
  const ageMs = new Date(createdAt).getTime() - runEndedAt.getTime()
  return Number.isFinite(ageMs) && ageMs <= UNMATCHED_PROMPT.fresh_hours * 3_600_000
}

/** True when a run is too old to prompt at all. Checked before any read. */
export function tooOldToPrompt(runEndedAt: Date, now: Date = new Date()): boolean {
  return now.getTime() - runEndedAt.getTime() > UNMATCHED_PROMPT.max_age_hours * 3_600_000
}

/** A LIKE pattern matching any prompt row for this run. `%` and `_` in the id are escaped: an encoded
 *  fallback uuid carries `%3A`, which would otherwise be a wildcard. */
export function runUrlPattern(runId: string): string {
  return `%&run=${encodeURIComponent(runId).replace(/[\\%_]/g, '\\$&')}`
}

/** The deep link. Carries the run id so a second ingest of the same run can see it was prompted. */
export function unmatchedPromptUrl(weekN: number, day: string, runId: string): string {
  return `/dashboard?screen=session&weekN=${weekN}&sessionDay=${day}&run=${encodeURIComponent(runId)}`
}

/**
 * Sends the prompt, at most once. Never throws: a failed prompt must not break the ingest.
 *
 * ⚠️ EXACTLY-ONCE. The same run is ingested several times, sometimes concurrently
 * (`RUN-UNMATCHED-RESEND-STORM-01`), so read-then-write would race exactly as the link push once did
 * ("3× notification"). The inbox row IS the claim, held by a unique index on (user_id, url) for this
 * type (`20261207_notifications_run_unmatched_unique.sql`): a second insert for the same run fails
 * with 23505 and sends nothing. The re-read below is the weaker second line, for two DIFFERENT runs
 * racing inside one window: ordering by `created_at` (transaction start) can let both win, so it
 * narrows the race and does not close it (code review, 2026-12-07).
 */
export async function sendUnmatchedPrompt(
  supabase: any,
  userId: string,
  args: { runId: string; source: 'strava' | 'apple_health'; runEndedAt: Date; weekN: number; day: string; now?: Date },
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
      .eq('user_id', userId).eq('type', 'run_unmatched').like('url', runUrlPattern(args.runId))
    // Already logged by hand (or linked by a concurrent ingest): nothing to ask.
    const runCol = args.source === 'strava' ? 'strava_activity_id' : 'apple_health_uuid'
    const logged = await supabase
      .from('session_completions').select('id')
      .eq('user_id', userId).eq(runCol, args.runId).is('superseded_at', null)
    if (inWindow.error || forRun.error || logged.error) return 'none'   // cannot prove it is needed: fail closed
    if ((logged.data ?? []).length > 0) return 'none'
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
    // A concurrent ingest may have linked the run after the first check. The link path clears prompt
    // rows only after its claim, so checking again AFTER this row exists closes the gap from both sides:
    // either the link sees this row and removes it, or this sees the link (code review, 2026-12-07).
    const relogged = await supabase
      .from('session_completions').select('id')
      .eq('user_id', userId).eq(runCol, args.runId).is('superseded_at', null)
    if (relogged.error || (relogged.data ?? []).length > 0) {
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
