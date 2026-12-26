// SWAP-TO-EASY-REFUSED-REST-01 — §112 Amendment 2 and §45 Amendment 4.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { checkAdjustmentTriggers } from './planAdjustment'
import { buildAdjustmentSignals, judgeProposal, runAdjustmentEngine } from './adjustmentEngine'
import { easeRuns } from './easeRuns'
import { computeSessionDiff, labelChange } from './diff/sessionDiff'
import { withoutStrides } from '@/lib/plan/neuromuscular'
import { adapt } from '@/lib/engine/adapt'
import { cohortGrid, targetedGrid, COHORT_PLAN_START } from '@/lib/plan/cohortGrid'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { orderedWeekSessions } from '@/lib/plan/weekSessions'
import { isLongRun, isQualitySession } from '@/lib/plan/sessionRole'
import { sessionKmSelfPaced } from '@/lib/plan/sessionDistance'
import { validateStoredPlan } from '@/lib/plan/validateStoredPlan'
import { SessionSchema } from '@/lib/plan/schema'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import type { Plan, Session, Week } from '@/types/plan'

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
// 865 and 1211 carry a swap §5 or §53 would have refused; the stride alone reaches none.
const plans: Plan[] = [...cohortGrid().filter((_, i) => i % 1103 === 0 || i === 865 || i === 1211), ...targetedGrid().filter((_, i) => i % 401 === 0)]
  .flatMap(i => { try { return [generateRulePlan(i, 'paid', COHORT_PLAN_START)] } catch { return [] } })
const open = (p: Plan) => p.weeks.filter(w => w.n >= 1 && w.phase !== 'taper' && w.type !== 'race' && p.weeks[p.weeks.length - 1].n - w.n > 2)
const worn = (n: number) => [0, 1, 2].map(i => ({ week_n: n, session_day: DAYS[i], fatigue_tag: 'Wrecked', skip_reason: null, status: 'complete' }))
const ask = (plan: Plan, w: Week, over = {}) => runAdjustmentEngine({ plan, weekN: w.n, isManual: false, adjustmentsThisWeek: 0, analyses: [],
  completions: worn(w.n - 1), weeklyLoad: new Map(), now: `${w.date}T06:00:00Z`, ...over })
const longOf = (ss: Session[]) => ss.find(s => isLongRun(s))
const cases = plans.flatMap(plan => open(plan).filter((_, i) => i % 4 === 0).map(w => ({ plan, w })))
const lrErrors = (p: Plan) => validateStoredPlan(p).filter(v => v.code === 'INV-PLAN-LR-PROGRESSION-CAP').length

