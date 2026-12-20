// DELOAD-SECOND-STEP-01 — §2 Amendment 4 and §45 Amendment 3 (Coaching Board 2026-12-09).
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from '@/lib/plan/ruleGeneration'
import { gateViolations } from '@/lib/engine/gate'
import { slowGoalDates } from '@/lib/plan/slowGoalGrid'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { applyDeloadReturnCap } from '@/lib/engine/planner/deloadReturnCap'
import { applyLongRunProgressionCap } from '@/lib/engine/planner/longRunCaps'
import { applyTaperDeliveredDepth } from '@/lib/engine/planner/taperDepth'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { GeneratorInput, Plan, Session, Week } from '@/types/plan'

// Dates derived from today, never pinned (a pinned benchmark date ages under §10's ramp).
const { planStart, benchmarkDate } = slowGoalDates()
const raceOn = (offset: number) => {
  const [y, m, d] = planStart.split('-').map(Number)
  const r = new Date(y, m - 1, d + offset)
  return `${r.getFullYear()}-${String(r.getMonth() + 1).padStart(2, '0')}-${String(r.getDate()).padStart(2, '0')}`
}

// The founder's London inputs, as the wizard sends them.
const founder: GeneratorInput = {
  athlete_name: 'Test', age: 44, race_name: 'Spring Marathon', race_date: raceOn(132),
  race_distance_km: 42.2, terrain: 'road', resting_hr: 48, max_hr: 185, training_age: '2-5yr',
  user_declared_level: 'experienced',
  benchmark: { type: 'race', distance_km: 10, time: '0:49:00', date: benchmarkDate },
  current_weekly_km: 30, longest_recent_run_km: 16, preferred_long_run_day: 'sun',
  recent_quality_training: 'regular', max_weekday_mins: 75,
  days_available: 4, days_cannot_train: ['monday', 'wednesday', 'saturday'],
  goal: 'time_target', target_time: '3:59:00', acknowledged_days_warning: true,
} as GeneratorInput

const isDeload = (w: Week) => w.type === 'deload' || w.badge === 'deload'
const pace = { minPerKmEasy: 6 } as PaceGuide
const easy = (km: number): Session => ({ type: 'easy', label: 'Easy', distance_km: km, duration_mins: km * 6 } as Session)
const long = (km: number): Session => ({ type: 'easy', role: 'long_run', label: 'Long run', distance_km: km, duration_mins: km * 6 } as Session)
const week = (n: number, sessions: Week['sessions'], extra: Partial<Week> = {}): Week =>
  ({ n, phase: 'build', type: 'normal', sessions, weekly_km: 0, ...extra } as Week)

describe('§2 Am. 4 — the founder plan returns from each deload as §2 writes it', () => {
  const plan: Plan = generateRulePlan(founder, 'paid', planStart)
  const loading = plan.weeks.filter(w => w.n >= 1 && w.phase !== 'taper' && w.type !== 'race')

  it('every first week back is within one rounding step of the best week, and every second ≤ +10%', () => {
    let best = 0, prev = 0, since = Infinity, checked = 0
    for (const w of loading) {
      if (isDeload(w)) { since = 0; continue }
      since++
      if (since === 1) { expect(w.weekly_km).toBeLessThanOrEqual(Math.max(best, prev) + 1); checked++ }
      if (since === 2) { expect(w.weekly_km).toBeLessThanOrEqual(Math.max(best, prev) * 1.1 + 1); checked++ }
      prev = w.weekly_km; best = Math.max(best, prev)
    }
    expect(checked).toBeGreaterThanOrEqual(4)
  })

  it('week 7 returns to ~42 km, not 37 (§45 Am. 3: the trimmed long-run km stay in the week)', () => {
    const w7 = plan.weeks.find(w => w.n === 7)!
    expect(w7.weekly_km).toBeGreaterThanOrEqual(41)
  })

  it('carries no error and no DELOAD-RETURN-RAMP finding', () => {
    const v = gateViolations(plan, founder, 'saved')
    expect(v.filter(x => x.severity === 'error')).toEqual([])
    expect(v.filter(x => x.code === 'INV-PLAN-DELOAD-RETURN-RAMP')).toEqual([])
  })
})

