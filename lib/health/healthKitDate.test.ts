// HK-HR-RETRY-DATE-01 — every date handed to the HealthKit plugin must be one its formatter accepts.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { toHealthKitDate, storedRunWindow, hrRetryScope, backfillSettled, countsAsBackfillAttempt, reportableHrOutcomes, HR_RETRY_BACKFILL_MAX_ATTEMPTS, HR_RETRY_BACKFILL_MAX_DAYS, HR_RETRY_LOOKBACK_HOURS, HR_RETRY_BACKFILL_DAYS } from './healthKitDate'

// The plugin's own rule, read from its Swift source so a plugin upgrade that changes it shows up here.
const SWIFT = readFileSync('node_modules/@capgo/capacitor-health/ios/Sources/HealthPlugin/Health.swift', 'utf8')
const options = /formatter\.formatOptions\s*=\s*\[([^\]]*)\]/.exec(SWIFT)?.[1] ?? ''
const needsFraction = options.includes('.withFractionalSeconds')
const accepted = (s: string) =>
  (needsFraction ? /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+(Z|[+-]\d\d:\d\d)$/ : /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/).test(s)

// What PostgREST returns for a whole-second timestamptz: the shape of every stored HealthKit start.
const STORED = '2026-12-20T09:43:19+00:00'

describe('the HealthKit plugin date rule', () => {
  it('is read from the plugin, and still demands fractional seconds', () => {
    expect(options, 'formatOptions not found in Health.swift').not.toBe('')
    expect(needsFraction).toBe(true)
  })
  it('rejects the stored shape, which is the defect, and accepts the converted one', () => {
    expect(accepted(STORED)).toBe(false)
    expect(accepted(toHealthKitDate(STORED))).toBe(true)
    expect(toHealthKitDate(STORED)).toBe('2026-12-20T09:43:19.000Z')
  })
  it('refuses a value that is not a date rather than passing garbage on', () => {
    expect(() => toHealthKitDate('nope')).toThrow()
  })
  it('builds a stored run window the plugin accepts, start + moving time', () => {
    const w = storedRunWindow({ start_date: STORED, moving_time_s: 7545 })
    expect(accepted(w.startDate) && accepted(w.endDate)).toBe(true)
    expect(new Date(w.endDate).getTime() - new Date(w.startDate).getTime()).toBe(7545_000)
  })
})

describe('the retry looks back 30 days once, then 48 hours', () => {
  it('scopes by whether the backfill has run', () => {
    expect(hrRetryScope(false).lookbackHours).toBe(HR_RETRY_BACKFILL_DAYS * 24)
    expect(hrRetryScope(true).lookbackHours).toBe(HR_RETRY_LOOKBACK_HOURS)
    expect(hrRetryScope(false).rowLimit).toBeGreaterThan(hrRetryScope(true).rowLimit)
  })
})