describe('§112 Am. 2 — a worn-out runner is offered the easier week', () => {
  it('🔴 no offer is refused, and each one is a proper easing', () => {
    const seen = { offers: 0, minutesOnly: 0, held: 0, fuelling: 0, strides: 0, resumed: 0, waived: 0 }
    for (const { plan, w } of cases) {
      const out = ask(plan, w)
      if (out.kind !== 'adjustment' || out.proposed.trigger.type !== 'fatigue_accumulation') continue
      seen.offers++
      expect(out.blockingErrors.map(v => v.message), `wk ${w.n}`).toEqual([])
      const { sessionsBefore: from, sessionsAfter: to } = out.proposed
      // Outside a re-entry the swap is always in the offer: §5 and §53 are recorded, not refused on.
      if (!plan.meta.intensity_reentry_active) expect(to.filter(s => isQualitySession(s)), `wk ${w.n}: the hard session stayed`).toEqual([])
      if (out.toleratedErrors.some(v => /VO2MAX-ONSET|QUALITY-VARIETY/.test(v.code)) && validateStoredPlan(plan).every(v => !/VO2MAX-ONSET|QUALITY-VARIETY/.test(v.code))) seen.waived++
      const a = longOf(from), b = longOf(to)
      to.forEach((s, i) => {
        expect(s.duration_mins ?? 0, `wk ${w.n} ${from[i].label}`).toBeLessThanOrEqual(from[i].duration_mins ?? Infinity)
        if (from[i].type !== 'easy') return
        const said = (x: Session, re: RegExp) => (x.coach_notes ?? []).some(n => !!n && re.test(n))
        for (const [k, re] of [['fuelling', /fuelling matters|^Fuel every /], ['strides', /strides/i]] as const) if (said(from[i], re)) {
          if (JSON.stringify(s) !== JSON.stringify(from[i])) seen[k]++
          expect(said(s, re), `wk ${w.n}: the ${k} line went`).toBe(true)
        }
        if (s !== b && JSON.stringify(s) !== JSON.stringify(from[i])) seen.held++
      })
      if (!a || !b?.softened_to) continue
      if (a.distance_km == null) seen.minutesOnly++
      else expect(b.distance_km! / a.distance_km).toBeCloseTo(b.softened_to, 5)
      if (a.duration_mins != null) expect(Math.abs(b.duration_mins! - a.duration_mins * b.softened_to)).toBeLessThanOrEqual(0.51)
      const strip = structuredClone(out.updatedPlan)
      for (const x of strip.weeks) for (const s of Object.values(x.sessions)) delete (s as Session | undefined)?.softened_to
      if (lrErrors(strip) > lrErrors(out.updatedPlan)) seen.resumed++
    }
    expect(Object.entries(seen).filter(([, n]) => n === 0), JSON.stringify(seen)).toEqual([])
  })

  it('🔴 mid-week, a run already done does not refuse the easing', () => {
    let offers = 0, waived = 0
    for (const { plan, w } of cases.filter((_, i) => i % 2 === 0)) for (const n of [2, 4]) {
      const out = ask(plan, w, { loggedDays: DAYS.slice(0, n) })
      if (out.kind !== 'adjustment' || out.proposed.trigger.type !== 'fatigue_accumulation') continue
      offers++
      expect(out.blockingErrors.map(v => v.message), `wk ${w.n}, ${n} days in`).toEqual([])
      const ratio = out.toleratedErrors.filter(v => /LONG-IS-LONGEST/.test(v.code))
      for (const v of ratio) expect(DAYS.slice(0, n), v.message).toContain(v.day)
      waived += ratio.length
    }
    expect(Math.min(offers, waived)).toBeGreaterThan(0)
  })

  it('🔴 after an injury skip dropped the strides, a later easing that week is not refused for having none', () => {
    let after = 0
    for (const { plan, w } of cases) {
      const hurt = ask(plan, w, { completions: [], skipSignal: { reason: 'Injury / illness', sessionType: 'easy', sessionDay: 'mon' } })
      if (hurt.kind !== 'adjustment' || hurt.blockingErrors.length || !/strides dropped/.test(hurt.proposed.summary)) continue
      const then = ask(hurt.updatedPlan, w)
      if (then.kind !== 'adjustment' || then.proposed.trigger.type !== 'fatigue_accumulation') continue
      if (then.toleratedErrors.some(v => v.code === 'INV-PLAN-STRIDES-PRESENT')) after++
      expect(then.blockingErrors.filter(v => v.code === 'INV-PLAN-STRIDES-PRESENT')).toEqual([])
      if (!plan.meta.intensity_reentry_active) expect(then.proposed.sessionsAfter.filter(s => isQualitySession(s)), `wk ${w.n}`).toEqual([])
    }
    expect(after).toBeGreaterThan(0)
  })

  it('🔴 strides moved to the eve of the long run are still refused, whatever that week already had wrong', () => {
    let judged = 0
    for (const { plan, w } of cases) {
      const ss = orderedWeekSessions(w), li = ss.findIndex(s => isLongRun(s)), at = ss.findIndex(s => /strides/i.test(s.label ?? ''))
      const q = ss.findIndex(s => isQualitySession(s))
      if (at < 0 || li < 1 || q < 0 || q + 1 >= li - 1 || at === li - 1) continue
      // Stored wrong: strides the day after the hard session. Then moved to the day before the long run.
      const put = (day: number) => { const x = ss.map(s => ({ ...s })); if (day !== at) [x[at], x[day]] = [x[day], x[at]]; return x }
      const bad = structuredClone(plan), bw = bad.weeks.find(x => x.n === w.n)!
      put(q + 1).forEach((s, i) => { bw.sessions[DAYS[i]] = s })
      const p = { weekN: w.n, trigger: { type: 'session_reorder', detail: {} }, adjustmentType: 'reorder_sessions', summary: '', sessionsBefore: put(q + 1), sessionsAfter: put(li - 1), requiresConfirmation: true } as never
      judged++
      expect(judgeProposal(bad, w.n, p, `${w.date}T06:00:00Z`).blockingErrors.map(v => v.code)).toContain('INV-PLAN-STRIDES-PRESENT')
      if (judged === 5) break
    }
    expect(judged).toBeGreaterThan(0)
  })

  it('🔴 the same run still to do does refuse it', () => {
    let judged = 0
    for (const { plan, w } of cases.filter((_, i) => i % 6 === 0)) {
      const before = orderedWeekSessions(w), li = before.findIndex(s => isLongRun(s)), ei = before.findIndex(s => s.type === 'easy' && !isLongRun(s) && s.distance_km != null)
      if (ei < 0 || before[li]?.distance_km == null) continue
      const after = before.map((s, i) => i === ei ? { ...s, distance_km: before[li].distance_km! } : { ...s })
      const p = { weekN: w.n, trigger: { type: 'fatigue_accumulation', detail: {} }, adjustmentType: 'reduce_volume', summary: '', sessionsBefore: before, sessionsAfter: after, requiresConfirmation: true } as never
      const ratio = (days: number[]) => judgeProposal(plan, w.n, p, `${w.date}T06:00:00Z`, days).blockingErrors.filter(v => v.code === 'INV-PLAN-LONG-IS-LONGEST').length
      if (!ratio([])) continue
      judged++
      expect([ratio([li]) > 0, ratio([ei])]).toEqual([true, 0])
    }
    expect(judged).toBeGreaterThan(0)
  })

  it('a long run cut by a load spike is not cut again for fatigue', () => {
    let both = 0
    for (const { plan, w } of cases) {
      const load = ask(plan, w, { completions: [], weeklyLoad: new Map([[w.n, { linkedKm: 60, offPlanKm: 0 }], ...[1, 2, 3, 4].map(k => [w.n - k, { linkedKm: 30, offPlanKm: 0 }])] as never) })
      if (load.kind !== 'adjustment' || !longOf(load.proposed.sessionsAfter)?.trimmed || load.blockingErrors.length) continue
      const then = ask(load.updatedPlan, w)
      if (then.kind !== 'adjustment' || then.proposed.trigger.type !== 'fatigue_accumulation') continue
      both++
      expect(longOf(then.proposed.sessionsAfter)).toEqual(longOf(then.proposed.sessionsBefore))
    }
    expect(both).toBeGreaterThan(0)
  })

  it('a long run already softened this week is not cut again, and a day already run is not touched', () => {
    let twice = 0
    for (const { plan, w } of cases) {
      const out = ask(plan, w)
      if (out.kind !== 'adjustment' || longOf(out.proposed.sessionsAfter)?.softened_to == null) continue
      const again = ask(out.updatedPlan, w)
      if (again.kind === 'adjustment' && again.proposed.trigger.type === 'fatigue_accumulation') expect(longOf(again.proposed.sessionsAfter)).toEqual(longOf(again.proposed.sessionsBefore))
      const day = DAYS[orderedWeekSessions(w).findIndex(s => isLongRun(s))]
      const done = ask(plan, w, { loggedDays: [day] })
      if (done.kind === 'adjustment' && done.proposed.trigger.type === 'fatigue_accumulation') expect(longOf(done.proposed.sessionsAfter)).toEqual(longOf(done.proposed.sessionsBefore))
      twice++
    }
    expect(twice).toBeGreaterThan(0)
  })

  it('🔴 §79 still refuses the swap: the runner is offered the long-run cut and keeps no VO2 surprise', () => {
    // A re-entry plan whose only non-VO2 opener is swapped away: the next hard session is a VO2 one.
    // Found by a sweep of the grid; if the grid is reordered `hit` comes back empty and this says so.
    const hit = [1746, 1843, 2134].map(i => generateRulePlan(cohortGrid()[i], 'paid', COHORT_PLAN_START)).filter(p => p.meta.intensity_reentry_active)
      .flatMap(p => open(p).map(w => ({ p, w, out: ask(p, w) })))
      .filter(({ w, out }) => out.kind === 'adjustment' && Object.values(w.sessions).some(s => isQualitySession(s as Session))
        && !out.proposed.sessionsAfter.some((s, i) => s.type === 'easy' && isQualitySession(out.proposed.sessionsBefore[i])))
    expect(hit.length).toBeGreaterThan(0)
    for (const { out } of hit) if (out.kind === 'adjustment') {
      expect(out.proposed.summary).toMatch(/Long run trimmed/)
      expect(out.proposed.summary).not.toMatch(/swapped/)
      expect(out.proposed.adjustmentType).toBe('reduce_volume')
      expect(out.blockingErrors).toEqual([])
    }
  })

  it('an undo takes the stamp away, and a save keeps it', () => {
    const { plan, w, out } = cases.map(c => ({ ...c, out: ask(c.plan, c.w) })).find(c => c.out.kind === 'adjustment' && longOf(c.out.proposed.sessionsAfter)?.softened_to)!
    if (out.kind !== 'adjustment') throw new Error('no offer')
    const { sessionsBefore: from, sessionsAfter: to } = out.proposed
    expect(SessionSchema.parse(longOf(to)).softened_to).toBe(longOf(to)!.softened_to)
    const e = { kind: 'proposal_answered' as const, weekN: w.n, triggerType: 'fatigue_accumulation', now: `${w.date}T06:00:00Z` }
    const yes = adapt({ ...e, plan, from, to, answer: 'confirmed' })
    const no = yes.ok ? adapt({ ...e, plan: yes.plan, from: to, to: from, answer: 'undone' }) : yes
    expect(yes.ok && JSON.stringify(yes.plan)).toContain('softened_to')
    expect(no.ok && JSON.stringify(no.plan)).not.toContain('softened_to')
  })
})

