import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createMaintenancePlan } from './maintenanceHandoff'
import { generateMaintenanceBlock, aggregatePlanResponse, inferActualRunCadence, inferRunDaysPerWeek } from '@/lib/plan/maintenance'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { generateMarketingPlan } from '@/lib/marketing/marketingPlan'
import { MARKETING_PLANS } from '@/lib/marketing/plans'
import type { Plan } from '@/types/plan'

/**
 * ADR-027 B4b — the maintenance handoff moved out of `app/api/maintenance-block/route.ts` unchanged. The expected
 * block is built from `generateMaintenanceBlock` with §75's layers worked out BY HAND for this fixture, never by a
 * copy of the derivation, so a drift in the engine's derivation is visible here.
 */
const BASE = generateMarketingPlan(MARKETING_PLANS.find(p => p.slug === 'sub-4-hour-marathon-plan')!).plan
const RESULT = { finish_time: '3:58:12', distance_km: 42.2, outcome: 'goal_hit' }
const finished = (): Plan => {
  const plan = structuredClone(BASE)
  const race = plan.weeks.findLast(w => w.type === 'race')!
  ;(race as any).result_embedded = { ...RESULT }
  ;(plan.meta as any).injury_history = ['knee']
  plan.meta.race_name = 'Spring Marathon'
  return plan
}
const NOW = new Date('2026-12-05T09:00:00.000Z')

describe('ADR-027 B4b — createMaintenancePlan is the route\'s old handoff', () => {
  it('builds the §75 block from the layers the route used to derive, and leaves the race plan alone', () => {
    const plan = finished()
    const frozen = JSON.stringify(plan)
    const completions = [{ rpe: 8, fatigue_tag: 'heavy', week_n: 3, session_day: 'tue', status: 'completed' }]
    const out = createMaintenancePlan({ plan, completions, recoverySuppressed: true, requestedIntent: 'stay_sharp', now: NOW })
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(JSON.stringify(plan), 'the stored race plan is never mutated').toBe(frozen)

    // §75 Layer 1 by hand: the median of base-phase non-deload weeks, floored.
    const vols = plan.weeks.filter(w => w.phase === 'base' && (w as any).type !== 'deload' && (w.weekly_km ?? 0) > 0)
      .map(w => w.weekly_km!).sort((a, b) => a - b)
    expect(vols.length, 'the fixture must exercise the base-phase branch').toBeGreaterThan(0)
    const baseWeeklyKm = Math.max(vols[Math.floor(vols.length / 2)], GENERATION_CONFIG.POST_RACE_MAINTENANCE_BLOCK.MIN_BASE_KM_FLOOR)
    // One completion is too few to trust, so cadence falls back to the plan's own.
    expect(inferActualRunCadence(plan.weeks, completions, GENERATION_CONFIG.POST_RACE_MAINTENANCE_BLOCK.ACTUAL_CADENCE_MIN_COMPLETED_RUNS)).toBeNull()
    const daysAvailable = inferRunDaysPerWeek(plan.weeks) ?? plan.meta.days_available ?? 4
    const race = plan.weeks.findLast(w => w.type === 'race')!

    const expected = generateMaintenanceBlock({
      raceResult: RESULT as never, lastRaceWeek: race, baseWeeklyKm, raceDistanceKm: plan.meta.race_distance_km,
      daysAvailable, trainingDays: undefined, injuryHistory: ['knee'], planResponse: aggregatePlanResponse(completions),
      recoverySuppressed: true, intent: 'stay_sharp',
    })
    expect(out.plan.weeks).toEqual(expected)
    expect(out.weeksAdded).toBe(expected.length)
    expect(expected.length, 'a real block must come back').toBeGreaterThan(0)
    expect(out.plan.weeks[0].n, 'week_n continues the race plan\'s sequence').toBe(race.n + 1)
    expect(out.raceResult).toEqual(RESULT)

    expect(out.plan.meta).toMatchObject({
      plan_kind: 'maintenance', race_name: 'After Spring Marathon', race_date: '',
      source_race_name: plan.meta.race_name, source_base_weekly_km: baseWeeklyKm, source_run_days_per_week: daysAvailable,
      source_injured: true, source_race_distance_km: plan.meta.race_distance_km, source_race_date: plan.meta.race_date,
      source_race_outcome: 'goal_hit', source_finish_time: '3:58:12', last_updated: NOW.toISOString(),
    })
  })

  it('the result\'s own intent wins over the request\'s; an unknown intent is tick_over', () => {
    const plan = finished()
    ;(plan.weeks.findLast(w => w.type === 'race') as any).result_embedded.maintenance_intent = 'rest'
    const args = { completions: [], recoverySuppressed: false, now: NOW }
    const rest = createMaintenancePlan({ ...args, plan, requestedIntent: 'stay_sharp' })
    const tick = createMaintenancePlan({ ...args, plan: finished(), requestedIntent: 'sprint' })
    const tickDefault = createMaintenancePlan({ ...args, plan: finished(), requestedIntent: 'tick_over' })
    expect(rest.ok && tick.ok && tickDefault.ok).toBe(true)
    if (!rest.ok || !tick.ok || !tickDefault.ok) return
    expect(tick.plan.weeks).toEqual(tickDefault.plan.weeks)
    expect(rest.plan.weeks, 'rest must differ from tick_over, or this arm proves nothing').not.toEqual(tick.plan.weeks)
  })

  it('refuses with the reason the route answers', () => {
    const args = { completions: [], recoverySuppressed: false, now: NOW }
    const unlogged = structuredClone(BASE)
    expect(createMaintenancePlan({ ...args, plan: unlogged })).toEqual({ ok: false, reason: 'no_result' })
    const noRace = structuredClone(BASE)
    noRace.weeks = noRace.weeks.filter(w => w.type !== 'race')
    expect(createMaintenancePlan({ ...args, plan: noRace })).toEqual({ ok: false, reason: 'no_race_week' })
    const done = createMaintenancePlan({ ...args, plan: finished() })
    expect(done.ok && createMaintenancePlan({ ...args, plan: done.plan })).toEqual({ ok: false, reason: 'already_maintained' })
  })

  it('the route raises the handoff and no longer derives or assembles the plan itself', () => {
    const src = readFileSync('app/api/maintenance-block/route.ts', 'utf8').replace(/^\s*\/\/.*$/gm, '')
    expect(src).toMatch(/createMaintenancePlan\(\{/)
    expect(src).toMatch(/import \{ createMaintenancePlan \} from .@\/lib\/engine./)
    expect(src).not.toMatch(/generateMaintenanceBlock\(|inferActualRunCadence\(|plan_kind:|findLastIndex\(|result_embedded/)
  })
})
