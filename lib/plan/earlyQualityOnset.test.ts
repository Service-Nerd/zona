import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { generateRulePlan } from './ruleEngine'

import { GENERATION_CONFIG } from './generationConfig'
import type { GeneratorInput, Plan } from '@/types/plan'
import { gateViolations } from '@/lib/engine/gate'

/**
 * §89 — experience-gated quality onset.
 *
 * A demonstrably-ready runner (experienced intensity + real base + deep training
 * age + `recent_quality_training: 'regular'` + NOT returning/fresh/injured) gets a
 * SHORTER (still all-easy) base so quality starts ~2 weeks sooner. Everyone else is
 * untouched. The gate is safety-critical: it must NOT reach the less-experienced or
 * the injured, per the founding requirement "don't create injuries."
 *
 * Board: §89, 2026-09-06 — CORRECT WITH AMENDMENT (injury veto, volume floor, 2-week
 * base floor, no added tonnage, intensity-only re-entry relaxation).
 */

const FROZEN_NOW = new Date('2026-04-20T09:00:00Z')
const START = '2026-04-27'
const race = (wk: number) => { const d = new Date(2026, 3, 27); d.setDate(d.getDate() + wk * 7); return d.toISOString().slice(0, 10) }

const base10k = (o: Partial<GeneratorInput>): GeneratorInput => ({
  race_date: race(12), race_distance_km: 10, goal: 'time_target', target_time: '0:45:00',
  current_weekly_km: 30, longest_recent_run_km: 10, days_available: 4, age: 40,
  resting_hr: 50, max_hr: 186, preferred_long_run_day: 'sun', ...o,
} as GeneratorInput)

// The example runner: 30km/wk, longest 10km, experienced declaration, deep age.
const READY = base10k({ training_age: '5yr+', user_declared_level: 'experienced', recent_quality_training: 'regular' })

const baseWeeks = (p: Plan) => p.weeks.filter(w => w.n >= 1 && w.phase === 'base').length
// §91 — the all-easy on-ramp as the runner experiences it: base weeks plus the
// §57 foundation weeks that will be prepended in front of week 1.
const onRamp = (p: Plan) => baseWeeks(p) + (p.meta.foundation_weeks_planned ?? 0)
const firstQualityWeek = (p: Plan) => {
  for (const w of p.weeks) if (Object.values(w.sessions).some(s => s?.type === 'quality')) return w.n
  return 0
}

beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(FROZEN_NOW) })
afterAll(() => { vi.useRealTimers() })

