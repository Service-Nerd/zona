// §45 Amendment 5 (LR-STEP-SIZE-01): the same longest run, reached in smaller steps, and only when nothing else pays.
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { cohortGrid, targetedGrid, COHORT_PLAN_START } from '@/lib/plan/cohortGrid'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { gateViolations } from '@/lib/engine/gate'
import { isLongRun } from '@/lib/plan/sessionRole'
import { sessionKmSelfPaced } from '@/lib/plan/sessionDistance'
import { applyDeloadEasyTrim } from './deloadEasyTrim'
import { climbShape, gentlerClimb, recentLongestKm, spreadLongRunClimb, type ClimbRequest, type ClimbShape } from './longRunClimb'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { GeneratorInput, Plan, Session, Week } from '@/types/plan'

const RULE = 'INV-PLAN-LR-NEW-TERRITORY'
const pace = { minPerKmEasy: 6 } as PaceGuide
const runner = { longest_recent_run_km: 8, race_distance_km: 21.1 } as GeneratorInput
const wk = (n: number, long: number, easy: number, over: Partial<Week> = {}): Week => ({
  n, date: '2027-01-04', label: '', theme: '', type: 'normal', phase: 'build', weekly_km: long + 2 * easy, long_run_hrs: null,
  sessions: {
    tue: { type: 'easy', distance_km: easy, duration_mins: easy * 6 }, thu: { type: 'easy', distance_km: easy, duration_mins: easy * 6 },
    sun: { type: 'easy', role: 'long_run', distance_km: long, duration_mins: long * 6 },
  }, ...over,
}) as unknown as Week
const longs = (ws: Week[]) => ws.map(w => (w.sessions.sun as Session).distance_km)
// Stalls at 7, then climbs as fast as §45 allows and repeats the top.
const steep = () => [wk(1, 6, 4), wk(2, 7, 5), wk(3, 7, 5), wk(4, 10.5, 6), wk(5, 13.5, 6), wk(6, 13.5, 6), wk(7, 18, 6), wk(8, 18, 6), wk(9, 18, 6)]

