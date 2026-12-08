// LONGRUN-SEED-01 — §9 Amendment 4 (Coaching Board 2026-12-08, second sitting).
//
// The case that found it: a 30 km/week marathoner who has run 16 km every week for two months was
// handed a 10 km long run in week 1 and rebuilt to 16 by week 8. In base loading weeks the
// demonstrated long run is now held, and the easy runs pay for it, so the week does not grow.
import { describe, it, expect, vi } from 'vitest'

// The plan-level eligibility decision, switchable, so a held plan can be compared with the same
// plan unheld. The pass itself runs for real.
const hold = vi.hoisted(() => ({ forceOff: false }))
vi.mock('@/lib/engine/planner/longRunHold', async (orig) => {
  const real = await orig<typeof import('@/lib/engine/planner/longRunHold')>()
  return {
    ...real,
    holdsDemonstratedLongRun: (...a: Parameters<typeof real.holdsDemonstratedLongRun>) =>
      !hold.forceOff && real.holdsDemonstratedLongRun(...a),
  }
})

import { generateRulePlan } from '@/lib/plan/ruleGeneration'
import { gateViolations } from '@/lib/engine/gate'
import { slowGoalDates } from '@/lib/plan/slowGoalGrid'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { longRunTimeCapMins } from '@/lib/plan/longRunTimeCap'
import type { GeneratorInput, Plan, Session } from '@/types/plan'

// Dates derived from today, never pinned (CLAUDE.md: a pinned benchmark date ages under §10's ramp).
const { planStart, benchmarkDate } = slowGoalDates()
const raceOn = (offset: number) => {
  const [y, m, d] = planStart.split('-').map(Number)
  const r = new Date(y, m - 1, d + offset)
  return `${r.getFullYear()}-${String(r.getMonth() + 1).padStart(2, '0')}-${String(r.getDate()).padStart(2, '0')}`
}

// The founder's London inputs, as the wizard sends them.
const base = (over: Partial<GeneratorInput> = {}): GeneratorInput => ({
  athlete_name: 'Test', age: 44, race_name: 'Spring Marathon', race_date: raceOn(132),
  race_distance_km: 42.2, terrain: 'road', resting_hr: 48, max_hr: 185, training_age: '2-5yr',
  user_declared_level: 'experienced',
  benchmark: { type: 'race', distance_km: 10, time: '0:49:00', date: benchmarkDate },
  current_weekly_km: 30, longest_recent_run_km: 16, preferred_long_run_day: 'sun',
  recent_quality_training: 'regular', max_weekday_mins: 75,
  days_available: 4, days_cannot_train: ['monday', 'wednesday', 'saturday'],
  goal: 'time_target', target_time: '3:59:00',
  // A 4-day marathon time goal warns (§52b); the wizard asks the runner to acknowledge it.
  acknowledged_days_warning: true,
  ...over,
} as GeneratorInput)

const gen = (over: Partial<GeneratorInput> = {}, off = false): Plan => {
  hold.forceOff = off
  try { return generateRulePlan(base(over), 'paid', planStart) } finally { hold.forceOff = false }
}
const longOf = (w: Plan['weeks'][number]) =>
  Object.values(w.sessions).find(s => s?.role === 'long_run') as Session | undefined
const heldWeeks = (p: Plan) => p.weeks.filter(w => longOf(w)?.long_run_held)