describe('§2 Am. 4 — applyDeloadReturnCap', () => {
  const floor = 4
  it('does nothing for an injury history', () => {
    const weeks = [
      week(1, { tue: easy(10), sun: long(14) }),
      week(2, { tue: easy(7), sun: long(10) }, { type: 'deload' }),
      week(3, { tue: easy(20), sun: long(14) }),
    ]
    applyDeloadReturnCap(weeks, pace, floor, new Set(), true, 0)
    expect(weeks[2].sessions.tue!.distance_km).toBe(20)
  })
  it('trims the first week back to the best week, easy runs only, nearest the long run first on a tie', () => {
    const weeks = [
      week(1, { tue: easy(10), thu: easy(10), sun: long(14) }),
      week(2, { tue: easy(7), thu: easy(7), sun: long(10) }, { type: 'deload' }),
      week(3, { tue: easy(12), fri: easy(12), sun: long(14) }),
    ]
    applyDeloadReturnCap(weeks, pace, floor, new Set(), false, 0)
    expect(weeks[2].weekly_km).toBe(34)
    expect(weeks[2].sessions.sun!.distance_km).toBe(14)
    // fri is one day from sun, tue two: fri gives first on the tie
    expect(weeks[2].sessions.fri!.distance_km).toBe(10)
    expect(weeks[2].sessions.tue!.distance_km).toBe(10)
  })

  it('lets the second week back grow 10% from the best, and leaves the third alone', () => {
    const weeks = [
      week(1, { tue: easy(10), thu: easy(10), sun: long(20) }),
      week(2, { tue: easy(7), thu: easy(7), sun: long(14) }, { type: 'deload' }),
      week(3, { tue: easy(10), thu: easy(10), sun: long(20) }),
      week(4, { tue: easy(14), thu: easy(14), sun: long(22) }),
      week(5, { tue: easy(12), thu: easy(12), sun: long(20) }),
    ]
    applyDeloadReturnCap(weeks, pace, floor, new Set(), false, 0)
    expect(weeks[3].weekly_km).toBe(44)
    expect(weeks[4].sessions.tue!.distance_km).toBe(12)
  })

  it('keeps the second week back where the third already climbs, so the trim leaves no cliff', () => {
    const weeks = [
      week(1, { tue: easy(10), thu: easy(10), sun: long(20) }),
      week(2, { tue: easy(7), thu: easy(7), sun: long(14) }, { type: 'deload' }),
      week(3, { tue: easy(10), thu: easy(10), sun: long(20) }),
      week(4, { tue: easy(14), thu: easy(14), sun: long(22) }),
      week(5, { tue: easy(16), thu: easy(16), sun: long(24) }),
    ]
    applyDeloadReturnCap(weeks, pace, floor, new Set(), false, 0)
    // The window's steepest rise is 56 / 50 = 12%, so week 4 holds at 56 / 1.12 = 50 rather than 44 then a 27% jump.
    const km = (w: Week) => Object.values(w.sessions).reduce((a, x) => a + (x?.distance_km ?? 0), 0)
    expect(km(weeks[3])).toBe(50)
    expect(km(weeks[4])).toBe(56)
  })

  it('sets no floor when the window ends on a week this pass trims (taper next)', () => {
    const weeks = [
      week(1, { tue: easy(10), thu: easy(10), sun: long(20) }),
      week(2, { tue: easy(7), thu: easy(7), sun: long(14) }, { type: 'deload' }),
      week(3, { tue: easy(15), thu: easy(15), sun: long(20) }),
      week(4, { tue: easy(20), thu: easy(20), sun: long(20) }),
      week(5, { tue: easy(10), thu: easy(10), sun: long(16) }, { phase: 'taper' }),
    ]
    applyDeloadReturnCap(weeks, pace, floor, new Set(), false, 0)
    const km = (w: Week) => Object.values(w.sessions).reduce((a, x) => a + (x?.distance_km ?? 0), 0)
    expect(km(weeks[2])).toBe(40)
    expect(km(weeks[3])).toBe(44)
  })

  it('a §47 step-back before a deload still steps back', () => {
    const weeks = [
      week(1, { tue: easy(10), thu: easy(10), sun: long(20) }),
      week(2, { tue: easy(10), thu: easy(10), sun: long(20) }),
      week(3, { tue: easy(15), thu: easy(15), sun: long(20) }),
      week(4, { tue: easy(7), thu: easy(7), sun: long(14) }, { type: 'deload' }),
    ]
    applyDeloadReturnCap(weeks, pace, floor, new Set([3]), false, 0)
    expect(Object.values(weeks[2].sessions).reduce((a, x) => a + (x?.distance_km ?? 0), 0)).toBe(40)
  })

  it('never trims below the easy floor, nor a long run or a duration-anchored easy run', () => {
    const mins = { type: 'easy', label: 'Easy', distance_km: null, duration_mins: 60 } as unknown as Session
    const weeks = [
      week(1, { tue: easy(5), sun: long(10) }),
      week(2, { tue: easy(4), sun: long(7) }, { type: 'deload' }),
      week(3, { tue: easy(5), wed: mins, sun: long(20) }),
    ]
    applyDeloadReturnCap(weeks, pace, floor, new Set(), false, 0)
    expect(weeks[2].sessions.tue!.distance_km).toBe(4)
    expect(weeks[2].sessions.sun!.distance_km).toBe(20)
    expect(weeks[2].sessions.wed!.duration_mins).toBe(60)
  })

  it('stops trimming at §52: no session past LONG_RUN_MAX_PCT_OF_WEEKLY of the week', () => {
    const weeks = [
      week(1, { tue: easy(5), sun: long(10) }),
      week(2, { tue: easy(4), sun: long(7) }, { type: 'deload' }),
      week(3, { tue: easy(10), sun: long(12) }),
    ]
    applyDeloadReturnCap(weeks, pace, floor, new Set(), false, 0)
    // The bound is 15; the floor would allow tue down to 4, but at 8 the long run is 60% of the week.
    expect(weeks[2].sessions.tue!.distance_km).toBe(8)
    expect(weeks[2].weekly_km).toBe(20)
  })

  it('keeps the longest easy run within EASY_RUN_MAX_DROP_PCT of the previous loading week (I6)', () => {
    const weeks = [
      week(1, { mon: easy(10), tue: easy(4), wed: easy(4), sun: long(10) }),
      week(2, { mon: easy(7), tue: easy(4), sun: long(7) }, { type: 'deload' }),
      week(3, { mon: easy(10), tue: easy(4), wed: easy(4), thu: easy(4), sun: long(10) }),
    ]
    applyDeloadReturnCap(weeks, pace, floor, new Set(), false, 0)
    // The bound is 28; mon may fall to 10 × 0.8 = 8 and no further, so the week stays at 30.
    expect(weeks[2].sessions.mon!.distance_km).toBe(8)
    expect(weeks[2].weekly_km).toBe(30)
  })

  it('prices a long run set in minutes for the §52 guard (code review: it read as 0 km)', () => {
    const longMins = { type: 'easy', role: 'long_run', label: 'Long run', distance_km: null, duration_mins: 72 } as unknown as Session
    const weeks = [
      week(1, { tue: easy(5), sun: long(10) }),
      week(2, { tue: easy(4), sun: long(7) }, { type: 'deload' }),
      week(3, { tue: easy(10), sun: longMins }),
    ]
    applyDeloadReturnCap(weeks, pace, floor, new Set(), false, 0)
    // 72 min at 6 min/km is 12 km: the same arithmetic as the km-anchored case above, so tue stops at 8.
    expect(weeks[2].sessions.tue!.distance_km).toBe(8)
  })

  it('reads a previous easy run set in minutes for the I6 guard (code review: it read as 0 km)', () => {
    const easyMins = { type: 'easy', label: 'Easy', distance_km: null, duration_mins: 60 } as unknown as Session
    const weeks = [
      week(1, { mon: easyMins, tue: easy(4), wed: easy(4), sun: long(10) }),
      week(2, { mon: easy(7), tue: easy(4), sun: long(7) }, { type: 'deload' }),
      week(3, { mon: easy(10), tue: easy(4), wed: easy(4), thu: easy(4), sun: long(10) }),
    ]
    applyDeloadReturnCap(weeks, pace, floor, new Set(), false, 0)
    // 60 min at 6 min/km is 10 km, so mon may fall to 8 and no further, exactly as when it was written in km.
    expect(weeks[2].sessions.mon!.distance_km).toBe(8)
  })

  it('holds a §47 peak step-back week to the week before it', () => {
    const weeks = [
      week(1, { tue: easy(10), thu: easy(10), sun: long(20) }, { phase: 'peak' }),
      week(2, { tue: easy(12), thu: easy(12), sun: long(18) }, { phase: 'peak' }),
    ]
    applyDeloadReturnCap(weeks, pace, floor, new Set([2]), false, 0)
    expect(weeks[1].weekly_km).toBe(40)
  })
})

