// Wave 0 of `docs/decisions/coaching-plan-build-waves-2026-12-31.md`: four things measured at zero over 112,491
// generated plans on 2026-12-31, held here on a sample so a zero cannot quietly stop being one.
//   LONG-RUN-HRS-SECOND-SESSION-01 · EASY-FLOOR-DECLARATION-UNREACHABLE-01 · DELIVERED-TONNAGE-VS-BAND-01 ·
//   LR-FINISH-WITHHELD-PRICING-01. (RACE-WEEK-LONG-RUN-GAP-01 is a verifier rule instead; its arm is tested here.)
import { beforeAll, describe, expect, it } from 'vitest'
import { cohortGrid, COHORT_PLAN_START } from './cohortGrid'
import { fullEnvelope, ENVELOPE_PLAN_START } from './useCaseEnvelope'
import { generateRulePlan } from './ruleEngine'
import { composePlanWithFoundation } from './foundationCompose'
import { derivedLevelsFor } from './runnerPace'
import { isLongRun } from './sessionRole'
import { sessionKmSelfPaced } from './sessionDistance'
import { heldEasyMins } from './sessionFloors'
import { WIZARD_DAY_BUDGET_MINS } from './wizardOptions'
import { GENERATION_CONFIG, raceDistanceKey } from './generationConfig'
import { longRunOf } from '@/lib/engine/planner/longRunAccess'
import { gateViolations } from '@/lib/engine/gate'
import type { GeneratorInput, Plan, Session, Week } from '@/types/plan'

type Case = { input: GeneratorInput; plan: Plan; start: string }
const sessions = (w: Week) => Object.values(w.sessions ?? {}).filter(Boolean) as Session[]
const cases: Case[] = []

beforeAll(() => {
  const rows = [
    ...cohortGrid().filter((_, i) => i % 211 === 0).map(input => ({ input, start: COHORT_PLAN_START })),
    ...fullEnvelope().filter((_, i) => i % 211 === 0).map(c => ({ input: c.input, start: ENVELOPE_PLAN_START })),
  ]
  for (const { input, start } of rows) {
    try {
      const raw = generateRulePlan(input, 'trial', start, undefined, start)
      cases.push({ input, start, plan: composePlanWithFoundation(raw, input, start, 'add').plan })
    } catch { /* a designed refusal; the population arm below says how many plans remain */ }
  }
}, 60_000)

describe('plan shapes measured at zero', () => {
  it('reads a real population: enough plans, both withheld and long-run cases present', () => {
    expect(cases.length).toBeGreaterThan(250)
    expect(cases.every(c => c.plan.weeks.some(w => sessions(w).some(isLongRun)))).toBe(true)
  })

  it('no week holds two long runs, or one with neither distance nor duration', () => {
    // So `week.long_run_hrs` and every long-run cap describe the same session.
    const bad = cases.flatMap(c => c.plan.weeks.filter(w => {
      const long = sessions(w).filter(isLongRun)
      return long.length > 1 || long.some(s => s.distance_km == null && s.duration_mins == null)
    }))
    expect(bad).toEqual([])
  })

  it('§82: no weekday limit the wizard offers can hold an easy run past that limit', () => {
    expect(WIZARD_DAY_BUDGET_MINS.length).toBeGreaterThan(3)
    for (const cap of WIZARD_DAY_BUDGET_MINS) for (let floorMins = 5; floorMins <= 90; floorMins++)
      expect(heldEasyMins(cap, floorMins), `${cap}-minute day, ${floorMins}-minute floor`).toBe(cap)
    // An API caller below the smallest chip still gets the declared overrun.
    expect(heldEasyMins(20, 40)).toBeGreaterThan(20)
  })

  it('the biggest week stays within 3 km of the level band, or of what the runner already runs', () => {
    // 3 km is the largest gap measured, not a coaching limit: a wider one is a change to look at.
    const over = cases.map(({ input, plan, start }) => {
      const level = derivedLevelsFor(input, new Date(start)).structural
      const band = GENERATION_CONFIG.PEAK_KM_BY_LEVEL[raceDistanceKey(input.race_distance_km)][level]
      return Math.max(...plan.weeks.filter(w => w.phase !== 'foundation').map(w => w.weekly_km)) - Math.max(band, input.current_weekly_km)
    })
    expect(Math.max(...over)).toBeLessThanOrEqual(3)
  })

  it('a withheld goal with no current race pace builds a plain long run (§120 Am. 4)', () => {
    const withheld = cases.filter(c => c.plan.meta.goal_pace_withheld?.basis === 'estimated'
      && ['HM', 'MARATHON'].includes(raceDistanceKey(c.input.race_distance_km))
      && derivedLevelsFor(c.input, new Date(c.start)).structural === 'beginner')
    expect(withheld.length).toBeGreaterThan(3)
    for (const c of withheld) for (const s of c.plan.weeks.flatMap(sessions).filter(isLongRun)) expect(s.lr_segment_pace).toBeUndefined()
  })
})

