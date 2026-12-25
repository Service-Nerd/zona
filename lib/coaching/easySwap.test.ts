import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { checkAdjustmentTriggers, type AdjustmentCheckInput } from './planAdjustment'
import { runAdjustmentEngine, weekWordsAreEngines } from './adjustmentEngine'
import { easyReferenceFor, swapToEasy } from './easySwap'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { orderedWeekSessions } from '@/lib/plan/weekSessions'
import { isLongRun, isQualitySession } from '@/lib/plan/sessionRole'
import { adapt } from '@/lib/engine/adapt'
import { minPerKmOf } from '@/lib/plan/scaleSessionAnchors'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { validateStoredPlan } from '@/lib/plan/validateStoredPlan'
import type { GeneratorInput, Plan, Session, Week } from '@/types/plan'

const START = '2026-04-27'
const build = (over: Partial<GeneratorInput> = {}): Plan => generateRulePlan({
  race_date: '2026-08-16', race_distance_km: 21.1, race_name: 'Test HM', goal: 'time_target', target_time: '1:50:00',
  user_declared_level: 'intermediate', current_weekly_km: 35, longest_recent_run_km: 14, days_available: 4, age: 40,
  resting_hr: 55, max_hr: 182, benchmark: { type: 'race', distance_km: 10, time: '49:30' }, ...over,
} as unknown as GeneratorInput, 'paid', START)

const plan = build()
const hardWeek = (p: Plan): Week => p.weeks.filter(w => w.phase === 'build' && Object.values(w.sessions).some(s => isQualitySession(s as Session)))[1]
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
const base = (p: Plan, w: Week): AdjustmentCheckInput => ({
  currentWeekN: w.n, totalWeeks: p.weeks.length, currentWeekSessions: orderedWeekSessions(w), plan: p, linkedKm: 0, offPlanKm: 0,
  plannedKm: 0, priorWeeksKm: [], hrInZoneData: [], efTrendPct: null, adjustmentsThisWeek: 0, currentPhase: 'build',
})
const w = hardWeek(plan)
const week = orderedWeekSessions(w)
const at = week.findIndex(isQualitySession)
const hard = week[at]
const easy = week.find(s => s.type === 'easy' && !isLongRun(s))!

const BUILDERS: Record<string, Partial<AdjustmentCheckInput>> = {
  'recovery signals': { readinessSignal: { sessionType: 'quality', sessionDay: DAYS[at], isElevatedRHR: true, isLowHRV: true,
    isShortSleep: false, isPoorSleepQuality: false, softeningWarranted: true, hasBaseline: true } },
  'heavy sessions': { recentFatigueRows: [1, 2, 3].map(() => ({ fatigue_tag: 'Wrecked', skip_reason: null })) },
  'aerobic efficiency': { efTrendPct: -14 },
}

