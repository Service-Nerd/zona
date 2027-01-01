// DATA-CONTRACT-RUNS-01 — the run-record contract checked against REAL rows. Pure: rows in, findings out.
// `scripts/check-data-reality.mts` fetches production and calls this; the test feeds it constructed rows.
//
// Two kinds of finding:
//   - FILL: a field declared `always` that has nulls, or `never` that has values, among settled rows.
//   - GAP: a `when_available` field missing where the evidence says it WAS available. These are the checks
//     that would have caught HK-HR-RETRY-DATE-01: HR is "when available" because an iPhone-only runner has
//     none, but a runner whose other runs carry HR did not stop owning a watch between Tuesday and Thursday.

import { resolveTrialWindow } from '@/lib/trial'
import { FATIGUE_TAGS, SKIP_REASONS, dedupeRuns, isRun } from '@/lib/engine'
import { COACHING_FLAGS } from '@/lib/analysis/coachingFlag'
import { RUN_RECORD_CONTRACT, RUN_RECORD_TABLES, RUN_SOURCES, SETTLE_HOURS, type Fill, type RunRecordTable } from './runRecordContract'

export type Row = Record<string, unknown>
export interface Rows { strava_activities: Row[]; health_daily_samples: Row[]; session_completions: Row[] }

export interface Finding {
  id: string
  /** What was measured: a count, or a rate in percent. */
  value: number
  /** The most it may be before it is a failure. */
  limit: number
  unit: 'rows' | '%' | 'runners'
  detail: string
  /** For a count: the date of the newest instance, so a declared count cannot hide fresh instances replacing old ones. */
  latest?: string
  /** For a count: every instance's date. Instances dated after a declaration are FRESH, and more fresh instances than
   *  `limit` is a regression even at an unchanged count (old ones ageing out must not make room for new ones). */
  dates?: string[]
}

const rowDate = (r: Row): string => String(r.start_date ?? r.sample_date ?? r.created_at ?? '')
const newest = (ds: string[]): string | undefined => ds.filter(Boolean).sort().at(-1)

const present = (v: unknown) => v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0)
const HOUR = 3_600_000

/** Rows old enough to judge: a run is settled `SETTLE_HOURS` after it started; other tables by created_at. */
export function settled(table: RunRecordTable, rows: Row[], now: number): Row[] {
  const key = table === 'strava_activities' ? 'start_date' : table === 'health_daily_samples' ? 'sample_date' : 'created_at'
  return rows.filter(r => now - new Date(String(r[key])).getTime() >= SETTLE_HOURS * HOUR)
}

export function fillFindings(rows: Rows, now: number): Finding[] {
  const out: Finding[] = []
  for (const t of RUN_RECORD_TABLES) {
    const pool = settled(t, rows[t], now)
    for (const [field, spec] of Object.entries(RUN_RECORD_CONTRACT[t].fields)) {
      const groups: Array<[string, Fill, Row[]]> = typeof spec.fill === 'string'
        ? [['all', spec.fill, pool]]
        : Object.entries(spec.fill).map(([src, f]) => [src, f as Fill, pool.filter(r => r.source === src)])
      for (const [src, fill, g] of groups) {
        if (fill === 'when_available' || !g.length) continue
        const badRows = g.filter(r => fill === 'always' ? !present(r[field]) : present(r[field]))
        const bad = badRows.length
        if (bad) out.push({ id: `fill:${t}.${field}${src === 'all' ? '' : `[${src}]`}`, value: bad, limit: 0, unit: 'rows', detail: `${bad} of ${g.length} settled rows break "${fill}"`, latest: newest(badRows.map(rowDate)), dates: badRows.map(rowDate) })
      }
    }
  }
  return out
}

