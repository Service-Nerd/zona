// MISSED-SHEET-HAS-RUN-01 (Design Board 2026-12-27) — which past day the sheet asks about when the app opens, and whether
// we already hold the run. Pure, and worked out when the sheet is raised, not at boot: the phone's sync can bring the run
// in, and link it, between the two.
import { getCurrentWeekIndex, getSessionsForDate, isRunSessionType, parseLocalDate, type ActivityLogRow } from '@/lib/engine/client'
import { matchContext, ownDayRun, resolveAutoMatch } from '@/lib/analysis/sessionAutoMatch'

/** How long the sheet waits for the phone's sync before asking from what we hold. An open's ingest takes 3 to 5 s. */
export const PHONE_SYNC_WAIT_MS = 8000

type Weeks = Parameters<typeof getSessionsForDate>[0]
type Args = {
  weeks: Weeks
  overrides: Parameters<typeof getSessionsForDate>[2]
  completions: Parameters<typeof matchContext>[0]['completions']
  runs: readonly unknown[]
  rows: readonly ActivityLogRow[] | null
  now: Date
}

/** A run the sheet can show. */
export interface HeldRun { name?: string | null; source?: string | null; start_date: string; distance?: number | null; reported_distance?: number | null; moving_time?: number | null }

export interface OpenDayAsk {
  weekN: number
  day: string
  /** The session in the shape a Today card opens, so the picker looks around the right date. */
  session: any
  /** A run from that day no session holds, or null. */
  run: HeldRun | null
  /** Not a run, or the other run of a double already answered: never "did you run". */
  other: boolean
}

/** The first past day of this plan week with a session nobody has answered, AM before PM. Null when there is none. */
export function openDayAsk({ weeks, overrides, completions, runs, rows, now }: Args): OpenDayAsk | null {
  const start = weeks.length ? parseLocalDate(weeks[getCurrentWeekIndex(weeks)].date) : null
  if (!start) return null
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const log = matchContext({ completions, rows, weeks, overrides })
  for (let i = 0; i < 7; i++) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
    if (date >= today) return null
    const entries = getSessionsForDate(weeks, date, overrides).filter(e => e.session.type !== 'rest')
    const answered = (e: (typeof entries)[number]) => !!completions[e.weekN]?.[e.originalDay]?.status
      // A race result is held on the week, not as a completion.
      || (e.session.type === 'race' && !!(e.week as { result_embedded?: unknown }).result_embedded)
    const open = entries.find(e => !answered(e))
    if (!open) continue
    const { weekN, originalDay, week, dayKey } = open
    const session = { ...open.session, key: originalDay, weekN, rawDate: date.toISOString(), completion: null }
    const otherAnswered = entries.some(e => e !== open && answered(e))
    const self = { weekStart: week.date, dayKey: originalDay }
    const held = ownDayRun(resolveAutoMatch(session, week.date, originalDay, runs, log), date, otherAnswered, log, self)
    return { weekN, day: dayKey, session, run: (held?.activity as HeldRun) ?? null, other: otherAnswered || !isRunSessionType(open.session.type) }
  }
  return null
}

/** The sheet's state on the dashboard. `asked`: the runner opened it with *I didn't run*. */
export type DayPrompt = Pick<OpenDayAsk, 'weekN' | 'day' | 'session'> & Partial<Pick<OpenDayAsk, 'run' | 'other'>> & { asked?: boolean }

/** What the open sheet should say now: `now` while it is still about the session it opened on, else null. */
export function sameAsk(opened: { weekN: number; session: any }, now: OpenDayAsk | null): OpenDayAsk | null {
  return now && now.weekN === opened.weekN && now.session.key === opened.session.key ? now : null
}