describe('SWAP-TO-EASY-KEEPS-SESSION-01 — a hard session swapped to easy IS an easy run', () => {
  it('the fixture has something to leak', () => {
    expect(hard.derived_set && hard.catalogue_id && hard.pace_target && hard.hr_target).toBeTruthy()
    expect(hard.pace_target).not.toBe(easy.pace_target)
    expect(hard.hr_target).not.toBe(easy.hr_target)
  })

  it.each(Object.keys(BUILDERS))('🔴 %s: only the slot survives, and the targets are the runner\'s own easy ones', key => {
    const dirty = { ...hard, field_added_next_year: 'x', weekday_overrun_note: 'Over your limit.', hr_band_vdot: 41 } as Session
    const sessions = week.map((s, i) => (i === at ? dirty : s))
    const out = checkAdjustmentTriggers({ ...base(plan, w), ...BUILDERS[key], currentWeekSessions: sessions })!
    const after = out.sessionsAfter[at]
    const allowed = ['id', 'type', 'label', 'detail', 'distance_km', 'duration_mins', 'primary_metric', 'zone', 'hr_target',
      'pace_target', 'rpe_target', 'coach_notes', 'enrichment_reverted', ...(key === 'recovery signals' ? ['eased_for'] : [])]
    expect(Object.keys(after).filter(k => !allowed.includes(k))).toEqual([])
    expect(after).toMatchObject({ id: hard.id, type: 'easy', label: 'Easy run — Zone 2', zone: easy.zone, hr_target: easy.hr_target,
      pace_target: easy.pace_target, rpe_target: easy.rpe_target })
    expect(after.coach_notes).toHaveLength(1)
    expect(after.enrichment_reverted, 'the engine wrote this note, so it carries no coach mark').toBe(true)
  })

  it('🔴 §90 Am. 1: the time is held, so the distance falls to what easy pace covers', () => {
    const after = swapToEasy(hard, at, week, w.n, ['n'], plan)
    expect(after.duration_mins!).toBeLessThanOrEqual(hard.duration_mins!)
    expect(after.duration_mins!).toBeGreaterThan(hard.duration_mins! - 5)
    expect(after.distance_km!).toBeLessThan(hard.distance_km!)
    expect(after.duration_mins! / after.distance_km!).toBeCloseTo(minPerKmOf(easy)!, 0)
  })

  it('🔴 §9: the long run stays the longest, measured on the long run the week ends up with', () => {
    const big = { ...hard, distance_km: 16, duration_mins: 100 } as Session
    const sessions = week.map((s, i) => (i === at ? big : s))
    const out = checkAdjustmentTriggers({ ...base(plan, w), ...BUILDERS['heavy sessions'], currentWeekSessions: sessions })!
    const long = out.sessionsAfter.find(isLongRun)!
    expect(long.distance_km!).toBeLessThan(week.find(isLongRun)!.distance_km!)
    expect(long.distance_km! / out.sessionsAfter[at].distance_km!).toBeGreaterThanOrEqual(GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY)
  })

  it('🔴 an easy run is not exempt from the weekday limit the hard session was exempt from (§81)', () => {
    const capped = { ...plan, meta: { ...plan.meta, generator_input: { ...plan.meta.generator_input!, max_weekday_mins: 40 } } } as Plan
    expect(hard.duration_mins!).toBeGreaterThan(40)
    expect(at).toBeLessThan(5)
    expect(swapToEasy(hard, at, week, w.n, ['n'], capped).duration_mins!).toBeLessThanOrEqual(40)
  })

  it('🔴 a slow runner\'s short hard session becomes a run by time: never under the minimum distance, never longer', () => {
    const slow = week.map(s => (s === easy ? { ...s, pace_target: '12:45 /km', distance_km: 4, duration_mins: 51 } : s))
    const after = swapToEasy({ ...hard, distance_km: 3, duration_mins: 36 } as Session, at, slow, w.n, ['n'], plan)
    expect(after).toMatchObject({ duration_mins: 36, primary_metric: 'duration' })
    expect(after.distance_km).toBeUndefined()
  })

  it('🔴 §117: on a run-walk plan the easy run keeps its walk breaks', () => {
    const strategy = { run_mins: 4, walk_mins: 1 } as unknown as Session['run_walk_strategy']
    const walking = week.map(s => (s === easy ? { ...s, run_walk_strategy: strategy } : s))
    expect(swapToEasy(hard, at, walking, w.n, ['n'], plan).run_walk_strategy).toEqual(strategy)
  })

  it('🔴 a session already run this week is left alone, and with none left there is no swap', () => {
    const run = (key: string, settledDays: number[]) => checkAdjustmentTriggers({ ...base(plan, w), ...BUILDERS[key], settledDays })
    expect(run('aerobic efficiency', [at])).toBeNull()
    const long = week.findIndex(isLongRun)
    const fatigue = run('heavy sessions', [at])!
    expect(fatigue.sessionsAfter[at]).toEqual(hard)
    expect(fatigue.summary).not.toMatch(/swapped/i)
    expect(run('heavy sessions', [at, long])).toBeNull()
    const second = (at + 1) % 7
    const two = week.map((s, i) => (i === second ? { ...hard, id: 'second' } : s)) as Session[]
    const half = checkAdjustmentTriggers({ ...base(plan, w), ...BUILDERS['aerobic efficiency'], currentWeekSessions: two, settledDays: [at] })!
    expect([half.sessionsAfter[at], half.sessionsAfter[second].type]).toEqual([hard, 'easy'])
    const engine = (over: object) => runAdjustmentEngine({ plan, weekN: w.n, isManual: false, adjustmentsThisWeek: 0, completions: [], weeklyLoad: new Map(),
      analyses: [{ week_n: w.n, session_day: DAYS[(at + 1) % 7], ef_trend_pct: -14 }] as never, now: `${w.date}T09:00:00Z`, ...over })
    const wasSwapped = (o: ReturnType<typeof engine>) => o.kind === 'adjustment' && o.proposed.adjustmentType === 'swap_session'
    expect(wasSwapped(engine({}))).toBe(true)
    expect(wasSwapped(engine({ analyses: [{ week_n: w.n, session_day: DAYS[at], ef_trend_pct: -14 }] }))).toBe(false)
    expect(wasSwapped(engine({ loggedDays: [DAYS[at]] }))).toBe(false)
    // Moved to later in the week: its original day has passed and it is still to run.
    expect(wasSwapped(engine({ now: new Date(Date.parse(`${w.date}T09:00:00Z`) + 5 * 864e5).toISOString() }))).toBe(true)
  })

  it('🔴 a worn-out runner with nothing left to ease is not told they are fitter', () => {
    const fitter = { weeksIntoPlan: 8, recentQualityAnalyses: [1, 2, 3].map(i => ({ paceScore: 40, hrAboveCeilingPct: 5, weekN: w.n - i })) }
    const type = (over: Partial<AdjustmentCheckInput>) => checkAdjustmentTriggers({ ...base(plan, w), ...fitter, ...over })?.trigger.type
    expect(type({}), 'the fixture must reach the signal').toBe('fitness_signal')
    const settledDays = [0, 1, 2, 3, 4, 5, 6]
    expect(type({ ...BUILDERS['heavy sessions'], settledDays })).toBeUndefined()
    expect(type({ ...BUILDERS['aerobic efficiency'], settledDays })).toBeUndefined()
  })

  it('🔴 an earlier load trim does not shrink the swap: its size comes from the printed easy pace', () => {
    const trimmed = week.map(s => (s.type === 'easy' ? { ...s, distance_km: s.distance_km! * 0.85 } : s)).map((s, i) => (i === at ? hard : s))
    const longBack = trimmed.map((s, i) => (isLongRun(s) ? week[i] : s))
    expect(swapToEasy(hard, at, longBack, w.n, ['n'], plan)).toEqual(swapToEasy(hard, at, week, w.n, ['n'], plan))
  })

  it('🔴 what is saved on confirm is the plan that was checked, and undoing it gives the sessions back with words that fit them', () => {
    const noRests = (p: Plan) => ({ ...p, weeks: p.weeks.map(y => ({ ...y, sessions: Object.fromEntries(Object.entries(y.sessions).filter(([, s]) => s && s.type !== 'rest')) })) })
    let copy = 0, tuneUp = 0
    for (const key of ['ef_decline', 'fatigue_accumulation']) for (const x of plan.weeks) {
      const now = `${x.date}T09:00:00Z`
      const worn = [1, 2, 3].map(() => ({ week_n: x.n - 1, session_day: 'mon', fatigue_tag: 'Wrecked', skip_reason: null, status: 'complete' }))
      const out = runAdjustmentEngine({ plan, weekN: x.n, isManual: false, adjustmentsThisWeek: 0, weeklyLoad: new Map(), now, completions: key === 'ef_decline' ? [] : worn,
        analyses: (key === 'ef_decline' ? [{ week_n: x.n, session_day: DAYS[orderedWeekSessions(x).findIndex(s => s.type === 'rest')], ef_trend_pct: -14 }] : []) as never })
      if (out.kind !== 'adjustment' || out.proposed.adjustmentType !== 'swap_session') continue
      const { sessionsBefore: from, sessionsAfter: to } = out.proposed
      const event = { kind: 'proposal_answered' as const, weekN: x.n, triggerType: key, now }
      const confirmed = adapt({ ...event, plan, from, to, answer: 'confirmed' })
      if (!confirmed.ok) throw new Error(confirmed.reason)
      // The checked plan spells out rest days; the saved one leaves them unset. Nothing else may differ.
      expect(noRests(confirmed.plan)).toEqual(noRests(out.updatedPlan))
      const saved = confirmed.plan.weeks.find(y => y.n === x.n)!
      if (saved.label !== x.label || saved.theme !== x.theme) copy++
      if (confirmed.plan.weeks.some((y, i) => y.tune_up_callout !== plan.weeks[i].tune_up_callout)) tuneUp++
      const undone = adapt({ ...event, plan: confirmed.plan, from: to, to: from, answer: 'undone' })
      const back = undone.ok ? undone.plan : null
      const y = back!.weeks.find(z => z.n === x.n)!
      expect([y.sessions, y.quality_downgraded]).toEqual([x.sessions, undefined])
      expect(validateStoredPlan(back!).map(v => v.code).filter(c => /COPY|TUNE/.test(c))).toEqual(validateStoredPlan(plan).map(v => v.code).filter(c => /COPY|TUNE/.test(c)))
      // Words confirm never touched are not rewritten; words it did are the engine's for the sessions now there.
      if (saved.label === x.label && saved.theme === x.theme && !weekWordsAreEngines(confirmed.plan, x.n)) expect([y.label, y.theme]).toEqual([x.label, x.theme])
      if (saved.label !== x.label) expect(y.label).not.toBe(saved.label)
      const declined = adapt({ ...event, plan, from: to, to: from, answer: 'declined' })
      expect(declined.ok && declined.plan).toEqual(plan)
    }
    expect(Math.min(copy, tuneUp), 'weeks whose words, and whose tune-up offer, really moved').toBeGreaterThan(0)
  })

  it('🔴 undo: a recovery ease gives the words back too, and a coach-written week keeps its own', () => {
    const relabelled = plan.weeks.find(x => x.phase === 'build' && /quality/i.test(x.label ?? '') && orderedWeekSessions(x).some(isQualitySession))!
    const there = (p: Plan, triggerType: string) => {
      const x = p.weeks.find(y => y.n === relabelled.n)!
      const from = orderedWeekSessions(x)
      const to = from.map((s, i) => (isQualitySession(s) ? swapToEasy(s, i, from, x.n, ['n'], p) : s))
      const event = { kind: 'proposal_answered' as const, weekN: x.n, triggerType, now: 'n' }
      const on = adapt({ ...event, plan: p, from, to, answer: 'confirmed' })
      const off = on.ok ? adapt({ ...event, plan: on.plan, from: to, to: from, answer: 'undone' }) : on
      const words = (o: typeof on) => o.ok && [o.plan.weeks.find(y => y.n === x.n)!.label, o.plan.weeks.find(y => y.n === x.n)!.theme].join('|')
      return { was: [x.label, x.theme].join('|'), on: words(on), off: words(off) }
    }
    const eased = there(plan, 'readiness_signal')
    expect(eased.on).not.toBe(eased.was)
    expect(eased.off).toBe(eased.was)
    const coached = { ...plan, weeks: plan.weeks.map(y => (y.n === relabelled.n ? { ...y, label: 'Finding your rhythm', theme: 'Patience pays this week.' } : y)) } as Plan
    expect(there(coached, 'ef_decline')).toMatchObject({ on: 'Finding your rhythm|Patience pays this week.', off: 'Finding your rhythm|Patience pays this week.' })
  })

  it('🔴 a change that removed no hard session is not stamped as a downgrade', () => {
    const none = { ...plan, weeks: plan.weeks.map(y => (y.n === w.n ? { ...y, sessions: { ...y.sessions, [DAYS[at]]: easy } } : y)) } as Plan
    const from = orderedWeekSessions(none.weeks.find(y => y.n === w.n)!)
    const to = from.map(s => (isLongRun(s) ? { ...s, distance_km: s.distance_km! * 0.8 } : s))
    const out = adapt({ kind: 'proposal_answered', plan: none, weekN: w.n, from, to, triggerType: 'fatigue_accumulation', now: 'n', answer: 'confirmed' })
    expect(out.ok && out.plan.weeks.find(y => y.n === w.n)!.quality_downgraded).toBeUndefined()
  })

  it('🔴 declining a change writes nothing but the days, even on a week whose words are already out of date', () => {
    const stale = { ...plan, weeks: plan.weeks.map(y => (y.n === w.n ? { ...y, label: 'Threshold week', theme: 'Intervals return.', sessions: { ...y.sessions, [DAYS[at]]: easy } } : y)) } as Plan
    const days = orderedWeekSessions(stale.weeks.find(y => y.n === w.n)!)
    const event = { kind: 'proposal_answered' as const, plan: stale, weekN: w.n, from: days, to: days, triggerType: 'ef_decline', now: 'n' }
    const label = (o: ReturnType<typeof adapt<typeof event & { answer: 'declined' | 'confirmed' }>>) => o.ok && o.plan.weeks.find(y => y.n === w.n)!.label
    expect(label(adapt({ ...event, answer: 'confirmed' }))).not.toBe('Threshold week')
    expect(label(adapt({ ...event, answer: 'declined' }))).toBe('Threshold week')
    expect(readFileSync('app/api/revert-adjustment/route.ts', 'utf8')).toContain("answer: adjustment.status === 'pending' ? 'declined' : 'undone'")
  })

  it('a run measured in minutes stays in minutes', () => {
    const { distance_km: _d, ...rest } = hard
    const after = swapToEasy({ ...rest, primary_metric: 'duration' } as Session, at, week, w.n, ['n'], plan)
    expect(after.distance_km).toBeUndefined()
    expect(after.primary_metric).toBe('duration')
    expect(after.duration_mins!).toBeGreaterThan(0)
  })

  it('🔴 a week with no easy run takes the nearest week\'s, a later week before an earlier one', () => {
    const noEasy = week.filter(s => !(s.type === 'easy' && !isLongRun(s)))
    const weeks = plan.weeks.map(x => ({ ...x, sessions: x.n === w.n ? Object.fromEntries(noEasy.map((s, i) => [DAYS[i], s])) :
      Object.fromEntries(Object.entries(x.sessions).map(([d, s]) => [d, s && { ...s, pace_target: `6:${10 + x.n} /km` }])) })) as Week[]
    expect(easyReferenceFor(noEasy, w.n, { weeks })!.pace_target).toBe(`6:${10 + w.n + 1} /km`)
  })

  it('with no easy run anywhere it claims no pace, zone or heart rate rather than keeping the hard ones', () => {
    const after = swapToEasy(hard, 0, [hard], 1, ['n'], null)
    expect(after.label).toBe('Easy run')
    expect([after.pace_target, after.zone, after.hr_target, after.derived_set]).toEqual([undefined, undefined, undefined, undefined])
    expect(after.duration_mins).toBe(hard.duration_mins)
  })

  // Before this, the plan check refused the swap itself ("easy run at Zone 3"), so a tired runner was never offered one:
  // 325 of 325 sampled efficiency swaps. A refusal for the swapped run must not come back.
  it('🔴 the plan check never refuses a swap because of the swapped run', () => {
    const own = ['INV-PLAN-EASY-RUN-ZONE-CAP', 'INV-PLAN-EASY-PACE-PRESENT', 'INV-PLAN-MAX-WEEKDAY-MINS', 'INV-PLAN-LONG-IS-LONGEST',
      'INV-PLAN-LONG-IS-LONGEST-MINS', 'INV-PLAN-MIN-SESSION-SIZE', 'INV-PLAN-RUNWALK-PRESCRIBED']
    let swaps = 0
    const refused: string[] = []
    for (const p of [plan, build({ max_weekday_mins: 45 }), build({ race_distance_km: 5, target_time: '23:30', current_weekly_km: 18, longest_recent_run_km: 7, days_available: 3 }),
      build({ race_distance_km: 42.2, target_time: '3:50:00', race_date: '2026-09-13', current_weekly_km: 45, longest_recent_run_km: 18 })]) {
      for (const x of p.weeks) {
        const out = runAdjustmentEngine({ plan: p, weekN: x.n, isManual: false, adjustmentsThisWeek: 0, completions: [], weeklyLoad: new Map(), now: `${x.date}T09:00:00Z`,
          analyses: [{ week_n: x.n, session_day: DAYS[orderedWeekSessions(x).findIndex(s => s.type === 'rest')], ef_trend_pct: -14 }] as never })
        if (out.kind !== 'adjustment' || out.proposed.adjustmentType !== 'swap_session') continue
        swaps++
        for (const v of out.blockingErrors) if (own.includes(v.code)) refused.push(`${p.meta.race_distance_km} w${x.n} ${v.code}`)
      }
    }
    expect(swaps).toBeGreaterThan(10)
    expect(refused).toEqual([])
  })
})