/** Settled HealthKit runs with no HR, from runners whose OTHER runs in the window have HR. Percent of those runners' runs. */
export function hrLost(rows: Row[], now: number): Finding {
  const hk = settled('strava_activities', rows, now).filter(r => r.source === 'apple_health')
  // A runner is HR-capable if any of their runs in the window carries HR or a late-arrival stamp. ⚠️ A runner whose
  // HR was lost on EVERY run, with no late arrival, is still invisible here: nothing in the table says they own a watch.
  const all = rows.filter(r => r.source === 'apple_health')
  const capable = new Set(all.filter(r => present(r.avg_hr) || present(r.hr_arrived_late_at)).map(r => r.user_id))
  const theirs = hk.filter(r => capable.has(r.user_id))
  const lostRows = theirs.filter(r => !present(r.avg_hr))
  const lost = lostRows.length
  const pct = theirs.length ? Math.round((lost / theirs.length) * 1000) / 10 : 0
  // Judged as a COUNT of lost runs, allowed up to HR_LOST_LIMIT_PCT of the denominator. A rate on ~60 runs moves
  // ~1.7pp per run, so runs ageing out of the window would read as a regression; a count, with the newest lost run
  // dated, reads only a NEW loss as one.
  return { id: 'gap:hr_lost', value: lost, limit: Math.floor(theirs.length * HR_LOST_LIMIT_PCT / 100), unit: 'rows', detail: `${lost} of ${theirs.length} settled runs (${pct}%) from ${capable.size} HR-capable runners have no HR`, latest: newest(lostRows.map(rowDate)), dates: lostRows.map(rowDate) }
}
/** A watch that writes HR can still miss a run (strap off, a manual stop). Above this, HR is being lost, not missing. */
export const HR_LOST_LIMIT_PCT = 10

/** Runners whose stored rows are mostly copies of each other: pairs starting within two minutes, merged on read or
 *  not, above `STORED_DUPLICATE_RUNNER_PCT` of their rows. Device copies (Whoop, Garmin) keep arriving and the read
 *  side merges them; measured 2026-12-22 the highest runner was 25% over 30 days (33% over 90, a Whoop runner). An
 *  ingest storing every run twice puts a runner at ~50%. Judged PER RUNNER (code review round 9): a share across the
 *  population would hide a regression that hits one runner or one source. */
export function storedDuplicateRuns(rows: Row[]): Finding {
  const byUser = new Map<unknown, Row[]>()
  for (const r of rows) byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r])
  let n = 0
  const dates: string[] = []
  const shares: string[] = []
  for (const rs of Array.from(byUser.values())) {
    const s = [...rs].sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)))
    const pairs: string[] = []
    for (let i = 1; i < s.length; i++) {
      if (Math.abs(new Date(String(s[i].start_date)).getTime() - new Date(String(s[i - 1].start_date)).getTime()) <= 120_000) pairs.push(String(s[i].start_date))
    }
    if (s.length < STORED_DUPLICATE_MIN_ROWS || pairs.length * 100 <= STORED_DUPLICATE_RUNNER_PCT * s.length) continue
    n++; dates.push(...pairs); shares.push(`${pairs.length}/${s.length}`)
  }
  return { id: 'gap:duplicate_stored', value: n, limit: 0, unit: 'runners', detail: `${n} runners have more than ${STORED_DUPLICATE_RUNNER_PCT}% of their stored runs within 2 min of another${shares.length ? ` (${shares.join(', ')})` : ''}`, latest: newest(dates), dates }
}
/** Above this share of one runner's stored rows, duplicates are an ingest fault, not device copies merged on read. */
export const STORED_DUPLICATE_RUNNER_PCT = 40
/** Below this many rows a share is noise: one pair in three rows is 33%. */
export const STORED_DUPLICATE_MIN_ROWS = 6

/** Nobody runs faster than this, in metres a second (1:40 a km). */
const FASTEST_RUNNER_MPS = 10

/** Two DEVICE recordings where the first ended before the second began: a false start, then the run. Nobody's copy of a
 *  run starts after the run is over. A hand-typed log is never excused (its start time is not a clock reading), and
 *  neither is a row with no duration, or one claiming more ground than anyone covers in it: there the clock is wrong. */
function ranOneAfterTheOther(first: Row, second: Row): boolean {
  // `manual_uuid` too: a typed log matched to a watch run becomes `apple_health` and keeps its typed clock until the
  // next sync. The row cannot say which clock it holds, so it stays counted: a false alarm, never a hidden duplicate.
  if ([first, second].some(r => r.source === 'manual' || present(r.manual_uuid))) return false
  const secs = Math.max(Number(first.elapsed_time_s) || 0, Number(first.moving_time_s) || 0)
  const metres = Number(first.distance_m) || Number(first.reported_distance_m) || 0   // as `runDistance`: a typed distance fills a zero
  if (!secs || metres > secs * FASTEST_RUNNER_MPS) return false
  return new Date(String(first.start_date)).getTime() + secs * 1000 <= new Date(String(second.start_date)).getTime()
}

