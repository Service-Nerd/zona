import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { adapt } from './adapt'
import { runAdjustmentEngine } from '@/lib/coaching/adjustmentEngine'
import { checkAdjustmentTriggers, type AdjustmentCheckInput } from '@/lib/coaching/planAdjustment'
import { applyAdjustmentDays } from '@/lib/coaching/applyAdjustmentDays'
import { computeTaperRecalibration, resolveTaperPhase } from '@/lib/plan/taperRecalibration'
import { computePostRaceReshape } from '@/lib/coaching/postRaceReshape'
import { findWeekByN } from '@/lib/plan/weekResolution'
import { applyRecalibration } from './planner/recalibration'
import { generateMarketingPlan } from '@/lib/marketing/marketingPlan'
import { MARKETING_PLANS } from '@/lib/marketing/plans'
import { orderedWeekSessions } from '@/lib/plan/weekSessions'
import { slowGoalDates } from '@/lib/plan/slowGoalGrid'
import type { Plan, Session } from '@/types/plan'

/**
 * ADR-027 B4b — `adapt` is behaviour-unchanged BY CONSTRUCTION: each event calls the function its route used
 * to call. These arms hold that against a direct call, and each also asserts the event REACHED a real outcome,
 * because two functions that both return null agree about nothing.
 */
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
// ONE generation, cloned per use: a generation stamps `meta.generated_at` from the clock, so two calls differ.
const BASE = generateMarketingPlan(MARKETING_PLANS.find(p => p.slug === 'sub-4-hour-marathon-plan')!).plan
const realPlan = (): Plan => structuredClone(BASE)
const sevenDays = (p: Plan, n: number): (Session | null)[] =>
  DAYS.map(d => ((findWeekByN(p.weeks, n)!.sessions as Record<string, Session | undefined>)[d] ?? null))

// The foundation-plan fixture `adjustWeekCoord.test.ts` uses: week.n and array position disagree by four.
const MON0 = Date.UTC(2026, 10, 2)
const week = (n: number, idx: number) => ({
  n, date: new Date(MON0 + idx * 6048e5).toISOString().slice(0, 10), weekly_km: 24 + n,
  phase: n <= 0 ? 'foundation' : n >= 10 ? 'taper' : 'build', type: n === 12 ? 'race' : 'normal',
  sessions: {
    tue: { type: 'easy', label: `Easy run w${n}`, detail: null, distance_km: 7 + n / 2, hr_target: '<145' },
    thu: { type: 'easy', label: `Easy run w${n}`, detail: null, distance_km: 7 + n / 2, hr_target: '<145' },
    sat: { type: 'easy', label: `Easy run w${n}`, detail: null, distance_km: 7 + n / 2, hr_target: '<145' },
    sun: { type: 'long', label: `Long run w${n}`, detail: null, distance_km: 14 + n },
  },
})
const foundationPlan = (): Plan => ({
  meta: { race_date: '2027-02-21', race_distance_km: 21.1, goal: 'finish', days_available: 4, age: 38, fitness_level: 'intermediate' },
  weeks: [-3, -2, -1, 0, ...Array.from({ length: 12 }, (_, i) => i + 1)].map((n, i) => week(n, i)),
}) as unknown as Plan
const drift = (weekN: number) => ['tue', 'thu'].map(day => ({
  week_n: weekN, session_day: day, hr_in_zone_pct: 40, hr_above_ceiling_pct: 60, ef_trend_pct: null,
  actual_load_km: 8, planned_load_km: 8, actual_load_mins: 48, planned_load_mins: 48, pace_score: null, distance_score: null,
}))

