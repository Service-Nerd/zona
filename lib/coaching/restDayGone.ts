import type { Week } from '@/types/plan'
import { DAY_KEYS, effectiveDayIndexes, type SessionOverride } from '@/lib/plan/effectiveSessions'

type Typed = { type?: string } | null | undefined

/** What the runner has done with the week since an offer was made. */
export type WeekSince = { today: string; /** False: `today` is the server's date, so yesterday may still be the runner's today. */ timezone_known?: boolean; loggedDays?: readonly string[]; overrides?: readonly SessionOverride[] }

/** Is this day's planned run still on its own day, with no other run moved beside it? Otherwise resting it does not give a day off. */
export const dayIsItsOwn = (sessions: readonly Typed[], dayOf: readonly number[], i: number): boolean =>
  dayOf[i] === i && !sessions.some((s, j) => j !== i && dayOf[j] === i && !!s && s.type !== 'rest')

/** §112 Am. 6: does this worn-out offer rest a run already answered, moved, sharing its day, or whose day has passed? */
export function restDayGone(week: Pick<Week, 'date' | 'sessions'>, offer: { triggerType: string; from: unknown; to: unknown }, since: WeekSince): boolean {
  if (offer.triggerType !== 'fatigue_accumulation' || !Array.isArray(offer.from) || !Array.isArray(offer.to)) return false
  const [from, to] = [offer.from as Typed[], offer.to as Typed[]]
  const firstOpen = since.timezone_known === false ? new Date(Date.parse(`${since.today}T00:00:00Z`) - 864e5).toISOString().slice(0, 10) : since.today
  const dayOf = effectiveDayIndexes(week, since.overrides ?? [])
  return DAY_KEYS.some((day, i) => {
    if (to[i]?.type !== 'rest' || !from[i] || from[i]!.type === 'rest') return false
    if (week.sessions[day]?.type === 'rest') return false   // already rested: a confirm whose status never landed, sent again
    const date = new Date(Date.parse(`${week.date.slice(0, 10)}T00:00:00Z`) + i * 864e5).toISOString().slice(0, 10)
    return !!since.loggedDays?.includes(day) || !dayIsItsOwn(DAY_KEYS.map(d => week.sessions[d]), dayOf, i) || date < firstOpen
  })
}
