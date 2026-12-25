import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Plan, Session } from '@/types/plan'
import harnessPlanJson from '@/components/dashboard/__fixtures__/harnessPlan.json'
import { SILHOUETTE_HEIGHT_PX } from '@/components/shared/SessionSilhouette'
import TodayRunCard, { TODAY_SHAPE_TALL_PX } from '@/components/shared/TodayRunCard'
import { runCardShape, runCardTime, runWalkLine } from '@/lib/ui/todayRunCard'
import { BRAND } from '@/lib/brand'

/** 🔴 TODAY-SESSION-HOW-WHY-01 (Design Board 2026-12-23, third sitting): a run still to do is one card that draws it. */
;(globalThis as { React?: unknown }).React = React
process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'https://example.supabase.co'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'test-anon-key'
const harness = harnessPlanJson as unknown as Plan
const RW = 'Run 6 minutes, walk 1. Repeat. Take the walk break before you need it, from the first rep.'
afterEach(() => { vi.useRealTimers() })

const at = (week: number, d: number) => { const x = new Date(harness.weeks[week].date + 'T12:00:00'); x.setDate(x.getDate() + d); return x }
async function render(week: number, d: number, { patch, ...extra }: Record<string, unknown> = {}) {
  vi.useFakeTimers(); vi.setSystemTime(at(week, d))
  const plan = structuredClone(harness)
  if (patch) Object.assign((plan.weeks[week].sessions as Record<string, Session>).wed, patch)
  const { default: TodayScreen } = await import('@/components/dashboard/TodayScreen')
  return renderToStaticMarkup(React.createElement(TodayScreen as never, {
    plan, weekIndex: week, daysToRace: 60, raceName: 'Test', preferredMetric: 'distance', sessionMetricOverrides: {}, stravaRuns: [],
    allOverrides: [], overridesReady: true, allCompletions: {}, preferredUnits: 'km', zone2Ceiling: 145, onOpenSession: () => {}, ...extra,
  } as never))
}
const count = (html: string, s: string) => html.split(s).length - 1
const card = (html: string) => html.slice(html.indexOf('data-today-run-card'), html.indexOf('</button>', html.indexOf('data-today-run-card')))
const session = (week: number, day: string) => (harness.weeks[week].sessions as Record<string, Session>)[day]

describe('Today, a run still to do', () => {
  it('says the zone once and the brand line once', async () => {
    const html = await render(1, 2)
    expect(card(html)).toContain('data-session-silhouette')
    expect(count(html, 'Zone 2')).toBe(1)
    expect(count(html, 'Hold the zone')).toBe(1)
    expect(html).toContain(BRAND.voiceAnchor)
    expect(html).not.toContain('Today&#x27;s session')
    expect(html).toContain('Log this run')
  })
  it('🔴 the drawing is short on the day, so Log stays above the menu, and tall on any other', async () => {
    expect(await render(1, 2)).toContain(`height="${SILHOUETTE_HEIGHT_PX}"`)
    const before = await render(1, -1)
    expect(before).toContain(`height="${TODAY_SHAPE_TALL_PX}"`)
    expect(before).not.toContain('Log this run')
  })
  it('the card is one button with nothing tappable inside it, and Log is outside it', async () => {
    const c = card(await render(1, 2))
    expect(c).not.toMatch(/<button|<a /)
    expect(c).not.toContain('Log this run')
  })
  it('🔴 control: a skipped run is not drawn as one still to do', async () => {
    const html = await render(1, 2, { allCompletions: { 2: { wed: { status: 'skipped' } } } })
    expect(html).not.toContain('data-today-run-card')
    expect(html).toContain('data-done-card="skipped"')
  })
  it('🔴 a run-walk runner is told to walk, and the walks are drawn', async () => {
    const html = card(await render(1, 2, { patch: { run_walk_strategy: RW, distance_km: undefined, duration_mins: 45 } }))
    expect(html).toContain('Run 6 minutes, walk 1. Repeat.')
    expect(count(html, '<rect')).toBeGreaterThan(6)
    expect(html).not.toContain('data-run-time')   // the card already leads with the time
  })
  it('a race has no drawing, so its zone is said in words, and no time is guessed', async () => {
    const html = card(await render(13, 2))
    expect(html).not.toContain('data-session-silhouette')
    expect(html).toMatch(/data-run-target[^>]*>Zone \d/)
    expect(html).not.toContain('data-run-time')
  })
  it('every distance and pace follows the runner’s units', async () => {
    const html = card(await render(1, 2, { preferredUnits: 'mi' }))
    expect(html).toContain('6mi')
    expect(html).not.toContain('/km')
  })
})