describe('easeRuns', () => {
  const run = (o: Partial<Session>): Session => ({ type: 'easy', label: 'Easy run', detail: null, ...o }) as Session
  const long = (o: Partial<Session>) => run({ role: 'long_run', label: 'Long run', ...o })
  const cut = (week: Session[], o = {}) => easeRuns(week, { factor: 0.8, runs: 'long', plan: null, note: () => 'Shortened.', ...o })

  it('stops at the floor, and never makes a shorter run longer', () => {
    const floor = GENERATION_CONFIG.MIN_SESSION_DISTANCE_KM.long
    expect(cut([long({ distance_km: floor + 0.5, duration_mins: 40 })])[0].distance_km).toBe(floor)
    const short = long({ distance_km: floor - 1, duration_mins: 30 })
    expect(cut([short])[0]).toBe(short)
  })

  it('cuts a long run set in minutes, and holds an easy run set in minutes beside it', () => {
    const [l, e] = cut([long({ duration_mins: 100 }), run({ duration_mins: 75 })])
    expect([l.duration_mins, e.duration_mins]).toEqual([80, 64])
  })

  it('leaves a walk-run session alone: its minutes are its level', () => {
    const s = run({ duration_mins: 30, walk_run_level: { run_mins: 1, walk_mins: 1 } })
    expect(cut([s], { runs: 'long_and_easy' })[0]).toBe(s)
    const l = { ...s, role: 'long_run' as const }
    expect(cut([l])[0]).toBe(l)
    // Beside a long run that was cut, it is not held back either.
    expect(cut([long({ duration_mins: 36 }), s])[1]).toBe(s)
  })

  it.each([['Easy run + strides — Zone 2', 'Easy run — Zone 2'], ['Easy run with strides', 'Easy run'], ['Easy + Strides', 'Easy run'],
    ['Shakeout with strides', 'Easy shakeout'], ['Long run with strides', 'Long run']])(
    'strides leave the label too, reworded or not, and without a note to find: %s', (label, want) => {
      const s = run({ label, distance_km: 4 })
      expect(withoutStrides(s).label).toBe(want)
      expect(labelChange(s, withoutStrides(s))[0]).toMatch(/^(easy|long run) 4km \+ strides$/)
      expect(isLongRun(withoutStrides(s))).toBe(isLongRun(s))
    })

  it('strides are named on the side that has them, in notes or detail too, and neither when both do', () => {
    const plain = run({ distance_km: 6 }), noted = run({ distance_km: 6, coach_notes: ['4×20s strides at 5K effort, full recovery between.'] })
    const detailed = run({ distance_km: 6, detail: '6.0km easy with 4×20s strides.' })
    expect(labelChange(plain, noted)).toEqual(['easy 6km', 'easy 6km + strides'])
    expect(labelChange(noted, noted)).toEqual(['easy 6km', 'easy 6km'])
    expect(withoutStrides(detailed).detail).toBeNull()
    const week = (s: Session) => [s, ...Array(6).fill(run({ type: 'rest' }))]
    expect(computeSessionDiff(week(noted), week(withoutStrides(noted)))[0].kind).toBe('modified')
  })

  it('a long run cut once this week is left alone, whoever asks next', () => {
    const s = long({ distance_km: 20, duration_mins: 120 })
    const [once] = cut([s])
    expect(cut([once])[0]).toBe(once)
  })

  it('a note that is null keeps the run\'s own', () => {
    expect(cut([long({ distance_km: 20, coach_notes: ['Mine.'] })], { note: () => null })[0].coach_notes).toEqual(['Mine.'])
  })
})