describe('§9 Am. 4 — the demonstrated long run is held in base weeks', () => {
  const held = gen()
  const unheld = gen({}, true)

  it('the founder case: week 1 opens on the 16 km the runner already runs, not 10', () => {
    const w1 = held.weeks.find(w => w.n === 1)!
    expect(longOf(w1)?.distance_km).toBe(16)
    expect(longOf(w1)?.long_run_held).toBe(true)
    expect(longOf(unheld.weeks.find(w => w.n === 1)!)?.distance_km).toBeLessThan(16)
  })

  it('only the held weeks change, and each delivers exactly what it delivered unheld', () => {
    expect(heldWeeks(held).length).toBeGreaterThanOrEqual(3)
    const strip = (w: Plan['weeks'][number]) => JSON.stringify(w)
    held.weeks.forEach((w, i) => {
      const u = unheld.weeks[i]
      if (longOf(w)?.long_run_held) expect(w.weekly_km, `week ${w.n}`).toBe(u.weekly_km)
      else expect(strip(w), `week ${w.n} is not held and must not move`).toBe(strip(u))
    })
  })

  it('a held run sits in a base loading week, within the demonstrated run and the share cap', () => {
    for (const w of heldWeeks(held)) {
      expect(w.phase ?? 'base').toBe('base')
      expect(w.type).not.toBe('deload')
      expect(longOf(w)!.distance_km!).toBeLessThanOrEqual(16)
      expect(longOf(w)!.distance_km!).toBeLessThanOrEqual(
        w.weekly_km * GENERATION_CONFIG.LONG_RUN_HOLD_MAX_SHARE_PCT / 100 + GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM)
    }
  })

  it('the held plan passes the gate, including INV-PLAN-HELD-LONG-RUN-BOUNDED', () => {
    expect(gateViolations(held, base(), 'saved').filter(v => v.severity === 'error')).toEqual([])
  })
})

describe('§9 Am. 4 × §4 — three held weeks in a row stay at the demonstrated run', () => {
  // Decided during construction, §4's repeat ceiling raised the third of three identical held runs by
  // 1 km, past the demonstrated run (61 corpus plans). The hold now runs after it.
  const over = {
    // 23 weeks on a 3-week cadence puts weeks 4, 5 and 6 in base, all held at 12.
    race_date: raceOn(160), current_weekly_km: 20, longest_recent_run_km: 12, days_available: 4, days_cannot_train: [],
    training_age: '2-5yr', user_declared_level: undefined, recent_quality_training: 'none',
    goal: 'finish', target_time: undefined, max_weekday_mins: undefined,
  } as Partial<GeneratorInput>
  it('a 20 km/week runner with a 12 km long run: no held run passes 12, and the gate is clean', () => {
    const p = gen(over)
    const runs = heldWeeks(p).map(w => longOf(w)!.distance_km!)
    expect(heldWeeks(p).map(w => w.n).join(',')).toContain('4,5,6')
    expect(Math.max(...runs)).toBe(12)
    expect(gateViolations(p, base(over), 'saved').filter(v => v.code === 'INV-PLAN-HELD-LONG-RUN-BOUNDED')).toEqual([])
  })
})

describe('§9 Am. 4 × §9/§40 — the time cap is read on the run\'s own pace', () => {
  // A 70 km/week runner with a 32 km long run: priced at easy pace the hold fitted, at the long run's
  // own pace it came out 211 min against a 210-min cap (11 envelope plans).
  it('a held run never passes the long-run minutes cap', () => {
    // The envelope input that found it. No benchmark, so no clock: its pinned dates cannot age.
    const input = {
      athlete_name: 'Envelope', age: 38, race_name: 'Target race', primary_metric: 'distance',
      race_distance_km: 42.2, race_date: '2027-02-22', plan_start: '2026-11-02', goal: 'time_target',
      target_time: '4:15:00', user_declared_level: 'intermediate', training_age: '2-5yr', resting_hr: 55,
      max_hr: 185, current_weekly_km: 70, longest_recent_run_km: 32, days_available: 4, injury_history: [],
      hard_session_relationship: 'neutral', recent_quality_training: 'occasional',
      acknowledged_days_warning: true, acknowledged_prep_warning: true,
    } as unknown as GeneratorInput
    const p = generateRulePlan(structuredClone(input), 'paid', '2026-11-02', undefined, '2026-10-30')
    expect(heldWeeks(p).length).toBeGreaterThan(0)
    const capMins = longRunTimeCapMins(input)
    for (const w of heldWeeks(p)) expect(longOf(w)!.duration_mins!, `week ${w.n}`).toBeLessThanOrEqual(capMins)
    expect(gateViolations(p, input, 'saved').filter(v => v.code === 'INV-PLAN-LONG-CAP-MINS')).toEqual([])
  })
})