describe('what the card says', () => {
  const easy = session(1, 'wed')
  it('🔴 an easy run is a range, a hard one a single figure, always an estimate', () => {
    expect(runCardTime(easy, false)).toBe('~1h 14–1h 27')
    expect(runCardTime({ ...session(6, 'wed'), duration_mins: 43 }, false)).toBe('~43 min')
    expect(runCardTime({ ...easy, run_walk_strategy: RW, duration_mins: 45 }, false)).toBe('~45 min')
  })
  it('🔴 a race and a time trial never show a time: it would read as a target', () => {
    expect(runCardTime({ ...session(3, 'wed'), duration_mins: 28 }, false)).toBeNull()
    expect(runCardTime({ ...session(13, 'wed'), duration_mins: 110 }, false)).toBeNull()
  })
  it('🔴 the part that is the session is solid, on an easy day and a hard one', () => {
    for (const s of [easy, session(6, 'wed')]) {
      const shape = runCardShape(s)!
      expect(shape.some(x => x.part === 'main' && x.work)).toBe(true)
      expect(shape.filter(x => x.part !== 'main').every(x => !x.work)).toBe(true)
    }
  })
  it('🔴 a race-pace long run draws its finish and is not one easy pace, on a plan old or new', () => {
    const mp = { ...session(5, 'sat'), role: 'long_run' as const, catalogue_id: 'mp_long_run', duration_mins: 130 }
    for (const [s, goal] of [[{ ...mp, lr_segment_pace: '6:20–6:40 /km' }, null], [mp, '6:20–6:40 /km']] as const) {
      const shape = runCardShape(s, goal)!
      expect(Math.max(...shape.map(x => x.level))).toBe(3)
      expect(shape.filter(x => x.part === 'main')).toHaveLength(2)
      expect(runCardTime(s, false, goal)).toBe('~2h 10')
    }
  })
  it('🔴 a race-pace finish the composer cannot place is said in words, never drawn as hard throughout', () => {
    const s = { ...session(5, 'sat'), role: 'long_run' as const, zone: 'Zone 2–3', catalogue_id: 'gone', distance_km: 14, duration_mins: 98, lr_segment_pace: '5:20–5:35 /km' }
    expect(runCardShape(s)).toBeNull()
    expect(runCardTime(s, false)).toBe('~1h 38')
  })
  it('walk breaks stay pale beside the running', () => {
    const main = runCardShape({ ...easy, run_walk_strategy: RW, duration_mins: 45 })!.filter(x => x.part === 'main')
    expect(main.some(x => x.work)).toBe(true)
    expect(main.some(x => !x.work)).toBe(true)
  })
  it('a session with no main part draws nothing', () => {
    expect(runCardShape({ ...easy, run_walk_strategy: RW, duration_mins: 10 })).toBeNull()
  })
  it('the walk line is the instruction, not the advice after it', () => {
    expect(runWalkLine(RW)).toBe('Run 6 minutes, walk 1. Repeat.')
    expect(runWalkLine(undefined)).toBeNull()
  })
  it('five zone lines, and no button when there is nothing to open', () => {
    const html = renderToStaticMarkup(React.createElement(TodayRunCard, { title: 'Easy run', colour: 'var(--s-easy)', shape: runCardShape(easy), zone: 'Zone 2' }))
    expect(count(html, 'data-zone-line')).toBe(5)
    expect(html).not.toContain('<button')
  })
})

describe('the session handed to its own screen is the whole session', () => {
  it('🔴 Plan and Today both spread it, so no prescribed field is dropped on the way', () => {
    const plan = readFileSync('components/training/PlanCalendar.tsx', 'utf8')
    const tap = plan.slice(plan.indexOf('onSessionTap({'), plan.indexOf('}, weekNum)'))
    expect(tap).toMatch(/^\s*\.\.\.s,$/m)
    const today = readFileSync('components/dashboard/TodayScreen.tsx', 'utf8')
    const entry = today.slice(today.indexOf('const toEntry ='), today.indexOf('const sessions: SessionEntry[]'))
    expect(entry).toMatch(/^\s*\.\.\.s,$/m)
  })
})
