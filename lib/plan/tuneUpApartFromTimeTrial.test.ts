// §32 Amendment 2 (Coaching Board 2026-12-05, TUNE-UP-BESIDE-TT-01): the optional tune-up race is never offered
// within a week of a placed §78 time trial. 📐 Before: 46 of 663 golden plans (45 of them the week BEFORE a trial).
//
// The generated case holds the producer; the hand-moved and hand-built cases hold both checkers' arms, which no
// corpus reaches on its own once the producer is right.
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from './ruleEngine'

import { PREDICATES } from '@/lib/engine/verifier/verifyPlan'
import { GENERATION_CONFIG } from './generationConfig'
import { isTimeTrial } from './sessionRole'
import type { GeneratorInput, Plan, Week } from '@/types/plan'
import { gateViolations } from '@/lib/engine/gate'
import { buildRunnerProfile, factsFromInput } from '@/lib/engine/profile/buildRunnerProfile'

const add = (iso: string, d: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + d * 864e5).toISOString().slice(0, 10)
const PS = add(new Date().toISOString().slice(0, 10), 7 - new Date().getUTCDay() + 1)
// A golden-corpus runner whose tune-up used to land the week before the week-8 trial.
const INPUT = {
  race_date: add(PS, 12 * 7 - 2), race_distance_km: 5, goal: 'finish', age: 44, current_weekly_km: 155,
  longest_recent_run_km: 28, days_available: 3, resting_hr: 60, max_hr: 178, max_hr_source: 'user_confirmed',
  training_age: '5yr+', recent_quality_training: 'none', user_declared_level: 'intermediate',
  preferred_long_run_day: 'sat', days_cannot_train: ['monday', 'thursday', 'friday', 'sunday'],
  max_weekday_mins: 30, injury_history: ['achilles', 'back', 'hip', 'shin splints'],
} as unknown as GeneratorInput

const ttWeeks = (p: Plan) => p.weeks.filter(w => w.n > 0 && w.type !== 'race'
  && Object.values(w.sessions).some(s => !!s && isTimeTrial(s))).map(w => w.n)
const tuneUp = (p: Plan) => p.weeks.filter(w => !!w.tune_up_callout).map(w => w.n)
const validateFlags = (p: Plan) => gateViolations(p, INPUT, 'saved').filter(v => v.code === 'INV-PLAN-TUNE-UP-CALLOUT')
// §32 Am. 1 reads the ramp checks' own findings, so the predicate needs the runner it judges.
const verifierFlags = (p: Plan) => PREDICATES['INV-PLAN-TUNE-UP-CALLOUT']!(p,
  { input: INPUT, profile: buildRunnerProfile(factsFromInput(INPUT), { asOf: PS, timezone: null }) })
const gap = GENERATION_CONFIG.TUNE_UP_MIN_WEEKS_FROM_TIME_TRIAL

describe('§32 Am. 2 — the tune-up is never beside a time trial', () => {
  const plan = generateRulePlan(INPUT, 'free', PS) as Plan

  it('the producer offers it on a build week at least TUNE_UP_MIN_WEEKS_FROM_TIME_TRIAL from every trial', () => {
    expect(ttWeeks(plan).length).toBeGreaterThan(0)
    expect(tuneUp(plan)).toHaveLength(1)
    const [n] = tuneUp(plan)
    expect(plan.weeks.find(w => w.n === n)!.phase).toBe('build')
    for (const t of ttWeeks(plan)) expect(Math.abs(t - n)).toBeGreaterThanOrEqual(gap)
    expect(validateFlags(plan)).toEqual([])
    expect(verifierFlags(plan)).toEqual([])
  })

  it('🔴 both checkers flag a callout moved next to a trial', () => {
    const moved = structuredClone(plan)
    for (const w of moved.weeks) delete w.tune_up_callout
    const t = ttWeeks(moved).find(x => moved.weeks.some(w => w.n === x - 1 && w.phase === 'build'))!
    moved.weeks.find(w => w.n === t - 1)!.tune_up_callout = 'Optional: drop a parkrun PB.'
    expect(validateFlags(moved).map(v => v.week)).toEqual([t - 1])
    expect(verifierFlags(moved).map(f => f.week)).toEqual([t - 1])
  })

  it('no callout is right where every build week is a deload or beside a trial, and wrong where one is free', () => {
    const wk = (n: number, phase: Week['phase'], o: Partial<Week> = {}): Week =>
      ({ n, phase, type: 'normal', label: '', theme: '', weekly_km: 30, long_run_hrs: null, sessions: {}, ...o } as unknown as Week)
    const trial = { sessions: { tue: { id: 'tt', type: 'hard', label: '5K time trial', distance_km: 5 } } } as Partial<Week>
    const weeks = [wk(1, 'base'), wk(2, 'base'), wk(3, 'base', { type: 'deload', ...trial }), wk(4, 'build'),
      wk(5, 'build', { type: 'deload', ...trial }), wk(6, 'build'), wk(7, 'build', { type: 'deload', ...trial }),
      wk(8, 'peak'), wk(9, 'peak'), wk(10, 'taper'), wk(11, 'taper', { type: 'race' })]
    const none = { weeks, meta: {} } as unknown as Plan
    expect(verifierFlags(none)).toEqual([])
    const free = structuredClone(none)
    free.weeks[6] = wk(7, 'build')  // week 7 is no longer a trial week, so 6 and 7 are free of 5
    free.weeks.splice(7, 0, wk(8, 'build')); free.weeks.forEach((w, i) => { w.n = i + 1 })
    expect(verifierFlags(free).map(f => f.detail)).toEqual(['no tune-up callout'])
  })
})
