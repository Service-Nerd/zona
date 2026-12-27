import { describe, it, expect, vi } from 'vitest'
import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Plan } from '@/types/plan'
import harnessPlanJson from '@/components/dashboard/__fixtures__/harnessPlan.json'
import { openDayAsk, sameAsk } from '@/lib/ui/openDayAsk'
import { DISTANCE_REPORTED_LABEL } from '@/components/shared/AddDistanceRow'
import { getCurrentWeekIndex } from '@/lib/engine/client'

/** 🔴 MISSED-SHEET-HAS-RUN-01 (Design Board 2026-12-27). Harness week 2, planned Wednesday, opened on the Friday. */
;(globalThis as { React?: unknown }).React = React
vi.mock('@/components/shared/Sheet', () => ({ default: ({ children, ariaLabel }: { children: React.ReactNode; ariaLabel: string }) => React.createElement('div', { 'aria-label': ariaLabel }, children) }))
// The static render cannot tap, so the sheet's two flags, in the order it declares them, can be set from here.
let flags: boolean[] = [], nth = 0
vi.mock('react', async orig => { const r = await orig<typeof import('react')>(); return { ...r, useState: (init: unknown) => init === false && flags.length ? [flags[nth++ % 2], () => {}] : r.useState(init) } })

const plan = harnessPlanJson as unknown as Plan
const wed = (plan.weeks[1].sessions as Record<string, any>).wed
const at = (n: number, h = 12) => { const d = new Date(plan.weeks[1].date + 'T00:00:00'); d.setDate(d.getDate() + n); d.setHours(h); return d }
const weeksWith = (sessions: object, extra = {}) => plan.weeks.map((w, i) => i !== 1 ? w : { ...w, sessions, ...extra }) as Plan['weeks']
const run = (d: Date, id = 'W') => ({ id, source: 'apple_health', apple_health_uuid: id, type: 'Run', sport_type: 'Run', name: 'Apple Health run', start_date: d.toISOString(), distance: 6000, moving_time: 2600 })
const ask = (o: Partial<Parameters<typeof openDayAsk>[0]> = {}, now = at(4)) => {
  vi.useFakeTimers(); vi.setSystemTime(now)
  try { return openDayAsk({ weeks: weeksWith({ wed }), overrides: [], completions: {}, runs: [], rows: [], now, ...o }) } finally { vi.useRealTimers() }
}

describe('which past day the sheet asks about', () => {
  it('the harness opens in week 2', () => { vi.useFakeTimers(); vi.setSystemTime(at(4)); expect(getCurrentWeekIndex(plan.weeks)).toBe(1); vi.useRealTimers() })
  it('🔴 a run from that day is held, and one from another day is not', () => {
    expect(ask()).toMatchObject({ weekN: 2, day: 'wed', run: null, other: false })
    expect(ask({ runs: [run(at(2, 18))] })?.run).toMatchObject({ id: 'W' })
    expect(ask({ runs: [run(at(3, 7))] })).toMatchObject({ day: 'wed', run: null })
    expect(ask({ runs: [run(at(2, 18))], completions: { 1: { mon: { status: 'complete', apple_health_uuid: 'W' } } } })?.run, 'another session holds it').toBeNull()
  })
  it('🔴 an answered day is passed over, today and later are never asked about', () => {
    for (const status of ['complete', 'skipped']) expect(ask({ completions: { 2: { wed: { status } } } })).toBeNull()
    expect(ask({}, at(2))).toBeNull(); expect(ask({}, at(1))).toBeNull()
    expect(ask({ weeks: weeksWith({ mon: wed, wed }), completions: { 2: { mon: { status: 'skipped' } } } })?.day).toBe('wed')
    expect(ask({ weeks: weeksWith({ mon: { ...wed, type: 'rest' } }) })).toBeNull()
  })
  it('🔴 a race whose result we hold is answered', () => {
    const race = { wed: { ...wed, type: 'race' } }
    expect(ask({ weeks: weeksWith(race) })?.day, 'control').toBe('wed')
    expect(ask({ weeks: weeksWith(race, { result_embedded: { finish_time: '1:45:00' } }) })).toBeNull()
  })
  it('🔴 strength, and the other half of an answered double, are never "did you run"', () => {
    expect(ask({ weeks: weeksWith({ wed: { ...wed, type: 'strength' } }), runs: [run(at(2, 18))] })).toMatchObject({ other: true, run: null })
    const double = { weeks: weeksWith({ wed, thu: wed }), overrides: [{ week_n: 2, original_day: 'thu', new_day: 'wed', new_slot: 'pm' as const }], runs: [run(at(2, 18))] }
    expect(ask(double)).toMatchObject({ other: false, session: { key: 'wed' }, run: { id: 'W' } })
    expect(ask({ ...double, completions: { 2: { wed: { status: 'complete' } } } }), 'logged by hand: this may be that run').toMatchObject({ other: true, session: { key: 'thu' }, run: null })
    expect(ask({ ...double, completions: { 2: { wed: { status: 'complete', apple_health_uuid: 'AM' } } } })).toMatchObject({ other: true, run: { id: 'W' } })
  })
  it('a moved session is asked about on the day it sits', () => {
    const moved = ask({ overrides: [{ week_n: 2, original_day: 'wed', new_day: 'tue' }] })
    expect(moved).toMatchObject({ day: 'tue', session: { key: 'wed' } }); expect(new Date(moved!.session.rawDate).getDate()).toBe(at(1).getDate())
  })
})

