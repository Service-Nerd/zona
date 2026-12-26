import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Plan } from '@/types/plan'
import harnessPlanJson from '@/components/dashboard/__fixtures__/harnessPlan.json'
import { DONE_HERO_WORD } from '@/lib/ui/doneDay'
import { EXTRA_RUN_TITLE } from '@/lib/ui/extraRuns'
import { DISTANCE_REPORTED_LABEL } from '@/components/shared/AddDistanceRow'
import { isoLocalDate } from '@/lib/strength-bridge/display'

/** 🔴 REST-DAY-RUN-UNSEEN-01: "Do nothing. It helps." never stands over a run the runner just did. Harness week 2. */
;(globalThis as { React?: unknown }).React = React
process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'https://example.supabase.co'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'test-anon-key'
const plan = harnessPlanJson as unknown as Plan
const day = (n: number, h = 12) => { const d = new Date(plan.weeks[1].date + 'T00:00:00'); d.setDate(d.getDate() + n); d.setHours(h); return d }
const WED = day(2), THU = day(3)
const row = (d: Date, over = {}) => ({ start_date: d.toISOString(), distance_m: 10764.4, moving_time_s: 4768, elapsed_time_s: 4768, activity_type: 'Run', sport_type: 'Run', strava_activity_id: null, apple_health_uuid: 'HK-1', manual_uuid: null, avg_hr: 135, ...over })
const hand = (d: Date, over = {}) => row(d, { distance_m: 10700, apple_health_uuid: null, manual_uuid: 'manual-offplan-1-a', avg_hr: null, ...over })
afterEach(() => { vi.useRealTimers() })
async function render(activityRows: unknown, extra: Record<string, unknown> = {}, now = THU) {
  vi.useFakeTimers(); vi.setSystemTime(now)
  const { default: TodayScreen } = await import('@/components/dashboard/TodayScreen')
  return renderToStaticMarkup(React.createElement(TodayScreen as never, {
    plan, weekIndex: 1, daysToRace: 60, raceName: 'Test', preferredMetric: 'distance', sessionMetricOverrides: {}, stravaRuns: [], activityRows,
    allOverrides: [], overridesReady: true, allCompletions: {}, preferredUnits: 'km', zone2Ceiling: 148,
    hasPaidAccess: true, coachNoteSettled: true, dailyCoachNote: 'A note about today.', onOpenSession: () => {}, ...extra,
  } as never))
}

describe('a rest day with a run on it', () => {
  it('🔴 shows the run and drops the rest message', async () => {
    const html = await render([row(day(3, 9))])
    for (const there of [`>10.8km,<`, DONE_HERO_WORD, 'data-done-card="extra"', EXTRA_RUN_TITLE, 'Today · 09:00', '1:19:28', '7:23', '135', 'Not on your plan. Counts toward your week.', 'Log another run', 'Next run']) expect(html).toContain(there)
    for (const gone of ['Do nothing.', 'No run today', '>Log a run<', 'data-same-run']) expect(html).not.toContain(gone)
    expect(html).toContain('data-reveal="coach-note" data-shown="false"')
  })
  it('🔴 no tick and no session colour: a tick means a planned session was done', async () => {
    const card = (await render([row(day(3, 9))])).split('data-done-card="extra"')[1].split('Next run')[0]
    expect(card).not.toContain('data-done-tick'); expect(card).not.toMatch(/--s-|--session-/)
  })
  it('🔴 control: no run, not read yet, or a run a session holds keeps the rest day', async () => {
    const linked = { allCompletions: { 2: { wed: { status: 'complete', apple_health_uuid: 'HK-1' } } } }
    for (const html of [await render([]), await render(null), await render([row(day(2, 9))]), await render([row(day(3, 9))], linked)]) {
      expect(html).toContain('Do nothing.'); expect(html).toContain('Log a run'); expect(html).not.toContain('data-done-card="extra"')
    }
  })
  it('two runs are two cards', async () => {
    const html = await render([row(day(3, 7)), row(day(3, 17), { apple_health_uuid: 'HK-2', distance_m: 5000, moving_time_s: 1800 })])
    expect(html).toContain('>2 runs,<'); expect(html.split('data-done-card="extra"')).toHaveLength(3)
  })
  it('asks "Same run?" on the card, with the hand log not shown as a second run', async () => {
    const html = await render([row(day(3, 9)), hand(day(3, 11))])
    for (const s of ['You also logged 10.7km by hand.', 'Same run?', '>Same run<', '>Two runs<']) expect(html).toContain(s)
    expect(html.split('data-done-card="extra"')).toHaveLength(2)
  })
  it('a hand log on its own says the runner typed it', async () => {
    const html = await render([hand(day(3, 11))])
    expect(html).toContain('>10.7km,<'); expect(html).toContain(DISTANCE_REPORTED_LABEL); expect(html).not.toContain('Today · ')
  })
  it('a planned run day is untouched', async () => {
    const html = await render([row(day(2, 9))], {}, WED)
    expect(html).toContain('data-today-run-card'); expect(html).not.toContain('data-done-card="extra"')
  })
  it('on a strength day the lift keeps the day and the run sits under it', async () => {
    const strength = { sessionsByDate: { [isoLocalDate(THU)]: { date: isoLocalDate(THU), day: 'thu', week_n: 1, kind: 'full_body', heavy_legs: true, after_quality_run: false, estimated_minutes: 57, blocks: [{ role: 'main', items: [{ exercise_id: 'goblet_squat', sets: 3, reps: 8, rir: 2, rest_s: 90, per_side: false }] }] } }, completions: {}, onOpen: () => {}, onSetStatus: async () => true }
    const html = await render([row(day(3, 9))], { strength })
    expect(html).toContain('57 min'); expect(html.indexOf('data-done-card="extra"')).toBeGreaterThan(html.indexOf('Mark complete'))
  })
})

it('🔴 the dashboard hands Today the whole log, and a saved log or an answer re-reads it', () => {
  const src = readFileSync('app/dashboard/DashboardClient.tsx', 'utf8')
  expect(src).toContain('activityRows={recentActivity} onManualSaved={() => { setActivityRev(n => n + 1); return refreshCompletions() }}')
  expect(src).toContain('[userId, plan, stravaRuns, activityRev]')
})

it('🔴 a failed re-read keeps the run on screen, and a log for a past day names the day', () => {
  expect(readFileSync('app/dashboard/DashboardClient.tsx', 'utf8')).toContain('setRecentActivity(held => held ?? [])')
  expect(readFileSync('components/dashboard/ManualRunModal.tsx', 'utf8')).toContain("offPlan && sessionDate ? `For ${formatDate(sessionDate, 'weekday-short')}`")
  // `now` in TodayScreen is midnight, which would store every past-day log at one instant.
  expect(readFileSync('components/dashboard/TodayScreen.tsx', 'utf8')).toContain('offPlanLogDate(selectedSession?.rawDate, new Date())')
})

it('🔴 a saved answer is applied on the save, so the question cannot be answered twice while the log re-reads', () => {
  const src = readFileSync('components/dashboard/TodayScreen.tsx', 'utf8')
  const fn = src.slice(src.indexOf('async function answerSameRun('), src.indexOf('const todayAutoMatch'))
  expect(fn.indexOf('setSavedSameRun(')).toBeGreaterThan(fn.indexOf("state: 'failed'"))
  expect(src).toContain('extraRunsOn(withSavedAnswers(activityRows, savedSameRun)')
})
