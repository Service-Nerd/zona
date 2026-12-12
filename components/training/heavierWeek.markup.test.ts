import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { GeneratorInput, Plan } from '@/types/plan'
import { cohortGrid, COHORT_PLAN_START } from '@/lib/plan/cohortGrid'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { isDesignedRefusal } from '@/lib/plan/designedRefusal'
import { HEAVIER_WEEK_LINE, HEAVIER_WEEK_COACH_LINE, TUNE_UP_LINE } from '@/lib/engine/explain/weekLines'

/**
 * 🔴 PLAN-NOTE-HEAVIER-WEEK-PLACEMENT-01 + PLAN-NOTE-MULTIWEEK-RAMP-01 + TUNE-UP-CALLOUT-INERT-01 (Design Board
 * 2026-11-20, artifact 3). Over GENERATED warned plans at the FREE tier, on the healthy grid and an Achilles overlay:
 *  · the weeks rendering the mark EQUAL the stamped weeks, on both renderings;
 *  · each stamped week's card carries its OWN scope's line, and no tune-up line;
 *  · Today names it when that week is current; the paid coach line carries the scope's action, the free tier none;
 *  · no `%` in any line.
 * Falsified three ways (build-log): marks from `load_residual_week` only, one scope for every week, no tune-up yield.
 */
;(globalThis as { React?: unknown }).React = React
process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'https://example.supabase.co'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'test-anon-key'
afterEach(() => { vi.useRealTimers() })

// The population: warned plans only, healthy and Achilles, until both a multi-week and a mixed-scope plan are in it.
const grid = cohortGrid() as GeneratorInput[]
const plans: Plan[] = []
const mixed = (p: Plan) => new Set((p.meta.load_residual_weeks ?? []).map(w => w.scope)).size > 1
for (let i = 0; i < grid.length && (plans.length < 20 || !plans.some(mixed)); i += 211) {
  for (const injury_history of [[], ['achilles']]) {
    let p: Plan
    try { p = generateRulePlan({ ...grid[i]!, injury_history } as GeneratorInput, 'free', COHORT_PLAN_START) as Plan }
    catch (e) { if (isDesignedRefusal(e)) continue; throw e }
    if (p.meta.load_residual_weeks?.length) plans.push(p)
  }
}
const stamped = (p: Plan) => (p.meta.load_residual_weeks ?? []).map(w => w.week).sort((a, b) => a - b)
// RAMP-SILENT-BAND-01 (Design Board 2026-12-10): the population must hold three stamped weeks in a row, a shape that
// appears only under §94 Am. 6's derived allowance, and only on a no-lever injury plan (none in the healthy grid).
// Row 21760 (Achilles) stamps weeks 10, 11 and 12; setting the allowance to 1e9 removes them and turns the arm red.
// The index is checked, not trusted: cohortGrid has been widened five times.
const PINNED_RUN_ROW = 21760
{
  const row = grid[PINNED_RUN_ROW]
  if (!row) throw new Error(`cohortGrid has no row ${PINNED_RUN_ROW}: re-pin a three-in-a-row Achilles plan`)
  try {
    const p = generateRulePlan({ ...row, injury_history: ['achilles'] } as GeneratorInput, 'free', COHORT_PLAN_START) as Plan
    if (p.meta.load_residual_weeks?.length) plans.push(p)
  } catch (e) { if (!isDesignedRefusal(e)) throw e }
}
const longestStampedRun = (p: Plan) => {
  const ws = new Set(stamped(p)); let r = 0, best = 0
  for (const w of p.weeks.filter(x => x.n >= 1)) { r = ws.has(w.n) ? r + 1 : 0; best = Math.max(best, r) }
  return best
}