describe('§45 Am. 4 — read at the planned size, once', () => {
  const week = (n: number, km: number, softened_to?: number): Week => ({ n, date: '2026-01-05', label: '', theme: '', type: 'normal', phase: 'build', weekly_km: km * 3,
    sessions: { sun: { type: 'easy', role: 'long_run', label: 'Long run', detail: null, distance_km: km, duration_mins: km * 6, pace_target: '6:00 /km', ...(softened_to && { softened_to }) } } }) as unknown as Week
  const base = plans[0]
  const breaks = (...weeks: Week[]) => lrErrors({ ...base, weeks } as Plan)

  it('🔴 one softened week resumes, two running do not, and an unstamped trim is still a jump', () => {
    expect(breaks(week(1, 20), week(2, 17.6, 0.8), week(3, 26))).toBe(0)
    expect(breaks(week(1, 20), week(2, 17.6), week(3, 26))).toBe(1)
    expect(breaks(week(1, 17.6, 0.8), week(2, 17.6, 0.8), week(3, 26))).toBe(1)
  })
  it('the stamp does not excuse a step the plan itself could not take', () => {
    expect(breaks(week(1, 20), week(2, 17.6, 0.8), week(3, 30))).toBe(1)
  })
  it('a week two back is read at its planned size as well', () => {
    expect(breaks(week(1, 17.6, 0.8), week(2, 15), week(3, 22))).toBe(0)
    expect(breaks(week(1, 17.6), week(2, 15), week(3, 22))).toBe(1)
  })
  it('the fixtures price as written', () => expect(sessionKmSelfPaced(week(1, 20).sessions.sun as Session)).toBe(20))
})