describe('§89 — the gate FIRES for a demonstrably-ready runner', () => {
  it('shortens the base and starts quality sooner, and stamps meta', () => {
    const p = generateRulePlan(READY, 'paid', START)
    expect(p.meta.early_quality_onset, 'ready runner should get early onset').toBe(true)
    // §91 — the floor is on the ON-RAMP (base + foundation), not on base alone.
    // This assertion used to read `baseWeeks(p) === MIN_BASE_WEEKS_FLOOR`, which
    // was the right check while foundation weeks were invisible to computePhases
    // and WRONG afterwards: it would have forced two base weeks on top of a
    // foundation block that already delivers the same all-easy running, which is
    // the double-count §91 exists to remove.
    // §97 — the gated cohort's floor is MIN_ONRAMP_WEEKS_GATED (1), not the
    // general MIN_BASE_WEEKS_FLOOR (2). Seiler accepts one week for a runner
    // whose gate requires `recent_quality_training: 'regular'`; he refuses
    // zero, which is why the constant is a floor and not a deletion.
    expect(onRamp(p), 'on-ramp (base + foundation) sits at the gated floor')
      .toBe(GENERATION_CONFIG.MIN_ONRAMP_WEEKS_GATED)
    // The control: the same runner WITHOUT the signal keeps the full base.
    const control = generateRulePlan(base10k({ training_age: '5yr+', user_declared_level: 'experienced' }), 'paid', START)
    expect(control.meta.early_quality_onset).toBeFalsy()
    expect(firstQualityWeek(p), 'quality lands sooner than the control').toBeLessThan(firstQualityWeek(control))
  })

  it('does not inflate tonnage — peak stays at the structural target, reached later', () => {
    // §79/§89's hinge: agency moves TIMING, never the tonnage CEILING. A shorter
    // base gives the ramp more build weeks, so the delivered peak reaches the
    // (unchanged, structure-set) target slightly more fully — but never materially
    // above the control, and the volume peak lands NO EARLIER than the intensity
    // onset, so intensity is not pulling volume forward (Sims's condition).
    const peak = (p: Plan) => Math.max(...p.weeks.filter(w => w.type !== 'deload' && w.type !== 'race' && w.n >= 1).map(w => w.weekly_km))
    const peakWeek = (p: Plan) => p.weeks.filter(w => w.type !== 'deload' && w.type !== 'race' && w.n >= 1).reduce((best, w) => w.weekly_km > best.weekly_km ? w : best).n
    const ready = generateRulePlan(READY, 'paid', START)
    const control = generateRulePlan(base10k({ training_age: '5yr+', user_declared_level: 'experienced' }), 'paid', START)
    // Not materially higher — a gentler ramp to the same ceiling, not a raised ceiling.
    expect(peak(ready)).toBeLessThanOrEqual(Math.round(peak(control) * 1.08))
    // Volume peak is not earlier than the first quality (intensity not pulling volume forward).
    const firstQ = firstQualityWeek(ready)
    expect(peakWeek(ready)).toBeGreaterThan(firstQ)
  })
})

describe('§89 — the gate stays SHUT for everyone it must protect', () => {
  const shut = (label: string, input: GeneratorInput) => it(`no early onset: ${label}`, () => {
    const p = generateRulePlan(input, 'paid', START)
    expect(p.meta.early_quality_onset, `${label} must not get early onset`).toBeFalsy()
    expect(gateViolations(p, input, 'saved').filter(v => v.severity === 'error')).toHaveLength(0)
  })

  // Signal present, but a disqualifier on each.
  shut('injured (absolute veto)',       base10k({ training_age: '5yr+', user_declared_level: 'experienced', recent_quality_training: 'regular', injury_history: ['knee'] }))
  shut('beginner declaration',          base10k({ fitness_level: 'beginner', recent_quality_training: 'regular' }))
  shut('signal only "occasional"',      base10k({ training_age: '5yr+', user_declared_level: 'experienced', recent_quality_training: 'occasional' }))
  shut('no deep training age',          base10k({ training_age: '6-18mo', user_declared_level: 'experienced', recent_quality_training: 'regular' }))
  // A returning runner (low volume) with the signal: base is NOT shortened (they
  // have no current base), but Lever A shortens the intensity re-entry.
  it('returning runner: base kept, but intensity re-entry relaxed', () => {
    const input = base10k({ current_weekly_km: 15, longest_recent_run_km: 12, race_date: race(14), fitness_level: 'experienced', training_age: '5yr+', recent_quality_training: 'regular' })
    const p = generateRulePlan(input, 'paid', START)
    expect(p.meta.early_quality_onset, 'returner has no current base — no early onset').toBeFalsy()
    expect(p.meta.intensity_reentry_active).toBe(true)
    expect(p.meta.intensity_reentry_weeks, 'intensity re-entry shortened, not zeroed')
      .toBe(GENERATION_CONFIG.REENTRY_WEEKS_TISSUE_READY)
    // Same returner WITHOUT the signal keeps the full re-entry.
    const noSignal = generateRulePlan(base10k({ current_weekly_km: 15, longest_recent_run_km: 12, race_date: race(14), fitness_level: 'experienced', training_age: '5yr+' }), 'paid', START)
    expect(noSignal.meta.intensity_reentry_weeks).toBe(GENERATION_CONFIG.RETURNING_RUNNER_INTENSITY_REENTRY_WEEKS)
  })
})