/** Two runs for one runner starting within two minutes of each other that STILL COUNT TWICE after `dedupeRuns`:
 *  the same run stored twice and not merged on read (a double-saved manual log, or copies the merge refuses).
 *  DATA-DUPLICATE-RUN-01: counting stored pairs instead would fire on every Whoop or Garmin copy the read side
 *  already merges, which devices keep writing; what matters to a runner is what is counted. */
export function duplicateRuns(rows: Row[]): Finding {
  const byUser = new Map<unknown, Row[]>()
  for (const r of rows) byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r])
  const counted = Array.from(byUser.values()).flatMap(rs => dedupeRuns(rs.filter(r => isRun(r as never)) as never[]) as Row[])
  const hk = [...counted].sort((a, b) => `${a.user_id}${a.start_date}`.localeCompare(`${b.user_id}${b.start_date}`))
  let n = 0
  const dates: string[] = []
  for (let i = 1; i < hk.length; i++) {
    const [a, b] = [hk[i - 1], hk[i]]
    if (a.user_id === b.user_id && Math.abs(new Date(String(a.start_date)).getTime() - new Date(String(b.start_date)).getTime()) <= 120_000 && !ranOneAfterTheOther(a, b)) { n++; dates.push(String(b.start_date)) }
  }
  return { id: 'gap:duplicate_run', value: n, limit: 0, unit: 'rows', detail: `${n} runs start within 2 min of another run by the same runner and still count twice`, latest: newest(dates), dates }
}

/** user → the spans, in epoch ms, when `/api/health/samples` accepted their data. */
export type AcceptedWindows = Record<string, Array<[from: number, to: number]>>

/** How long after its period an active subscription still counts, for a renewal event that arrives late. */
const RENEWAL_GRACE_MS = 3 * 86_400_000

/** One runner's spans, from the stored rows and not from `getUserTier`: it is what the route refuses by, so sharing it
 *  would excuse a paying runner it wrongly called free. ⚠️ The rows cannot show a gap BETWEEN
 *  spans (a lapse then a new subscription, a trial extended after it ended, a refund mid-period), nor a first read that
 *  was later unlinked. Each errs towards a false alarm to declare, never towards hiding an outage. */
export function acceptedSpans(p: {
  isAdmin?: boolean | null
  trial: Parameters<typeof resolveTrialWindow>[0]
  sub?: { status?: string | null; created_at?: string | null; current_period_end?: string | null } | null
  grant?: { claimed_at?: string | null; expires_at?: string | null } | null
}): Array<[number, number]> {
  if (p.isAdmin) return [[-Infinity, Infinity]]
  const ms = (v: string | null | undefined, missing: number) => (v ? new Date(v).getTime() : missing)
  const out: Array<[number, number]> = []
  const trialEnd = resolveTrialWindow(p.trial).endsAt
  if (p.trial.trialStartedAt && trialEnd) out.push([new Date(p.trial.trialStartedAt).getTime(), trialEnd.getTime()])
  // `resolveTier` also needs an unexpired period, so an `active` row left behind by a missed expiry is refused too. The
  // grace is for a renewal event that lands late.
  if (p.sub) out.push([ms(p.sub.created_at, -Infinity), ms(p.sub.current_period_end, p.sub.status === 'active' ? Infinity : -Infinity) + (p.sub.status === 'active' ? RENEWAL_GRACE_MS : 0)])
  if (p.grant) out.push([ms(p.grant.claimed_at, -Infinity), ms(p.grant.expires_at, Infinity)])
  return out
}

