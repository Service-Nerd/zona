// DATA-CONTRACT-RUNS-01 — the reality checks, on constructed rows, both directions.
import { describe, it, expect } from 'vitest'
import { acceptedSpans, realityFindings, fillFindings, hrLost, duplicateRuns, storedDuplicateRuns, recoveryStale, hrvStopped, formatFindings, judge, rebaseline, type Rows, type Row } from './runRecordReality'

const NOW = Date.parse('2026-12-20T12:00:00Z')
const day = (n: number) => new Date(NOW - n * 86_400_000).toISOString()
const hk = (user: string, ageDays: number, avg_hr: number | null, extra: Row = {}): Row => ({
  id: `${user}-${ageDays}`, user_id: user, source: 'apple_health', apple_health_uuid: `${user}${ageDays}`, activity_type: 'Run', sport_type: 'Run', name: 'Run',
  start_date: day(ageDays), distance_m: 5000, moving_time_s: 1800, elapsed_time_s: 1800, avg_speed: 2.7, avg_hr, raw_payload: {}, processed_at: day(ageDays),
  created_at: day(ageDays), hr_present_at_first_query: avg_hr != null, ...extra,
})
const empty: Rows = { strava_activities: [], health_daily_samples: [], session_completions: [] }

describe('HR lost: missing where the runner has a watch, not missing where they never had one', () => {
  it('a runner with HR on some runs and not others is counted', () => {
    const rows = [hk('a', 3, 150), hk('a', 5, null), hk('a', 7, 148), hk('a', 9, null)]
    const f = hrLost(rows, NOW)
    expect(f.value).toBe(2)                    // a count of lost runs, not a rate
    expect(f.detail).toContain('(50%)')
    expect(f.value).toBeGreaterThan(f.limit)   // 2 lost of 4 is over 10% of 4
  })
  it('a runner whose only HR evidence is a late arrival on an unsettled run still counts', () => {
    expect(hrLost([hk('d', 1, null, { hr_arrived_late_at: day(0.5) }), hk('d', 5, null)], NOW).value).toBe(1)
  })
  it('an iPhone-only runner with no HR anywhere is not', () => {
    expect(hrLost([hk('b', 3, null), hk('b', 5, null)], NOW).value).toBe(0)
  })
  it('a run under 48 h old is not judged yet: HR can still arrive', () => {
    expect(hrLost([hk('a', 3, 150), hk('a', 1, null)], NOW).value).toBe(0)
  })
})

describe('duplicates', () => {
  it('DATA-DUPLICATE-RUN-01: copies the read side merges are not counted; a double-saved manual log still is', () => {
    const a = hk('a', 4, 150), b = { ...hk('a', 4, 150), id: 'x', start_date: new Date(Date.parse(String(a.start_date)) + 60_000).toISOString() }
    expect(duplicateRuns([a, b]).value).toBe(0)
    const m = (key: string, at: string) => ({ ...hk('a', 4, null), id: key, source: 'manual', apple_health_uuid: null, manual_uuid: key, start_date: at })
    expect(duplicateRuns([m('manual-offplan-1-x', '2026-12-11T23:19:01Z'), m('manual-offplan-2-y', '2026-12-11T23:19:09Z')]).value).toBe(1)
  })
  it('two runs twenty minutes apart are two runs, and other runners never pair', () => {
    const a = hk('a', 4, 150), b = { ...hk('a', 4, 150), start_date: new Date(Date.parse(String(a.start_date)) + 20 * 60_000).toISOString() }
    expect(duplicateRuns([a, b, hk('c', 4, 150)]).value).toBe(0)
  })
  it('a false start that ended before the real run began is two recordings, not a duplicate', () => {
    const at = (iso: string, secs: number | null, distance_m: number, extra: Row = {}) =>
      ({ ...hk('a', 4, null), id: iso, apple_health_uuid: iso, start_date: iso, elapsed_time_s: secs, moving_time_s: secs, distance_m, ...extra })
    const real = at('2026-12-16T16:44:51Z', 1500, 3490)
    expect(duplicateRuns([at('2026-12-16T16:44:22Z', 14, 0), real]).value).toBe(0)
    expect(duplicateRuns([at('2026-12-16T16:44:22Z', 14, 45), real]).value).toBe(0)
    expect(duplicateRuns([at('2026-12-16T16:44:22Z', 14, 45, { reported_distance_m: 5000 }), real]).value).toBe(0)
    // Still counted: the clocks overlap, the duration is unknown or impossible, or the time was typed by hand.
    expect(duplicateRuns([at('2026-12-16T16:44:22Z', 25, 9000), real]).value).toBe(1)
    expect(duplicateRuns([at('2026-12-16T16:44:22Z', 1500, 9000), real]).value).toBe(1)
    expect(duplicateRuns([at('2026-12-16T16:44:22Z', null, 9000), real]).value).toBe(1)
    expect(duplicateRuns([at('2026-12-16T16:44:22Z', 14, 0, { reported_distance_m: 5000 }), real]).value).toBe(1)
    expect(duplicateRuns([at('2026-12-16T16:44:22Z', 14, 0, { manual_uuid: 'typed-then-matched' }), real]).value).toBe(1)
    expect(duplicateRuns([at('2026-12-16T16:44:22Z', null, 0), real]).value).toBe(1)
    expect(duplicateRuns([at('2026-12-16T16:44:22Z', 14, 0, { source: 'manual', apple_health_uuid: null }), real]).value).toBe(1)
  })
})

