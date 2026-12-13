// ACHILLES-QUALITY-ONSET-01 — §89 Am. 2: the first quality week of an achilles history pays with the long run's
// growth, not the easy runs. Unit arms on the hold, a plan-level arm on the comeback-week bound, and the scope.
import { describe, it, expect } from 'vitest'
import { holdTendonOnsetLongRun } from './tendonOnset'
import { hasTendonOnsetHistory } from '@/lib/plan/injuryScope'
import { COHORT_PLAN_START } from '@/lib/plan/cohortGrid'
import { generateRulePlan } from '@/lib/engine'
import { gateViolations } from '@/lib/engine/gate'
import { isLongRun, isQualitySession } from '@/lib/plan/sessionRole'
import type { GeneratorInput, Plan, Session, Week } from '@/types/plan'
import type { PaceGuide } from '@/lib/plan/paceBands'

const pace = { minPerKmEasy: 6 } as PaceGuide
const floors = { easy: 3, long: 5 } as never
const run = (km: number, extra: Partial<Session> = {}): Session =>
  ({ type: 'easy', label: 'Easy', distance_km: km, duration_mins: km * 6, ...extra }) as Session
const long = (km: number) => run(km, { role: 'long_run', label: 'Long run' } as Partial<Session>)
const quality = (km: number) => ({ type: 'quality', label: 'Tempo', distance_km: km, duration_mins: km * 5 }) as Session
const week = (n: number, sessions: Week['sessions'], type: Week['type'] = 'normal'): Week =>
  ({ n, type, phase: 'build', sessions, weekly_km: 0 }) as Week

describe('ACHILLES-QUALITY-ONSET-01 — scope', () => {
  it('achilles, in any spelling the wizard sends, and nothing else', () => {
    expect(hasTendonOnsetHistory(['Achilles'])).toBe(true)
    expect(hasTendonOnsetHistory(['achilles tendinopathy', 'knee'])).toBe(true)
    // Sims' dissent is recorded, not built: plantar was not measured, so it is out of scope.
    expect(hasTendonOnsetHistory(['plantar fasciitis'])).toBe(false)
    expect(hasTendonOnsetHistory([])).toBe(false)
    expect(hasTendonOnsetHistory(undefined)).toBe(false)
  })
})

describe('ACHILLES-QUALITY-ONSET-01 — holdTendonOnsetLongRun', () => {
  it('holds the onset long run to the last LOADING week, skipping a deload between them', () => {
    const weeks = [
      week(1, { sun: long(10), tue: run(7), thu: run(7) }),
      week(2, { sun: long(8), tue: run(6), thu: run(6) }, 'deload'),
      week(3, { sun: long(12), tue: quality(7), thu: run(9) }),
    ]
    expect(holdTendonOnsetLongRun(weeks, pace, floors)).toEqual({ week: 3, held: true })
    expect(weeks[2].sessions.sun!.distance_km).toBe(10)
    expect(weeks[2].sessions.sun!.duration_mins).toBe(60)
    // §9 against the HELD long run: 10 / 1.25 = 8, so the 9 km easy run comes down with it.
    expect(weeks[2].sessions.thu!.distance_km).toBe(8)
    expect(weeks[2].weekly_km).toBe(25)
  })

  it('leaves an onset long run that did not grow alone', () => {
    const weeks = [week(1, { sun: long(10), tue: run(7) }), week(2, { sun: long(10), tue: quality(7), thu: run(7) })]
    expect(holdTendonOnsetLongRun(weeks, pace, floors)).toEqual({ week: 2, held: false })
    expect(weeks[1].sessions.sun!.distance_km).toBe(10)
    expect(weeks[1].sessions.thu!.distance_km).toBe(7)
  })

  it('a minutes-built plan: the long run and the easy runs are held in minutes', () => {
    const mins = (m: number, extra: Partial<Session> = {}) =>
      ({ type: 'easy', label: 'Easy', distance_km: null, duration_mins: m, ...extra }) as unknown as Session
    const weeks = [
      week(1, { sun: mins(43, { role: 'long_run' } as Partial<Session>), wed: mins(34), fri: mins(34) }),
      week(2, { sun: mins(52, { role: 'long_run' } as Partial<Session>), wed: quality(6), fri: mins(42) }),
    ]
    expect(holdTendonOnsetLongRun(weeks, pace, floors)).toEqual({ week: 2, held: true })
    expect(weeks[1].sessions.sun!.duration_mins).toBe(43)
    // §9 Am. 2 in minutes: 43 / 1.25 = 34.4, so the 42-minute easy run comes down to 34.
    expect(weeks[1].sessions.fri!.duration_mins).toBe(34)
  })

  it('a PEAK-phase onset week is left to §47', () => {
    const weeks = [week(1, { sun: long(10), tue: run(7) }), week(2, { sun: long(12), tue: quality(7), thu: run(7) })]
    weeks[1].phase = 'peak'
    expect(holdTendonOnsetLongRun(weeks, pace, floors)).toEqual({ week: 2, held: false })
    expect(weeks[1].sessions.sun!.distance_km).toBe(12)
  })

  it('no quality week, or quality from week one: nothing to hold', () => {
    expect(holdTendonOnsetLongRun([week(1, { sun: long(10) }), week(2, { sun: long(12) })], pace, floors)).toBeNull()
    expect(holdTendonOnsetLongRun([week(1, { sun: long(10), tue: quality(6) })], pace, floors)).toBeNull()
  })
})