/** Runners whose recovery samples stopped while their runs kept arriving: the app was syncing, the samples were not. */
/** `lastSampleEver` (user → latest sample_date, no window) keeps a runner visible after their last sample leaves the
 *  30-day read; without it the check would report the defect fixed as it aged. ⚠️ A runner with runs and NO sample
 *  ever is not counted: with no watch, iOS writes no RHR or HRV, so absence there is not a fault.
 *  `accepted`: when the server took each runner's samples. `/api/health/samples` answers a free runner 403 by design
 *  while their runs still land (HK-FREE-INGEST-LINE-01), so an app open outside those dates says nothing about the feed
 *  (HK-RECOVERY-ABSENT-01: both runners counted on 23 Dec). Judged on the dates, not on today's plan, so an outage
 *  during a trial is still seen after the trial ends, and upgrading does not turn free weeks into an outage. */
export function recoveryStale(rows: Rows, now: number, lastSampleEver?: Record<string, string>, accepted?: AcceptedWindows): Finding {
  const lastSample = new Map<unknown, number>()
  for (const s of rows.health_daily_samples) lastSample.set(s.user_id, Math.max(lastSample.get(s.user_id) ?? 0, new Date(String(s.sample_date)).getTime()))
  for (const [u, d] of Object.entries(lastSampleEver ?? {})) lastSample.set(u, Math.max(lastSample.get(u) ?? 0, new Date(d).getTime()))
  // Only runs that arrived through the APP count: the native background path (HealthObserverPlugin) posts workouts
  // and never recovery samples, so a run ingested while the app stayed shut says nothing about the sample feed.
  // That path writes `hr_present_at_first_query` null by design, which is how it is told apart.
  // ⚠️ That column stays null for good once the native path inserted a run first, even after the app re-syncs it, so a
  // session the runner logged BY HAND is also evidence the app was open. Only one carrying no run link: the server's
  // auto-link writes completions too, with the app shut, and those carry the run's id.
  const wasAccepted = (r: Row) => {
    if (!accepted) return true
    const at = new Date(String(r.created_at)).getTime()   // when the app sent it, not when it was run
    return (accepted[String(r.user_id)] ?? []).some(([from, to]) => at >= from && at <= to)
  }
  const appRuns = [
    ...rows.strava_activities.filter(r => r.source === 'apple_health' && present(r.hr_present_at_first_query)),
    ...rows.session_completions.filter(c => !present(c.apple_health_uuid) && !present(c.strava_activity_id))
      .map(c => ({ user_id: c.user_id, start_date: c.created_at, created_at: c.created_at })),
  ].filter(wasAccepted)
  let n = 0
  const staleFrom: string[] = []
  for (const [u, day0] of Array.from(lastSample)) {
    // `sample_date` is a device-local DAY read as UTC midnight: measure from the END of that day, or a run just after
    // midnight, made while yesterday's samples are still syncing, reads as two days late.
    const s = day0 + 24 * HOUR
    if (now - s <= RECOVERY_STALE_DAYS * 24 * HOUR) continue
    // Stale only if the app was demonstrably open (an app-path run or a logged session) more than RECOVERY_STALE_DAYS
    // after the last sample, AND a run arrived then too.
    const crossing = appRuns.filter(r => r.user_id === u).map(r => new Date(String(r.start_date)).getTime())
      .filter(t => t - s > RECOVERY_STALE_DAYS * 24 * HOUR).sort((a, b) => a - b)[0]
    // Dated from the (unwindowed) last sample, not from the crossing run, which slides forward as the window does.
    const ranSince = rows.strava_activities.some(r => r.user_id === u && r.source === 'apple_health' && wasAccepted(r) && new Date(String(r.start_date)).getTime() - s > RECOVERY_STALE_DAYS * 24 * HOUR)
    if (crossing && ranSince) { n++; staleFrom.push(new Date(s + RECOVERY_STALE_DAYS * 24 * HOUR).toISOString()) }
  }
  // `latest` is when the newest outage began (last sample + the threshold), so a runner who goes stale AFTER the declaration is a new
  // outage, not the declared one, even if another runner recovered and the count is unchanged.
  return { id: 'gap:recovery_stale', value: n, limit: 0, unit: 'runners', detail: `${n} runners have runs more than ${RECOVERY_STALE_DAYS} days newer than their last recovery sample`, latest: newest(staleFrom), dates: staleFrom }
}
export const RECOVERY_STALE_DAYS = 2