describe('ADR-027 B4b — adapt(event) is each route\'s old call, unchanged', () => {
  it('adjustment_check is runAdjustmentEngine', () => {
    const request = {
      plan: foundationPlan(), weekN: 2, isManual: false, adjustmentsThisWeek: 0,
      analyses: drift(2) as never, completions: [], weeklyLoad: new Map(), now: '2026-12-08T00:00:00.000Z',
    }
    const out = adapt({ kind: 'adjustment_check', request })
    expect(out).toEqual(runAdjustmentEngine(request))
    expect(out.kind, 'the drift fixture must reach a proposal, or the equality says nothing').not.toBe('none')
  })

  it('readiness_low is checkAdjustmentTriggers', () => {
    const plan = realPlan()
    const w = plan.weeks.find(x => x.phase === 'build')!
    const sessions = orderedWeekSessions(w)   // the seven-day shape the route builds
    const hard = DAYS.find(d => /quality|tempo|interval|hard/.test(String((w.sessions as Record<string, Session | undefined>)[d]?.type)))!
    const input: AdjustmentCheckInput = {
      currentWeekN: w.n, totalWeeks: plan.weeks.length, currentWeekSessions: sessions, plan: null,
      linkedKm: 0, offPlanKm: 0, plannedKm: 8, priorWeeksKm: [], hrInZoneData: [], efTrendPct: null,
      adjustmentsThisWeek: 0, currentPhase: 'build',
      readinessSignal: {
        sessionType: 'quality', sessionDay: hard, isElevatedRHR: true, isLowHRV: true,
        isShortSleep: true, isPoorSleepQuality: true, softeningWarranted: true, hasBaseline: true,
      },
    } as AdjustmentCheckInput
    const out = adapt({ kind: 'readiness_low', input })
    expect(out).toEqual(checkAdjustmentTriggers(input))
    expect(out, 'every signal low before a quality session must propose a change').not.toBeNull()
  })

  it('proposal_answered is the route\'s clone + findWeekByN + applyAdjustmentDays, and leaves the stored plan alone', () => {
    const plan = foundationPlan()
    const frozen = JSON.stringify(plan)
    const from = sevenDays(plan, 2)
    const to = from.map((s, i) => DAYS[i] === 'tue' ? { type: 'rest', label: 'Rest', detail: null } : s)

    const answer = { triggerType: 'recovery', now: '2026-12-08T00:00:00.000Z', answer: 'confirmed' as const }
    const out = adapt({ kind: 'proposal_answered', plan, weekN: 2, from, to, ...answer })
    const direct = JSON.parse(frozen) as Plan
    expect(applyAdjustmentDays(findWeekByN(direct.weeks, 2)!, from, to).ok).toBe(true)
    expect(out).toEqual({ ok: true, plan: direct })
    expect(JSON.stringify(plan), 'the caller\'s plan is the stored row: never mutated').toBe(frozen)
    expect(out.ok && findWeekByN(out.plan.weeks, 2)!.sessions.tue?.type).toBe('rest')

    // week.n 13 does not exist, though POSITION 13 does (ADJUST-WEEK-COORD-01).
    expect(adapt({ kind: 'proposal_answered', plan, weekN: 13, from, to, ...answer })).toEqual({ ok: false, reason: 'week_not_found' })
    expect(adapt({ kind: 'proposal_answered', plan, weekN: 2, from: from.slice(1), to, ...answer })).toEqual({ ok: false, reason: 'malformed' })
  })

  it('benchmark_recorded is applyRecalibration plus the recalibrations_applied stamp', () => {
    // The date is derived from today, never pinned: §10's staleness ramp ages a benchmark against the clock
    // (PINNED-CLOCK-01). Both sides share `now`, so the equality does not depend on it.
    const now = new Date()
    const benchmark = { type: 'race' as const, distance_km: 5, time: '24:30', benchmark_date: slowGoalDates(now).benchmarkDate }
    const plan = realPlan()
    const res = adapt({ kind: 'benchmark_recorded', plan: realPlan(), benchmark, fromWeekN: 3, recalibrationWeekN: 6, now })
    if (!res.ok) throw new Error('a 24:30 5K must re-price')
    const out = res.plan
    const direct = applyRecalibration(realPlan(), benchmark, 3, now)
    direct.meta.recalibrations_applied = Array.from(new Set([...(direct.meta.recalibrations_applied ?? []), 6])).sort((a, b) => a - b)
    expect(out).toEqual(direct)
    expect(JSON.stringify(out.weeks), 'the benchmark must actually re-price').not.toBe(JSON.stringify(plan.weeks))
    expect(out.meta.recalibrations_applied).toContain(6)
    const unstamped = adapt({ kind: 'benchmark_recorded', plan: realPlan(), benchmark, fromWeekN: 3, recalibrationWeekN: null, now })
    if (!unstamped.ok) throw new Error('must re-price')
    expect(unstamped.plan.meta.recalibrations_applied).toEqual(plan.meta.recalibrations_applied)
  })

  it('🔴 benchmark_recorded REFUSES a benchmark that re-prices nothing, and leaves the plan untouched (BENCHMARK-STAMP-NO-REPRICE-01)', () => {
    // Both pass `assertPlausibleBenchmark` (it ignores an unreadable VDOT by design) and both used to be stamped
    // as applied, so the time-trial prompt never fired again for a trial that moved no pace.
    const now = new Date()
    for (const benchmark of [
      { type: 'tt_30min' as const, distance_km: 0.5, time: '30:00' },   // VDOT -1.6
      { type: 'race' as const, distance_km: 5, time: 'abc' },            // VDOT NaN
    ]) {
      const plan = realPlan()
      const before = JSON.stringify(plan)
      expect(adapt({ kind: 'benchmark_recorded', plan, benchmark, fromWeekN: 3, recalibrationWeekN: 6, now }))
        .toEqual({ ok: false, reason: 'benchmark_unusable' })
      expect(JSON.stringify(plan), 'the caller\'s plan is not mutated').toBe(before)
    }
  })

  it('taper_due is computeTaperRecalibration', () => {
    const plan = realPlan()
    const taperStart = resolveTaperPhase(plan)!.start_week
    const weeklyActuals = new Map<number, number>()
    for (let n = 1; n < taperStart; n++) weeklyActuals.set(n, (plan.weeks[n - 1]?.weekly_km ?? 0) * 0.7)
    // One instant for both sides: the result stamps `taper_recalibrated_at`, and two clock reads differ by a
    // millisecond often enough to flake (code review measured 2 in 17 before `now` was carried).
    const now = new Date('2026-12-05T09:00:00.000Z')
    const out = adapt({ kind: 'taper_due', plan, weeklyActuals, currentWeekN: taperStart, now })
    expect(out).toEqual(computeTaperRecalibration({ weeklyActuals, plan, currentWeekN: taperStart, now }))
    expect(out.applied, 'a 70% runner must reach an applied recalibration').toBe(true)
    expect(out.plan!.meta.taper_recalibrated_at, 'the stamp is the event\'s instant, not the clock').toBe(now.toISOString())
  })

  it('race_result is computePostRaceReshape', () => {
    // A race mid-plan with weeks after it and no later race to protect: the stored plan's own race week is dropped.
    const plan = realPlan()
    plan.weeks = plan.weeks.slice(0, -1)
    const raceWeekN = plan.weeks.length - 4
    const result = { finish_time: '3:58:12', distance_km: 42.2 }
    const out = adapt({ kind: 'race_result', plan, result, raceWeekN })
    expect(out).toEqual(computePostRaceReshape(plan, result, raceWeekN))
    expect(out, 'weeks remain after this race, so a reshape must come back').not.toBeNull()
  })
})

