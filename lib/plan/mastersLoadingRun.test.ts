// §3 Am. 2 (COACH-READ-1027-FOLLOWUPS-01 claim 7) — a masters plan's peak exemption from the cadence is bounded.
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from './ruleEngine'
import { gateViolations } from '@/lib/engine/gate'
import { boundMastersLoadingRun } from './deloadCadence'
import { GENERATION_CONFIG } from './generationConfig'
import type { GeneratorInput, GeneratorPhase, Plan } from '@/types/plan'

const CODE = 'INV-PLAN-MASTERS-LOADING-RUN-BOUNDED'
const MAX = GENERATION_CONFIG.MASTERS_MAX_LOADING_RUN_WEEKS
const START = '2026-04-27'
// A measured case (cohortGrid every 3rd row, index 8557): before the bound its peak ran 7 loading weeks in a row.
const hm52 = {
  athlete_name: 'Athlete', age: 52, race_name: 'Test', primary_metric: 'distance', plan_start: '2026-04-27',
  race_distance_km: 21.1, race_date: '2026-08-16', goal: 'finish', resting_hr: 55, max_hr: 184, current_weekly_km: 35,
  longest_recent_run_km: 14, user_declared_level: 'experienced', recent_quality_training: 'regular',
  hard_session_relationship: 'neutral', injury_history: [], max_weekday_mins: 30, training_age: '5yr+',
  days_available: 5, days_cannot_train: ['tuesday'],
} as unknown as GeneratorInput
const longestRun = (p: Plan) => {
  let run = 0, L = 0
  for (const w of p.weeks.filter(x => x.n >= 1)) { run = w.type !== 'deload' && w.type !== 'race' && w.phase !== 'taper' ? run + 1 : 0; L = Math.max(L, run) }
  return L
}

describe('§3 Am. 2 — the masters loading run is bounded', () => {
  it('the producer adds a deload only past the bound, and only at peak position >= 3', () => {
    const phases: GeneratorPhase[] = ['build', 'build', 'build', 'peak', 'peak', 'peak', 'peak', 'peak', 'taper']
    const phase = (n: number) => phases[n - 1]!
    // Run before peak: weeks 1–3 (3), so peak 1 → 4, peak 2 → 5, peak 3 would be 6: deload there (position 3).
    expect(Array.from(boundMastersLoadingRun(new Set(), 9, phase))).toEqual([6])
    // A deload at week 3 resets the run: peaks 4–8 reach 5, never 6, so nothing is added.
    expect(Array.from(boundMastersLoadingRun(new Set([3]), 9, phase))).toEqual([3])
  })
  it('never the last peak week (the taper anchor): it places one slot early instead', () => {
    // Build 2 + peak 4: the run reaches 5 at peak 3 and would hit 6 at peak 4, the week before the taper.
    const phases: GeneratorPhase[] = ['build', 'build', 'peak', 'peak', 'peak', 'peak', 'taper']
    expect(Array.from(boundMastersLoadingRun(new Set(), 7, n => phases[n - 1]!))).toEqual([5])
  })
  it('🔴 a generated masters plan never exceeds the bound, and the check is silent on it', () => {
    const p = generateRulePlan(hm52, 'trial', START, undefined, START) as Plan
    expect(longestRun(p)).toBeLessThanOrEqual(MAX)
    expect(gateViolations(p, hm52, 'saved').some(v => v.code === CODE)).toBe(false)
  })
  it('🔴 the check fires when a peak deload is removed past the bound', () => {
    const p = structuredClone(generateRulePlan(hm52, 'trial', START, undefined, START) as Plan)
    for (const w of p.weeks) if (w.type === 'deload') w.type = 'normal' as typeof w.type
    expect(longestRun(p)).toBeGreaterThan(MAX)
    expect(gateViolations(p, hm52, 'saved').some(v => v.code === CODE)).toBe(true)
  })
  it('a runner under the masters threshold is not judged by it', () => {
    const p = structuredClone(generateRulePlan({ ...hm52, age: 30 }, 'trial', START, undefined, START) as Plan)
    for (const w of p.weeks) if (w.type === 'deload') w.type = 'normal' as typeof w.type
    expect(gateViolations(p, { ...hm52, age: 30 }, 'saved').some(v => v.code === CODE)).toBe(false)
  })
})