/** HK-RECOVERY-STALE-01 — runners whose HRV stopped while their other recovery samples kept arriving. The recovery read
 *  once kept the OLDEST samples of a capped 14-day query, so a watch that writes HRV often lost it for every recent day
 *  while resting heart rate (one sample a day) still came through: rows kept landing, `recovery_stale` stayed quiet.
 *  A runner with no HRV ever is not counted (no watch, or a source that does not write it).
 *  ⚠️ A runner who SWITCHES to a device that writes resting HR but not HRV, or turns the HRV permission off, is counted
 *  too, and stays counted: the server cannot tell that from a dropped sample. That is a declaration with a reason, not a
 *  silent age-out, deliberately (an unwindowed last HRV is what stops a real loss reading as fixed). */
export function hrvStopped(samples: Row[], lastHrvEver?: Record<string, string>): Finding {
  const lastDay = new Map<unknown, string>(), lastHrv = new Map<unknown, string>()
  for (const s of samples) {
    const d = String(s.sample_date)
    // Only days with resting HR: the watch was worn. A sleep-only day from another app is not evidence (review).
    if (present(s.rhr_bpm) && (lastDay.get(s.user_id) ?? '') < d) lastDay.set(s.user_id, d)
    if (present(s.hrv_ms) && (lastHrv.get(s.user_id) ?? '') < d) lastHrv.set(s.user_id, d)
  }
  // Unwindowed, as `recoveryStale` takes `lastSampleEver`: without it a runner whose last HRV leaves the 30-day read
  // looks like one who never had HRV, and the defect reads as fixed by ageing (review).
  for (const [u, d] of Object.entries(lastHrvEver ?? {})) if (lastDay.has(u) && (lastHrv.get(u) ?? '') < d) lastHrv.set(u, d)
  const dates: string[] = []
  for (const [u, h] of Array.from(lastHrv)) {
    const gapDays = (new Date(lastDay.get(u)!).getTime() - new Date(h).getTime()) / (24 * HOUR)
    if (gapDays > HRV_STOPPED_DAYS) dates.push(new Date(new Date(h).getTime() + (HRV_STOPPED_DAYS + 1) * 24 * HOUR).toISOString())
  }
  return { id: 'gap:hrv_stopped', value: dates.length, limit: 0, unit: 'runners', detail: `${dates.length} runners have recovery days more than ${HRV_STOPPED_DAYS} days newer than their last HRV`, latest: newest(dates), dates }
}
export const HRV_STOPPED_DAYS = 3

const RPE_OK = (v: unknown) => v == null || (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 10)
const ONE_OF = (set: string[]) => (v: unknown) => v == null || set.includes(String(v))

/** Format: values the contract's `format` column promises. */
export function formatFindings(rows: Rows): Finding[] {
  const checks: Array<[string, Row[], (r: Row) => boolean]> = [
    // A source outside RUN_SOURCES is in no fill group and no gap check, so it must be a finding of its own:
    // a Strava-canonical insert (forbidden, INV-DATA-008) or a misspelling would otherwise be invisible.
    ['strava_activities.source', rows.strava_activities, r => (RUN_SOURCES as readonly unknown[]).includes(r.source)],
    ['strava_activities.start_date parses', rows.strava_activities, r => !Number.isNaN(new Date(String(r.start_date)).getTime())],
    ['strava_activities.distance_m >= 0', rows.strava_activities, r => Number(r.distance_m) >= 0],
    ['strava_activities moving = elapsed (one HealthKit duration)', rows.strava_activities, r => r.moving_time_s === r.elapsed_time_s],
    ['session_completions.rpe in 1–10', rows.session_completions, r => RPE_OK(r.rpe)],
    ['session_completions.status', rows.session_completions, r => ONE_OF(['complete', 'skipped'])(r.status)],
    ['session_completions.fatigue_tag', rows.session_completions, r => ONE_OF([...FATIGUE_TAGS])(r.fatigue_tag)],
    ['session_completions.coaching_flag', rows.session_completions, r => ONE_OF([...COACHING_FLAGS])(r.coaching_flag)],
    ['session_completions.skip_reason', rows.session_completions, r => ONE_OF([...SKIP_REASONS])(r.skip_reason)],
    ['health_daily_samples.source', rows.health_daily_samples, r => r.source === 'apple_health'],
  ]
  return checks.flatMap(([id, rs, ok]) => {
    const bad = rs.filter(r => !ok(r)).length
    return bad ? [{ id: `format:${id}`, value: bad, limit: 0, unit: 'rows' as const, detail: `${bad} of ${rs.length} rows` }] : []
  })
}

