// §3 Amendment 3 (DELOAD-LR-CUT-YIELD-01) — a recovery week's cut comes from its easy runs, not its long run.
import { describe, it, expect } from 'vitest'
import { applyDeloadEasyTrim } from './deloadEasyTrim'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { gateViolations } from '@/lib/engine/gate'
import { cohortGrid, COHORT_PLAN_START } from '@/lib/plan/cohortGrid'
import { isLongRun } from '@/lib/plan/sessionRole'
import { sessionKmSelfPaced } from '@/lib/plan/sessionDistance'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { GeneratorInput, Plan, Session, Week } from '@/types/plan'

const pace = { minPerKmEasy: 6 } as PaceGuide
const RULE = 'INV-PLAN-DELOAD-EASY-YIELDS'
const DAYS = ['mon', 'wed', 'fri', 'sat'] as const
const week = (n: number, type: 'normal' | 'deload' | 'race', easy: number[], long: number, mins = false): Week => {
  const s = (km: number, extra = {}) => ({ type: 'easy', distance_km: mins ? null : km, duration_mins: km * 6, ...extra })
  const sessions: Record<string, unknown> = Object.fromEntries(easy.map((km, i) => [DAYS[i], s(km)]))
  if (long) sessions.sun = s(long, { role: 'long_run' })
  return { n, type, phase: 'build', weekly_km: easy.reduce((a, b) => a + b, long), sessions } as unknown as Week
}
const kmOf = (s: Session) => s.distance_km ?? (s.duration_mins ?? 0) / 6
const easyOf = (w: Week) => Object.values(w.sessions).filter((s): s is Session => !!s && !isLongRun(s)).map(kmOf)
const longOf = (w: Week) => kmOf(Object.values(w.sessions).find(s => s && isLongRun(s))!)
const total = (w: Week) => easyOf(w).reduce((a, b) => a + b, 0) + longOf(w)
const run = (weeks: Week[], injured = false, floor = 4) => { applyDeloadEasyTrim(weeks, pace, floor, injured); return weeks }

describe('§3 Am. 3 — applyDeloadEasyTrim', () => {
  it('🔴 cuts the week as hard as the long run was cut, and leaves the long run alone', () => {
    // 50 km with a 20 km long run; the long run steps back 20% to 16 and the easy runs did not move.
    const [, w] = run([week(1, 'normal', [10, 10, 10], 20), week(2, 'deload', [10, 10, 10], 16)])
    expect(longOf(w!)).toBe(16)
    expect(total(w!)).toBe(40)            // 80% of 50: the long run's own cut
    expect(w!.weekly_km).toBe(40)
  })
  it('never cuts past §3\'s 70%, however hard the long run was cut', () => {
    const [, w] = run([week(1, 'normal', [10, 10, 10], 20), week(2, 'deload', [10, 10, 10], 8)])
    expect(total(w!)).toBe(35)
  })
  it('🔴 a long run that was not cut still leaves a week at most 85%', () => {
    const [, w] = run([week(1, 'normal', [10, 10, 10], 20), week(2, 'deload', [10, 10, 10], 20)])
    expect(longOf(w!)).toBe(20)
    expect(total(w!)).toBe(50 * GENERATION_CONFIG.RECOVERY_WEEK_MAX_VOLUME_PCT / 100)
  })
  it('a §12-capped injury stops at its own 85%', () => {
    const [, w] = run([week(1, 'normal', [10, 10, 10], 20), week(2, 'deload', [10, 10, 10], 8)], true)
    expect(total(w!)).toBe(38)            // nothing to trim: 38 is already under 42.5
  })
  it('🔴 trims a run anchored in minutes too', () => {
    const [, w] = run([week(1, 'normal', [10, 10, 10], 20, true), week(2, 'deload', [10, 10, 10], 16, true)])
    expect(total(w!)).toBe(40)
    expect(Object.values(w!.sessions).every(s => s!.distance_km == null)).toBe(true)
  })
  it('respects the easy floor and §52\'s 60% share', () => {
    const [, atFloor] = run([week(1, 'normal', [5, 5, 5], 20), week(2, 'deload', [5, 5, 5], 10)])
    expect(Math.min(...easyOf(atFloor!))).toBeGreaterThanOrEqual(4)
    const [, share] = run([week(1, 'normal', [8, 8], 24), week(2, 'deload', [8, 8], 20)], false, 2)
    expect(longOf(share!) / share!.weekly_km).toBeLessThanOrEqual(GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY / 100 + 1e-9)
  })
  it('leaves loading weeks, a deload after a deload, and foundation weeks alone', () => {
    const before = [week(0, 'normal', [10, 10], 20), week(1, 'deload', [10, 10], 10), week(2, 'deload', [10, 10], 10), week(3, 'normal', [10, 10], 5)]
    expect(run(structuredClone(before))).toEqual(before)
  })
})

describe('§3 Am. 3 — on generated plans', () => {
  const plans = (cohortGrid() as GeneratorInput[]).filter((_, k) => k % 97 === 0).flatMap(i => {
    try { return [{ i, p: generateRulePlan(i, 'trial', COHORT_PLAN_START, undefined, COHORT_PLAN_START) as Plan }] } catch { return [] }
  })
  it('🔴 no generated recovery week is held up by easy runs that had room', () => {
    expect(plans.length).toBeGreaterThan(300)
    expect(plans.flatMap(({ i, p }) => gateViolations(p, i, 'saved').filter(v => v.code === RULE))).toEqual([])
  })
  it('🔴 the check fires when the easy runs are put back', () => {
    const fired = plans.filter(({ i, p }) => {
      const q = structuredClone(p)
      q.weeks.forEach((w, k) => {
        if (w.type !== 'deload' || !k) return
        for (const s of Object.values(w.sessions)) if (s?.type === 'easy' && !isLongRun(s) && (sessionKmSelfPaced(s) ?? 0) > 0) {
          if (s.distance_km != null) s.distance_km += 6; else s.duration_mins! += 36
        }
      })
      return gateViolations(q, i, 'saved').some(v => v.code === RULE)
    })
    expect(fired.length / plans.length).toBeGreaterThan(0.8)
  })
})