describe('§26: a race-week long run (RACE-WEEK-LONG-RUN-GAP-01)', () => {
  const plant = (share: number, shape: Partial<Session> = {}, everyLong: Partial<Session> | null = null, noPace = false) => {
    const c = cases.find(x => x.plan.weeks.some(w => w.type === 'race' && sessions(w).some(s => s.type === 'easy')))!
    const plan = structuredClone(c.plan)
    const longs = plan.weeks.filter(w => w.type !== 'race').map(w => longRunOf(w)?.session).filter(Boolean) as Session[]
    const longest = longs.sort((a, b) => sessionKmSelfPaced(b)! - sessionKmSelfPaced(a)!)[0]!
    const race = plan.weeks.find(w => w.type === 'race')!
    const day = Object.entries(race.sessions).find(([, s]) => s?.type === 'easy')![0] as keyof typeof race.sessions
    if (everyLong) for (const w of plan.weeks) for (const s of sessions(w)) if (isLongRun(s)) Object.assign(s, everyLong)
    if (noPace) for (const w of plan.weeks) for (const s of sessions(w)) if (!isLongRun(s)) { s.distance_km = undefined; s.pace_target = undefined }
    if (share > 0) race.sessions[day] = { ...longest, distance_km: sessionKmSelfPaced(longest)! * share, duration_mins: undefined, ...shape }
    return gateViolations(plan, c.input, 'saved').filter(v => v.code === 'INV-PLAN-RACE-WEEK-SHARPENING')
  }
  it('is refused above half the longest, allowed at or below it, and silent on the untouched plan', () => {
    expect(plant(0)).toHaveLength(0)
    expect(plant(0.45)).toHaveLength(0)
    expect(plant(0.6)).toHaveLength(1)
  })

  it('prices a timed run at the plan\'s easy pace, and refuses one with no length', () => {
    const timed = (mins: number) => ({ distance_km: undefined, duration_mins: mins, pace_target: undefined })
    expect(plant(1, timed(20))).toHaveLength(0)
    expect(plant(1, timed(300))).toHaveLength(1)
    expect(plant(1, timed(20), timed(180))).toHaveLength(0)
    expect(plant(1, timed(90), timed(180))).toHaveLength(0)
    expect(plant(1, timed(120), timed(180))).toHaveLength(1)
    expect(plant(1, { distance_km: undefined, duration_mins: undefined })).toHaveLength(1)
    // A plan with no pace written anywhere still prices, from the runner's level.
    expect(plant(1, timed(20), timed(180), true)).toHaveLength(0)
    expect(plant(1, timed(120), timed(180), true)).toHaveLength(1)
    // Distance decides when there is one: 55% of the km is over, even at 48% of the minutes.
    expect(plant(1, { distance_km: 11, duration_mins: 72 }, { distance_km: 20, duration_mins: 150 })).toHaveLength(1)
  })
})