export function realityFindings(rows: Rows, now: number, lastSampleEver?: Record<string, string>, lastHrvEver?: Record<string, string>, accepted?: AcceptedWindows): { all: Finding[]; failing: Finding[] } {
  const all = [...fillFindings(rows, now), hrLost(rows.strava_activities, now), duplicateRuns(rows.strava_activities), storedDuplicateRuns(rows.strava_activities), recoveryStale(rows, now, lastSampleEver, accepted), hrvStopped(rows.health_daily_samples, lastHrvEver), ...formatFindings(rows)]
  return { all, failing: all.filter(f => f.value > f.limit) }
}

/** A failing finding that was already declared, and has not got worse, is debt, not news. */
export interface BaselineEntry { value: number; reason: string; item: string; since: string }

/** `--write`. A fall is always taken (it keeps its reason and item, and ratchets the ceiling down). A NEW finding, a
 *  rise, or a declared count with instances newer than its declaration is taken only if its id is in `declare`,
 *  under the reason and item given; otherwise the old entry stands (or nothing is written) and the id is returned as
 *  `refused`. A cleared finding drops out. */
export function rebaseline(baseline: Record<string, BaselineEntry>, failing: Finding[], reason: string, item: string, today: string, declare: ReadonlySet<string>): { next: Record<string, BaselineEntry>; declared: string[]; refused: string[] } {
  const next: Record<string, BaselineEntry> = {}
  const declared: string[] = [], refused: string[] = []
  for (const f of failing) {
    const old = baseline[f.id]
    const fresh = !!old && freshBeyondLimit(f, old.since)
    if (old && f.value <= old.value && !fresh) { next[f.id] = { ...old, value: f.value }; continue }
    if (declare.has(f.id)) { next[f.id] = { value: f.value, reason, item, since: today }; declared.push(f.id); continue }
    if (old) next[f.id] = old
    refused.push(f.id)
  }
  return { next, declared, refused }
}
const PCT_TOLERANCE = 2

const freshCount = (f: Finding, since: string): number => (f.dates ?? []).filter(d => d.slice(0, 10) > since).length
/** More instances dated after the declaration than the finding's own allowance (`limit`): new debt, whatever the total.
 *  A limit of 0 means any fresh instance; `gap:hr_lost` keeps its 10% allowance for an ordinary missed strap. */
const freshBeyondLimit = (f: Finding, since: string): boolean => f.unit !== '%' && !!since && freshCount(f, since) > f.limit

/** NEW: not declared. WORSE: above its declared value, OR a count with an instance dated after the day it was
 *  declared (old instances ageing out of the window must not make room for new ones). IMPROVED: a declared finding
 *  now below its declared value, or cleared. ADVISORY, not a failure: a count also falls when old instances age out
 *  of the 30-day window, and a gate that blocks a push for the calendar moving gets switched off. `--write` locks the
 *  lower value in. KNOWN: everything else. Pass `all` (every finding, failing or not) to detect IMPROVED. */
export function judge(failing: Finding[], baseline: Record<string, BaselineEntry>, all: Finding[] = failing): { news: Finding[]; worse: Finding[]; known: Finding[]; improved: string[] } {
  const news: Finding[] = [], worse: Finding[] = [], known: Finding[] = []
  for (const f of failing) {
    const b = baseline[f.id]
    const tol = f.unit === '%' ? PCT_TOLERANCE : 0
    if (!b) news.push(f)
    else if (f.value > b.value + tol) worse.push(f)
    else if (freshBeyondLimit(f, b.since)) worse.push({ ...f, detail: `${f.detail}; ${freshCount(f, b.since)} instance(s) dated after it was declared (${b.since}), allowance ${f.limit}` })
    else known.push(f)
  }
  const improved: string[] = []
  for (const [id, b] of Object.entries(baseline)) {
    const f = all.find(x => x.id === id)
    const now = f && f.value > f.limit ? f.value : 0
    if (now < b.value - (f?.unit === '%' ? PCT_TOLERANCE : 0)) improved.push(id)
  }
  return { news, worse, known, improved }
}