describe('§89 — INV-PLAN-EARLY-ONSET-GATED rejects a forged plan', () => {
  it('an early-onset flag on an injured runner is a hard violation', () => {
    // The real assertion: if the gate were ever bypassed and early onset reached an
    // injured runner, the invariant must catch it. Forge the meta the engine refuses
    // to produce and confirm validation rejects it.
    const input = base10k({ training_age: '5yr+', user_declared_level: 'experienced', recent_quality_training: 'regular', injury_history: ['knee'] })
    const p = generateRulePlan(input, 'paid', START)
    const forged = structuredClone(p)
    forged.meta.early_quality_onset = true
    const found = gateViolations(forged, input, 'saved').filter(v => v.code === 'INV-PLAN-EARLY-ONSET-GATED')
    expect(found.length, 'injured + early onset must be rejected').toBeGreaterThan(0)
    expect(found[0].severity).toBe('error')
  })
})

describe('§97 Amendment 1 — early onset must not blow the §1 ceiling on low-day plans (INTENSITY-3DAY-01)', () => {
  // DETERMINISTIC by design. The live P1 that motivated this reached production
  // precisely because the property sweep samples axes independently at random and
  // never crossed `days_available: 3` with the full §89 gate. A random grid could
  // not be trusted to reproduce it, so the guard is pinned here as fixed cells.
  //
  // Each cell is a runner who PASSES the §89 gate (experienced + 5yr+ + regular
  // quality, no injury) at a distance in ONSET_SHORT_ONRAMP_DISTANCES, on a day
  // count small enough that `ceiling × days < 1`. Before the fix these delivered
  // 27.3% (10K@3d) and 21.2% (HM@4d) quality against 25% / 20% ceilings.
  const breachingCells: Array<{ label: string; input: GeneratorInput }> = [
    { label: '10K @ 3 days, time_target', input: base10k({ training_age: '5yr+', user_declared_level: 'experienced', recent_quality_training: 'regular', days_available: 3 }) },
    { label: '10K @ 3 days, finish',      input: base10k({ training_age: '5yr+', user_declared_level: 'experienced', recent_quality_training: 'regular', days_available: 3, goal: 'finish', target_time: undefined }) },
    { label: '5K @ 3 days, time_target',  input: base10k({ race_distance_km: 5, target_time: '0:22:00', training_age: '5yr+', user_declared_level: 'experienced', recent_quality_training: 'regular', days_available: 3 }) },
    { label: 'HM @ 4 days, time_target',  input: base10k({ race_distance_km: 21.1, target_time: '1:45:00', current_weekly_km: 45, longest_recent_run_km: 18, race_date: race(14), training_age: '5yr+', user_declared_level: 'experienced', recent_quality_training: 'regular', days_available: 4 }) },
  ]

  for (const { label, input } of breachingCells) {
    it(`${label}: no INV-PLAN-INTENSITY-DISTRIBUTION violation`, () => {
      const p = generateRulePlan(input, 'paid', START)
      const found = gateViolations(p, input, 'saved').filter(v => v.code === 'INV-PLAN-INTENSITY-DISTRIBUTION')
      expect(found, `§1 ceiling breached: ${found[0]?.message ?? ''}`).toHaveLength(0)
    })
  }

  it('the fix trims §89, it does not delete it — experienced still out-scores intermediate on 3 days', () => {
    const quality = (i: GeneratorInput) =>
      generateRulePlan(i, 'paid', START).weeks
        .reduce((n, w) => n + Object.values(w.sessions).filter(s => s?.type === 'quality').length, 0)
    const gate = { training_age: '5yr+' as const, recent_quality_training: 'regular' as const, days_available: 3 }
    const exp = quality(base10k({ ...gate, user_declared_level: 'experienced' }))
    const inter = quality(base10k({ ...gate, user_declared_level: 'intermediate' }))
    expect(exp, 'early onset still yields more quality, just bounded by §1').toBeGreaterThan(inter)
  })
})