describe('§112 Am. 3 — a load spike resumes once', () => {
  const load = (n: number) => ({ completions: [], weeklyLoad: new Map([[n, { linkedKm: 60, offPlanKm: 0 }], ...[1, 2, 3, 4].map(k => [n - k, { linkedKm: 30, offPlanKm: 0 }])] as never) })
  const isLoad = (o: ReturnType<typeof ask>) => o.kind === 'adjustment' && o.proposed.trigger.type === 'acute_chronic_high' ? o : null

  it('🔴 any days already run: the cut is offered whole, marked only when the plan could not otherwise step on from it', () => {
    let marked = 0, plain = 0
    for (const { plan, w } of cases) for (const done of [0, 3]) {
      const out = isLoad(ask(plan, w, { ...load(w.n), loggedDays: DAYS.slice(0, done) }))
      if (!out) continue
      expect(out.blockingErrors.map(v => v.code).filter(c => c !== 'INV-PLAN-PEAK-LR-ALTERNATION'), `wk ${w.n}`).toEqual([])
      const long = longOf(out.proposed.sessionsAfter)
      if (!long?.trimmed) continue
      const bare = structuredClone(out.updatedPlan)
      for (const s of Object.values(bare.weeks.find(x => x.n === w.n)!.sessions)) delete (s as Session | undefined)?.softened_to
      const steps = (p: Plan) => validateStoredPlan(p, w.n).filter(v => v.severity === 'error').length
      if (long.softened_to != null) { marked++; expect(steps(bare), `wk ${w.n}: marked for nothing`).toBeGreaterThan(steps(out.updatedPlan)) } else plain++
    }
    expect([marked > 0, plain > 0]).toEqual([true, true])
  })

  it('🔴 a worn-out week after a load cut that needed no mark is eased as it always was; after a marked one it gets the cut unmarked, with the later long runs held back when they must be', () => {
    let whole = 0, asSet = 0
    for (const { plan, w } of cases) {
      const one = isLoad(ask(plan, w, load(w.n)))
      if (!one || one.blockingErrors.length) continue
      const next = one.updatedPlan.weeks.find(x => x.n === w.n + 1)!, two = ask(one.updatedPlan, next)
      if (two.kind !== 'adjustment' || two.proposed.trigger.type !== 'fatigue_accumulation' || !open(plan).some(x => x.n === next.n)) continue
      if (longOf(one.proposed.sessionsAfter)?.softened_to == null) { whole++; expect(two.blockingErrors.filter(v => v.code === 'INV-PLAN-LR-PROGRESSION-CAP').map(v => v.message)).toEqual([]) }
      else if (longOf(two.proposed.sessionsAfter)?.trimmed && longOf(two.proposed.sessionsAfter)?.softened_to == null) { asSet++; expect(two.blockingErrors).toEqual([]); expect(two.proposed.summary).toMatch(two.proposed.laterLongRuns ? /^A second heavy week running\./ : /ong run trimmed \d+%/) }
    }
    expect([whole > 0, asSet > 0], JSON.stringify([whole, asSet])).toEqual([true, true])
  })

  it('🔴 a load cut in a week that already had an injury skip never claims the resume', () => {
    let cut = 0
    for (const { plan, w } of cases) {
      const hurt = ask(plan, w, { completions: [], skipSignal: { reason: 'Injury / illness', sessionType: 'easy', sessionDay: 'mon' } })
      if (hurt.kind !== 'adjustment' || hurt.blockingErrors.length) continue
      const out = isLoad(ask(hurt.updatedPlan, w, { ...load(w.n), completions: [{ week_n: w.n, session_day: 'mon', fatigue_tag: null, skip_reason: 'Injury / illness', status: 'skipped' }] }))
      if (!out) continue
      expect(longOf(out.proposed.sessionsAfter)?.softened_to, `wk ${w.n}`).toBeUndefined()
      if (isLoad(ask(plan, w, load(w.n)))!.proposed.sessionsAfter.some(s => s.softened_to != null)) cut++
    }
    expect(cut).toBeGreaterThan(0)
  })

  it('🔴 a load spike the week after a worn-out one does not resume twice: the easy runs alone are offered', () => {
    let easyOnly = 0
    for (const { plan, w } of cases) {
      const one = ask(plan, w)
      if (one.kind !== 'adjustment' || one.blockingErrors.length || !longOf(one.proposed.sessionsAfter)?.softened_to) continue
      const next = one.updatedPlan.weeks.find(x => x.n === w.n + 1)!, two = isLoad(ask(one.updatedPlan, next, load(next.n)))
      if (!two || two.blockingErrors.length) continue
      expect(longOf(two.proposed.sessionsAfter)?.softened_to, `wk ${next.n}`).toBeUndefined()
      if (/Trimmed easy sessions/.test(two.proposed.summary) && !longOf(two.proposed.sessionsAfter)?.trimmed) easyOnly++
    }
    expect(easyOnly).toBeGreaterThan(0)
  })

  it('🔴 easy runs already shortened alone for a worn-out week are not cut again by either trigger', () => {
    let asked = 0
    for (const { plan, w } of cases) {
      const request = { plan, weekN: w.n, isManual: false, adjustmentsThisWeek: 0, analyses: [], completions: worn(w.n - 1), weeklyLoad: new Map(), now: `${w.date}T06:00:00Z` }
      const easy = checkAdjustmentTriggers({ ...buildAdjustmentSignals(request), offerPart: 'without_long' })
      if (easy?.trigger.type !== 'fatigue_accumulation' || !/easy runs shortened, long run left/.test(easy.summary) || !isLoad(ask(plan, w, load(w.n)))) continue
      const eased = judgeProposal(plan, w.n, easy, request.now).updatedPlan
      asked++
      expect(ask(eased, w).kind, `wk ${w.n} worn out`).toBe('none')
      expect(isLoad(ask(eased, w, load(w.n))), `wk ${w.n} load`).toBeFalsy()
    }
    expect(asked).toBeGreaterThan(0)
  })
})

