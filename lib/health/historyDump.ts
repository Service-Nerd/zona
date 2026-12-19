// HK-HISTORY-DUMP-01 — TEMPORARY, ADMIN ONLY. Delete with `app/api/ops/hk-history-dump/route.ts`.
//
// Reads the runner's Apple Health history from FROM_ISO to now and posts a per-run and per-day
// summary to the admin-only route, for the founder's personal export. Runs at most once per
// device (localStorage flag set on success) and only when the server says this account wants
// it, so no other runner's phone queries its history. Writes nothing on the device.
//
// Per-km heart rate is NOT possible: it needs distance samples, and the app deliberately does
// not hold the `distance` read permission (DS-01). Heart rate is summarised on the phone into a
// time-weighted 5-bpm histogram, so zones can be applied later with any max/resting HR.

import { authedFetch } from '@/lib/supabase/authedFetch'
import { createClient } from '@/lib/supabase/client'

type HealthModule = typeof import('@capgo/capacitor-health')['Health']

const DONE_KEY = 'zona_hk_history_dump_v2'
const FROM_ISO = '2024-01-01T00:00:00Z'
const MAX_WORKOUT_PAGES = 40
const BIN_BPM = 5
const MAX_GAP_S = 30

export interface DumpRun {
  id: string | null; start: string; end: string; km: number | null; min: number
  avg_hr: number | null; max_hr: number | null; hr_hist: Record<string, number> | null
  kcal: number | null; source: string | null
}
export interface DumpDay { date: string; rhr: number | null; hrv: number | null; sleep_h: number | null }

/** Time-weighted heart-rate summary: each sample holds until the next, capped at MAX_GAP_S. */
export function summariseHr(samples: Array<{ value: number; startDate: string }>, endIso: string) {
  const s = samples.filter(x => x.value > 0).sort((a, b) => a.startDate.localeCompare(b.startDate))
  if (!s.length) return { avg: null, max: null, hist: null }
  const end = Date.parse(endIso)
  const hist: Record<string, number> = {}
  let wSum = 0, tSum = 0, max = 0
  s.forEach((x, i) => {
    const t0 = Date.parse(x.startDate)
    const t1 = i + 1 < s.length ? Date.parse(s[i + 1].startDate) : end
    const dt = Math.max(1, Math.min(MAX_GAP_S, (t1 - t0) / 1000))
    const bin = String(Math.floor(x.value / BIN_BPM) * BIN_BPM)
    hist[bin] = (hist[bin] ?? 0) + dt
    wSum += x.value * dt; tSum += dt; max = Math.max(max, x.value)
  })
  for (const k of Object.keys(hist)) hist[k] = Math.round(hist[k])
  return { avg: Math.round(wSum / tSum), max: Math.round(max), hist }
}

function dayKey(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** HR read failures in the last readRuns, for the failure report (a run without HR is still kept). */
let hrErrors = 0
let firstHrError: string | null = null

async function readRuns(Health: HealthModule, now: string): Promise<DumpRun[]> {
  const runs: DumpRun[] = []
  hrErrors = 0; firstHrError = null
  let anchor: string | undefined
  for (let page = 0; page < MAX_WORKOUT_PAGES; page++) {
    const res = await Health.queryWorkouts({ workoutType: 'running', startDate: FROM_ISO, endDate: now, limit: 50, ascending: true, anchor })
    for (const w of res.workouts) {
      let hr: ReturnType<typeof summariseHr> = { avg: null, max: null, hist: null }
      try {
        const r = await Health.readSamples({ dataType: 'heartRate', startDate: w.startDate, endDate: w.endDate, limit: 10000, ascending: true })
        hr = summariseHr(r.samples, w.endDate)
      } catch (e) { hrErrors++; firstHrError ??= e instanceof Error ? e.message : String(e) }
      // Elevation and temperature are NOT exported: HealthKit stores them as HKQuantity and the plugin
      // drops non-string metadata, so they are null on every run (0 of 300 live rows carry either).
      runs.push({
        id: w.platformId ?? null, start: w.startDate, end: w.endDate,
        km: w.totalDistance != null ? Math.round(w.totalDistance) / 1000 : null,
        min: Math.round(w.duration / 6) / 10,
        avg_hr: hr.avg, max_hr: hr.max, hr_hist: hr.hist,
        kcal: w.totalEnergyBurned != null ? Math.round(w.totalEnergyBurned) : null,
        source: w.sourceName ?? null,
      })
    }
    if (!res.anchor || !res.workouts.length) break
    anchor = res.anchor
  }
  return runs
}

/** The night a sleep segment belongs to: the local date 12 h before it started (22:30 and 06:30 share a night). */
export function nightKey(iso: string): string {
  return dayKey(new Date(Date.parse(iso) - 12 * 3600_000).toISOString())
}

/** Total minutes covered by a set of intervals, with overlaps (two sleep sources) counted once. */
export function unionMinutes(iv: Array<[number, number]>): number {
  const s = [...iv].sort((a, b) => a[0] - b[0])
  let total = 0, curS = -Infinity, curE = -Infinity
  for (const [a, b] of s) {
    if (a > curE) { if (curE > curS) total += curE - curS; curS = a; curE = b }
    else curE = Math.max(curE, b)
  }
  if (curE > curS) total += curE - curS
  return total / 60000
}

async function readDays(Health: HealthModule, now: string): Promise<DumpDay[]> {
  const acc: Record<string, { rhr: number[]; hrv: number[]; sleep: Array<[number, number]> }> = {}
  const get = (k: string) => (acc[k] ??= { rhr: [], hrv: [], sleep: [] })
  // readSamples has no paging, so read a month at a time to stay under each limit. HealthKit also
  // returns samples that merely OVERLAP a window, so each sample is kept only by the window it
  // STARTS in — otherwise a segment crossing midnight on the 1st is counted twice.
  for (let m = new Date(FROM_ISO); m.toISOString() < now; m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1))) {
    const startDate = m.toISOString()
    const next = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1)).toISOString()
    const endDate = next < now ? next : now
    const own = (iso: string) => Date.parse(iso) >= Date.parse(startDate) && Date.parse(iso) < Date.parse(endDate)
    const [rhr, hrv, sleep] = await Promise.allSettled([
      Health.readSamples({ dataType: 'restingHeartRate', startDate, endDate, limit: 500, ascending: true }),
      Health.readSamples({ dataType: 'heartRateVariability', startDate, endDate, limit: 3000, ascending: true }),
      Health.readSamples({ dataType: 'sleep', startDate, endDate, limit: 10000, ascending: true }),
    ])
    if (rhr.status === 'fulfilled') for (const s of rhr.value.samples) if (own(s.startDate)) get(dayKey(s.startDate)).rhr.push(s.value)
    if (hrv.status === 'fulfilled') for (const s of hrv.value.samples) if (own(s.startDate)) get(dayKey(s.startDate)).hrv.push(s.value)
    if (sleep.status === 'fulfilled') for (const s of sleep.value.samples) {
      if (!own(s.startDate) || !s.sleepState || !['asleep', 'rem', 'deep', 'light'].includes(s.sleepState)) continue
      get(nightKey(s.startDate)).sleep.push([Date.parse(s.startDate), Date.parse(s.endDate)])
    }
  }
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
  return Object.entries(acc).sort(([a], [b]) => a.localeCompare(b)).map(([date, v]) => {
    const sleepMin = v.sleep.length ? unionMinutes(v.sleep) : 0
    return {
      date,
      rhr: v.rhr.length ? Math.round(mean(v.rhr)) : null,
      hrv: v.hrv.length ? Math.round(mean(v.hrv) * 10) / 10 : null,
      // `sleep_h` is the night that STARTED on `date` (evening), not the calendar day.
      sleep_h: sleepMin > 0 ? Math.round(sleepMin / 6) / 10 : null,
    }
  })
}