describe('stored duplicates, per runner (code review rounds 8 and 9)', () => {
  const copy = (r: Row, id: string) => ({ ...r, id, apple_health_uuid: id, start_date: new Date(Date.parse(String(r.start_date)) + 5_000).toISOString() })
  // Each runner at a different hour, so runners never pair with each other: a check that lumped every runner
  // together would then see one doubled runner diluted, which is the failure this guards.
  const runs = (u: string) => Array.from({ length: 10 }, (_, i) => {
    const r = hk(u, i + 1, 150)
    return { ...r, start_date: new Date(Date.parse(String(r.start_date)) + (u.charCodeAt(0) - 96) * 3_600_000).toISOString() }
  })
  it('a runner whose device writes a copy now and then is not flagged', () => {
    const a = runs('a')
    expect(storedDuplicateRuns([...a, copy(a[0], 'c0'), copy(a[1], 'c1')]).value).toBe(0)
  })
  it('one runner with every run stored twice is flagged, though everyone else is clean and every pair merges on read', () => {
    const others = ['b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].flatMap(runs)
    const a = runs('a')
    const all = [...others, ...a, ...a.map((r, i) => copy(r, `c${i}`))]
    expect(storedDuplicateRuns(all).value).toBe(1)
    expect(duplicateRuns(all).value).toBe(0)
  })
  it('a runner with too few rows for a share is not judged', () => {
    const a = runs('a').slice(0, 2)
    expect(storedDuplicateRuns([...a, ...a.map((r, i) => copy(r, `c${i}`))]).value).toBe(0)
  })
})

describe('recovery stale', () => {
  it('runs keep arriving after the samples stopped', () => {
    const rows = { ...empty, strava_activities: [hk('a', 0.5, 150)], health_daily_samples: [{ user_id: 'a', sample_date: day(4).slice(0, 10), source: 'apple_health' }] }
    expect(recoveryStale(rows, NOW).value).toBe(1)
  })
  it('samples that are current are not stale', () => {
    const rows = { ...empty, strava_activities: [hk('a', 0.5, 150)], health_daily_samples: [{ user_id: 'a', sample_date: day(1).slice(0, 10), source: 'apple_health' }] }
    expect(recoveryStale(rows, NOW).value).toBe(0)
  })
})

describe('recovery stale carries when the newest feed stopped', () => {
  it('a runner who goes stale after the declaration is WORSE even at the same count', () => {
    const rows = { ...empty, strava_activities: [hk('a', 0.5, 150)] }
    const f = recoveryStale(rows, NOW, { a: day(4).slice(0, 10) })
    expect(f.latest?.slice(0, 10)).toBe(day(1).slice(0, 10))   // end of the last sample day + 2 days: fixed, never slides with the window
    expect(judge([f], { 'gap:recovery_stale': { value: 1, reason: '', item: 'X', since: day(10).slice(0, 10) } }).worse).toHaveLength(1)
    expect(judge([f], { 'gap:recovery_stale': { value: 1, reason: '', item: 'X', since: day(1).slice(0, 10) } }).known).toHaveLength(1)
  })
})

describe('recovery stale measures from the END of the last sample day', () => {
  it('a run just after midnight, two days after the last sample day began, is not stale yet', () => {
    const rows = { ...empty, strava_activities: [hk('a', 0.1, 150)] }
    expect(recoveryStale(rows, NOW, { a: day(2.2).slice(0, 10) }).value).toBe(0)
  })
})

describe('recovery stale ignores runs the native path ingested with the app shut', () => {
  it('a native-path run (hr_present_at_first_query null) does not make a runner stale', () => {
    const rows = { ...empty, strava_activities: [hk('a', 0.5, 150, { hr_present_at_first_query: null })] }
    expect(recoveryStale(rows, NOW, { a: day(4).slice(0, 10) }).value).toBe(0)
  })
  it('but a session the runner logged in the app after the gap is evidence the app was open', () => {
    const rows = { ...empty, strava_activities: [hk('a', 0.5, 150, { hr_present_at_first_query: null })], session_completions: [{ user_id: 'a', created_at: day(0.4) }] }
    expect(recoveryStale(rows, NOW, { a: day(4).slice(0, 10) }).value).toBe(1)
  })
  it('an auto-linked completion (written by the server, app shut) is not that evidence', () => {
    const rows = { ...empty, strava_activities: [hk('a', 0.5, 150, { hr_present_at_first_query: null })], session_completions: [{ user_id: 'a', created_at: day(0.4), apple_health_uuid: 'a0.5' }] }
    expect(recoveryStale(rows, NOW, { a: day(4).slice(0, 10) }).value).toBe(0)
  })
})

describe('recovery stale, after the last sample leaves the window', () => {
  it('a runner whose samples stopped 40 days ago is still counted, given their last sample ever', () => {
    const rows = { ...empty, strava_activities: [hk('a', 0.5, 150)] }
    expect(recoveryStale(rows, NOW).value).toBe(0)
    expect(recoveryStale(rows, NOW, { a: day(40).slice(0, 10) }).value).toBe(1)
  })
})

describe('recovery stale, judged on when the server accepted samples', () => {
  const t = (n: number) => NOW - n * 86_400_000
  const rows = { ...empty, strava_activities: [hk('a', 0.5, 150), hk('b', 0.5, 150)] }
  const last = { a: day(20).slice(0, 10), b: day(20).slice(0, 10) }
  const run = (win: Record<string, Array<[number, number]>>, r = rows) => recoveryStale(r, NOW, last, win).value
  it('🔴 a lapsed runner is not counted, and a paying one beside them still is', () => {
    expect(recoveryStale(rows, NOW, last).value).toBe(2)
    expect(run({ a: [[t(40), t(20)]], b: [[t(40), Infinity]] })).toBe(1)
    expect(realityFindings(rows, NOW, last, {}, { a: [], b: [[t(40), Infinity]] }).all.find(f => f.id === 'gap:recovery_stale')?.value).toBe(1)
  })
  it('🔴 a feed that broke during a trial is still counted after the trial ends', () => {
    const during = { ...empty, strava_activities: [hk('a', 12, 150), hk('a', 0.5, 150)] }
    expect(run({ a: [[t(25), t(10)]] }, during)).toBe(1)
  })
  it('🔴 upgrading does not turn the runs from free weeks into an outage', () => {
    expect(run({ a: [[t(0.2), Infinity]], b: [] })).toBe(0)
  })
  it('🔴 a session logged in the trial and a run from the free weeks are not, together, an outage', () => {
    const mixed = { ...empty, strava_activities: [hk('a', 0.5, 150)], session_completions: [{ user_id: 'a', created_at: day(12) }] }
    expect(run({ a: [[t(25), t(10)]] }, mixed)).toBe(0)
  })
  it('a run made in the trial but sent after it is judged by when it was sent', () => {
    const late = { ...empty, strava_activities: [hk('a', 12, 150, { created_at: day(1) })] }
    expect(run({ a: [[t(25), t(10)]] }, late)).toBe(0)
  })
})

describe('acceptedSpans', () => {
  const none = { trialStartedAt: null }
  it('a free runner who never had a trial has none; an admin always does', () => {
    expect(acceptedSpans({ trial: none })).toEqual([])
    expect(acceptedSpans({ isAdmin: true, trial: none })).toEqual([[-Infinity, Infinity]])
  })
  it('the trial ends where its owner says', () => {
    const [[from, to]] = acceptedSpans({ trial: { trialStartedAt: '2026-11-11T00:00:00Z' } })
    expect([new Date(from).toISOString().slice(0, 10), new Date(to).toISOString().slice(0, 10)]).toEqual(['2026-11-11', '2026-12-02'])
  })
  it('🔴 a subscription ends with its period, an active one after a short grace for a late renewal', () => {
    const sub = { created_at: '2026-10-01T00:00:00Z', current_period_end: '2026-11-01T00:00:00Z' }
    expect(acceptedSpans({ trial: none, sub: { ...sub, status: 'active' } })[0][1]).toBe(Date.parse('2026-11-04'))
    expect(acceptedSpans({ trial: none, sub: { ...sub, status: 'active', current_period_end: null } })[0][1]).toBe(Infinity)
    expect(acceptedSpans({ trial: none, sub: { ...sub, status: 'cancelled' } })[0][1]).toBe(Date.parse('2026-11-01'))
  })
  it('a charity grant runs from claim to expiry', () => {
    expect(acceptedSpans({ trial: none, grant: { claimed_at: '2026-10-01T00:00:00Z', expires_at: '2027-04-01T00:00:00Z' } })).toEqual([[Date.parse('2026-10-01'), Date.parse('2027-04-01')]])
  })
})

describe('fill', () => {
  it('an always field with a null is a finding; a never field with a value is a finding', () => {
    const ids = fillFindings({ ...empty, strava_activities: [hk('a', 5, 150, { distance_m: null, manual_uuid: 'm1' })] }, NOW).map(f => f.id)
    expect(ids).toContain('fill:strava_activities.distance_m[apple_health]')
    expect(ids).toContain('fill:strava_activities.manual_uuid[apple_health]')
  })
  it('a complete HealthKit row has no fill finding', () => {
    expect(fillFindings({ ...empty, strava_activities: [hk('a', 5, 150)] }, NOW)).toEqual([])
  })
})

describe('format reads the owners\' vocabularies', () => {
  it('Fresh and watch are real values; an invented tag is not', () => {
    const ok = formatFindings({ ...empty, session_completions: [{ rpe: 4, status: 'complete', fatigue_tag: 'Fresh', coaching_flag: 'watch' }] })
    expect(ok).toEqual([])
    const bad = formatFindings({ ...empty, session_completions: [{ rpe: 11, status: 'done', fatigue_tag: 'Cooked', coaching_flag: 'meh' }] }).map(f => f.id)
    expect(bad.length).toBe(4)
  })
})

describe('a run source outside the contract is a finding, not invisible', () => {
  it('a Strava-canonical row is caught', () => {
    expect(formatFindings({ ...empty, strava_activities: [hk('a', 5, 150, { source: 'strava' })] }).map(f => f.id)).toContain('format:strava_activities.source')
    expect(formatFindings({ ...empty, strava_activities: [hk('a', 5, 150)] })).toEqual([])
  })
})

describe('hr_lost keeps its allowance for ordinary misses after the declaration', () => {
  const lost = (dates: string[]) => ({ id: 'gap:hr_lost', value: 9, limit: 6, unit: 'rows' as const, detail: '', latest: dates.at(-1), dates })
  const b = { 'gap:hr_lost': { value: 9, reason: '', item: 'X', since: '2026-12-20' } }
  it('one strap-off miss after the declaration is within the allowance', () => {
    expect(judge([lost(['2026-12-10', '2026-12-21'])], b).known).toHaveLength(1)
  })
  it('more fresh misses than the allowance is WORSE, even at the declared count', () => {
    expect(judge([lost(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'])], b).worse).toHaveLength(1)
  })
})

describe('the baseline', () => {
  const f = { id: 'gap:hr_lost', value: 14, limit: 10, unit: '%' as const, detail: '' }
  it('a declared finding that has not got worse is known; a worse one and a new one are not', () => {
    expect(judge([f], { 'gap:hr_lost': { value: 13.6, reason: '', item: 'X', since: '' } }).known).toHaveLength(1)
    expect(judge([{ ...f, value: 20 }], { 'gap:hr_lost': { value: 13.6, reason: '', item: 'X', since: '' } }).worse).toHaveLength(1)
    expect(judge([f], {}).news).toHaveLength(1)
  })
})

describe('the gate sees replacement and improvement', () => {
  const b = { 'gap:duplicate_run': { value: 8, reason: '', item: 'X', since: '2026-12-20' } }
  const d = (value: number, latest: string) => ({ id: 'gap:duplicate_run', value, limit: 0, unit: 'rows' as const, detail: '', latest, dates: [latest] })
  it('same count, but a new instance after the declared day, is WORSE', () => {
    expect(judge([d(8, '2026-12-19T10:00:00Z')], b).known).toHaveLength(1)
    expect(judge([d(8, '2027-01-03T10:00:00Z')], b).worse).toHaveLength(1)
  })
  it('a declared finding that fell, or cleared, is IMPROVED until re-baselined', () => {
    expect(judge([d(3, '2026-12-19')], b, [d(3, '2026-12-19')]).improved).toEqual(['gap:duplicate_run'])
    expect(judge([], b, []).improved).toEqual(['gap:duplicate_run'])
    expect(judge([d(8, '2026-12-19')], b, [d(8, '2026-12-19')]).improved).toEqual([])
  })
})

describe('re-baselining ratchets', () => {
  const old = { 'gap:duplicate_run': { value: 8, reason: 'r0', item: 'I0', since: '2026-12-20' } }
  const f = (value: number, id = 'gap:duplicate_run') => ({ id, value, limit: 0, unit: 'rows' as const, detail: '' })
  const none = new Set<string>()
  it('a fall lowers the ceiling and keeps the reason, with no flag', () => {
    expect(rebaseline(old, [f(3)], '', '', '2027-01-01', none).next['gap:duplicate_run']).toEqual({ value: 3, reason: 'r0', item: 'I0', since: '2026-12-20' })
  })
  it('locking in a fall never sweeps a new or worse finding in with it', () => {
    const r = rebaseline(old, [f(3), f(40, 'fill:strava_activities.start_date[apple_health]')], '', '', '2027-01-01', none)
    expect(r.next['fill:strava_activities.start_date[apple_health]']).toBeUndefined()
    expect(r.refused).toEqual(['fill:strava_activities.start_date[apple_health]'])
    expect(rebaseline(old, [f(9)], '', '', '2027-01-01', none).next['gap:duplicate_run'].value).toBe(8)
  })
  it('a named id is declared under the reason given; a fresh instance re-declares it today', () => {
    expect(rebaseline(old, [f(9)], 'new', 'I1', '2027-01-01', new Set(['gap:duplicate_run'])).next['gap:duplicate_run']).toEqual({ value: 9, reason: 'new', item: 'I1', since: '2027-01-01' })
    const g = { ...f(8), latest: '2026-12-22T09:00:00Z', dates: ['2026-12-22T09:00:00Z'] }
    const fresh = rebaseline(old, [g], 'new', 'I1', '2026-12-22', new Set(['gap:duplicate_run'])).next
    expect(judge([g], fresh).known).toHaveLength(1)
  })
  it('a cleared finding drops out', () => {
    expect(rebaseline(old, [], '', '', '2027-01-01', none).next).toEqual({})
  })
})

describe('hrv stopped (HK-RECOVERY-STALE-01)', () => {
  const smp = (u: string, d: string, hrv: number | null) => ({ user_id: u, sample_date: d, rhr_bpm: 50, hrv_ms: hrv, source: 'apple_health' })
  it('HRV stops while resting HR keeps arriving', () => {
    expect(hrvStopped([smp('a', '2026-12-01', 40), smp('a', '2026-12-02', null), smp('a', '2026-12-09', null)]).value).toBe(1)
  })
  it('HRV current, or a day or two behind, is not counted', () => {
    expect(hrvStopped([smp('a', '2026-12-06', 40), smp('a', '2026-12-09', null)]).value).toBe(0)
  })
  it('sleep-only days (watch off, another app writing sleep) are not evidence HRV stopped', () => {
    const sleepOnly = (d: string) => ({ user_id: 'a', sample_date: d, rhr_bpm: null, hrv_ms: null, sleep_hours: 7, source: 'apple_health' })
    expect(hrvStopped([smp('a', '2026-12-01', 40), sleepOnly('2026-12-09')]).value).toBe(0)
  })
  it('a last HRV older than the read window still counts (it must not read as fixed by ageing)', () => {
    expect(hrvStopped([smp('a', '2026-12-20', null)], { a: '2026-11-10' }).value).toBe(1)
    expect(hrvStopped([smp('a', '2026-12-20', null)]).value).toBe(0)
  })
  it('a runner who never had HRV is not counted', () => {
    expect(hrvStopped([smp('a', '2026-12-01', null), smp('a', '2026-12-20', null)]).value).toBe(0)
  })
})