describe('§2 Am. 4 — no cliff at the end of the window, no shallow deload', () => {
  const floor = 4
  it('never trims a week so the rise into the next loading week becomes the steepest in the window', () => {
    const weeks = [
      week(1, { tue: easy(6), thu: easy(6), sun: long(10) }),
      week(2, { tue: easy(5), sun: long(8) }, { type: 'deload' }),
      week(3, { tue: easy(10), thu: easy(10), sun: long(10) }),
      week(4, { tue: easy(11), thu: easy(11), sun: long(11) }),
      week(5, { tue: easy(12), thu: easy(12), sun: long(11) }),
    ]
    applyDeloadReturnCap(weeks, pace, floor, new Set(), false, 0)
    // Best is 22; uncapped, week 3 would fall to 22 and week 4 to 24, leaving a 24 → 35 cliff. The steepest rise in the
    // window was 10%, so week 4 holds at 35 / 1.1 and week 3 at 35 / 1.21.
    const km = weeks.slice(2).map(w => Object.values(w.sessions).reduce((a, x) => a + (x?.distance_km ?? 0), 0))
    expect(km[2]).toBe(35)
    for (let k = 1; k < km.length; k++) expect(km[k] / km[k - 1]).toBeLessThanOrEqual(1.1 + 0.03)
  })
  it('does not trim a week followed by a deload', () => {
    const weeks = [
      week(1, { tue: easy(6), thu: easy(6), sun: long(10) }),
      week(2, { tue: easy(5), sun: long(8) }, { type: 'deload' }),
      week(3, { tue: easy(10), thu: easy(10), sun: long(10) }),
      week(4, { tue: easy(5), sun: long(8) }, { type: 'deload' }),
    ]
    applyDeloadReturnCap(weeks, pace, floor, new Set(), false, 0)
    expect([weeks[2].sessions.tue!.distance_km, weeks[2].sessions.thu!.distance_km]).toEqual([10, 10])
  })
})