describe('the climb', () => {
  it('reaches the same longest run with a smaller worst step, and keeps three near-peak runs', () => {
    const ws = steep(), req: ClimbRequest = { fromPct: 15, mode: 'drop', usedPct: null }
    const before = climbShape({ weeks: steep() }, runner)
    expect(spreadLongRunClimb(ws, pace, runner, req)).not.toBeNull()
    const after = climbShape({ weeks: ws }, runner)
    expect(Math.max(...longs(ws).map(Number))).toBe(18)
    expect(after.worstPct).toBeLessThan(before.worstPct - 5)
    expect(after.nearPeak).toBeGreaterThanOrEqual(3)
    expect(req.usedPct).not.toBeNull()
  })

  it('shift keeps every week the same size: the kilometres go to that week\'s easy runs', () => {
    const ws = steep()
    const size = (w: Week) => Object.values(w.sessions).reduce((t, x) => t + (x?.distance_km ?? 0), 0)
    const was = ws.map(size)
    expect(spreadLongRunClimb(ws, pace, runner, { fromPct: 15, mode: 'shift', usedPct: null })).not.toBeNull()
    expect(ws.map(size)).toEqual(was)
    for (const w of ws) expect((w.sessions.sun as Session).distance_km!).toBeGreaterThanOrEqual(1.25 * (w.sessions.tue as Session).distance_km! - 1e-9)
  })

  it('a climb that would leave one near-peak run is passed over for a steeper one that leaves two', () => {
    const ws = steep().slice(0, 8)
    expect(spreadLongRunClimb(ws, pace, runner, { fromPct: 15, mode: 'drop', usedPct: null })).not.toBeNull()
    expect(longs(ws).filter(k => k! >= 18 * 0.9).length).toBe(2)
  })

  it('a faster finish written in kilometres follows the run it describes', () => {
    const ws = steep(); const note = 'Final 30% (≈4.1 km) at HM pace'
    ;(ws[4].sessions.sun as Session).coach_notes = [note]
    spreadLongRunClimb(ws, pace, runner, { fromPct: 15, mode: 'drop', usedPct: null })
    const s = ws[4].sessions.sun as Session
    expect(s.distance_km).toBeLessThan(13.5)
    expect(s.coach_notes![0]).toBe(`Final 30% (≈${Math.round(s.distance_km! * 3) / 10} km) at HM pace`)
  })

  it('a planned step-back stays shorter than the week before it', () => {
    const ws = steep(); (ws[5].sessions.sun as Session).distance_km = 13
    spreadLongRunClimb(ws, pace, runner, { fromPct: 15, mode: 'drop', usedPct: null })
    expect((ws[4].sessions.sun as Session).distance_km!).toBeGreaterThan((ws[5].sessions.sun as Session).distance_km!)
  })

  it('leaves the plan alone when no gentler climb reaches the longest run', () => {
    const ws = [wk(1, 8, 4), wk(2, 13, 4), wk(3, 18, 4)]
    const was = structuredClone(ws)
    expect(spreadLongRunClimb(ws, pace, runner, { fromPct: 15, mode: 'drop', usedPct: null })).toBeNull()
    expect(ws).toEqual(was)
  })

  it('keeps looking when the gentlest growth gains too little: a run that cannot come down needs steeper ones before it', () => {
    // Week 5 is pinned by the recovery week after it, so at 15% its step barely shrinks; from 28% it does.
    const ws = [8, 11, 11, 15, 18, 16, 22.5, 22.5].map((l, k) => wk(k + 1, l, 4, k === 5 ? { type: 'deload' } : {}))
    expect(spreadLongRunClimb(ws, pace, runner, { fromPct: 15, mode: 'drop', usedPct: null })).not.toBeNull()
  })

  it('a retry never builds the same climb twice, and says so when there is no other', () => {
    const tried: string[] = []
    const seen: string[] = []
    for (let i = 0; i < 20; i++) {
      const ws = steep(), req: ClimbRequest = { fromPct: 15, mode: 'drop', usedPct: null, tried }
      spreadLongRunClimb(ws, pace, runner, req)
      if (req.usedPct == null) break
      seen.push(longs(ws).join())
    }
    expect(seen.length).toBeGreaterThan(1)
    expect(new Set(seen).size).toBe(seen.length)
    expect(seen.length).toBeLessThan(20)
  })

  it('a run set in minutes stays in minutes', () => {
    const ws = steep().map(w => { const s = w.sessions.sun as Session; delete s.distance_km; s.pace_target = '6:00 /km'; return w })
    expect(spreadLongRunClimb(ws, pace, runner, { fromPct: 15, mode: 'drop', usedPct: null })).not.toBeNull()
    for (const w of ws) expect((w.sessions.sun as Session).distance_km).toBeUndefined()
  })

  it('the window looks four weeks back, and at the runner\'s own longest run before week 5', () => {
    expect(recentLongestKm([20, 5, 5, 5, 5, 0], 5, 30)).toBe(5)
    expect(recentLongestKm([5, 5], 1, 12)).toBe(12)
  })
})

describe('the recovery week after a lowered long run', () => {
  it('keeps the cut it had: its easy runs are trimmed against the long run before the climb was spread', () => {
    const at = (before?: Map<number, number>) => {
      const ws = [wk(1, 16, 9), wk(2, 14, 9, { type: 'deload' })]
      applyDeloadEasyTrim(ws, pace, 4, false, before)
      return ws[1].weekly_km
    }
    expect(at(new Map([[1, 20]]))).toBeLessThan(at())
    expect(at(new Map([[1, 10]]))).toBe(at())
  })
})

it('the return from a recovery week is one of the rises compared', () => {
  const ws = [wk(1, 14, 9), wk(2, 9, 7, { type: 'deload' }), wk(3, 14, 9)]
  expect(climbShape({ weeks: ws }, runner).steepWeeks.get(3)!.week).toBeCloseTo((32 / 23 - 1) * 100)
  // Its other runs are back at 18 km, where they were before the recovery week, so they have not risen.
  expect(climbShape({ weeks: ws }, runner).steepWeeks.get(3)!.rest).toBeCloseTo(0)
})