describe('§9 Am. 4 — the hold never reaches outside its week (code review)', () => {
  it('a long run on a weekday is not held: lengthening it could cross §81 and reclassify the plan', () => {
    const over = { days_cannot_train: ['saturday', 'sunday', 'monday'] } as Partial<GeneratorInput>
    const p = gen(over)
    const days = p.weeks.filter(w => w.n >= 1 && w.phase === 'base').map(w =>
      (Object.entries(w.sessions) as [string, Session | undefined][]).find(([, s]) => s?.role === 'long_run')?.[0])
    expect(days.some(d => d && d !== 'sat' && d !== 'sun'), 'the long run lands on a weekday').toBe(true)
    expect(heldWeeks(p).map(w => w.n)).toEqual([])
  })

  it('tight weekday caps × days × demonstrated runs: holds happen, and no hard rule fires', () => {
    let held = 0
    for (const cap of [30, 45, 60]) for (const days of [3, 4, 5]) for (const lr of [14, 18, 22]) {
      const over = { max_weekday_mins: cap, days_available: days, days_cannot_train: [], longest_recent_run_km: lr,
        current_weekly_km: 32, goal: 'finish', target_time: undefined } as Partial<GeneratorInput>
      const p = gen(over)
      if (heldWeeks(p).length) held++
      const errors = gateViolations(p, base(over), 'saved').filter(v => v.severity === 'error')
      expect(errors.map(v => v.code), JSON.stringify({ cap, days, lr })).toEqual([])
    }
    expect(held).toBeGreaterThan(10)
  })
})

describe('§9 Am. 4 — who is not held', () => {
  const cases: [string, Partial<GeneratorInput>][] = [
    ['an injury history (§9 Am. 3, §12)', { injury_history: ['knee'] } as Partial<GeneratorInput>],
    ['§29 fresh from a layoff', { weeks_at_current_volume: 2 } as Partial<GeneratorInput>],
    ['a gap under one §45 step (16 km vs 28% of 45 km = 12.6)', { current_weekly_km: 45 }],
    ['a 10K (not a half or marathon)', { race_distance_km: 10, target_time: '0:47:00' }],
    ['a beginner (duration-anchored)', { user_declared_level: 'beginner', training_age: '<6mo', recent_quality_training: 'none' } as Partial<GeneratorInput>],
  ]
  for (const [name, over] of cases) {
    it(name, () => { expect(heldWeeks(gen(over)).map(w => w.n)).toEqual([]) })
  }
})

describe('INV-PLAN-HELD-LONG-RUN-BOUNDED reads the stamp, not the producer', () => {
  const rule = (p: Plan, over: Partial<GeneratorInput> = {}) =>
    gateViolations(p, base(over), 'saved').filter(v => v.code === 'INV-PLAN-HELD-LONG-RUN-BOUNDED')

  it('fires on a held run longer than the demonstrated run', () => {
    const p = gen()
    const lr = longOf(heldWeeks(p)[0])!
    lr.distance_km = 17
    expect(rule(p).length).toBeGreaterThan(0)
  })

  it('fires on a held stamp in a plan the hold excludes (injury history)', () => {
    const p = gen()
    expect(rule(p, { injury_history: ['knee'] } as Partial<GeneratorInput>).length).toBeGreaterThan(0)
  })

  it('fires when the deload after a held week has the longer long run', () => {
    const p = gen()
    const i = p.weeks.findIndex((w, k) => longOf(w)?.long_run_held && p.weeks[k + 1]?.type === 'deload')
    longOf(p.weeks[i + 1])!.distance_km = longOf(p.weeks[i])!.distance_km! + 1
    expect(rule(p).map(v => v.week)).toContain(p.weeks[i + 1].n)
  })

  it('fires when a held run is longer than anything the plan reaches in build or peak', () => {
    const p = gen()
    for (const w of p.weeks) if (w.phase === 'build' || w.phase === 'peak') { const l = longOf(w); if (l?.distance_km) l.distance_km = 10 }
    expect(rule(p).length).toBeGreaterThan(0)
  })
})