describe('§45 Am. 3 — the trimmed long-run km go to the easy runs, within §9 and the weekday limit', () => {
  const floors = { long: 5, easy: 4 } as Parameters<typeof applyLongRunProgressionCap>[2]
  // The first week after a deload: the only week the amendment applies to.
  const plan = (prevType: Week['type'] = 'deload') => [
    week(1, { tue: easy(6), thu: easy(6), sun: long(12) }, { type: prevType }),
    week(2, { tue: easy(6), thu: easy(6), sun: long(22) }),
  ]
  it('keeps the week: the long run is capped and the easy runs take the difference up to long ÷ 1.25', () => {
    const weeks = plan()
    applyLongRunProgressionCap(weeks, pace, floors, () => Infinity)
    const lr = weeks[1].sessions.sun!.distance_km!
    expect(lr).toBeLessThan(22)
    const ceiling = Math.floor(lr / GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY / 0.5) * 0.5
    expect(weeks[1].sessions.tue!.distance_km).toBe(Math.min(ceiling, 6 + (22 - lr) / 2))
    expect(weeks[1].sessions.tue!.distance_km! + weeks[1].sessions.thu!.distance_km! + lr).toBeLessThanOrEqual(34)
  })
  it('respects the weekday limit', () => {
    const weeks = plan()
    applyLongRunProgressionCap(weeks, pace, floors, d => (d === 'tue' ? 6.5 : Infinity))
    expect(weeks[1].sessions.tue!.distance_km).toBe(6.5)
  })
  it('never lifts an easy run more than EASY_RUN_MAX_DROP_PCT above the next week\'s longest (I6)', () => {
    const weeks = [...plan(), week(3, { tue: easy(5), thu: easy(5), sun: long(14) })]
    applyLongRunProgressionCap(weeks, pace, floors, () => Infinity)
    // 5 / 0.8 = 6.25, floored to the 0.5 km step: the handback has no room above 6.
    expect(weeks[1].sessions.tue!.distance_km).toBe(6)
    expect(weeks[1].sessions.thu!.distance_km).toBe(6)
  })
  it('on a tie, hands km to the easy run farthest from the long run first (§7 spacing)', () => {
    const weeks = [
      week(1, { tue: easy(6), thu: easy(6), mon: long(12) }, { type: 'deload' }),
      // tue sits beside the long run and comes first in day order; fri is three days away.
      // 21.5 → 17 hands back an odd number of 0.5 km steps, so one run must end a step ahead.
      week(2, { mon: long(21.5), tue: easy(6), fri: easy(6) }),
    ]
    applyLongRunProgressionCap(weeks, pace, floors, () => Infinity)
    expect(weeks[1].sessions.fri!.distance_km).toBe(weeks[1].sessions.tue!.distance_km! + 0.5)
  })
  it('does nothing outside the first week after a deload, or for an injury history (null)', () => {
    const normal = plan('normal')
    applyLongRunProgressionCap(normal, pace, floors, () => Infinity)
    expect(normal[1].sessions.tue!.distance_km).toBe(6)
    const injured = plan()
    applyLongRunProgressionCap(injured, pace, floors, null)
    expect(injured[1].sessions.tue!.distance_km).toBe(6)
    expect(injured[1].sessions.sun!.distance_km).toBeLessThan(22)
  })
})