// A real runner (targetedGridCore row 1568, inlined): their onset week is the comeback after a deload. Before §89 Am. 2
// it came back at 27 km against 26 the week before the deload (INV-PLAN-BOUNCEBACK-BOUNDED); the bound trims its easy
// runs one step (6 to 5.5 km), the tolerance INV-PLAN-TENDON-ONSET-EASY-HELD allows. Of 512 achilles plans the bound
// fires on, 128 resolve like this and 384 are reduced but stay over, every one of them over before the change.
const COMEBACK: GeneratorInput = {
  athlete_name: 'Athlete', age: 40, race_name: 'Test', primary_metric: 'distance', plan_start: '2026-04-27',
  race_distance_km: 10, race_date: '2026-07-19', goal: 'finish', resting_hr: 55, max_hr: 184, current_weekly_km: 30,
  longest_recent_run_km: 12, recent_quality_training: 'occasional', hard_session_relationship: 'neutral',
  training_age: '6-18mo', days_available: 4, days_cannot_train: [], injury_history: ['Achilles'],
  weeks_at_current_volume: 1,
} as GeneratorInput

const onsetOf = (p: Plan) => {
  const ws = p.weeks.filter(w => w.n >= 1 && w.type !== 'race')
  const dl = (w: Week) => w.type === 'deload' || w.badge === 'deload'
  const i = ws.findIndex(w => !dl(w) && Object.values(w.sessions).some(s => !!s && isQualitySession(s)))
  let j = i - 1
  while (dl(ws[j])) j--
  const lr = (w: Week) => Object.values(w.sessions).find(s => !!s && isLongRun(s))?.distance_km ?? 0
  return { onset: ws[i], prev: ws[j], afterDeload: dl(ws[i - 1]), longOnset: lr(ws[i]), longPrev: lr(ws[j]) }
}

describe('ACHILLES-QUALITY-ONSET-01 — a plan whose onset week is the comeback from a deload', () => {
  const plan = generateRulePlan(COMEBACK, 'paid', COHORT_PLAN_START)
  const o = onsetOf(plan)

  it('holds the long run, and bounds the comeback week to the week before the deload', () => {
    expect(o.afterDeload, 'the fixture must still reach the comeback case').toBe(true)
    expect(o.longOnset).toBeLessThanOrEqual(o.longPrev)
    expect(o.onset.weekly_km).toBeLessThanOrEqual(o.prev.weekly_km)
    const adj = (plan.meta.rule_adjustments ?? []).map(a => a.rule)
    expect(adj).toContain('tendon-onset-bounce-bound')
  })

  it('the gate passes it: no tendon finding, no bounceback at the onset week', () => {
    const v = gateViolations(plan, COMEBACK, 'saved')
    expect(v.filter(x => x.code === 'INV-PLAN-TENDON-ONSET-EASY-HELD')).toEqual([])
    expect(v.filter(x => x.code === 'INV-PLAN-BOUNCEBACK-BOUNDED' && x.week === o.onset.n)).toEqual([])
  })

  it('out of scope, the same runner is not held (plantar is not achilles)', () => {
    const p = generateRulePlan({ ...COMEBACK, injury_history: ['plantar fasciitis'] }, 'paid', COHORT_PLAN_START)
    expect((p.meta.rule_adjustments ?? []).map(a => a.rule)).not.toContain('tendon-onset-bounce-bound')
  })
})
