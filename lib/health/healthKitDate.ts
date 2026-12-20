// HK-HR-RETRY-DATE-01 (2026-12-20). The one owner of "a date string the HealthKit plugin will accept".
//
// `@capgo/capacitor-health` parses every startDate/endDate with an ISO8601DateFormatter whose options are
// `[.withInternetDateTime, .withFractionalSeconds]` (Health.swift, `init`), so a date WITHOUT fractional
// seconds is rejected with "Invalid ISO 8601 date value". PostgREST serialises a whole-second timestamptz
// as `2026-12-20T09:43:19+00:00`, no fraction, and every HealthKit workout starts on a whole second. So the
// HR retry, which handed the stored `start_date` straight to the plugin, failed on every row it ever tried:
// 34 of 35 reported outcomes since telemetry began on 2026-11-22 were this error (the other was `empty`).
//
// A date the plugin itself returned (`workout.startDate`) is already in its format; a date from the
// database, or from anywhere else, goes through here.

/** `value` as `YYYY-MM-DDTHH:MM:SS.sssZ`, which the plugin's formatter accepts. Throws on an unparseable value. */
export function toHealthKitDate(value: string | Date): string {
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) throw new Error(`not a date: ${String(value)}`)
  return d.toISOString()
}

/** The HealthKit read window for a stored run: its start, and start + moving time. */
export function storedRunWindow(row: { start_date: string; moving_time_s: number }): { startDate: string; endDate: string } {
  const start = new Date(toHealthKitDate(row.start_date))
  return { startDate: start.toISOString(), endDate: new Date(start.getTime() + row.moving_time_s * 1000).toISOString() }
}

/**
 * How far back the HR retry looks. 48 h normally; once per install after this fix, 30 days, so the runs
 * that failed while the retry was broken get one honest attempt. The retry is bounded by a row limit,
 * which widens with it.
 */
export const HR_RETRY_LOOKBACK_HOURS = 48
export const HR_RETRY_BACKFILL_DAYS = 30
export const HR_RETRY_ROW_LIMIT = 10
export const HR_RETRY_BACKFILL_ROW_LIMIT = 60
export const HR_RETRY_BACKFILL_KEY = 'hr_retry_backfill_v1'

export function hrRetryScope(backfillDone: boolean): { lookbackHours: number; rowLimit: number } {
  return backfillDone
    ? { lookbackHours: HR_RETRY_LOOKBACK_HOURS, rowLimit: HR_RETRY_ROW_LIMIT }
    : { lookbackHours: HR_RETRY_BACKFILL_DAYS * 24, rowLimit: HR_RETRY_BACKFILL_ROW_LIMIT }
}

/** Passes before the backfill gives up on rows that keep failing (no HR permission, a server that keeps refusing). */
export const HR_RETRY_BACKFILL_MAX_ATTEMPTS = 3
/** Absolute time limit from the first backfill pass, whatever the outcomes: a read that fails every time for a reason
 *  other than a locked phone must not re-run a 60-row sweep for ever. Time, not a pass count: background wakes on a
 *  locked phone can run many all-error passes in one night, and none of them should use the backfill up. */
export const HR_RETRY_BACKFILL_MAX_DAYS = 7
/** Request header marking an HR-backfill re-post: on an existing row ingest patches the HR and skips the matcher. */
export const HR_BACKFILL_HEADER = 'X-Hr-Backfill'

/** The backfill is done when a pass had no failures, or after `HR_RETRY_BACKFILL_MAX_ATTEMPTS` passes: one good row
 *  must not end it while others failed, and a runner who never granted HR must not be re-read on every open. */
export function backfillSettled(outcomes: ReadonlyArray<{ result: 'found' | 'empty' | 'error' }>, attempt: number, elapsedMs: number): boolean {
  if (attempt >= HR_RETRY_BACKFILL_MAX_ATTEMPTS || elapsedMs >= HR_RETRY_BACKFILL_MAX_DAYS * 86_400_000) return true
  return outcomes.length > 0 && outcomes.every(o => o.result !== 'error')
}

/** A pass counts toward the cap only if HealthKit answered at least once. iOS refuses every read while the phone is
 *  locked, and a background wake is often locked, so three such wakes must not end the backfill unread. A runner who
 *  denied HR reads gets EMPTY answers (iOS does not reveal a denial), which count, so the cap still ends their retries. */
export function countsAsBackfillAttempt(outcomes: ReadonlyArray<{ result: 'found' | 'empty' | 'error'; stage?: 'read' | 'post' }>): boolean {
  // A refused re-POST still means HealthKit answered, so it counts: a server that keeps refusing must hit the cap.
  return outcomes.some(o => o.result !== 'error' || o.stage === 'post')
}

/** Which outcomes to report: every error, but 'empty' and 'found' only inside the normal window, so a backfill does not flood telemetry. */
export function reportableHrOutcomes<T extends { result: 'found' | 'empty' | 'error'; ageHours: number }>(outcomes: T[]): T[] {
  return outcomes.filter(o => o.result === 'error' || o.ageHours <= HR_RETRY_LOOKBACK_HOURS)
}