describe('INV-PLAN-DELOAD-RETURN-RAMP', () => {
  it('fires on a second week back that jumps 20% above the best week, with an easy run left to trim', () => {
    const plan: Plan = generateRulePlan(founder, 'paid', planStart)
    // A second week back that is followed by a loading week (one before a deload is exempt: §3 keeps the deload's cut).
    const i = plan.weeks.findIndex((w, k) => k > 1 && isDeload(plan.weeks[k - 2]) && !isDeload(w) && w.n >= 1 && w.phase !== 'taper'
      && !!plan.weeks[k + 1] && !isDeload(plan.weeks[k + 1]) && plan.weeks[k + 1].phase !== 'taper')
    expect(i).toBeGreaterThan(0)
    const bumped = structuredClone(plan)
    bumped.weeks[i].weekly_km = Math.round(bumped.weeks[i].weekly_km * 1.25)
    const v = gateViolations(bumped, founder, 'saved').filter(x => x.code === 'INV-PLAN-DELOAD-RETURN-RAMP')
    expect(v.map(x => x.week)).toEqual([bumped.weeks[i].n])
    // The plan as generated carries none: every capped week sits at its bound or its no-cliff floor.
    expect(gateViolations(plan, founder, 'saved').filter(x => x.code === 'INV-PLAN-DELOAD-RETURN-RAMP')).toEqual([])
    // A first week back pushed 15% above the best, the rest of the plan untouched, is caught.
    const j = plan.weeks.findIndex((w, k) => k > 0 && isDeload(plan.weeks[k - 1]) && !isDeload(w) && w.n >= 1 && w.phase !== 'taper')
    const best = Math.max(...plan.weeks.slice(0, j).filter(w => w.n >= 1 && !isDeload(w)).map(w => w.weekly_km))
    const first = structuredClone(plan)
    first.weeks[j].weekly_km = Math.round(best * 1.15)
    expect(gateViolations(first, founder, 'saved').filter(x => x.code === 'INV-PLAN-DELOAD-RETURN-RAMP').map(x => x.week))
      .toEqual([first.weeks[j].n])
    // The two exemptions, on the window between two deloads. A week back held up by the untrimmed week before the next
    // deload (the no-cliff floor) is not a violation, and nor is that week itself (§3: the deload keeps its cut).
    const w2 = plan.weeks.findIndex((w, k) => k > 0 && isDeload(plan.weeks[k - 1]) && !isDeload(w) && w.n >= 1
      && !!plan.weeks[k + 2] && !isDeload(plan.weeks[k + 1]) && isDeload(plan.weeks[k + 2]))
    expect(w2).toBeGreaterThan(0)
    const best2 = Math.max(...plan.weeks.slice(0, w2).filter(w => w.n >= 1 && !isDeload(w)).map(w => w.weekly_km))
    const anchor = Math.round(best2 * 1.35)
    const ramp = (a: number, b: number) => {
      const p2 = structuredClone(plan); p2.weeks[w2].weekly_km = a; p2.weeks[w2 + 1].weekly_km = b
      return gateViolations(p2, founder, 'saved').filter(x => x.code === 'INV-PLAN-DELOAD-RETURN-RAMP').map(x => x.week)
    }
    expect(ramp(Math.round(anchor / 1.1), anchor)).toEqual([])
    expect(ramp(best2, anchor)).toEqual([])
    // Not judged for an injury history: §2 Am. 3 and ADR-022 govern that return.
    const injured = { ...founder, injury_history: ['knee'] } as GeneratorInput
    expect(gateViolations(bumped, injured, 'saved').filter(x => x.code === 'INV-PLAN-DELOAD-RETURN-RAMP')).toEqual([])
  })
})