describe('ADR-027 B4b — the routes reach their change through adapt', () => {
  const ROUTES: Record<string, { kind: string; gone: RegExp }> = {
    'app/api/adjust-plan/route.ts':          { kind: 'adjustment_check',   gone: /runAdjustmentEngine\(/ },
    'app/api/pre-session-readiness/route.ts': { kind: 'readiness_low',     gone: /checkAdjustmentTriggers\(/ },
    'app/api/confirm-adjustment/route.ts':   { kind: 'proposal_answered', gone: /applyAdjustmentDays\(|findWeekByN\(|JSON\.parse\(JSON\.stringify\(plan\)\)/ },
    'app/api/revert-adjustment/route.ts':    { kind: 'proposal_answered', gone: /applyAdjustmentDays\(|findWeekByN\(|JSON\.parse\(JSON\.stringify\(plan\)\)/ },
    'app/api/recalibrate-zones/route.ts':    { kind: 'benchmark_recorded', gone: /applyRecalibration\(|recalibrations_applied\s*=/ },
    'app/api/recalibrate-taper/route.ts':    { kind: 'taper_due',          gone: /computeTaperRecalibration\(/ },
    'app/api/post-race-reshape/route.ts':    { kind: 'race_result',        gone: /computePostRaceReshape\(/ },
  }
  for (const [route, { kind, gone }] of Object.entries(ROUTES)) {
    it(`${route} raises '${kind}' and no longer makes the change itself`, () => {
      const src = readFileSync(route, 'utf8').replace(/^\s*\/\/.*$/gm, '')
      expect(src).toMatch(new RegExp(`adapt\\(\\{\\s*kind: .${kind}.`))
      expect(src).toMatch(/import \{[^}]*\badapt\b[^}]*\} from .@\/lib\/engine./)
      expect(src).not.toMatch(gone)
    })
  }
})
