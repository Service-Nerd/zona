import { describe, it, expect, beforeEach } from 'vitest'
import { runWalkApplies, runWalkPeakKm, runWalkStrategy, applyRunWalk, runWalkDistanceApplies } from './runWalkPlan'
import { GENERATION_CONFIG as G } from './generationConfig'
import { generateRulePlan } from './ruleEngine'

import type { GeneratorInput, Session } from '@/types/plan'
import { gateViolations } from '@/lib/engine/gate'

const mk = (over: Partial<GeneratorInput> = {}): GeneratorInput => ({
  race_distance_km: 42.195, race_date: '2027-04-25', days_available: 4,
  goal: 'finish', fitness_level: 'beginner', current_weekly_km: 10,
  longest_recent_run_km: 4, age: 32, injuries: [],
  recent_quality_training: 'none', training_age: '<6mo',
  ...over,
} as unknown as GeneratorInput)

const ON = () => {}   // §117 is live; the flag was deleted, not defaulted.

/**
 * 🔴 THESE ARMS RUN ON A SHAPE THE PRODUCT CANNOT BUILD, AND THAT IS RECORDED RATHER
 * THAN FIXED. The fixture sets `fitness_level`, which the wizard never sends, so
 * `runWalkApplies` returns false for every real runner and §117's peak reduction has
 * never applied. Resolving the gate was ruled CORRECT on 2026-11-03 and **vacated the
 * same day**: per-case measurement found 7 runners (marathon, 15 km/week, age 48–58)
 * flipping SERVED → REFUSED, which the aggregate evidence could not show. See
 * `RUNWALK-ASSESSED-LEVEL-01-PEAK` and the comment in `runWalkPlan.ts`.
 */
const applies = (i: GeneratorInput, peak: number, weeks?: number) =>
  runWalkApplies(i, peak, weeks)
describe('§117 — it is LIVE and it admits the runner §111 refused', () => {
  it('admits a 10 km/week beginner finish-goal marathoner', () => {
    expect(applies(mk({ current_weekly_km: 10 }), 52)).toBe(true)
    expect(() => generateRulePlan(mk({ current_weekly_km: 10 }), 'paid', '2026-10-05')).not.toThrow()
  })

  // ⚠️ THE PEAK IS 34, NOT 32, AND 32 WAS STRICTLY DOMINATED. Both refuse
  // identically on the charity grid (29.3%), so 34 buys 16 minutes on feet and
  // 2 km of longest run for nothing. Pinned because the obvious "tidy" edit is
  // to round it back down.
  it('peaks at the TOP of the range the board priced', () => {
    expect(G.FINISH_GOAL_RUNWALK_PEAK_KM).toBe(34)
  })
})

describe('§117 — who it applies to', () => {
  beforeEach(ON)

  it('marathon only — shorter distances refuse nobody and ultras have §24e', () => {
    expect(runWalkDistanceApplies(42.195)).toBe(true)
    for (const d of [5, 10, 21.0975, 50, 100]) expect(runWalkDistanceApplies(d)).toBe(false)
  })

  it('finish goal only — a time goal says finishing is not the point', () => {
    expect(applies(mk({ goal: 'time_target' } as never), 52)).toBe(false)
  })

  it('beginner only', () => {
    expect(applies(mk({ fitness_level: 'intermediate' }), 65)).toBe(false)
  })

  it('only when the STANDARD peak would refuse them — not as a general downgrade', () => {
    // 30 km/week clears the standard door (52/4 = 13) comfortably.
    expect(applies(mk({ current_weekly_km: 30 }), 52)).toBe(false)
  })
})

describe('§117 — amendment 3: PRESCRIBED, not permitted', () => {
  beforeEach(ON)

  it('stamps a named interval on every running session, and none on rest', () => {
    const plan = generateRulePlan(mk({ current_weekly_km: 10 }), 'paid', '2026-10-05')
    expect((plan.meta as any).finish_goal_run_walk).toBe(true)
    // ⚠️ REST DAYS ARE ABSENT FROM `sessions`, not stored as `type: 'rest'`.
    // The first cut of this test asserted a rest session existed and got 0 —
    // the plan simply omits the day. Assert what the shape actually is.
    let stamped = 0, race = 0
    for (const w of plan.weeks) for (const s of Object.values(w.sessions)) {
      if (!s) continue
      expect(s.run_walk_strategy, `${s.type} session carries no interval`).toBeTruthy()
      stamped++
      if (s.type === 'race') race++
    }
    expect(stamped).toBeGreaterThan(20)
    // ⚠️ THE RACE SESSION IS STAMPED TOO, and that is the point rather than an
    // accident: race day is where the walk breaks matter most, and a runner
    // told to run-walk for 29 weeks and handed an unqualified race session
    // would reasonably conclude the plan expects them to run it.
    expect(race).toBe(1)
  })

  it('the interval is a named instruction, not permission', () => {
    const s = runWalkStrategy()
    // McMillan: "'walk if you need to' is a dare. '6 minutes running, 1 minute
    // walking' is a session." The string must carry both numbers.
    expect(s).toContain(String(G.FINISH_GOAL_RUNWALK_RUN_MINS))
    expect(s).toContain(String(G.FINISH_GOAL_RUNWALK_WALK_MINS))
    expect(s).not.toMatch(/if you need to|if necessary|feel free/i)
  })

  it('the invariant catches a plan that only PERMITS walking', () => {
    const plan = generateRulePlan(mk({ current_weekly_km: 10 }), 'paid', '2026-10-05')
    for (const w of plan.weeks) for (const s of Object.values(w.sessions)) {
      if (s) delete (s as { run_walk_strategy?: string }).run_walk_strategy
    }
    expect(gateViolations(plan, mk({ current_weekly_km: 10 }), 'saved').map(v => v.code))
      .toContain('INV-PLAN-RUNWALK-PRESCRIBED')
  })
})

describe('§117 — it loosens nothing (§111 Amendment 3)', () => {
  beforeEach(ON)

  it('the delivered ratio stays under §111s untouched cap', () => {
    expect(G.MAX_BASE_BUILD_RATIO).toBe(4.0)
    const plan = generateRulePlan(mk({ current_weekly_km: 10 }), 'paid', '2026-10-05')
    const peak = Math.max(...plan.weeks.filter(w => w.n > 0 && w.type !== 'race').map(w => w.weekly_km ?? 0))
    expect(peak / 10).toBeLessThanOrEqual(G.MAX_BASE_BUILD_RATIO)
  })

  it('a runner far below ANY peak is still refused — the door moved, it did not vanish', () => {
    expect(() => generateRulePlan(mk({ current_weekly_km: 2 }), 'paid', '2026-10-05')).toThrow()
  })

  it('applyRunWalk leaves non-running sessions alone', () => {
    const rest = { type: 'rest', label: 'Rest' } as unknown as Session
    expect(applyRunWalk(rest)).toBe(rest)
  })

  it('the peak is the config value, not a literal', () => {
    expect(runWalkPeakKm()).toBe(G.FINISH_GOAL_RUNWALK_PEAK_KM)
  })
})