describe('§7 tie-break in §6 Am. 2\'s taper trim (DELOAD-SECOND-STEP-01)', () => {
  it('trims the easy run nearest the long run first when two are equal', () => {
    const q = (km: number) => ({ type: 'quality', label: 'Tempo', distance_km: km, duration_mins: km * 5 } as Session)
    // fri comes first in the object, two days from sun; mon is one day after it.
    const weeks = [
      week(1, { sun: long(16), fri: easy(9), wed: q(8), mon: easy(9) }, { phase: 'peak' }),
      week(2, { sun: long(12), fri: easy(9), wed: q(6), mon: easy(9) }, { phase: 'taper' }),
    ]
    applyTaperDeliveredDepth(weeks, pace, 42, 21.1, { long: 5, easy: 4 } as Parameters<typeof applyTaperDeliveredDepth>[4])
    expect(weeks[1].sessions.fri!.distance_km).toBe(9)
    expect(weeks[1].sessions.mon!.distance_km).toBeLessThan(9)
  })
})


describe('§45 after a deload and against the hold forecast (FOUNDER-PLAN-REVIEW-02)', () => {
  const floors = { long: 5, easy: 4 } as Parameters<typeof applyLongRunProgressionCap>[2]
  it('F2: the week after a deload may return to the pre-deload long run, not just the deload plus one step', () => {
    const weeks = [
      week(1, { tue: easy(8), thu: easy(8), sun: long(23) }),
      week(2, { tue: easy(6), thu: easy(6), sun: long(15.5) }, { type: 'deload' }),
      // The plan asks for MORE than the run before the deload: the founder's week 8 asked for 28.5.
      week(3, { tue: easy(8), thu: easy(8), sun: long(28.5) }),
    ]
    applyLongRunProgressionCap(weeks, pace, floors, () => Infinity)
    // Back to 23, not clamped to 15.5 + 5 = 20.5, and no further: growth resumes the week after.
    expect(weeks[2].sessions.sun!.distance_km).toBe(23)
  })
  it('F2 is for a deload only: after a plain shorter week the step is measured from that week', () => {
    const weeks = [
      week(1, { tue: easy(8), thu: easy(8), sun: long(23) }),
      week(2, { tue: easy(8), thu: easy(8), sun: long(15.5) }),
      week(3, { tue: easy(8), thu: easy(8), sun: long(30) }),
    ]
    applyLongRunProgressionCap(weeks, pace, floors, () => Infinity)
    // 15.5 + §45's 5 km step, not the 23 km before the dip.
    expect(weeks[2].sessions.sun!.distance_km).toBe(20.5)
  })
  it('F1: growth is measured from the held run when the forecast is given, and re-capped when the hold falls short', () => {
    const build = () => [
      week(1, { tue: easy(10), thu: easy(10), sun: long(12) }),
      week(2, { tue: easy(10), thu: easy(10), sun: long(20.5) }),
    ]
    const withForecast = build()
    applyLongRunProgressionCap(withForecast, pace, floors, () => Infinity, new Map([[1, 18]]))
    expect(withForecast[1].sessions.sun!.distance_km).toBe(20.5)
    // The final pass buildPlan runs after the real hold reads the DELIVERED week: had the hold not lifted week 1,
    // the same 20.5 km is cut back to §45's step from 12 km.
    applyLongRunProgressionCap(withForecast, pace, floors, () => Infinity)
    expect(withForecast[1].sessions.sun!.distance_km).toBeLessThan(20.5)
  })
})
