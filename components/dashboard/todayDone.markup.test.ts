import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Plan } from '@/types/plan'
import harnessPlanJson from '@/components/dashboard/__fixtures__/harnessPlan.json'
import type { StrengthSession } from '@/packages/strength'
import { isoLocalDate } from '@/lib/strength-bridge/display'
import { DAY_CLOSE_LINE, DONE_HERO_WORD } from '@/lib/ui/doneDay'
import SessionCard from '@/components/shared/SessionCard'
import { isRunSessionType, isTimeTrial } from '@/lib/plan/sessionRole'
import { DISTANCE_REPORTED_LABEL } from '@/components/shared/AddDistanceRow'
import { BRAND } from '@/lib/brand'

/** 🔴 TODAY-DONE-STATE-01: a finished session stops being an instruction. Harness week 2, on real engine output. */
;(globalThis as { React?: unknown }).React = React
process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'https://example.supabase.co'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'test-anon-key'
const plan = harnessPlanJson as unknown as Plan
const day = (n: number) => { const d = new Date(plan.weeks[1].date + 'T12:00:00'); d.setDate(d.getDate() + n); return d }
const WED = day(2), THU = day(3)
const NOTE = 'A note about today.'
const run = { id: 'hk-1', source: 'apple_health', apple_health_uuid: 'hk-1', distance: 6021, moving_time: 2720, average_heartrate: 112, start_date: WED.toISOString() }
const linked = { status: 'complete', apple_health_uuid: 'hk-1', avg_hr: 112 }
afterEach(() => { vi.useRealTimers() })

function lift(date: Date): StrengthSession {
  return { date: isoLocalDate(date), day: 'wed', week_n: 1, kind: 'full_body', heavy_legs: true, after_quality_run: false, estimated_minutes: 57,
    blocks: [{ role: 'main', items: [{ exercise_id: 'goblet_squat', sets: 3, reps: 8, rir: 2, rest_s: 90, per_side: false }] },
      { role: 'accessory', items: [{ exercise_id: 'single_arm_dumbbell_row', sets: 2, reps: 10, rir: 2, rest_s: 60, per_side: true }] }] }
}
async function render(now: Date, comp: unknown, extra: Record<string, unknown> = {}) {
  vi.useFakeTimers(); vi.setSystemTime(now)
  const { default: TodayScreen } = await import('@/components/dashboard/TodayScreen')
  return renderToStaticMarkup(React.createElement(TodayScreen as never, {
    plan, weekIndex: 1, daysToRace: 60, raceName: 'Test', preferredMetric: 'distance', sessionMetricOverrides: {}, stravaRuns: [run],
    allOverrides: [], overridesReady: true, allCompletions: comp ? { 2: { wed: comp } } : {}, preferredUnits: 'km', zone2Ceiling: 148,
    hasPaidAccess: true, coachNoteSettled: true, dailyCoachNote: NOTE, onOpenSession: () => {}, ...extra,
  } as never))
}
const shown = (html: string, name: string) => html.includes(`data-reveal="${name}" data-shown="true"`)
const strengthOn = (d: Date, completions: Record<string, string>) => ({ strength: { sessionsByDate: { [isoLocalDate(d)]: lift(d) }, completions, onOpen: () => {}, onSetStatus: async () => true } })

describe('a run done today', () => {
  it('says what happened, and gives no instruction', async () => {
    const html = await render(WED, linked)
    expect(html).toContain(DONE_HERO_WORD)
    for (const fact of ['Done today', '6km', '45:20', '7:32', '112']) expect(html).toContain(fact)
    for (const gone of ['slowly.', 'Hold the zone ·', BRAND.voiceAnchor, 'or slower', 'Log this run', '>planned<']) expect(html).not.toContain(gone)
    expect(shown(html, 'coach-note')).toBe(false)
    expect(shown(html, 'close')).toBe(true)
    expect(html).toContain('data-up-next')
  })
  it('🔴 control: the same day not done keeps every one of them', async () => {
    const html = await render(WED, null)
    expect(html).not.toContain('data-done-card')
    for (const there of ['Hold the zone ·', ' today</span>', BRAND.voiceAnchor, 'Log this run']) expect(html).toContain(there)
    expect(shown(html, 'coach-note')).toBe(true)
    expect(shown(html, 'close')).toBe(false)
    expect(html).not.toContain('data-up-next')
  })
  it('asks for effort once: the scale until it is answered, then the answer', async () => {
    expect(await render(WED, linked)).toContain('data-today-effort')
    const rated = await render(WED, { ...linked, rpe: 3, fatigue_tag: 'Fine' })
    expect(rated).not.toContain('data-today-effort')
    expect(rated).toContain('3 / 10 · Fine')
  })
  it('🔴 marked done with no run: the distance is called planned, never passed off as run', async () => {
    const html = await render(WED, { status: 'complete' }, { stravaRuns: [] })
    expect(html).toContain('>planned<')
    expect(html).toContain('Run,</span>')
  })
  it('🔴 a distance the runner typed is labelled as theirs', async () => {
    expect(await render(WED, linked, { stravaRuns: [{ ...run, distance: 0, reported_distance: 5200 }] })).toContain(`>${DISTANCE_REPORTED_LABEL}<`)
    expect(await render(WED, linked)).not.toContain(DISTANCE_REPORTED_LABEL)
  })
  it('🔴 a lift still to come: the day is not closed', async () => {
    const open = await render(WED, linked, strengthOn(WED, {}))
    expect(shown(open, 'close')).toBe(false)
    expect(open).not.toContain('data-up-next')
    expect(shown(await render(WED, linked, strengthOn(WED, { [isoLocalDate(WED)]: 'done' })), 'close')).toBe(true)
  })
  it('a watch run still waiting for its heart rate says so', async () => {
    const fresh = { ...run, average_heartrate: null, start_date: new Date(WED.getTime() - 36e5).toISOString() }
    expect(await render(WED, { ...linked, avg_hr: null }, { stravaRuns: [fresh] })).toContain('ai-mark-pulse 1.6s')
    // Its heart rate reaches the completion before the loaded run: the number, and no "still waiting" under it.
    const landed = await render(WED, linked, { stravaRuns: [fresh] })
    expect(landed).toContain('112')
    expect(landed).not.toContain('ai-mark-pulse 1.6s')
  })
})