describe('what a gentler plan may not cost', () => {
  const now: ClimbShape = { worstPct: 40, longestKm: 28, nearPeak: 4, biggestWeekKm: 50, objections: [0, 1, 0], recoveryCuts: new Map([[4, 25]]), steepWeeks: new Map([[6, { week: 15, rest: 5 }]]) }
  const ok: ClimbShape = { worstPct: 25, longestKm: 28, nearPeak: 3, biggestWeekKm: 50, objections: [0, 1, 0], recoveryCuts: new Map([[4, 24]]), steepWeeks: new Map([[6, { week: 15, rest: 5 }]]) }
  it.each<[string, Partial<ClimbShape>, boolean]>([
    ['nothing', {}, true], ['longest run', { longestKm: 27.5 }, false], ['a third near-peak run', { nearPeak: 2 }, false],
    ['the biggest week', { biggestWeekKm: 49.5 }, false], ['a new objection', { objections: [1, 1, 0] }, false],
    ['a proper recovery week', { recoveryCuts: new Map([[4, 22]]) }, false], ['a recovery week altogether', { recoveryCuts: new Map() }, false],
    ['a bigger biggest week', { biggestWeekKm: 50.5 }, false],
    ['a week that rises faster', { steepWeeks: new Map([[6, { week: 16, rest: 5 }]]) }, false],
    ['a week whose other runs rise faster', { steepWeeks: new Map([[6, { week: 15, rest: 12 }]]) }, false],
    ['nothing when the other runs rise inside the cap', { steepWeeks: new Map([[6, { week: 15, rest: 9 }]]) }, true],
    ['a new steep week', { steepWeeks: new Map([[7, { week: 11, rest: 0 }]]) }, false],
    ['too small a gain', { worstPct: 37 }, false],
  ])('gives up %s', (_, over, kept) => expect(gentlerClimb(now, { ...ok, ...over })).toBe(kept))
})

// On real plans: the rule's own promise, read from delivered sessions. The switch is the trigger, so "off" is the
// engine without the amendment and everything else is identical.
describe('on generated plans', () => {
  const at = (trigger: number, i: GeneratorInput): Plan | null => {
    const c = GENERATION_CONFIG as unknown as Record<string, number>, was = c.LONG_RUN_CLIMB_TRIGGER_PCT
    c.LONG_RUN_CLIMB_TRIGGER_PCT = trigger
    try { return generateRulePlan(i, 'paid', COHORT_PLAN_START, undefined, COHORT_PLAN_START) } catch { return null } finally { c.LONG_RUN_CLIMB_TRIGGER_PCT = was }
  }
  const longest = (p: Plan) => Math.max(...p.weeks.filter(w => w.type !== 'race').map(w => { const s = Object.values(w.sessions).find(x => x && isLongRun(x)); return s ? sessionKmSelfPaced(s) ?? 0 : 0 }))
  const sample = [...cohortGrid().filter((_, k) => k % 499 === 0), ...targetedGrid().filter((_, k) => k % 97 === 0),
    ...targetedGrid().filter((_, k) => k % 149 === 0).map(i => ({ ...i, injury_history: ['knee'] }))] as GeneratorInput[]

  it('changes plans, and every changed plan keeps its longest run and gains no finding', () => {
    let changed = 0, offSteep = 0, onSteep = 0
    for (const i of sample) {
      const off = at(1e9, i), on = at(GENERATION_CONFIG.LONG_RUN_CLIMB_TRIGGER_PCT, i)
      expect(on == null, 'a refusal moved').toBe(off == null)
      if (!off || !on) continue
      const count = (p: Plan) => {
        const n: Record<string, number> = {}
        for (const v of gateViolations(p, i, 'saved')) { const k = v.code === RULE ? RULE : `${v.code} ${v.week ?? ''}`; n[k] = (n[k] ?? 0) + 1 }
        return n
      }
      const a = count(off), b = count(on)
      // The trigger is the check's threshold too, and it is restored by now, so both plans are judged at 20%.
      if (a[RULE]) offSteep++
      if (b[RULE]) onSteep++
      if (JSON.stringify(off.weeks) === JSON.stringify(on.weeks)) continue
      changed++
      expect(longest(on)).toBeGreaterThanOrEqual(longest(off) - 0.01)
      for (const code of Object.keys(b)) if (code !== RULE) expect(b[code], code).toBeLessThanOrEqual(a[code] ?? 0)
    }
    expect(changed).toBeGreaterThan(30)
    expect(onSteep).toBeLessThan(offSteep * 0.75)
  })
})