describe('the other trims share the owner', () => {
  it.each([
    ['injury', { skipSignal: { reason: 'Injury / illness', sessionType: 'easy', sessionDay: 'mon' }, completions: [] }],
    ['load', { completions: [], weeklyLoad: undefined }],
  ])('🔴 %s: distance and minutes move together, and only the long-run shape rules can refuse it', (key, over) => {
    let cutRuns = 0, withoutLong = 0
    for (const { plan, w } of cases) {
      const weeklyLoad = key === 'load' ? new Map([[w.n, { linkedKm: 60, offPlanKm: 0 }], ...[1, 2, 3, 4].map(k => [w.n - k, { linkedKm: 30, offPlanKm: 0 }])] as never) : new Map()
      const out = ask(plan, w, { ...over, weeklyLoad })
      if (out.kind !== 'adjustment' || out.proposed.trigger.type === 'shadow_load') continue
      if (/easy runs trimmed|Trimmed easy sessions/.test(out.proposed.summary)) {
        withoutLong++
        expect(longOf(out.proposed.sessionsAfter)).toEqual(longOf(out.proposed.sessionsBefore))
      }
      expect(Array.from(new Set(out.blockingErrors.map(v => v.code))).filter(c => !['INV-PLAN-LR-PROGRESSION-CAP', 'INV-PLAN-PEAK-LR-ALTERNATION', 'INV-PLAN-HELD-LONG-RUN-BOUNDED'].includes(c))).toEqual([])
      out.proposed.sessionsAfter.forEach((s, i) => {
        const b = out.proposed.sessionsBefore[i]
        if (key === 'injury') expect(s.softened_to).toBeUndefined()
        if (key === 'injury' && s.type === 'easy') expect([s.label, ...(s.coach_notes ?? [])].join(' '), `wk ${w.n}`).not.toMatch(/strides/i)
        if (s.type !== 'easy' || (s.distance_km === b.distance_km && s.duration_mins === b.duration_mins)) return
        cutRuns++
        if (s.distance_km != null && b.duration_mins != null) expect(Math.abs(s.duration_mins! / b.duration_mins - s.distance_km / b.distance_km!)).toBeLessThan(0.03)
      })
    }
    expect(cutRuns).toBeGreaterThan(0)
    // Load reaches this only after another cut week, asked for below (§112 Am. 3).
    if (key === 'injury') expect(withoutLong, 'a refused cut is offered without the long run').toBeGreaterThan(0)
  })
  it('an injury skip with nothing left to ease offers nothing', () => {
    const { plan, w } = cases[0]
    expect(ask(plan, w, { completions: [], loggedDays: DAYS, skipSignal: { reason: 'Injury / illness', sessionType: 'easy', sessionDay: 'mon' } }).kind).toBe('none')
  })
  it('🔴 a moved run with no id does not pick up the strides of the run whose day it took', () => {
    let moved = 0
    for (const { plan, w } of cases) {
      const bare = structuredClone(plan)
      for (const x of bare.weeks) for (const s of Object.values(x.sessions)) delete (s as Session | undefined)?.id
      const wk = bare.weeks.find(x => x.n === w.n)!, ss = orderedWeekSessions(wk)
      const strided = (x: Session) => (x.coach_notes ?? []).some(n => /strides/i.test(n ?? ''))
      const from = ss.findIndex(strided), to = ss.findIndex((s, i) => i !== from && s.type === 'easy' && !isLongRun(s))
      if (from < 0 || to < 0) continue
      const out = ask(bare, wk, { completions: [], reorderSignal: { fromDay: DAYS[from], toDay: DAYS[to] } })
      if (out.kind !== 'adjustment') continue
      moved++
      expect(out.proposed.sessionsAfter.filter(strided)).toHaveLength(1)
    }
    expect(moved).toBeGreaterThan(0)
  })
  it('one owner: no builder multiplies a distance by hand', () => {
    const src = readFileSync('lib/coaching/planAdjustment.ts', 'utf8')
    expect(src.match(/distance_km!?\s*\*/g)).toBeNull()
  })
})
