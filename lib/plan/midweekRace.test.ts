// RACE-WEEK-SEVEN-DAYS-01 (§26 Am. 1, Coaching Board 2027-01-01). No long run in the last 4 days before a race, whatever
// the weekday. The standing grids only race at weekends, so this is the one place every race weekday is built.
import { describe, it, expect, vi, afterAll } from 'vitest'
import { generateRulePlan } from './ruleEngine'
import { composePlanWithFoundation } from './foundationCompose'
import { GENERATION_CONFIG as G } from './generationConfig'
import { RACE_TOO_CLOSE_NOTE } from '@/lib/engine/planner/raceEveProtection'
import { sessionKmSelfPaced } from './sessionDistance'
import { isDesignedRefusal } from './designedRefusal'
import { computeTaperRecalibration, resolveTaperPhase } from './taperRecalibration'
import { isLongRun, isShakeout } from './sessionRole'
import { gateViolations } from '@/lib/engine/gate'
import { buildUserMessage, mergePlan } from '@/lib/ai/enrich'
import { classifyReshapeViolations } from '@/lib/coaching/reshapeIntroduced'
import type { Violation } from './invariants'
import type { GeneratorInput, Plan, Session } from '@/types/plan'

// Lets a plan be built with the rule switched off, to compare the two.
const rule = vi.hoisted(() => ({ on: true }))
vi.mock('@/lib/engine/planner/raceEveProtection', async orig => {
  const real = await orig<typeof import('@/lib/engine/planner/raceEveProtection')>()
  const off = () => new Map<number, number>()
  return { ...real,
    easeLongRunBeforeRace: (...a: Parameters<typeof real.easeLongRunBeforeRace>) => rule.on ? real.easeLongRunBeforeRace(...a) : off(),
    protectCrossWeekRaceEve: (...a: Parameters<typeof real.protectCrossWeekRaceEve>) => rule.on ? real.protectCrossWeekRaceEve(...a) : off() }
})

// The engine ages a benchmark against today, so today is fixed for the whole file.
vi.useFakeTimers({ toFake: ['Date'] })
vi.setSystemTime(new Date('2027-01-01T09:00:00Z'))
afterAll(() => { vi.useRealTimers() })

const START = '2026-04-27'
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
const RACES = [{ km: 5, weeks: 12, cwk: 20 }, { km: 10, weeks: 12, cwk: 30 }, { km: 21.1, weeks: 16, cwk: 35 }, { km: 42.2, weeks: 18, cwk: 45 }, { km: 50, weeks: 20, cwk: 55 }, { km: 100, weeks: 24, cwk: 70 }]
const SHAPES: Record<string, { weeks?: number; [k: string]: unknown }> = {
  beginner: { user_declared_level: 'beginner', training_age: '<6mo', days_available: 3 },
  steady: { user_declared_level: 'intermediate', training_age: '2-5yr', days_available: 4 },
  'blocked days': { user_declared_level: 'intermediate', training_age: '2-5yr', days_available: 4, days_cannot_train: ['mon', 'sun'] },
  slow: { user_declared_level: 'intermediate', training_age: '2-5yr', days_available: 4, benchmark: { type: 'race', distance_km: 5, time: '0:42:00', benchmark_date: '2026-04-20' } },
  'short weekdays': { user_declared_level: 'intermediate', training_age: '2-5yr', days_available: 4, max_weekday_mins: 45 },
  'sore knee': { user_declared_level: 'intermediate', training_age: '2-5yr', days_available: 4, injury_history: ['knee'] },
  'low volume': { user_declared_level: 'intermediate', training_age: '2-5yr', days_available: 2, current_weekly_km: 6, longest_recent_run_km: 3 },
  'low volume, six weeks': { weeks: 6, user_declared_level: 'intermediate', training_age: '2-5yr', days_available: 2, current_weekly_km: 6, longest_recent_run_km: 3 },
  'knee on low volume': { user_declared_level: 'intermediate', training_age: '2-5yr', days_available: 3, current_weekly_km: 20, longest_recent_run_km: 8, injury_history: ['knee'] },
}
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
type Case = { name: string; day: number; input: GeneratorInput; plan: Plan }
const cases: Case[] = []
let refused = 0
for (const r of RACES) for (const [shape, { weeks = r.weeks, ...extra }] of Object.entries(SHAPES)) for (let day = 0; day < 7; day++) {
  const input = {
    athlete_name: 'A', age: 38, race_name: 'R', race_distance_km: r.km, race_date: iso(Date.parse(START) + ((weeks - 1) * 7 + day) * 864e5),
    goal: 'finish', resting_hr: 55, max_hr: 184, current_weekly_km: r.cwk, longest_recent_run_km: Math.round(r.cwk * 0.4),
    hard_session_relationship: 'neutral', injury_history: [], plan_start: START, ...extra,
  } as unknown as GeneratorInput
  try {
    const raw = generateRulePlan(input, 'paid', START, undefined, START)
    cases.push({ name: `${r.km} km, ${shape}, race ${DAYS[day]}`, day, input, plan: composePlanWithFoundation(raw, input, START, 'add').plan })
  } catch (e) { if (!isDesignedRefusal(e)) throw e; refused++ }   // a broken rule throws here and must not read as a refusal
}
const runsBefore = (c: Case) => c.plan.weeks.flatMap(w => DAYS.flatMap((d, i) => {
  const s = w.sessions[d]
  return s && !['rest', 'race', 'strength'].includes(s.type) ? [{ s: s as Session, w, before: Math.round((Date.parse(c.input.race_date!) - Date.parse(w.date)) / 864e5) - i }] : []
}))
const eased = (c: Case) => runsBefore(c).filter(x => x.s.coach_notes?.includes(RACE_TOO_CLOSE_NOTE))