let inflight: Promise<void> | null = null

/** Open, resume and refresh can all fire together; only one read ever runs per page load. */
export function dumpHistoryOnce(Health: HealthModule): Promise<void> {
  return (inflight ??= run(Health).finally(() => { inflight = null }))
}

async function run(Health: HealthModule): Promise<void> {
  if (typeof localStorage === 'undefined') return
  // Keyed per ACCOUNT: a test account's 'skip' must not switch the export off for the admin.
  let uid: string | null = null
  try { uid = (await createClient().auth.getSession()).data.session?.user?.id ?? null } catch { /* retry later */ }
  if (!uid) return
  const key = `${DONE_KEY}:${uid}`
  if (localStorage.getItem(key)) return
  const now = new Date().toISOString()
  let stage = 'probe'
  try {
    const probe = await authedFetch('/api/ops/hk-history-dump')
    if (probe.status === 401) return  // no session on a background wake: retry on a later open
    if (!probe.ok) { await reportFailure(key, { stage, message: `HTTP ${probe.status}` }); return }
    const { wanted } = (await probe.json()) as { wanted?: boolean }
    if (!wanted) { localStorage.setItem(key, 'skip'); return }
    stage = 'runs'
    const runs = await readRuns(Health, now)
    stage = 'days'
    const days = await readDays(Health, now)
    // No heart rate on any run means HealthKit access is missing on this device: never send it as a
    // dump, so a later open on a device that HAS access is not refused by an empty one.
    if (!runs.some(r => r.avg_hr != null)) {
      await reportFailure(key, { stage: 'no_hr', message: firstHrError, runs: runs.length, with_hr: 0, hr_errors: hrErrors, days: days.length })
      return
    }
    stage = 'post'
    const post = await authedFetch('/api/ops/hk-history-dump', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ from: FROM_ISO, to: now, runs, days }),
    })
    // 409 = a dump is already stored for this account: done either way.
    if (post.ok || post.status === 409) { localStorage.setItem(key, 'done'); return }
    await reportFailure(key, { stage: 'post', message: `HTTP ${post.status}`, runs: runs.length, with_hr: runs.filter(r => r.avg_hr != null).length, hr_errors: hrErrors, days: days.length })
  } catch (e) {
    await reportFailure(key, { stage, message: e instanceof Error ? e.message : String(e), runs: null, with_hr: null, hr_errors: hrErrors, days: null })
  }
}

/** The read failed quietly four times with nothing to say why; this says why. Never throws.
 *  Each distinct stage+message is reported once per account per device, not on every wake. */
async function reportFailure(key: string, failure: Record<string, unknown>): Promise<void> {
  const seen = `${key}:failed:${failure.stage}:${String(failure.message ?? '').slice(0, 80)}`
  if (localStorage.getItem(seen)) return
  localStorage.setItem(seen, '1')
  try {
    await authedFetch('/api/ops/hk-history-dump', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ failure }),
    })
  } catch { /* nothing left to report to */ }
}
