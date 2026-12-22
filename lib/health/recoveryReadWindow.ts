// HK-RECOVERY-STALE-01 — which days a recovery read covers completely (2026-12-22).

import { toHealthKitDate } from './healthKitDate'
//
// The read asked HealthKit for 14 days OLDEST FIRST with a cap (100 HRV samples, 500 sleep). A watch that
// writes HRV several times a day passes 100 inside the window, so the cap kept the oldest days and dropped
// the newest: production showed two runners with HRV every day, then none for the last 10 and 13 days while
// resting HR kept arriving. And `/api/health/samples` writes `null` for a missing field, so a day posted from
// a cut-off read is stored as "no HRV" whatever was there before.
//
// So the read is NEWEST first, and when a type fills its cap, the oldest day it returned may be partial and
// every day before it is unread for that type. Only days after the latest such boundary are posted: each of
// those is complete for every type, and the days left out were posted complete by an earlier sync.

/** Generous: an Apple Watch writes HRV a handful of times a day, some sources far more often. */
export const RECOVERY_READ_LIMIT = 5000
/** A capped page is followed back in time, up to this many pages (review: a source writing a sample a minute fills
 *  one page in under four days, and dropping the rest would lose them for good). */
export const RECOVERY_READ_MAX_PAGES = 10

type Sample = { startDate: string; endDate?: string; value?: number; sleepState?: string }

/** Reads one type newest first, paging back while a page comes back full. The returned `limit` is what the whole
 *  result counts against: below it means everything in the window was read.
 *
 *  HealthKit's end bound is exclusive (`predicateForSamples` with no options), so the next page ends 1 ms AFTER the
 *  oldest start returned: samples sharing that instant that the cap cut off are read again, and the overlap is
 *  dropped as duplicates (review). A page whose oldest sample starts at or before the window start has read the whole
 *  window; paging past it would hand the plugin an end before its start, which it rejects (review). Every end is
 *  converted by `toHealthKitDate` (HK-HR-RETRY-DATE-01: the plugin rejects any other shape). */
export async function readNewestFirst<S extends Sample>(
  read: (endDate: string, limit: number) => Promise<{ samples: S[] }>,
  startDate: string,
  endDate: string,
): Promise<{ samples: S[]; limit: number }> {
  const seen = new Set<string>()
  const out: S[] = []
  let end = toHealthKitDate(endDate)
  for (let page = 0; page < RECOVERY_READ_MAX_PAGES; page++) {
    const { samples } = await read(end, RECOVERY_READ_LIMIT)
    for (const x of samples) {
      const k = `${x.startDate}|${x.endDate ?? ''}|${x.value ?? ''}|${x.sleepState ?? ''}`
      if (!seen.has(k)) { seen.add(k); out.push(x) }
    }
    if (samples.length < RECOVERY_READ_LIMIT) return { samples: out, limit: Number.POSITIVE_INFINITY }
    const oldest = Math.min(...samples.map(x => Date.parse(x.startDate)))
    if (oldest <= Date.parse(startDate)) return { samples: out, limit: Number.POSITIVE_INFINITY }
    const next = toHealthKitDate(new Date(oldest + 1))
    if (Date.parse(next) >= Date.parse(end)) break   // a page of one instant: paging cannot move back
    end = next
  }
  return { samples: out, limit: out.length }   // still capped: recoveryCutoffDay drops the day it may have cut
}

export interface RecoveryRead {
  /** The samples one readSamples call returned, any order. */
  samples: ReadonlyArray<{ startDate: string }>
  /** The limit that call was made with. */
  limit: number
}

/** The latest day (as `dayKey` gives it) that a capped read may have cut, or null when no read filled its cap.
 *  Post only days strictly after it. */
export function recoveryCutoffDay(reads: ReadonlyArray<RecoveryRead>, dayKey: (iso: string) => string): string | null {
  let cutoff: string | null = null
  for (const r of reads) {
    if (r.samples.length < r.limit || r.samples.length === 0) continue
    const oldest = r.samples.reduce((a, s) => (s.startDate < a ? s.startDate : a), r.samples[0].startDate)
    const day = dayKey(oldest)
    if (cutoff === null || day > cutoff) cutoff = day
  }
  return cutoff
}
