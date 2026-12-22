// MANUAL-UUID-PLAN-SCOPE-01 — the identity of a session's manual log (2026-12-22).
//
// It was `manual-w{n}-{day}`, with no plan in it, and ingest upserts on (user_id, manual_uuid).
// So week 1 Wednesday in a NEW plan replaced week 1 Wednesday's run from the last one: the older
// run left the history and the load. Measured 2026-12-22: 3 rows, one runner (`manual-w1-wed`
// created 1 Oct, now dated 2 Dec).
//
// The stored id is `manual-w{n}-{day}-{week.date}`: the current plan's own date for week n (its
// Monday; 707 of 707 live weeks are well formed, no week number repeats). INGEST scopes it, from
// the plan, for whatever the client sent. Ten review rounds went into building that week from the
// client's clock and a time zone instead; each round found another way the two could disagree
// (half-hour zones, a stored zone that went stale, a week the clocks change, a log with no
// session date, an app bundle from before the change). The plan's week date has none of those:
// it is the same for every client, old or new, and needs no zone.

/** The id the log sheet sends for a session: unscoped. Ingest scopes it. */
export function legacyManualSessionUuid(weekN: number, dayKey: string): string {
  return `manual-w${weekN}-${dayKey}`
}

// Foundation weeks are numbered 0 and below (`foundationCompose`), so `manual-w-1-mon` is real.
const LEGACY = /^manual-w(-?\d+)-(mon|tue|wed|thu|fri|sat|sun)$/
const WEEK_DATE = /^\d{4}-\d{2}-\d{2}$/

/** An unscoped session id, and the week number in it. Null for anything else (an off-plan key,
 *  an already-scoped id). */
export function parseLegacyManualSessionUuid(id: unknown): { weekN: number } | null {
  if (typeof id !== 'string') return null
  const m = LEGACY.exec(id)
  return m ? { weekN: Number(m[1]) } : null
}

/** The current plan's date for the session's week, or null when the plan has no such week or
 *  its date is not a plain `YYYY-MM-DD`. */
export function planWeekDate(
  legacyId: string,
  weeks: ReadonlyArray<{ n?: unknown; date?: unknown }> | null | undefined,
): string | null {
  const parsed = parseLegacyManualSessionUuid(legacyId)
  if (!parsed) return null
  const week = (weeks ?? []).find(w => w?.n === parsed.weekN)
  return typeof week?.date === 'string' && WEEK_DATE.test(week.date) ? week.date : null
}

/** The stored id for a session: the unscoped id plus the current plan's date for that week. */
export function scopeManualSessionUuid(
  legacyId: string,
  weeks: ReadonlyArray<{ n?: unknown; date?: unknown }> | null | undefined,
): string | null {
  const date = planWeekDate(legacyId, weeks)
  return date ? `${legacyId}-${date}` : null
}

/** A key for a session log whose week the current plan does not have (a stale week number, or
 *  the plan replaced while the sheet was open): unique to the run's date, so it cannot collide
 *  with any plan's session, and the run is still stored rather than dropped (review round 11). */
export function unplacedManualSessionUuid(legacyId: string, startDate: string): string {
  return `${legacyId}-on-${startDate.slice(0, 10)}`
}

const HOUR = 3600 * 1000

const EAST_REACH_MS = 14 * HOUR
const reachEast = (iso: string) => new Date(Date.parse(iso) - EAST_REACH_MS).toISOString()

/** Wall-clock fields of instant `t` in `timeZone`, as a UTC timestamp. Throws on an unknown zone. */
function wallClockAsUtc(t: number, timeZone: string): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(t).filter(x => x.type !== 'literal').map(x => [x.type, +x.value]))
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
}

/** Local midnight of `ymd` in `timeZone`, as an ISO instant (offset read at noon, clear of a
 *  midnight DST change). */
function localMidnight(ymd: string, timeZone: string): string {
  const utcMidnight = Date.parse(`${ymd}T00:00:00Z`)
  const noon = utcMidnight + 12 * HOUR
  return new Date(utcMidnight - (wallClockAsUtc(noon, timeZone) - noon)).toISOString()
}

/** The span of the plan's week `weekDate` (a Monday, `YYYY-MM-DD`) in the runner's zone: local
 *  midnight that Monday to local midnight the next. An unscoped row DATED in it is this plan's
 *  session for that week, so ingest renames it rather than writing a second row. The whole week,
 *  not the session's day: a session moved within its week keeps its day key and is stamped with
 *  the day it moved to (4 of 12 such rows in production, 2026-12-22). Dated, not created: a row
 *  the old defect overwrote keeps its first `created_at` (review round 11). An unknown or missing
 *  zone reads as UTC.
 *
 *  The start reaches back EAST_REACH_MS more, because the row was stamped in the DEVICE's zone
 *  and a device east of the stored zone (or of UTC, when there is none) dates a Monday on the
 *  Sunday before (review round 13). The previous week's Sunday, in the same zone, is 24 hours
 *  before Monday, so it stays outside. The end needs no reach: a Sunday stamp in any zone east
 *  of UTC−12 precedes the next local Monday in any zone west of UTC+14. */
export function planWeekSpan(weekDate: string, timeZone: unknown): { fromIso: string; toIso: string } {
  const next = new Date(Date.parse(`${weekDate}T00:00:00Z`) + 7 * 24 * HOUR).toISOString().slice(0, 10)
  const zone = typeof timeZone === 'string' && timeZone ? timeZone : 'UTC'
  try {
    return { fromIso: reachEast(localMidnight(weekDate, zone)), toIso: localMidnight(next, zone) }
  } catch {
    return { fromIso: reachEast(localMidnight(weekDate, 'UTC')), toIso: localMidnight(next, 'UTC') }
  }
}