describe('strength done on a day with no run', () => {
  it('gets the same card, its minutes called planned', async () => {
    const html = await render(THU, null, strengthOn(THU, { [isoLocalDate(THU)]: 'done' }))
    expect(html).toContain('Strength,</span>')
    expect(html).toContain('data-done-card')
    expect(html).toContain('57 min')
    expect(html).toContain('>planned<')
    for (const gone of ['with weights.', 'Mark complete', 'Do nothing.', BRAND.voiceAnchor]) expect(html).not.toContain(gone)
    expect(shown(html, 'close')).toBe(true)
  })
})

describe('a planned session Today does not lead with, beside a finished lift', () => {
  const withCross: Plan = { ...plan, weeks: plan.weeks.map((w, i) => i !== 1 ? w : { ...w, sessions: { ...w.sessions, wed: { type: 'cross-train', label: 'Bike', detail: null } as never } }) }
  const lifted = strengthOn(WED, { [isoLocalDate(WED)]: 'done' })
  it('🔴 the day is not closed until it is settled', async () => {
    expect(shown(await render(WED, null, { ...lifted, plan: withCross }), 'close')).toBe(false)
    expect(shown(await render(WED, { status: 'complete' }, { ...lifted, plan: withCross }), 'close')).toBe(true)
  })
})

/** No effect or tap runs in this environment, so the failed-save half is held at its source. */
it('🔴 a rating that fails to save keeps the scale and its message on screen', () => {
  const src = readFileSync('components/dashboard/TodayScreen.tsx', 'utf8')
  expect(src).toMatch(/const asks = [^\n]*effortError/)
})

/** 🔴 TODAY-TIME-TRIAL-REST-01: the harness's week 4 carries a real engine time trial on Wednesday. */
describe('a 5K time-trial day', () => {
  const TT = new Date(plan.weeks[3].date + 'T12:00:00'); TT.setDate(TT.getDate() + 2)
  const at = { weekIndex: 3, onManualSaved: () => {} }
  it('🔴 is the run, never a rest day', async () => {
    expect(plan.weeks[3].sessions.wed?.type).toBe('hard')
    const html = await render(TT, null, at)
    expect(html).toContain('5K time trial')
    expect(html).toContain('hard.')
    expect(html).toContain('Log this run')
    expect(html).not.toContain('Do nothing.')
  })
  it('🔴 can be linked to its run: the session screen asks the same owner', () => {
    expect(isTimeTrial(plan.weeks[3].sessions.wed!)).toBe(true)
    expect(isRunSessionType('hard')).toBe(true)
    const src = readFileSync('components/dashboard/SessionPopupInner.tsx', 'utf8')
    expect(src.match(/isRunSessionType\(session\.type\)/g)).toHaveLength(3)
    for (const f of ['SessionPopupInner', 'TodayScreen'])
      expect(readFileSync(`components/dashboard/${f}.tsx`, 'utf8')).not.toMatch(/\['(easy|run)', '(easy|run)', 'quality', 'race'/)
  })
  it('leads the day over a finished lift', async () => {
    const html = await render(TT, null, { ...at, ...strengthOn(TT, { [isoLocalDate(TT)]: 'done' }) })
    expect(html).toContain('5K time trial')
    expect(shown(html, 'close')).toBe(false)
  })
})

describe('the done row beside it', () => {
  it('🔴 is a card, not a ghost: white ground, full rail, solid tick', () => {
    const html = renderToStaticMarkup(React.createElement(SessionCard, { type: 'strength', name: 'Full body', durationMin: 57, metric: 'duration', state: 'done' }))
    expect(html).toContain('background:var(--card)')
    expect(html).toContain('data-done-tick')
    expect(html).not.toContain('opacity:0.3')
    expect(html).not.toContain('background:transparent')
  })
})
it('the closing line is the locked one', () => { expect(DAY_CLOSE_LINE).toBe("That's the day. Nothing to prove now.") })