describe('§26 Am. 1: the last days before a race on any weekday', () => {
  it('builds every weekday, every distance and every kind of runner', () => {
    for (let d = 0; d < 7; d++) expect(new Set(cases.filter(c => c.day === d).map(c => c.input.race_distance_km)).size, DAYS[d]).toBe(RACES.length)
    for (const s of Object.keys(SHAPES)) expect(cases.filter(c => c.name.includes(`, ${s}, race`)).length, s).toBeGreaterThanOrEqual(7)
    expect(refused).toBeLessThan(cases.length / 4)
  })

  it('🔴 no long run within 3 days of the race, and at 4 days never over half the longest', () => {
    const longest = (c: Case) => Math.max(...runsBefore(c).filter(x => isLongRun(x.s)).map(x => sessionKmSelfPaced(x.s)!))
    const near = cases.flatMap(c => runsBefore(c).filter(x => x.before >= 1 && x.before <= G.NO_LONG_RUN_DAYS_BEFORE_RACE && isLongRun(x.s)).map(x => ({ ...x, c })))
    expect(near.filter(x => x.before < G.NO_LONG_RUN_DAYS_BEFORE_RACE).map(x => `${x.c.name}: ${x.before} days`)).toEqual([])
    expect(near.length).toBeGreaterThan(0)          // one already short enough is left alone
    for (const x of near) expect(sessionKmSelfPaced(x.s)!, x.c.name).toBeLessThanOrEqual(longest(x.c) / 2 + 0.01)
  })

  it('what replaces it is short, says why, and keeps the run on its day', () => {
    const all = cases.flatMap(c => eased(c).map(x => ({ ...x, c })))
    expect(new Set(all.map(x => x.before))).toEqual(new Set([2, 3, 4]))
    expect(new Set(all.map(x => x.s.primary_metric))).toEqual(new Set(['distance', 'duration']))   // a timed runner keeps timed runs
    for (const { s, before, w, c } of all) {
      const km = (x: Session) => sessionKmSelfPaced(x)!
      const longest = Math.max(...runsBefore(c).filter(x => isLongRun(x.s)).map(x => km(x.s)))
      const easyBefore = Math.max(...runsBefore(c).filter(x => x.w.n === w.n - 1 && x.s.type === 'easy' && !isLongRun(x.s)).map(x => km(x.s)))
      expect(s.type, c.name).toBe('easy')
      expect(km(s), c.name).toBeGreaterThan(0)
      if (before < G.NO_LONG_RUN_DAYS_BEFORE_RACE) {
        expect(s.role, c.name).toBe('shakeout')
        expect(s.duration_mins!, c.name).toBeLessThanOrEqual(G.RACE_WEEK_SHAKEOUT_MAX_MINS)
      } else expect(km(s), c.name).toBeLessThanOrEqual(Math.max(4, Math.min(longest / 2, easyBefore)) + 0.1)
      expect(w.long_run_hrs, c.name).toBeNull()
    }
  })

  it('🔴 no run anywhere is longer than with the rule off, and only the long run moves', () => {
    rule.on = false
    vi.stubEnv('NODE_ENV', 'production')            // the rule's own check would throw on the plan built without it
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      // A Monday race's eve is the older rule's (§39 Am. 1): the same promise holds for it.
      for (const c of cases.filter(x => x.day === 0 || eased(x).length > 0)) {
        const off = composePlanWithFoundation(generateRulePlan(c.input, 'paid', START, undefined, START), c.input, START, 'add').plan
        const was = new Map(runsBefore({ ...c, plan: off }).map(x => [x.before, x.s]))
        const moved = runsBefore(c).filter(x => {
          const o = was.get(x.before)!
          expect(sessionKmSelfPaced(x.s)!, `${c.name}, ${x.before} days before`).toBeLessThanOrEqual(sessionKmSelfPaced(o)! + 0.01)
          expect(x.s.duration_mins ?? 0, `${c.name}, ${x.before} days before`).toBeLessThanOrEqual(o.duration_mins ?? Infinity)
          return x.s.distance_km !== o.distance_km || x.s.duration_mins !== o.duration_mins
        })
        expect(moved.every(x => isLongRun(was.get(x.before)!)), c.name).toBe(true)
      }
    } finally { rule.on = true; vi.unstubAllEnvs(); quiet.mockRestore() }
  })

  it.each(['2027-04-05', '2027-04-06', '2027-04-07'])('🔴 a pre-race week left without its long run does not relabel the whole plan (race %s)', race_date => {
    // A 79 km/week plan that read as "built to get you round" because its last full week lost the long run.
    const start = '2026-12-21'
    const input = {
      athlete_name: 'A', race_name: 'R', race_date, race_distance_km: 21.1, goal: 'finish', age: 50, current_weekly_km: 130,
      longest_recent_run_km: 2, days_available: 4, training_age: '5yr+', recent_quality_training: 'none', user_declared_level: 'beginner',
      preferred_long_run_day: 'sun', benchmark: { type: 'race', distance_km: 21.1, time: '1:32:00', benchmark_date: '2026-10-26' },
      days_cannot_train: ['wednesday', 'friday', 'saturday'], max_weekday_mins: 120, injury_history: ['knee', 'hip'],
    } as unknown as GeneratorInput
    const plan = generateRulePlan(input, 'paid', start, undefined, start)
    const week = plan.weeks[plan.weeks.length - 2]
    const runs = Object.values(week.sessions).filter(s => s && s.type !== 'rest') as Session[]
    expect(runs.some(isLongRun)).toBe(false)
    expect(Math.max(...runs.map(s => sessionKmSelfPaced(s)!)) / week.weekly_km, 'the week no longer tests anything').toBeGreaterThan(G.LONG_RUN_MAX_PCT_OF_WEEKLY / 100)
    expect(plan.meta.volume_profile).toBe('build')
    expect(gateViolations(plan, input, 'saved').filter(v => v.code === 'INV-PLAN-LR-MAX-WEEKLY-PCT' && v.week === week.n)).toEqual([])
  })

  it('🔴 the reason survives the AI rewrite, and the AI is told about it', () => {
    const c = cases.find(x => x.name === '10 km, steady, race tue')!
    const { w } = eased(c)[0]
    const day = DAYS.find(d => w.sessions[d]?.coach_notes?.includes(RACE_TOO_CLOSE_NOTE))!
    expect(buildUserMessage(c.plan, c.input, true, 'km')).toContain(RACE_TOO_CLOSE_NOTE)
    const merged = mergePlan(c.plan, { meta: {}, weeks: [{ n: w.n, label: w.label, theme: w.theme, sessions: { [day]: { coach_notes: ['Loose legs. Nothing to prove here.'] } } }] } as never, 'paid')
    expect(merged.weeks.find(x => x.n === w.n)!.sessions[day]!.coach_notes).toEqual(['Loose legs. Nothing to prove here.', RACE_TOO_CLOSE_NOTE])
  })

  it('🔴 a taper cut for a runner who fell behind leaves the shakeout as it was', () => {
    let seen = 0
    for (const c of cases) {
      const shakes = runsBefore(c).filter(x => isShakeout(x.s))
      const taper = resolveTaperPhase(c.plan)
      if (!shakes.length || !taper) continue
      const actuals = new Map(c.plan.weeks.filter(w => w.n > 0 && w.n < taper.start_week).map(w => [w.n, w.weekly_km * 0.6]))
      const res = computeTaperRecalibration({ weeklyActuals: actuals, plan: c.plan, currentWeekN: taper.start_week })
      if (!res.applied) continue
      const now = new Map(runsBefore({ ...c, plan: res.plan! }).map(x => [x.before, x.s]))
      for (const x of shakes) { seen++; expect(now.get(x.before), c.name).toEqual(x.s) }
    }
    expect(seen).toBeGreaterThan(20)
  })

  it('a Friday, Saturday or Sunday race is untouched, and its last long run stays', () => {
    for (const c of cases.filter(x => x.day >= 4)) {
      // A long run on a day other than Sunday can still fall inside the 4 days; a weekend one cannot.
      const near = eased(c).filter(x => ['sat', 'sun'].includes(DAYS[(c.day - x.before + 14) % 7]))
      expect(near, c.name).toEqual([])
    }
  })

  it('the plans pass every rule', () => {
    expect(cases.flatMap(c => gateViolations(c.plan, c.input, 'saved').filter(v => v.severity === 'error' || v.code === 'INV-PLAN-TAPER-EASY-NON-INCREASING').map(v => `${c.name}: ${v.code}`))).toEqual([])
  })

  it('🔴 the check catches a long run planted 2, 3 or 4 days out, and allows one at 5', () => {
    const c = cases.find(x => x.name === '10 km, steady, race tue')!
    const k = c.plan.weeks.findIndex(w => w.sessions.tue?.type === 'race')
    const long = runsBefore(c).filter(x => isLongRun(x.s)).sort((a, b) => sessionKmSelfPaced(b.s)! - sessionKmSelfPaced(a.s)!)[0].s
    const plant = (day: typeof DAYS[number], over: Partial<Session> = {}) => {
      const p = structuredClone(c.plan)
      p.weeks[k - 1].sessions[day] = { ...long, ...over }
      return gateViolations(p, c.input, 'saved').filter(v => v.code === 'INV-PLAN-RACE-WEEK-SHARPENING').length
    }
    expect([plant('sun'), plant('sat'), plant('fri'), plant('thu')]).toEqual([1, 1, 1, 0])
    // On an old plan an adjustment may shorten the run or move it away from the race. Longer or nearer is a new breach.
    const found = (day: typeof DAYS[number], mins: number) => {
      const q = structuredClone(c.plan)
      q.weeks[k - 1].sessions[day] = { ...long, duration_mins: mins }
      return gateViolations(q, c.input, 'saved').filter(v => v.code === 'INV-PLAN-RACE-WEEK-SHARPENING')
    }
    const refused = (was: Violation[], now: Violation[]) => classifyReshapeViolations(was, now).blocking.length
    expect(refused(found('sun', 80), found('sun', 68)), 'shorter').toBe(0)
    expect(refused(found('sun', 80), found('sat', 80)), 'further away').toBe(0)
    expect(refused(found('sun', 68), found('sun', 80)), 'longer').toBe(1)
    expect(refused(found('sat', 80), found('sun', 80)), 'nearer').toBe(1)
    expect(refused(found('sat', 80), found('sun', 68)), 'shorter but nearer').toBe(1)
    expect(refused(found('sun', 80), [...found('sun', 68), ...found('sun', 68)]), 'one old breach excuses one').toBe(1)
    expect(refused([...found('sun', 80), ...found('sun', 90)], [...found('sun', 68), ...found('sun', 70)]), 'two excuse two').toBe(0)
    // Four days out the size is a share of the longest run, which an easing weeks earlier can lower: it must not block that.
    const p = structuredClone(c.plan)
    p.weeks[k - 1].sessions.fri = { ...long }
    expect(gateViolations(p, c.input, 'saved').find(v => v.code === 'INV-PLAN-RACE-WEEK-SHARPENING')!.severity).toBe('warn')
    const half = sessionKmSelfPaced(long)! / 2
    expect(plant('fri', { distance_km: half, duration_mins: 60 })).toBe(0)     // at 4 days, half is allowed
    expect(plant('sat', { distance_km: half, duration_mins: 60 })).toBe(1)     // at 3 days, 60 minutes is not
    expect(plant('sat', { distance_km: undefined, duration_mins: undefined })).toBe(1)
  })
})
