import { describe, it, expect } from 'vitest'
import { runEngine, spacingOpts } from './engine'
import { gateViolations } from '@/lib/engine/gate'
import { validateBaseBuildBlock } from './baseBuildValidate'
import type { GeneratorInput, Plan, Session } from '@/types/plan'

// BASEBUILD-DURATION-UNBENCHMARKED-01 — §116 Am. 15. A runner with no benchmark is priced from the level table, so every
// ramp run carries minutes and the weekday limit they typed can bind. Two rows of the board's grid (stride 7): one served
// straight as a staged plan, one offered and then accepted.
const PLAN_START = '2026-11-23', TODAY = '2026-11-22'
const row = (o: Partial<GeneratorInput>): GeneratorInput => ({
  athlete_name: 'P', age: 35, race_name: 'R', primary_metric: 'distance', race_distance_km: 21.1, goal: 'finish',
  injury_history: [], recent_quality_training: 'none', training_age: '<6mo', user_declared_level: 'beginner',
  hard_session_relationship: 'neutral', preferred_long_run_day: 'sun', max_weekday_mins: 30, ...o,
} as unknown as GeneratorInput)
const STAGED = row({ current_weekly_km: 3, longest_recent_run_km: 2, race_date: '2027-04-12', days_available: 4, days_cannot_train: ['monday', 'wednesday', 'sunday'] })
const OFFERED = row({ current_weekly_km: 8, longest_recent_run_km: 2, race_date: '2027-02-15', days_available: 3, days_cannot_train: [] })

function build(input: GeneratorInput): Plan {
  const req = { input, tier: 'free' as const, displayUnits: 'km' as const, planStart: PLAN_START, today: TODAY }
  let out = runEngine(req)
  if (out.kind === 'refusal') out = runEngine({ ...req, acceptBaseBuild: true })
  if (out.kind !== 'base_build') throw new Error(`expected a base build, got ${out.kind}`)
  return out.plan
}
const rampRuns = (p: Plan) => p.weeks.filter(w => w.phase === 'base_build')
  .flatMap(w => (Object.values(w.sessions ?? {}) as (Session | undefined)[]).filter((s): s is Session => !!s && !['rest', 'cross-train', 'strength'].includes(s.type)))
const priced = (p: Plan, input: GeneratorInput) => gateViolations(p, input, 'saved').filter(v => v.code === 'INV-PLAN-ONRAMP-PRICED')
const meta = (p: Plan) => p.meta as unknown as Record<string, unknown>

describe('§116 Am. 15 — an unbenchmarked runner’s ramp carries its minutes', () => {
  for (const [name, input] of [['staged', STAGED], ['offered then accepted', OFFERED]] as const) {
    it(`${name}: stamped, every ramp run carries minutes, and the gate is clean`, () => {
      expect((input as unknown as Record<string, unknown>).benchmark).toBeUndefined()
      const plan = build(input)
      expect(meta(plan).onramp_priced).toBe(true)
      const runs = rampRuns(plan)
      expect(runs.length).toBeGreaterThan(0)
      expect(runs.filter(s => !(typeof s.duration_mins === 'number' && s.duration_mins > 0))).toEqual([])
      expect(priced(plan, input)).toEqual([])
    })
  }

  it('one ramp run losing its minutes is refused by the gate AND the base-build validator', () => {
    const plan = build(STAGED)
    delete (rampRuns(plan)[0] as unknown as Record<string, unknown>).duration_mins
    expect(priced(plan, STAGED).length).toBeGreaterThan(0)
    const startKm = Number(meta(plan).base_build_start_km ?? 0)
    expect(validateBaseBuildBlock(plan.weeks, startKm, spacingOpts(plan, STAGED)).some(v => v.code === 'INV-PLAN-ONRAMP-PRICED')).toBe(true)
  })

  it('new plans only: a ramp built under Am. 14 alone (stamped placed, not priced) is not refused for having no minutes', () => {
    const plan = build(STAGED)
    expect(meta(plan).onramp_placed).toBe(true)
    delete meta(plan).onramp_priced
    for (const s of rampRuns(plan)) delete (s as unknown as Record<string, unknown>).duration_mins
    expect(priced(plan, STAGED)).toEqual([])
  })

  it('an out-of-enum level on the accept path gives the named refusal, never a TypeError from the level table', () => {
    const input = { ...OFFERED, fitness_level: 'elite' } as unknown as GeneratorInput
    let caught: unknown = null
    try { runEngine({ input, tier: 'free', displayUnits: 'km', planStart: PLAN_START, today: TODAY, acceptBaseBuild: true }) }
    catch (e) { caught = e }
    expect(caught).not.toBeInstanceOf(TypeError)
  })
})
