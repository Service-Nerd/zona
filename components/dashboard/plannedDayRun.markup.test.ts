import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Plan } from '@/types/plan'
import harnessPlanJson from '@/components/dashboard/__fixtures__/harnessPlan.json'

/** 🔴 PAST-DAY-RUN-UNSEEN-01 + EXTRA-RUN-PLANNED-DAY-01 (Design Board 2026-12-26). Harness week 2, planned Wednesday. */
;(globalThis as { React?: unknown }).React = React
process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'https://example.supabase.co'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'test-anon-key'
const plan = harnessPlanJson as unknown as Plan
const only = (day: string) => ({ ...plan, weeks: plan.weeks.map((w, i) => i !== 1 ? w : { ...w, sessions: { [day]: (w.sessions as Record<string, unknown>)[day] } }) })
const at = (n: number, h = 12) => { const d = new Date(plan.weeks[1].date + 'T00:00:00'); d.setDate(d.getDate() + n); d.setHours(h); return d }
const row = (d: Date, id: string, over = {}) => ({ start_date: d.toISOString(), distance_m: 6000, moving_time_s: 2600, elapsed_time_s: 2600, activity_type: 'Run', sport_type: 'Run', strava_activity_id: null, apple_health_uuid: id, manual_uuid: null, avg_hr: 135, ...over })
const loaded = (d: Date, id: string) => ({ id, source: 'apple_health', apple_health_uuid: id, type: 'Run', sport_type: 'Run', name: 'Apple Health run', start_date: d.toISOString(), distance: 6000, moving_time: 2600, average_heartrate: 135 })
afterEach(() => { vi.useRealTimers() })
async function render(now: Date, props: Record<string, unknown>) {
  vi.useFakeTimers(); vi.setSystemTime(now)
  const { default: TodayScreen } = await import('@/components/dashboard/TodayScreen')
  return renderToStaticMarkup(React.createElement(TodayScreen as never, {
    plan, weekIndex: 1, daysToRace: 60, raceName: 'Test', preferredMetric: 'distance', sessionMetricOverrides: {}, stravaRuns: [], activityRows: [],
    allOverrides: [], overridesReady: true, allCompletions: {}, preferredUnits: 'km', zone2Ceiling: 148,
    hasPaidAccess: true, coachNoteSettled: true, onOpenSession: () => {}, ...props,
  } as never))
}

describe('a past planned day never logged', () => {
  // Once the week is over, Today opens on its last planned day: Wednesday, the only one here.
  const past = (props: Record<string, unknown>) => render(at(8), { plan: only('wed'), ...props })
  it('🔴 shows the run we hold', async () => {
    const html = await past({ stravaRuns: [loaded(at(2, 18), 'W')], activityRows: [row(at(2, 18), 'W')] })
    expect(html).toContain('data-unlinked-run'); expect(html).toContain('Not linked yet · 18:00'); expect(html).toContain('Log this run')
    expect(html, 'one card while the planned run is open').not.toContain('data-done-card="extra"')
  })
  it('a run from the day after names its day', async () => {
    expect(await past({ stravaRuns: [{ ...loaded(at(3, 7), 'T'), distance: 9500 }] })).toContain('Not linked yet · Thursday 07:00')
  })
  it('🔴 no run, or one another session holds, shows none and keeps the button', async () => {
    const held = { 1: { sun: { status: 'complete', apple_health_uuid: 'W' } } }
    for (const html of [await past({}), await past({ stravaRuns: [loaded(at(2, 18), 'W')], allCompletions: held })]) {
      expect(html).not.toContain('data-unlinked-run'); expect(html).toContain('Log this run')
    }
  })
})

describe('an extra run beside a planned one', () => {
  const two = [row(at(2, 7), 'W'), row(at(2, 17), 'X', { distance_m: 4210, moving_time_s: 1890 })]
  const wed = (c: Record<string, unknown> | undefined, activityRows = two) => render(at(2, 20), { activityRows, allCompletions: c ? { 2: { wed: c } } : {} })
  it('🔴 sits under the logged run, and the hero stays with the plan', async () => {
    const html = await wed({ status: 'complete', apple_health_uuid: 'W', strava_activity_km: 6, rpe: 4 })
    expect(html.indexOf('data-done-card="extra"')).toBeGreaterThan(html.indexOf('data-done-card="done"'))
    expect(html).toContain('Today · 17:00'); expect(html).toContain('4.2km'); expect(html).not.toContain('>2 runs,<')
    expect(html.split('data-done-card="extra"')).toHaveLength(2)
  })
  it('shows after a skip', async () => {
    expect(await wed({ status: 'skipped' }, [two[1]])).toContain('data-done-card="extra"')
  })
  it('🔴 not while the planned run is open, nor beside one logged by hand: the recording may be that run', async () => {
    expect(await wed(undefined)).not.toContain('data-done-card="extra"')
    expect(await wed({ status: 'complete' })).not.toContain('data-done-card="extra"')
    expect(await wed({ status: 'complete', apple_health_uuid: 'W', strava_activity_name: '2 efforts · 10.2km' }), '"Add a run" counted it already').not.toContain('data-done-card="extra"')
  })
})

it('🔴 both screens hand the matcher the log, and a session logged since it opened is not offered some other run', () => {
  const dash = readFileSync('app/dashboard/DashboardClient.tsx', 'utf8')
  expect(dash).toContain('stravaRuns, matchContext({ completions, rows: recentActivity, weeks: plan.weeks, overrides: allOverrides }))')
  expect(dash).toContain('[weekN]: { ...allCompletions[weekN], [key]: undefined }')
  expect(dash).toContain('completion: allCompletions[d.weekN]?.[d.key] ?? d.completion')
  expect(readFileSync('components/dashboard/TodayScreen.tsx', 'utf8')).toContain('stravaRuns, runLog)')
})
