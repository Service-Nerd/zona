// FOUNDER-PLAN-REVIEW-02 F1 + F2 (2026-12-19): the long run builds through a marathon block instead of stalling.
// The fixture is the shape of the plan that found it: an experienced 44-year-old marathoner already running 18 km.
// Every date is derived from today, so the §10 staleness ramp cannot age it (GOALPACE-5K-CLOCK-01).
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from '@/lib/plan/ruleGeneration'
import { isLongRun } from '@/lib/plan/sessionRole'
import { sessionKmSelfPaced } from '@/lib/plan/sessionDistance'
import { gateViolations } from '@/lib/engine/gate'
import type { GeneratorInput, Plan, Week } from '@/types/plan'

const iso = (d: Date) => d.toISOString().slice(0, 10)
const today = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()))
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 864e5)
const planStart = addDays(today, ((8 - today.getUTCDay()) % 7) || 7) // the next Monday

const input = {
  athlete_name: 'Runner', race_name: 'Marathon', age: 44, goal: 'time_target', target_time: '4:00:00',
  max_hr: 185, max_hr_source: 'user_confirmed', resting_hr: 48, terrain: 'road',
  benchmark: { type: 'race', distance_km: 10, time: '0:53:00', benchmark_date: iso(addDays(today, -2)) },
  race_distance_km: 42.2, race_date: iso(addDays(planStart, 18 * 7 - 2)),
  training_age: '2-5yr', days_available: 4, days_cannot_train: ['monday', 'wednesday', 'saturday'],
  user_declared_level: 'experienced', current_weekly_km: 35, longest_recent_run_km: 18,
  preferred_long_run_day: 'sun', recent_quality_training: 'regular', hard_session_relationship: 'love',
} as unknown as GeneratorInput

const lr = (w: Week) => {
  const s = Object.values(w.sessions ?? {}).find(x => !!x && isLongRun(x))
  return s ? sessionKmSelfPaced(s) ?? 0 : 0
}
const deload = (w: Week) => w.type === 'deload' || w.badge === 'deload'

describe('long-run progression through a marathon block (FOUNDER-PLAN-REVIEW-02)', () => {
  const plan: Plan = generateRulePlan(input, 'paid', iso(planStart), undefined, iso(today))
  const weeks = plan.weeks.filter(w => w.n >= 1 && w.type !== 'race')

  it('F2: every base/build week after a deload returns to the long run before it', () => {
    let checked = 0
    for (let i = 2; i < weeks.length; i++) {
      const [pre, d, w] = [weeks[i - 2], weeks[i - 1], weeks[i]]
      if (!deload(d) || deload(pre) || deload(w) || (w.phase !== 'base' && w.phase !== 'build')) continue
      checked++
      expect(lr(w), `week ${w.n}`).toBeGreaterThanOrEqual(lr(pre))
    }
    expect(checked).toBeGreaterThanOrEqual(2) // the fixture must actually reach the case
  })

  it('F1: the first build week grows from the held run, not from the engine base share', () => {
    const firstBuild = weeks.find(w => w.phase === 'build' && !deload(w))!
    const before = weeks.filter(w => w.n < firstBuild.n && !deload(w)).map(lr)
    expect(Math.max(...before)).toBeGreaterThanOrEqual(18)
    expect(lr(firstBuild)).toBeGreaterThan(Math.max(...before))
  })

  it('the build reaches the 30 km peak and §45 still holds everywhere', () => {
    expect(Math.max(...weeks.map(lr))).toBeGreaterThanOrEqual(30)
    const codes = gateViolations(plan, input, 'saved').map(v => v.code)
    expect(codes).not.toContain('INV-PLAN-LR-PROGRESSION-CAP')
    expect(codes).not.toContain('INV-PLAN-LR-DELOAD-REBOUND')
    expect(codes).not.toContain('INV-PLAN-HELD-LONG-RUN-BOUNDED')
  })
})
