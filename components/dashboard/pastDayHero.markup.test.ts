import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Plan } from '@/types/plan'
import harnessPlanJson from '@/components/dashboard/__fixtures__/harnessPlan.json'
import { isRunSessionType } from '@/lib/engine/client'
import { SESSION_COLORS } from '@/lib/session-types'
import { withPendingSkips } from '@/lib/ui/pendingSkips'
import { DID_NOT_RUN, pastDayName } from '@/lib/ui/doneDay'

// Every type Today draws as a run, taken from the owner's answers rather than a list of its own.
const RUN_TYPES = Object.keys(SESSION_COLORS).concat('run', 'race', 'hard').filter((t, i, a) => a.indexOf(t) === i && isRunSessionType(t))
// `Sheet` portals to the document, which this environment has none of.
vi.mock('@/components/shared/Sheet', () => ({ default: ({ children }: { children: React.ReactNode }) => children }))

/** 🔴 PAST-DAY-HERO-TENSE-01 (Design Board 2026-12-26). Harness week 2, planned Wednesday; opened once the week is over. */
;(globalThis as { React?: unknown }).React = React
process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'https://example.supabase.co'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'test-anon-key'
const plan = harnessPlanJson as unknown as Plan
const wed = (plan.weeks[1].sessions as Record<string, any>).wed
const withWed = (over = {}) => ({ ...plan, weeks: plan.weeks.map((w, i) => i !== 1 ? w : { ...w, sessions: { wed: { ...wed, ...over } } }) })
const at = (n: number, h = 12) => { const d = new Date(plan.weeks[1].date + 'T00:00:00'); d.setDate(d.getDate() + n); d.setHours(h); return d }
const loaded = (d: Date, km = 6) => ({ id: 'W', source: 'apple_health', apple_health_uuid: 'W', type: 'Run', sport_type: 'Run', name: 'Apple Health run', start_date: d.toISOString(), distance: km * 1000, moving_time: 2600, average_heartrate: 135 })
const text = (html: string) => html.replace(/&#x27;/g, "'")
afterEach(() => { vi.useRealTimers() })
async function render(now: Date, props: Record<string, unknown> = {}) {
  vi.useFakeTimers(); vi.setSystemTime(now)
  const { default: TodayScreen } = await import('@/components/dashboard/TodayScreen')
  return text(renderToStaticMarkup(React.createElement(TodayScreen as never, {
    plan: withWed(), weekIndex: 1, daysToRace: 60, raceName: 'Test', preferredMetric: 'distance', sessionMetricOverrides: {}, stravaRuns: [], activityRows: [],
    allOverrides: [], overridesReady: true, allCompletions: {}, preferredUnits: 'km', zone2Ceiling: 148,
    hasPaidAccess: true, coachNoteSettled: true, onOpenSession: () => {}, onDidNotRun: () => {}, ...props,
  } as never)))
}
const INSTRUCTS = /slowly\.|long and slow\.|at tempo\.|>hard\.|fast\.|with weights\.|Hold the zone/

describe('a past day with its session unanswered', () => {
  it('the types below are the ones Today calls a run', () => expect(RUN_TYPES.sort()).toEqual(['easy', 'hard', 'quality', 'race', 'run']))
  it.each(RUN_TYPES)('🔴 %s: asks, and instructs nowhere', async type => {
    const html = await render(at(8), { plan: withWed({ type }) })
    expect(html).toContain('Wednesday.'); expect(html).toContain('Did you run?'); expect(html).not.toMatch(INSTRUCTS)
    expect(html).toContain('Log this run'); expect(html).toContain(DID_NOT_RUN)
  })
  it('🔴 a strength day never says run', async () => {
    const html = await render(at(8), { plan: withWed({ type: 'strength' }) })
    expect(html).toContain('Did you do it?'); expect(html).not.toContain('Did you run?'); expect(html).not.toContain(DID_NOT_RUN)
    expect(await render(at(8), { plan: withWed({ type: 'strength' }), evidenceUnread: true }), 'it waits for the log too').not.toContain('Did you do it?')
  })
  it('🔴 "You ran." over a run from that day only', async () => {
    const same = await render(at(8), { stravaRuns: [loaded(at(2, 18))] })
    expect(same).toContain('You ran.'); expect(same).not.toContain(DID_NOT_RUN); expect(same).toContain('data-unlinked-run')
    const next = await render(at(8), { stravaRuns: [loaded(at(3, 7), 9.5)] })
    expect(next).toContain('Did you run?'); expect(next).toContain(DID_NOT_RUN); expect(next, 'control: that run is offered').toContain('data-unlinked-run')
  })
  it('🔴 waits for the runs: neither question nor button until they are in', async () => {
    const html = await render(at(8), { evidenceUnread: true })
    expect(html).toContain('Wednesday.'); expect(html).not.toMatch(/Did you run\?|I didn't run/); expect(html).not.toMatch(INSTRUCTS); expect(html).toContain('Log this run')
    expect(await render(at(8), { evidenceUnread: true, stravaRuns: [loaded(at(2, 18))] }), 'a run we already hold is said at once').toContain('You ran.')
    const dash = readFileSync('app/dashboard/DashboardClient.tsx', 'utf8')
    const early = dash.indexOf('if (!hkErr) { setStravaRuns(prev => prev ?? healthKitRuns); setRunsRead(true) }')
    expect(early).toBeGreaterThan(0); expect(early).toBeLessThan(dash.indexOf('if (!tokenRes.ok)'))
    expect(dash.split('noteHkStravaIds(hkRows)'), 'both reads note their Strava ids').toHaveLength(3)
    expect(dash, 'a run synced during the load is not dropped by it').not.toMatch(/setStravaRuns\((healthKitRuns|\[)/)
  })
  it('🔴 a race whose result we hold is not asked about, and half a double answered is not "did you run"', async () => {
    const race = withWed({ type: 'race' }); race.weeks[1] = { ...race.weeks[1], result_embedded: { finish_time: '1:45:00' } } as never
    const html = await render(at(8), { plan: race })
    expect(html).toContain('You ran.'); expect(html).not.toMatch(/Did you run\?|I didn't run/)
    const two = { ...plan, weeks: plan.weeks.map((w, i) => i !== 1 ? w : { ...w, sessions: { wed, thu: wed } }) }
    const double = { plan: two, allOverrides: [{ week_n: 2, original_day: 'thu', new_day: 'wed', new_slot: 'pm' }] }
    const half = await render(at(8), { ...double, allCompletions: { 2: { wed: { status: 'complete' } } } })
    expect(half).toContain('Did you do it?'); expect(half).toContain("I didn't do it"); expect(half).not.toContain('Did you run?')
    const wedDone = { allCompletions: { 2: { wed: { status: 'complete' } } } }
    expect(await render(at(8), { ...double, ...wedDone, evidenceUnread: true }), 'it waits here too').not.toContain('Did you do it?')
    const pm = { stravaRuns: [loaded(at(2, 18))] }
    expect(await render(at(8), { ...double, ...wedDone, ...pm }), 'the first was logged by hand: this may be it').toContain('Did you do it?')
    expect(await render(at(8), { ...double, ...pm, allCompletions: { 2: { wed: { status: 'complete', apple_health_uuid: 'AM' } } } })).toContain('You ran.')
    expect(await render(at(8), { ...double, allCompletions: { 2: { wed: { status: 'skipped' } } } }), 'a skipped half is an answer').toContain('Did you do it?')
    expect(await render(at(8), double), 'control: neither half answered').toContain('Did you run?')
  })
  it('control: today still instructs, and an answered day keeps its own hero', async () => {
    const today = await render(at(2))
    expect(today).toMatch(INSTRUCTS); expect(today).not.toContain('Did you run?'); expect(today).not.toContain(DID_NOT_RUN)
    for (const c of [{ status: 'skipped' }, { status: 'complete' }]) expect(await render(at(8), { allCompletions: { 2: { wed: c } } })).not.toMatch(/Did you run\?|I didn't run/)
  })
  it('the day name shortens where it does not fit, and a week back it is the date', () => {
    expect(pastDayName(at(2), at(5))).toEqual({ full: 'Wednesday', short: 'Wed' })
    expect(pastDayName(at(2), at(9)).full).toMatch(/^\d+ \w+$/)
    expect(readFileSync('app/globals.css', 'utf8')).toMatch(/max-width: 359px\) \{\s*\.hero-day-full \{ display: none; \}\s*\.hero-day-short \{ display: inline; \}/)
  })
})

describe('the reasons sheet has one owner', () => {
  const sheet = async (asked?: boolean) => {
    const { default: MissedSessionSheet } = await import('@/components/dashboard/MissedSessionSheet')
    return text(renderToStaticMarkup(React.createElement(MissedSessionSheet, { day: 'wed', session: wed, asked, onSkip: () => {}, onDidIt: () => {}, onDismiss: () => {} })))
  }
  it('🔴 asked, it wants only the reason', async () => {
    const html = await sheet(true)
    expect(html).toContain('What got in the way?'); expect(html).toContain('Bad weather')
    expect(html).not.toContain('Log this run'); expect(html).not.toMatch(/missed/i)
    expect(await sheet(), 'control: raised on opening').toContain('Log this run')
  })
  it('🔴 the button saves nothing; an answer that did not save is undone, said, and never adjusts the plan', () => {
    const dash = readFileSync('app/dashboard/DashboardClient.tsx', 'utf8')
    expect(dash).toContain('onDidNotRun={(weekN, day, session) => setMissedSessionPrompt({ weekN, day, session, asked: true })}')
    const at = dash.indexOf('<MissedSessionSheet')
    const skip = dash.slice(at, dash.indexOf('onDidIt=', at))
    const order = ['setPendingSkips(held => [...held, answer])', 'setMissedSessionPrompt(null)', 'await saveSkip(supabase, {', "if (outcome === 'already_done') { await refreshCompletions(); setPendingSkips(held => held.filter(p => p !== answer)); return }", 'if (saved) setAllCompletions(prev => prev[weekN]?.[completionKey]?.status ? prev :', '\n            setPendingSkips(held => held.filter(p => p !== answer))', 'if (!saved) { setSkipNotSaved({ weekN, key: completionKey, day }); return }', "'/api/adjust-plan'"].map(x => skip.indexOf(x))
    expect(order.every((n, i) => n > (order[i - 1] ?? 0)), String(order)).toBe(true)
    expect(dash).toContain('onDismiss={() => setMissedSessionPrompt(cur => cur === missedSessionPrompt ? null : cur)}')
  })
  it('🔴 an unsaved answer is laid over what we hold, and never replaces or joins it', () => {
    const held = { 2: { mon: { week_n: 2, status: 'complete' } } }
    const skip = { week_n: 2, session_day: 'wed', status: 'skipped' as const, skip_reason: 'Bad weather' }
    expect(withPendingSkips(held, [skip])[2].wed).toBe(skip)
    expect(held, 'the real map is untouched, so undoing it leaves no trace').toEqual({ 2: { mon: { week_n: 2, status: 'complete' } } })
    expect(withPendingSkips(held, [])).toBe(held)
    expect(withPendingSkips(held, [{ ...skip, session_day: 'mon' }])[2].mon.status, 'a run logged meanwhile stands').toBe('complete')
    const dash = readFileSync('app/dashboard/DashboardClient.tsx', 'utf8')
    expect(dash).toContain('allCompletions={todayCompletions}'); expect(dash).toContain('const evidenceUnread = !runsRead || !completionsRead || stravaLoading || recentActivity === null'); expect(dash).toContain('evidenceUnread={evidenceUnread}')
    expect(dash, 'a skipped time trial has no time to enter').toContain("if (c?.status === 'complete') flat.push({ week_n: Number(wk), session_day: day })")
    expect(dash.split('setCompletionsRead(true)'), 'set on opening and on every re-read').toHaveLength(3)
  })
  it('🔴 a skip that did not save is said on its own day, or on the day showing, only while it is open', async () => {
    const failed = { weekN: 2, key: 'wed', day: 'wed' }
    expect(await render(at(8), { skipNotSaved: failed })).toContain("That didn't save. Try again.")
    expect(await render(at(8), { skipNotSaved: { ...failed, weekN: 1 } }), 'another week').not.toContain("didn't save")
    expect(await render(at(8), { skipNotSaved: failed, allCompletions: { 2: { wed: { status: 'complete' } } } })).not.toContain("didn't save")
    // The sheet that opens by itself does so while today shows, and asks about strength days too.
    expect(await render(at(4), { skipNotSaved: failed }), 'another day is showing').toContain("Wednesday's answer didn't save.")
    expect(await render(at(8), { plan: withWed({ type: 'strength' }), skipNotSaved: failed })).toContain("Wednesday's answer didn't save.")
  })
})
