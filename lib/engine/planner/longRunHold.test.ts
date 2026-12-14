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
import { applyDemonstratedLongRunHold } from '@/lib/engine/planner/longRunHold'
import type { PaceGuide } from '@/lib/plan/paceBands'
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

describe('§9 Am. 4–5 — the demonstrated long run is held in base and build weeks', () => {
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

  it('a held run sits in a base or build loading week, within the demonstrated run and the share cap', () => {
    for (const w of heldWeeks(held)) {
      expect(['base', 'build']).toContain(w.phase ?? 'base')
      expect(w.type).not.toBe('deload')
      expect(longOf(w)!.distance_km!).toBeLessThanOrEqual(16)
      expect(longOf(w)!.distance_km!).toBeLessThanOrEqual(
        w.weekly_km * GENERATION_CONFIG.LONG_RUN_HOLD_MAX_SHARE_PCT / 100 + GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM)
    }
  })

  it('the held plan passes the gate, including INV-PLAN-HELD-LONG-RUN-BOUNDED', () => {
    expect(gateViolations(held, base(), 'saved').filter(v => v.severity === 'error')).toEqual([])
  })

  // §9 Am. 5 (LONGRUN-HOLD-BUILD-01): the founder's first build week fell back to 13.5 km after
  // four held 16s. Build loading weeks are held too, so the long run never steps back below the
  // demonstrated run outside a deload until the plan's own run passes it.
  it('Am. 5: the first build week holds 16, not 13.5, on the same week total', () => {
    const w = held.weeks.find(x => x.phase === 'build' && x.type !== 'deload' && x.badge !== 'deload')!
    const u = unheld.weeks.find(x => x.n === w.n)!
    expect(longOf(u)!.distance_km!).toBeLessThan(16)
    expect(longOf(w)!.distance_km).toBe(16)
    expect(longOf(w)!.long_run_held).toBe(true)
    expect(w.weekly_km).toBe(u.weekly_km)
  })

  it('Am. 5: no loading week before the plan catches up runs shorter than the held run', () => {
    let held16 = false
    for (const w of held.weeks) {
      const km = longOf(w)?.distance_km
      if (km == null || w.type === 'deload' || w.badge === 'deload' || w.type === 'race') continue
      if (km >= 16) { held16 = true; if (!longOf(w)!.long_run_held) break; continue }
      expect(held16 ? `week ${w.n}: ${km}` : 'ok').toBe('ok')
    }
    expect(held16).toBe(true)
  })

  // A deload whose long run already exceeds the run a hold would reach: holding the week before it
  // would put a held run below the deload, the gate would object, and §95 would move the whole plan's
  // deloads (8 cohortGrid plans). The week is left as built instead (cohortGrid case).
  it('a week before a longer deload is not held, so the deload layout does not move', () => {
    // 🔴 PINNED START (expired 2026-12-14). Started "next Monday", the deloads land where this case exists only for
    // starts up to 2026-12-14; from 12-21 on there is no loading week before a longer deload and the first assertion
    // reads 0. The engine is a pure function of its start date and this case has no benchmark, so §10's ramp cannot
    // age it: pinning the START is safe here, unlike pinning a benchmark date (PINNED-CLOCK-01).
    const start = '2026-12-07'
    const on = (offset: number) => { const r = new Date(2026, 11, 7 + offset); return `${r.getFullYear()}-${String(r.getMonth() + 1).padStart(2, '0')}-${String(r.getDate()).padStart(2, '0')}` }
    const genAt = (o: Partial<GeneratorInput>, off = false): Plan => {
      hold.forceOff = off
      try { return generateRulePlan(base(o), 'paid', start) } finally { hold.forceOff = false }
    }
    const over = {
      race_date: on(110), race_distance_km: 21.1, goal: 'finish', target_time: undefined, age: 35,
      resting_hr: 55, max_hr: 184, current_weekly_km: 70, longest_recent_run_km: 28, training_age: '2-5yr',
      user_declared_level: 'experienced', recent_quality_training: 'regular', max_weekday_mins: 60, benchmark: undefined,
      days_available: 3, days_cannot_train: ['tuesday', 'thursday'], preferred_long_run_day: undefined,
      acknowledged_days_warning: undefined,
    } as Partial<GeneratorInput>
    const layout = (p: Plan) => p.weeks.map(w => w.badge === 'deload' || w.type === 'deload').join()
    const h = genAt(over)
    // The guard's own case is present: a loading week, below the demonstrated run, whose next deload
    // has the longer long run, left unheld (code review: the layout alone passes without the guard).
    const dl = (w?: Plan['weeks'][number]) => !!w && (w.badge === 'deload' || w.type === 'deload')
    const guarded = h.weeks.filter((w, k) => !dl(w) && w.phase === 'build' && dl(h.weeks[k + 1])
      && (longOf(h.weeks[k + 1])?.distance_km ?? 0) > (longOf(w)?.distance_km ?? 0) && !longOf(w)?.long_run_held
      && (longOf(w)?.distance_km ?? 99) < 28)
    expect(guarded.length).toBeGreaterThan(0)
    expect(heldWeeks(h).some(w => w.phase === 'build')).toBe(true)
    expect(layout(h)).toBe(layout(genAt(over, true)))
  })

  // §40c's shortfall note counts weekday easy runs pinned at the cap. The hold shortens some of them to
  // pay for the long run; read after, the note vanished from plans whose loss to the cap was the same
  // (252 cohortGrid plans changed the figure). They are read at their length before the hold.
  it('the weekday-cap shortfall note is the same held or unheld (cohortGrid case)', () => {
    const over = {
      race_date: raceOn(110), race_distance_km: 21.1, goal: 'finish', target_time: undefined, age: 35,
      resting_hr: 55, max_hr: 184, current_weekly_km: 50, longest_recent_run_km: 20, training_age: undefined,
      user_declared_level: 'intermediate', recent_quality_training: 'occasional', max_weekday_mins: 60, benchmark: undefined,
      days_available: 4, days_cannot_train: [], preferred_long_run_day: undefined, acknowledged_days_warning: undefined,
    } as Partial<GeneratorInput>
    const h = gen(over), u = gen(over, true)
    expect(heldWeeks(h).length).toBeGreaterThan(0)
    expect(u.meta.volume_shortfall_note).toBeTruthy()
    expect(h.meta.volume_shortfall_note).toBe(u.meta.volume_shortfall_note)
    expect(h.meta.volume_shortfall_pct).toBe(u.meta.volume_shortfall_pct)
  })

  // Code review: once the plan's own long run has reached the demonstrated run, a shorter build week
  // after it is §9's deliberate step-back, not a dip, and is left alone.
  it('a build step-back after the plan has caught up is not held', () => {
    const pace = { minPerKmEasy: 6 } as PaceGuide
    const easy = (km: number): Session => ({ type: 'easy', label: 'Easy run', distance_km: km, duration_mins: km * 6 } as Session)
    const long = (km: number): Session => ({ type: 'easy', role: 'long_run', label: 'Long run', distance_km: km, duration_mins: km * 6 } as Session)
    const wk = (n: number, phase: string, lr: number): Plan['weeks'][number] => {
      const sessions = { tue: easy(9), thu: easy(9), fri: easy(9), sun: long(lr) }
      return { n, phase, type: 'loading', weekly_km: 27 + lr, sessions } as unknown as Plan['weeks'][number]
    }
    const weeks = [wk(1, 'build', 14), wk(2, 'build', 17), wk(3, 'build', 14), wk(4, 'build', 20)]
    applyDemonstratedLongRunHold(weeks, base({ longest_recent_run_km: 16, current_weekly_km: 30 }), pace)
    expect(longOf(weeks[0])?.long_run_held).toBe(true)
    expect(longOf(weeks[2])?.distance_km).toBe(14)
    expect(longOf(weeks[2])?.long_run_held).toBeUndefined()
  })

  // The easy run nearest the long run gives first on a tie, so the second-largest session moves
  // AWAY from it (§7). Measured: the hold had added 597 spacing warnings; this order removes 963.
  it('the hold adds no §7 spacing warning to the plan it holds', () => {
    const spaced = (p: Plan, over: Partial<GeneratorInput> = {}) =>
      gateViolations(p, base(over), 'saved').filter(v => v.code === 'INV-PLAN-LARGEST-SESSIONS-SPACED').length
    expect(spaced(held)).toBeLessThanOrEqual(spaced(unheld))
    // A half runner whose two easy runs tie on Monday and Friday around a Sunday long run: trimmed
    // in the wrong order, Monday is left the larger and sits a day from Sunday (cohortGrid case).
    const tie = {
      race_date: raceOn(110), race_distance_km: 21.1, goal: 'finish', target_time: undefined, age: 35,
      resting_hr: 55, max_hr: 184, current_weekly_km: 50, longest_recent_run_km: 20, training_age: undefined,
      user_declared_level: 'intermediate', recent_quality_training: 'occasional', max_weekday_mins: 60,
      benchmark: { type: 'race', distance_km: 5, time: '0:27:30', date: benchmarkDate },
      days_available: 4, days_cannot_train: [], preferred_long_run_day: undefined, acknowledged_days_warning: undefined,
    } as Partial<GeneratorInput>
    const tieHeld = gen(tie)
    expect(heldWeeks(tieHeld).length).toBeGreaterThan(0)
    expect(spaced(tieHeld, tie)).toBeLessThanOrEqual(spaced(gen(tie, true), tie))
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

  it('fires on a held stamp in a peak week (peak long runs alternate by design, §4)', () => {
    const p = gen()
    const w = p.weeks.find(x => x.phase === 'peak' && x.type !== 'deload' && x.badge !== 'deload')!
    longOf(w)!.long_run_held = true
    expect(rule(p).map(v => v.week)).toContain(w.n)
  })

  it('fires when a held build run is longer than every unheld build/peak long run', () => {
    const p = gen()
    const w = p.weeks.find(x => x.phase === 'build' && longOf(x)?.long_run_held)!
    for (const x of p.weeks) if ((x.phase === 'build' || x.phase === 'peak') && x !== w) { const l = longOf(x); if (l?.distance_km && !l.long_run_held) l.distance_km = 12 }
    longOf(w)!.distance_km = 15
    expect(rule(p).map(v => v.week)).toContain(w.n)
  })

  it('fires when a held run is longer than anything the plan reaches in build or peak', () => {
    const p = gen()
    for (const w of p.weeks) if (w.phase === 'build' || w.phase === 'peak') { const l = longOf(w); if (l?.distance_km) l.distance_km = 10 }
    expect(rule(p).length).toBeGreaterThan(0)
  })
})