const at = (iso: string) => { vi.useFakeTimers(); vi.setSystemTime(new Date(iso + 'T12:00:00')) }
async function calendar(p: Plan, iso: string) {
  at(iso)
  const { default: PlanCalendar } = await import('@/components/training/PlanCalendar')
  return renderToStaticMarkup(React.createElement(PlanCalendar, {
    weeks: p.weeks, planMeta: p.meta, allOverrides: [], allCompletions: {}, onOverrideChange: () => {}, onSessionTap: () => {},
  } as never))
}
async function today(p: Plan, weekIndex: number, paid: boolean) {
  const d = new Date(p.weeks[weekIndex].date + 'T12:00:00'); d.setDate(d.getDate() + 1)
  vi.useFakeTimers(); vi.setSystemTime(d)
  const { default: TodayScreen } = await import('@/components/dashboard/TodayScreen')
  return renderToStaticMarkup(React.createElement(TodayScreen as never, {
    plan: p, weekIndex, daysToRace: 60, raceName: 'Test', preferredMetric: 'distance', sessionMetricOverrides: {}, stravaRuns: [],
    allOverrides: [], overridesReady: true, allCompletions: {}, preferredUnits: 'km', zone2Ceiling: 148, strength: null,
    hasPaidAccess: paid, coachNoteSettled: true,
  } as never))
}
/** Each card or strip's markup, keyed by its week number. A block ends where the NEXT week of either kind begins. */
function blocks(html: string, attr: 'data-week-card' | 'data-week-strip'): Map<number, string> {
  const out = new Map<number, string>()
  const hits = Array.from(html.matchAll(/data-week-(card|strip)="(-?\d+)"/g))
  hits.forEach((m, i) => { if (`data-week-${m[1]}` === attr) out.set(Number(m[2]), html.slice(m.index!, hits[i + 1]?.index ?? html.length)) })
  return out
}
const esc = (s: string) => s.replace(/'/g, '&#x27;')

describe('a heavier week is marked on exactly its own weeks', () => {
  it('population: warned plans, with multi-week and mixed-scope ones among them', () => {
    expect(plans.length).toBeGreaterThan(8)
    expect(plans.filter(p => stamped(p).length > 1).length, 'multi-week').toBeGreaterThan(0)
    expect(plans.filter(mixed).length, 'mixed scope').toBeGreaterThan(0)
    expect(plans.filter(p => longestStampedRun(p) >= 3).length, `three stamped weeks in a row (pinned cohortGrid row ${PINNED_RUN_ROW}: if the grid moved, re-pin)`).toBeGreaterThan(0)
  })

  it('🔴 every week renders: the marked set EQUALS the stamped set, on the cards and the strips', async () => {
    for (const p of plans) {
      // The day before the plan starts: nothing is past, so every week renders (Now, Next, then strips).
      const before = new Date(p.weeks[0].date + 'T12:00:00'); before.setDate(before.getDate() - 1)
      const html = await calendar(p, before.toISOString().slice(0, 10))
      const all = new Map<number, string>(Array.from(blocks(html, 'data-week-card')).concat(Array.from(blocks(html, 'data-week-strip'))))
      expect(all.size, 'every week rendered once').toBe(p.weeks.length)
      const marked = Array.from(all).filter(([, b]) => b.includes('data-heavier-mark')).map(([n]) => n).sort((a, b) => a - b)
      expect(marked).toEqual(stamped(p))
      for (const [n, b] of Array.from(blocks(html, 'data-week-strip'))) if (stamped(p).includes(n)) expect(b, 'the mark replaces · peak').not.toContain(' · peak')
    }
  })

  it('🔴 each stamped week, when it is Now: its own scope\'s line, never the tune-up, never a %', async () => {
    for (const p of plans) for (const { week, scope } of p.meta.load_residual_weeks!) {
      const w = p.weeks.find(x => x.n === week)!
      // A callout ON the stamped week, as a plan stored before §32 Am. 1 can carry: the heavier line must still win.
      // (A freshly generated plan never has one there, so without this the yield could not be made to fail.)
      const both = { ...p, weeks: p.weeks.map(x => x === w ? { ...x, tune_up_callout: TUNE_UP_LINE } : x) } as Plan
      const card = blocks(await calendar(both, w.date), 'data-week-card').get(week)!
      expect(card).toContain(esc(HEAVIER_WEEK_LINE[scope]))
      expect(card).not.toContain(esc(HEAVIER_WEEK_LINE[scope === 'week' ? 'non_long' : 'week']))
      expect(card).not.toContain('data-week-line="tune-up"')
      expect(card.match(/data-week-line/g) ?? []).toHaveLength(1)
    }
    for (const line of [...Object.values(HEAVIER_WEEK_LINE), ...Object.values(HEAVIER_WEEK_COACH_LINE), TUNE_UP_LINE]) {
      expect(line).not.toMatch(/%|—|[Ii]n week \d/)
    }
  })

  it('an unstamped week with a callout shows the approved tune-up line, whatever sentence was stored', async () => {
    const p = plans.find(x => x.weeks.some(w => w.tune_up_callout))!
    const w = p.weeks.find(x => x.tune_up_callout)!
    const stored = { ...p, weeks: p.weeks.map(x => x === w ? { ...x, tune_up_callout: 'Optional: drop a parkrun PB or local 5K this week.' } : x) }
    const card = blocks(await calendar(stored as Plan, w.date), 'data-week-card').get(w.n)!
    expect(card).toContain(esc(TUNE_UP_LINE))
    expect(card).not.toContain('parkrun PB')
  })

  it('🔴 a plan stored before §32 Am. 1 / Am. 2 offers no tune-up on its heavier week or beside a time trial', async () => {
    // Am. 1: the single-field stamp only (no `load_residual_weeks`), callout on that week. No heavier mark, no offer.
    const p = plans[0]!; const n = stamped(p)[0]!; const w = p.weeks.find(x => x.n === n)!
    const legacy = { ...p, meta: { ...p.meta, load_residual_weeks: undefined, load_residual_week: n },
      weeks: p.weeks.map(x => ({ ...x, tune_up_callout: x.n === n ? 'Optional: drop a parkrun PB.' : undefined })) } as Plan
    const card = blocks(await calendar(legacy, w.date), 'data-week-card').get(n)!
    expect(card).not.toContain('data-week-line')
    // Am. 2: the callout the week before a placed time trial.
    const tt = plans.flatMap(x => x.weeks.filter(y => y.n > 1 && Object.values(y.sessions).some(s => !!s && s.type === 'hard')).map(y => ({ x, y })))[0]
    expect(tt, 'a plan with a placed time trial').toBeTruthy()
    const before = tt!.x.weeks.find(y => y.n === tt!.y.n - 1)!
    const beside = { ...tt!.x, meta: { ...tt!.x.meta, load_residual_weeks: [] },
      weeks: tt!.x.weeks.map(y => ({ ...y, tune_up_callout: y === before ? TUNE_UP_LINE : undefined })) } as Plan
    const card2 = blocks(await calendar(beside, before.date), 'data-week-card').get(before.n)!
    expect(card2).not.toContain('data-week-line')
  })

  it('🔴 Today names it in ink with no new hue; paid gets the scope\'s action, free gets none', async () => {
    for (const p of plans.slice(0, 6)) for (const { week, scope } of p.meta.load_residual_weeks!) {
      const i = p.weeks.findIndex(x => x.n === week)
      const free = await today(p, i, false)
      expect(free).toContain('data-week-identity="heavier"')
      expect(free).toMatch(/data-week-identity="heavier"[^>]*color:var\(--ink\)/)
      expect(free).not.toContain('data-week-mark')
      expect(free).not.toContain(esc(HEAVIER_WEEK_COACH_LINE[scope]))
      const paid = await today(p, i, true)
      expect(paid).toContain(esc(HEAVIER_WEEK_COACH_LINE[scope]))
    }
  })
})