describe('what the sheet says', () => {
  const sheet = async (props: object = {}, state: boolean[] = []) => {
    flags = state; nth = 0
    try {
      const { default: S } = await import('@/components/dashboard/MissedSessionSheet')
      return renderToStaticMarkup(React.createElement(S, { day: 'wed', session: wed, onSkip: () => {}, onDidIt: () => {}, onDismiss: () => {}, ...props })).replace(/&#x27;/g, "'")
    } finally { flags = [] }
  }
  const held = { run: run(at(2, 18)) }
  it('🔴 a held run: shown, one way to log it, a quiet way out, no reasons', async () => {
    const html = await sheet(held)
    for (const x of ['Wednesday. You ran.', 'Is this it?', 'data-run-card', '6km', 'Log this run', 'Not this one']) expect(html).toContain(x)
    expect(html).not.toMatch(/Bad weather|got in the way|Did you/)
  })
  it('🔴 *Not this one* turns it into the question, and writes nothing', async () => {
    const html = await sheet(held, [true, true])
    expect(html).toContain('Did you do it?'); expect(html).toContain('Bad weather'); expect(html).toContain('Log this run')
    expect(html).not.toMatch(/You ran\.|data-run-card|Not this one/)
    expect(readFileSync('components/dashboard/MissedSessionSheet.tsx', 'utf8')).toContain('onClick={() => { revealedAt.current = Date.now(); setAnswering(true) }}>{held ? OPEN_DAY.notThis : DID_NOT_DO}')
  })
  it('🔴 a run taken away on screen never leaves a reason where the quiet button was', async () => {
    const html = await sheet({ run: null }, [false, true])
    expect(html).toContain('Did you do it?'); expect(html).toContain("I didn't do it"); expect(html).not.toContain('Bad weather')
    expect(readFileSync('components/dashboard/MissedSessionSheet.tsx', 'utf8'), 'nor does a double tap').toContain('if (Date.now() - revealedAt.current > DOUBLE_TAP_MS) onSkip(reason)')
    expect(await sheet({ run: null }, [true, true]), 'and that tap brings the reasons').toContain('Bad weather')
  })
  it('🔴 no run: it asks, logging first, then the four reasons', async () => {
    const html = await sheet()
    expect(html).toContain('Wednesday. Did you run?')
    expect(html.indexOf('Log this run')).toBeLessThan(html.indexOf('Injury / illness')); expect(html).toContain('If not, what got in the way?')
  })
  it('🔴 a strength day never says run, and the size of what was not done is not recited', async () => {
    const html = await sheet({ session: { ...wed, type: 'strength', label: 'Strength' }, other: true })
    expect(html).toContain('Did you do it?'); expect(html).toContain('Log it'); expect(html).not.toMatch(/\brun\b/i)
    expect(await sheet()).not.toMatch(/\d ?km/)
  })
  it('🔴 a typed distance is marked, and gives no pace', async () => {
    const typed = await sheet({ run: { ...run(at(2, 18)), distance: 0, reported_distance: 5200 } })
    expect(typed).toContain(DISTANCE_REPORTED_LABEL); expect(typed).toContain('5.2km'); expect(typed).not.toContain('/km')
    expect(await sheet(held), 'control').toContain('/km')
  })
  it('🔴 a rejected run is not handed back by the session screen', () => {
    expect(readFileSync('components/dashboard/MissedSessionSheet.tsx', 'utf8')).toContain('onDidIt(answering)')
    const dash = readFileSync('app/dashboard/DashboardClient.tsx', 'utf8')
    expect(dash).toContain('matchRejected: rejected'); expect(dash).toContain('if (activeSessionData.matchRejected) return null')
  })
  it('🔴 never "missed", on screen or spoken', async () => {
    for (const p of [{}, held, { asked: true }, { other: true }]) expect(await sheet(p)).not.toMatch(/missed/i)
    expect(await sheet()).toContain('aria-label="Not logged yet"')
  })
})

describe('when it opens', () => {
  const dash = readFileSync('app/dashboard/DashboardClient.tsx', 'utf8')
  const from = dash.indexOf('const evidenceUnread ='), wiring = dash.slice(from, dash.indexOf('// Daily coach note', from))
  it('🔴 only once the runs and the log are in, on Today, before the runner touches anything', () => {
    expect(wiring).toContain("if (screen !== 'today') { setOpenDayDue(false); return }")
    expect(wiring).toContain('if (evidenceUnread || !overridesReady || !phoneSynced || missedSessionPrompt ||')
    expect(wiring).toContain("window.addEventListener('pointerdown', drop, true)"); expect(wiring).toContain('const drop = () => setOpenDayDue(false)')
    expect(dash.split('openDayAsk(').length - 1, 'raised in one place').toBe(1)
  })
  it("🔴 the phone's sync is waited for and re-read, and never for ever", () => {
    expect(dash).toContain('useAfterPhoneSync(appReady, refreshHealthKitRuns, useCallback(() => setPhoneSynced(true), []))')
    expect(readFileSync('lib/ui/useAfterPhoneSync.ts', 'utf8'), 'refresh as a dependency re-reads for ever').toContain('}, [ready, syncs, onSettled])'); expect(dash).toContain('await refreshCompletions()\n    } catch {}\n  }, [supabase, refreshCompletions])')
    expect(wiring).toContain('Capacitor.isNativePlatform() ? PHONE_SYNC_WAIT_MS : 0')
  })
  it('🔴 the open sheet reads what we hold now, and closes once answered', () => {
    const two = { weeks: weeksWith({ wed, thu: wed }), overrides: [{ week_n: 2, original_day: 'thu', new_day: 'wed', new_slot: 'pm' as const }] }
    const opened = ask(two)!, runs = [run(at(2, 18))]
    expect(opened.run).toBeNull()
    expect(sameAsk(opened, ask({ ...two, runs }))?.run, 'a run lands').toMatchObject({ id: 'W' })
    expect(sameAsk(opened, ask({ ...two, runs, completions: { 2: { thu: { status: 'complete', apple_health_uuid: 'W' } } } })), 'and turns out to be the other half').toMatchObject({ run: null, other: true })
    expect(sameAsk(opened, ask({ ...two, completions: { 2: { wed: { status: 'complete' } } } })), 'answered: the next open session is another question').toBeNull()
    expect(wiring).toContain('sameAsk(missedSessionPrompt, askOpenDay())'); expect(wiring).toContain('if (missedSessionPrompt && !openPrompt) setMissedSessionPrompt(null)')
    expect(dash).toContain('run={openPrompt.run}'); expect(dash).toContain('other={openPrompt.other}')
  })
  it('Today and the sheet share one rule for "you ran that day"', () => expect(readFileSync('components/dashboard/TodayScreen.tsx', 'utf8')).toContain('ownDayRun(todayAutoMatch,'))
})
