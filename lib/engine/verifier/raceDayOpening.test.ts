// VERIFIER-DETAIL-CARRIES-VALUE-01, review round 3: a race-day finding names EVERY cause with its measure, so a note
// quoting goal pace cannot hide how far off the opening pace is, and the finding stays one per session.
import { describe, it, expect, beforeAll } from 'vitest'
import { runEngine } from '@/lib/plan/engine'
import { slowGoalDates, slowGoalGrid } from '@/lib/plan/slowGoalGrid'
import { verifyPlan } from './verifyPlan'
import { buildRunnerProfile, factsFromInput } from '@/lib/engine/profile/buildRunnerProfile'
import type { Plan, GeneratorInput, Session } from '@/types/plan'

const { planStart, benchmarkDate } = slowGoalDates()
const today = new Date(Date.parse(`${planStart}T00:00:00Z`) - 7 * 864e5).toISOString().slice(0, 10)

function withheldPlan(): { plan: Plan; input: GeneratorInput } | null {
  for (const row of slowGoalGrid(planStart, benchmarkDate)) {
    const input = row as unknown as GeneratorInput
    let o: ReturnType<typeof runEngine>
    try { o = runEngine({ input, tier: 'paid', displayUnits: 'km', planStart, today }) } catch { continue }
    if (o.kind !== 'plan' || !o.plan.meta.goal_pace_withheld || !o.plan.meta.goal_pace_reach?.race_day) continue
    if (o.plan.weeks.some(w => Object.values(w.sessions ?? {}).some(s => s?.type === 'race' && s.race_opening_pace))) return { plan: o.plan, input }
  }
  return null
}

describe('race-day opening: one finding, every cause', () => {
  let found: ReturnType<typeof withheldPlan> = null
  beforeAll(() => { found = withheldPlan() }, 120_000)
  const raceOf = (p: Plan) => p.weeks.flatMap(w => Object.values(w.sessions ?? {})).find((s): s is Session => !!s && s.type === 'race')!
  const findings = (p: Plan, input: GeneratorInput) => verifyPlan(p, { input, profile: buildRunnerProfile(factsFromInput(input), { asOf: today, timezone: null, planStart }) }, 'saved')
    .filter(f => f.rule_id === 'INV-PLAN-GOAL-PACE-REACHABLE' && f.detail.startsWith('race day opening'))

  it('the fixture is a withheld plan with a race-day opening, and it is clean there', () => {
    expect(found, 'no withheld plan with a race opening in the slow-goal grid').toBeTruthy()
    expect(findings(found!.plan, found!.input)).toEqual([])
  })

  it('🔴 a quoted goal pace AND an opening far off race pace both appear, in one finding with the measured opening', () => {
    expect(found, 'no fixture').toBeTruthy()
    const p = structuredClone(found!.plan)
    const race = raceOf(p)
    race.coach_notes = [...(race.coach_notes ?? []), `Hold ${p.meta.goal_pace_per_km} from the gun.`] as typeof race.coach_notes
    race.race_opening_pace = '9:00/km'
    const f = findings(p, found!.input)
    expect(f).toHaveLength(1)
    expect(f[0].detail).toMatch(/^race day opening: note quotes goal pace; [\d.]+ vs [\d.]+$/)
  })

  it('no opening pace is its own cause', () => {
    expect(found, 'no fixture').toBeTruthy()
    const p = structuredClone(found!.plan)
    delete raceOf(p).race_opening_pace
    expect(findings(p, found!.input).map(f => f.detail)).toEqual(['race day opening: no opening pace'])
  })

  it('no race pace (no distance) is its own cause', () => {
    expect(found, 'no fixture').toBeTruthy()
    const p = structuredClone(found!.plan)
    delete (raceOf(p) as { distance_km?: number }).distance_km
    expect(findings(p, found!.input).map(f => f.detail)).toEqual(['race day opening: no race pace'])
  })
})