describe('the backfill is only marked done when it got an answer, and does not flood telemetry', () => {
  it('a pass with any failure is not settled, until the attempt cap', () => {
    expect(backfillSettled([{ result: 'empty' }, { result: 'found' }], 1, 1)).toBe(true)
    expect(backfillSettled([{ result: 'error' }, { result: 'empty' }], 1, 1)).toBe(false)
    expect(backfillSettled([], 1, 1)).toBe(false)
    expect(backfillSettled([{ result: 'error' }], HR_RETRY_BACKFILL_MAX_ATTEMPTS, 1)).toBe(true)
    // all-error passes never count as attempts, so a time limit from the first pass ends them; many locked-phone
    // passes in one night do not
    expect(backfillSettled([{ result: 'error' }], 0, HR_RETRY_BACKFILL_MAX_DAYS * 86_400_000)).toBe(true)
    expect(backfillSettled([{ result: 'error' }], 0, 12 * 3_600_000)).toBe(false)
  })
  it('a pass where every read failed (locked phone) does not count toward the cap', () => {
    expect(countsAsBackfillAttempt([{ result: 'error' }, { result: 'error' }])).toBe(false)
    expect(countsAsBackfillAttempt([{ result: 'error' }, { result: 'empty' }])).toBe(true)
    // a refused re-post after a good read counts, so a server that keeps refusing reaches the cap
    expect(countsAsBackfillAttempt([{ result: 'error', stage: 'post' }])).toBe(true)
    expect(readFileSync('lib/health/clientSync.ts', 'utf8')).toMatch(/result: 'error', \.\.\.\(posted\.status != null \? \{ stage: 'post' as const \} : \{\}\)/)
    const src = readFileSync('lib/health/clientSync.ts', 'utf8')
    expect(src).toMatch(/readNum\(bfKey \+ ':attempts'\) \+ \(countsAsBackfillAttempt\(outcomes\) \? 1 : 0\)/)
  })
  it('one HR retry pass at a time; a call during a pass gets one more pass after it', () => {
    const src = readFileSync('lib/health/clientSync.ts', 'utf8')
    expect(src).toMatch(/if \(hrRetryInFlight\) hrRetryAgain = true/)
    expect(src).toMatch(/try \{ do \{ hrRetryAgain = false; await retryPendingHrRowsOnce\(Health\) \} while \(hrRetryAgain\) \} finally \{ hrRetryInFlight = null \}/)
  })
  it('the backfill runs its OLDER runs detached; runs inside 48h are still awaited', () => {
    const src = readFileSync('lib/health/clientSync.ts', 'utf8')
    expect(src).toMatch(/if \(recent\.length\) await runHrPass\(Health, recent, bfKey, true, user\.id\)/)
    expect(src).toMatch(/if \(!older\.length\) \{ markBackfillDone\(bfKey, false\); return \}/)
    expect(src).toMatch(/hrBackfillInFlight = runHrPass\(Health, older, bfKey, false, user\.id\)\.finally/)
  })
  it('"Check again" does not wait on the backfill: its card only exists for runs the awaited pass covers', () => {
    const src = readFileSync('lib/health/clientSync.ts', 'utf8')
    expect(src).toMatch(/retryPendingHrRows\(Health\),/)
    expect(src).not.toMatch(/await hrBackfillInFlight/)
    expect(readFileSync('lib/analysis/hrPending.ts', 'utf8')).toMatch(/PENDING_HR_WINDOW_HOURS = 24\b/)
    expect(24).toBeLessThanOrEqual(HR_RETRY_LOOKBACK_HOURS)
  })
  it('a pass stops before any re-post once a different runner is signed in', () => {
    const src = readFileSync('lib/health/clientSync.ts', 'utf8')
    expect(src).toMatch(/if \(session\?\.user\.id !== userId\) return\s*const posted = await postWorkout/)
  })
  it('old empties are not reported; errors always are', () => {
    const out = reportableHrOutcomes([{ result: 'empty', ageHours: 300 }, { result: 'empty', ageHours: 10 }, { result: 'error', ageHours: 300 }])
    expect(out.map(o => `${o.result}:${o.ageHours}`)).toEqual(['empty:10', 'error:300'])
  })
  it('clientSync uses both, rather than a copy', () => {
    const src = readFileSync('lib/health/clientSync.ts', 'utf8')
    expect(src).toMatch(/reportHrRetry\(reportableHrOutcomes\(outcomes\)\)/)
    expect(src).toMatch(/if \(backfillSettled\(outcomes, attempts, Date\.now\(\) - startedAt\)\) markBackfillDone\(bfKey, false\)/)
    expect(src).toMatch(/const bfKey = `\$\{HR_RETRY_BACKFILL_KEY\}:\$\{user\.id\}`/)
    expect(src).toMatch(/postWorkout\(payload, \{ hrBackfill: !backfillDone && ageHours > HR_RETRY_LOOKBACK_HOURS \}\)/)
  })
})

// Every startDate/endDate passed to a Health.* call in the sync module, and where each value comes from.
describe('no plugin call in clientSync is handed a date the plugin did not produce or we did not convert', () => {
  const src = readFileSync('lib/health/clientSync.ts', 'utf8')
  const calls = Array.from(src.matchAll(/Health\.(readSamples|queryWorkouts)\(\{([\s\S]*?)\}\)/g))
  const args = calls.flatMap(c => {
    const out: Array<{ name: string; at: number }> = []
    for (const k of ['startDate', 'endDate']) {
      const m = new RegExp(`\\b${k}\\b\\s*(?::\\s*([\\w.]+))?\\s*[,}\\n]`).exec(c[2])
      if (m) out.push({ name: m[1] ?? k, at: c.index! })
    }
    return out
  })
  const SAFE_SOURCE = /toISOString\(\)|isoDaysAgo\(|storedRunWindow\(/

  it('finds the population: every plugin call in the module (10 on 2026-12-20), two date arguments each', () => {
    expect(calls.length).toBeGreaterThanOrEqual(10)
    expect(args.length).toBe(calls.length * 2)
  })

  it('each argument is a plugin-returned workout date or a local assigned from a safe source', () => {
    const bad: string[] = []
    for (const { name: a, at } of args) {
      if (/^workout\.(startDate|endDate)$/.test(a)) continue
      // A page end handed in by `readNewestFirst`, which converts every one with toHealthKitDate (asserted below).
      if (a === 'end' && /readNewestFirst\(\(end, limit\) => $/.test(src.slice(Math.max(0, at - 40), at))) continue
      // the NEAREST assignment of that local before the call: a const/let, or a destructuring that names it
      const assign = new RegExp(`(?:const|let)\\s+(?:${a}\\b|\\{[^}]*\\b${a}\\b[^}]*\\})[^\\n]*(?:\\n\\s+[?:][^\\n]*)*`, 'g')
      const before = Array.from(src.slice(0, at).matchAll(assign)).at(-1)?.[0]
      if (!before || !SAFE_SOURCE.test(before)) bad.push(`${a}: ${before?.slice(0, 90) ?? 'no assignment found'}`)
    }
    expect(bad).toEqual([])
  })

  it('every page end readNewestFirst hands the plugin is converted (HK-RECOVERY-STALE-01)', () => {
    const w = readFileSync('lib/health/recoveryReadWindow.ts', 'utf8')
    const ends = Array.from(w.matchAll(/\b(?:let end|const next) = ([^\n]+)/g)).map(m => m[1])
    expect(ends).toHaveLength(2)
    for (const e of ends) expect(e).toMatch(/^toHealthKitDate\(/)
    expect(w).toMatch(/end = next\n/)
  })
})
