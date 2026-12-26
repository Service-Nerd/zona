/**
 * PAST-DAY-HERO-TENSE-01 — a skip the runner has given and we have not saved yet. It is laid over the completions for
 * the screen and never written into them, so undoing it cannot remove a row that arrived meanwhile, a re-read cannot
 * drop it, and no reader of the real map ever meets a half-made entry.
 */
export interface PendingSkip { week_n: number; session_day: string; status: 'skipped'; skip_reason: string }
type Completions = Record<number, Record<string, any>>

export function withPendingSkips(completions: Completions, pending: readonly PendingSkip[]): Completions {
  const open = pending.filter(p => !completions[p.week_n]?.[p.session_day]?.status)
  if (!open.length) return completions
  const out = { ...completions }
  for (const p of open) out[p.week_n] = { ...out[p.week_n], [p.session_day]: p }
  return out
}
