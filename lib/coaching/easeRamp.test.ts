// EASE-TRIMS-NEXT-WEEK-01 (beginners) — §116 Amendment 17: a build-up week that is cut says so, and the block carries on.
import { describe, it, expect } from 'vitest'
import { buildAdjustmentSignals, judgeProposal, runAdjustmentEngine } from './adjustmentEngine'
import { checkAdjustmentTriggers } from './planAdjustment'
import { easeRuns } from './easeRuns'
import { FATIGUE_ACCUMULATION_THRESHOLD, TAPER_PROTECTION_WEEKS } from './constants'
import { adapt } from '@/lib/engine/adapt'
import { generateStagedRacePlan } from '@/lib/plan/stagedRacePlan'
import { validateStoredPlan } from '@/lib/plan/validateStoredPlan'
import { scaleSessionAnchors } from '@/lib/plan/scaleSessionAnchors'
import { orderedWeekSessions } from '@/lib/plan/weekSessions'
import { sessionKmSelfPaced } from '@/lib/plan/sessionDistance'
import { WeekSchema } from '@/lib/plan/schema'
import type { GeneratorInput, Plan, Session, Week } from '@/types/plan'

const START = '2026-10-26', DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
const build = (limit?: number, dayCounts = [3, 4, 5]) => [undefined, 'knee'].flatMap(injury => dayCounts.flatMap(days => [26, 40].flatMap(weeks => [0, 8].flatMap(km => {
  const p = generateStagedRacePlan({ race_distance_km: 42.2, race_date: new Date(Date.parse(`${START}T00:00:00Z`) + weeks * 7 * 864e5).toISOString().slice(0, 10),
    race_name: 'X', days_available: days, goal: 'finish', current_weekly_km: km, longest_recent_run_km: km / 2, age: 30, injury_history: injury ? [injury] : [],
    training_age: '<6mo', user_declared_level: 'beginner', recent_quality_training: 'none', ...(limit && { max_weekday_mins: limit }) } as unknown as GeneratorInput, START, 12)
  return p ? [{ p, injury }] : []
}))))
const errors = (p: Plan) => validateStoredPlan(p).filter(v => v.severity === 'error')
const casesOf = (ps: ReturnType<typeof build>) => ps.flatMap(({ p, injury }) => p.weeks.filter(w => w.phase === 'base_build' && p.weeks[p.weeks.length - 1].n - w.n > 2).map(w => ({ plan: p, w, injury })))
const cases = casesOf(build())
const sixDays = casesOf(build(undefined, [6]))   // the only ones with a healthy week of three equal runs
const heavy = (n: number) => [0, 1, 2].map(i => ({ week_n: n, session_day: DAYS[i], fatigue_tag: 'Wrecked', skip_reason: null, status: 'complete' }))
const ask = (plan: Plan, w: Week, why: 'worn' | 'load') => runAdjustmentEngine({ plan, weekN: w.n, isManual: false, adjustmentsThisWeek: 0, analyses: [], now: `${w.date}T06:00:00Z`,
  completions: why === 'worn' ? heavy(w.n - 1) : [],
  weeklyLoad: why === 'load' ? new Map([[w.n, { linkedKm: 60, offPlanKm: 0 }], ...[1, 2, 3, 4].map(k => [w.n - k, { linkedKm: 30, offPlanKm: 0 }])] as never) : new Map() })
const placed = (w: Week) => orderedWeekSessions(w).reduce((a, s) => a + (s.type === 'rest' || s.type === 'strength' ? 0 : sessionKmSelfPaced(s as Session) ?? 0), 0)
const at = (p: Plan, n: number) => p.weeks.find(w => w.n === n)!

describe('§116 Am. 17 — a cut build-up week', () => {
  it.each(['worn', 'load'] as const)('🔴 %s: the offer is not refused, the week states its new total, and it keeps its planned size on record', why => {
    let offers = 0, knee = 0
    for (const { plan, w, injury } of cases) {
      const out = ask(plan, w, why)
      if (out.kind !== 'adjustment' || out.proposed.trigger.type === 'shadow_load') continue
      expect(out.blockingErrors.map(v => v.message), `wk ${w.n}`).toEqual([])
      const after = at(out.updatedPlan, w.n)
      if (out.proposed.wordsOnly) { expect(placed(after)).toBeCloseTo(placed(w), 5); continue }
      offers++; if (injury) knee++
      expect(after.weekly_km).toBeLessThan(w.weekly_km)
      expect(after.weekly_km - placed(after)).toBeCloseTo(w.weekly_km - placed(w), 0)
      expect(after.eased_from!.km).toBe(w.weekly_km)
      for (const s of Object.values(after.sessions)) if (s?.distance_km && /^\d/.test(s.detail ?? '')) expect(s.detail).toContain(`${s.distance_km.toFixed(1)}km`)
      expect(WeekSchema.parse(after).eased_from).toEqual(after.eased_from)
    }
    expect([offers > 0, knee > 0]).toEqual([true, true])
  })

  it('🔴 the week after resumes once: after two cut weeks running the step is read from what was left', () => {
    let once = 0, twice = 0, kneeTwice = 0
    for (const { plan, w } of cases) {
      const cut = ask(plan, w, 'load'), next = at(plan, w.n + 1)
      if (cut.kind !== 'adjustment' || cut.proposed.trigger.type === 'shadow_load' || next?.phase !== 'base_build') continue
      expect(errors(cut.updatedPlan)).toEqual(errors(plan)); once++
      // Force the second cut through, whatever the check says, to see what the check says.
      const p2 = structuredClone(cut.updatedPlan), n = at(p2, next.n)
      const longest = Math.max(...orderedWeekSessions(n).map(s => sessionKmSelfPaced(s as Session) ?? 0))
      for (const s of Object.values(n.sessions)) if (s?.distance_km) { s.distance_km *= 0.8; if (s.duration_mins) s.duration_mins *= 0.8 }
      n.eased_from = { km: n.weekly_km, run_km: placed(plan.weeks.find(x => x.n === n.n)!), longest_km: longest, why: ['acute_chronic_high'] }; n.weekly_km = Math.round(placed(n) * 10) / 10
      if (errors(p2).some(v => /ONRAMP-(PER-RUN|LONG-RUN)/.test(v.code) && v.week === n.n + 1)) twice++
      if (errors(p2).some(v => v.code === 'INV-PLAN-ONRAMP-CURVE-CLIMBS' && v.week === n.n + 1 && /injury cap/.test(v.message))) kneeTwice++
    }
    expect([once > 0, twice > 0, kneeTwice > 0]).toEqual([true, true, true])
  })

  it('🔴 a second worn-out week is always answered: the smaller cut, another rest day, or the words', () => {
    let tenth = 0, easyOnly = 0, dayOff = 0, words = 0, kneeOff = 0
    for (const { plan, w, injury } of [...cases, ...sixDays]) {
      const one = ask(plan, w, 'worn')
      if (one.kind !== 'adjustment' || one.proposed.wordsOnly) continue
      const next = at(one.updatedPlan, w.n + 1), two = ask(one.updatedPlan, next, 'worn')
      if (two.kind !== 'adjustment') { expect(next?.phase === 'base_build' && Object.values(next.sessions).some(s => s?.type === 'easy') && plan.weeks[plan.weeks.length - 1].n - next.n > TAPER_PROTECTION_WEEKS, `wk ${next?.n}`).toBe(false); continue }
      expect(two.blockingErrors.map(v => v.message), `wk ${next.n}`).toEqual([])
      const cut = Number(/trimmed (\d+)%/.exec(two.proposed.summary)?.[1])
      if (two.proposed.wordsOnly) words++
      else if (two.proposed.adjustmentType === 'extend_recovery') { dayOff++; if (injury) kneeOff++ }
      else if (/long run left as it was/.test(two.proposed.summary)) easyOnly++
      else if (cut <= 10) tenth++
    }
    expect([tenth > 0, easyOnly > 0, dayOff > 0, words > 0], JSON.stringify({ tenth, easyOnly, dayOff, words, kneeOff })).toEqual([true, true, true, true])
    // §12's weekly cap is not relaxed for a knee history (Am. 6, ruling 4).
    expect(kneeOff).toBe(0)
  })

  it('an undo gives the week its own total back and forgets the cut', () => {
    const { plan, w, out } = cases.map(c => ({ ...c, out: ask(c.plan, c.w, 'worn') })).find(c => c.out.kind === 'adjustment')!
    if (out.kind !== 'adjustment') throw new Error('no offer')
    const e = { kind: 'proposal_answered' as const, weekN: w.n, triggerType: 'fatigue_accumulation', now: `${w.date}T06:00:00Z` }
    const { sessionsBefore: from, sessionsAfter: to } = out.proposed
    const yes = adapt({ ...e, plan, from, to, answer: 'confirmed' })
    if (!yes.ok) throw new Error('not saved')
    const said = (p: Plan) => [at(p, w.n).weekly_km, at(p, w.n).eased_from]
    expect(said(yes.plan)).toEqual(said(out.updatedPlan))
    expect(at(yes.plan, w.n).eased_from).toBeDefined()
    const no = adapt({ ...e, plan: yes.plan, from: to, to: from, answer: 'undone' })
    expect(no.ok && at(no.plan, w.n).weekly_km).toBe(w.weekly_km)
    expect(no.ok && at(no.plan, w.n).eased_from!.why).toEqual([])
  })

  it('an injury skip restates the total and claims no right to resume', () => {
    const { plan, w } = cases[2]
    const out = runAdjustmentEngine({ plan, weekN: w.n, isManual: false, adjustmentsThisWeek: 0, analyses: [], completions: [], weeklyLoad: new Map(), now: `${w.date}T06:00:00Z`,
      skipSignal: { reason: 'Injury / illness', sessionType: 'easy', sessionDay: 'mon' } })
    if (out.kind !== 'adjustment') throw new Error('no offer')
    expect(at(out.updatedPlan, w.n).weekly_km).toBeLessThan(w.weekly_km)
    expect(at(out.updatedPlan, w.n).eased_from!.why).toEqual(['skip_with_reason'])
  })

  const hurt = (plan: Plan, w: Week, reason = 'Injury / illness', day = 'mon') => runAdjustmentEngine({ plan, weekN: w.n, isManual: false, adjustmentsThisWeek: 0, analyses: [], completions: [], weeklyLoad: new Map(),
    now: `${w.date}T06:00:00Z`, skipSignal: { reason, sessionType: 'easy', sessionDay: day } })

  it('🔴 an injury cut on top of a worn-out one takes the resume away, and undoing them in either order is exact', () => {
    let both = 0, barred = 0, stillCut = 0
    for (const { plan, w } of cases) {
      const one = ask(plan, w, 'worn')
      if (one.kind !== 'adjustment') continue
      const eased = one.updatedPlan, two = hurt(eased, at(eased, w.n))
      if (two.kind !== 'adjustment') continue
      both++
      // The cut itself is refused, because the block may no longer resume from the planned size. The runner gets the words (§112 Am. 5).
      const request = { plan: eased, weekN: w.n, isManual: false, adjustmentsThisWeek: 0, analyses: [], completions: [], weeklyLoad: new Map(), now: `${w.date}T06:00:00Z`, skipSignal: { reason: 'Injury / illness', sessionType: 'easy', sessionDay: 'mon' } }
      const whole = checkAdjustmentTriggers(buildAdjustmentSignals(request))!
      if (judgeProposal(eased, w.n, whole, request.now).blockingErrors.length) { barred++; expect(two.blockingErrors).toEqual([]) }
      const e = { kind: 'proposal_answered' as const, weekN: w.n, now: `${w.date}T06:00:00Z`, answer: 'undone' as const }
      const undo = (p: Plan, o: typeof one, triggerType: string) => { const r = adapt({ ...e, plan: p, triggerType, from: o.proposed.sessionsAfter, to: o.proposed.sessionsBefore }); if (!r.ok) throw new Error(r.reason); return r.plan }
      const first = undo(two.updatedPlan, one, 'fatigue_accumulation')
      expect(at(first, w.n).eased_from?.why ?? []).not.toContain('fatigue_accumulation')
      // The older cut undone first: its day goes back, then the newer undo writes back the week it was made on, older cut and all.
      const other = at(undo(first, two, 'skip_with_reason'), w.n)
      expect(other.weekly_km - placed(other)).toBeCloseTo(w.weekly_km - placed(w), 1)
      // No run is cut by both (Am. 5), so either order gives the planned week back. A recovery ease on a cut long run is the one
      // that still can be: there an older cut written back stands, and the week says a reason was lost.
      expect(placed(other)).toBeCloseTo(placed(w), 1)
      const days = orderedWeekSessions(at(eased, w.n)) as Session[], easedDay = days.map(x => x.role === 'long_run' ? scaleSessionAnchors(x, 0.85) : x)
      const ease = adapt({ ...e, answer: 'confirmed', plan: eased, triggerType: 'readiness_signal', from: days, to: easedDay })
      if (!ease.ok) throw new Error(ease.reason)
      const older = undo(ease.plan, one, 'fatigue_accumulation'), last = adapt({ ...e, plan: older, triggerType: 'readiness_signal', from: easedDay, to: days })
      if (!last.ok) throw new Error(last.reason)
      if (placed(at(last.plan, w.n)) < placed(w) - 0.01) { stillCut++; expect(at(last.plan, w.n).eased_from!.why.length).toBeGreaterThan(0); expect(ask(last.plan, at(last.plan, w.n), 'worn').kind).toBe('none') }
      const back = undo(undo(two.updatedPlan, two, 'skip_with_reason'), one, 'fatigue_accumulation')
      expect([at(back, w.n).weekly_km, at(back, w.n).eased_from!.why]).toEqual([w.weekly_km, []])
    }
    expect([both > 0, barred > 0, stillCut > 0]).toEqual([true, true, true])
  })

  it('🔴 §112 Am. 5: an injury skip is always answered here too, with the words alone when no cut fits', () => {
    let wordsOnly = 0, again = 0
    for (const { plan, w } of cases) for (const first of [null, 'worn', 'load'] as const) {
      const one = first && ask(plan, w, first)
      if (one && (one.kind !== 'adjustment' || one.blockingErrors.length)) continue
      const from = one ? one.updatedPlan : plan, out = hurt(from, at(from, w.n))
      if (out.kind !== 'adjustment') throw new Error(`wk ${w.n} after ${first}: no answer`)
      expect(out.blockingErrors.map(v => v.message), `wk ${w.n} after ${first}`).toEqual([])
      out.proposed.sessionsAfter.forEach((s, i) => { if (s.type === 'easy') expect(!!s.injury_flag || /injury concern/i.test((s.coach_notes ?? []).join(' ')), `wk ${w.n} ${DAYS[i]}`).toBe(true) })
      if (Math.abs(placed(at(out.updatedPlan, w.n)) - placed(at(from, w.n))) < 0.01) { wordsOnly++; expect(out.proposed.summary).not.toMatch(/trimmed/) }
      const twice = hurt(out.updatedPlan, at(out.updatedPlan, w.n))
      if (twice.kind === 'none') again++; else expect(twice.blockingErrors).toEqual([])
    }
    expect(Math.min(wordsOnly, again)).toBeGreaterThan(0)
  })

  it('🔴 a cut for any reason is not read as a ramp that stalled, and a load cut still fits after a recovery ease', () => {
    let offers = 0
    for (const { plan, w } of cases) {
      const i = hurt(plan, w)
      if (i.kind === 'adjustment') expect(i.blockingErrors.filter(v => /does not climb|does not gain/.test(v.message))).toEqual([])
      const from = DAYS.map(d => w.sessions[d] ?? { type: 'rest' }) as Session[]
      const to = easeRuns(from, { factor: 0.85, runs: 'long', plan, note: () => null })
      const eased = adapt({ kind: 'proposal_answered', plan, weekN: w.n, triggerType: 'readiness_signal', now: `${w.date}T06:00:00Z`, answer: 'confirmed', from, to })
      if (!eased.ok) throw new Error(eased.reason)
      const load = ask(eased.plan, at(eased.plan, w.n), 'load')
      if (load.kind !== 'adjustment') continue
      offers++; expect(load.blockingErrors.filter(v => /does not climb|does not gain/.test(v.message))).toEqual([])
    }
    expect(offers).toBeGreaterThan(0)
  })

  it('a worn-out week is eased once, and a decline that puts the days back puts the total back', () => {
    let n = 0, loads = 0
    for (const { plan, w } of cases) {
      const one = ask(plan, w, 'worn')
      if (one.kind !== 'adjustment' || one.proposed.wordsOnly) continue
      const next = at(one.updatedPlan, w.n + 1), two = ask(one.updatedPlan, next, 'worn')
      if (two.kind === 'adjustment' && !two.blockingErrors.length) { n++; expect(ask(two.updatedPlan, at(two.updatedPlan, next.n), 'worn').kind).toBe('none') }
      const load = ask(plan, w, 'load')
      if (load.kind === 'adjustment' && load.proposed.trigger.type === 'acute_chronic_high') {
        const again = ask(load.updatedPlan, at(load.updatedPlan, w.n), 'load')
        if (again.kind === 'adjustment') expect(again.proposed.trigger.type).not.toBe('acute_chronic_high')
        loads++
      }
      const r = adapt({ kind: 'proposal_answered', plan: one.updatedPlan, weekN: w.n, triggerType: 'fatigue_accumulation', now: `${w.date}T06:00:00Z`, answer: 'declined', from: one.proposed.sessionsAfter, to: one.proposed.sessionsBefore })
      expect(r.ok && [at(r.plan, w.n).weekly_km, at(r.plan, w.n).eased_from!.why]).toEqual([w.weekly_km, []])
    }
    expect([n > 0, loads > 0]).toEqual([true, true])
  })

  it('🔴 an injury skip is refused no more than it was: never on the week\'s distance, any days answered', () => {
    let n = 0
    for (const { plan, w } of cases) for (const done of [0, 3, 4]) {
      const day = DAYS.find((d, i) => i >= done && w.sessions[d]?.type === 'easy')
      if (!day) continue
      const out = runAdjustmentEngine({ plan, weekN: w.n, isManual: false, adjustmentsThisWeek: 0, analyses: [], weeklyLoad: new Map(), now: `${w.date}T06:00:00Z`,
        completions: DAYS.slice(0, done).filter(d => w.sessions[d]).map(d => ({ week_n: w.n, session_day: d, fatigue_tag: null, skip_reason: null, status: 'complete' })),
        skipSignal: { reason: 'Injury / illness', sessionType: 'easy', sessionDay: day } })
      if (out.kind !== 'adjustment') continue
      n++; expect(out.blockingErrors.filter(v => /CURVE-CLIMBS|DELIVERED/.test(v.code)).map(v => v.message)).toEqual([])
    }
    expect(n).toBeGreaterThan(0)
  })

  it('two cut weeks running are two, whatever cut them, and an injury does not loosen the knee cap', () => {
    let mixed = 0, knee = 0
    for (const { plan, w, injury } of cases) {
      const n = at(plan, w.n + 1), after = at(plan, w.n + 2)
      if (n?.phase !== 'base_build' || after?.phase !== 'base_build') continue
      const shorten = (p: Plan, k: number, why: string[]) => {
        const x = at(p, k), km = placed(x), longest = Math.max(...orderedWeekSessions(x).map(s => sessionKmSelfPaced(s as Session) ?? 0)), was = x.weekly_km
        for (const s of Object.values(x.sessions)) if (s?.distance_km) { s.distance_km *= 0.8; if (s.duration_mins) s.duration_mins *= 0.8 }
        x.eased_from = { km: was, run_km: km, longest_km: longest, why }; x.weekly_km = Math.round(placed(x) * 10) / 10
      }
      const codes = (first: string[], second: string[], rule: RegExp) => { const p = structuredClone(plan); shorten(p, w.n, first); shorten(p, n.n, second); return errors(p).filter(v => v.week === after.n && rule.test(v.message)).length }
      if (codes(['skip_with_reason'], ['fatigue_accumulation'], /longest run steps/)) mixed++
      expect(codes(['readiness_signal'], ['fatigue_accumulation'], /longest run steps/)).toBe(0)
      if (injury && codes(['fatigue_accumulation'], ['fatigue_accumulation'], /injury cap/)) { knee++; for (const second of [['fatigue_accumulation', 'skip_with_reason'], ['unknown']]) expect(codes(['fatigue_accumulation'], second, /injury cap/)).toBeGreaterThan(0) }
    }
    expect([mixed > 0, knee > 0]).toEqual([true, true])
  })

  it('a load cut is not refused for runs already done, and those runs do not then read as extra', () => {
    let done = 0, quiet = 0
    for (const { plan, w } of cases) {
      const answered = DAYS.slice(0, 4).filter(d => w.sessions[d] && w.sessions[d]!.type !== 'rest')
      const week = (p: Plan, km: number) => runAdjustmentEngine({ plan: p, weekN: w.n, isManual: false, adjustmentsThisWeek: 0, analyses: [], now: `${w.date}T06:00:00Z`,
        completions: answered.map(d => ({ week_n: w.n, session_day: d, fatigue_tag: null, skip_reason: null, status: 'complete' })),
        weeklyLoad: new Map([[w.n, { linkedKm: km, offPlanKm: 0 }], ...[1, 2, 3, 4].map(k => [w.n - k, { linkedKm: km / 2, offPlanKm: 0 }])] as never) })
      const one = week(plan, w.weekly_km * 1.1)
      if (one.kind !== 'adjustment' || one.proposed.trigger.type !== 'acute_chronic_high') continue
      done++; expect(one.blockingErrors.map(v => v.message)).toEqual([])
      const two = week(one.updatedPlan, w.weekly_km * 1.1)
      if (two.kind === 'none') quiet++; else expect(two.proposed.trigger.type).not.toBe('shadow_load')
    }
    expect([done > 0, quiet > 0]).toEqual([true, true])
  })

  it.each([30, 35])('🔴 a runner whose %s-minute weekdays hold the ramp flat is offered the easier week too', limit => {
    let offers = 0
    for (const { plan, w } of casesOf(build(limit, [3]))) for (const out of [ask(plan, w, 'load'), ask(plan, w, 'worn'), hurt(plan, w)]) {
      if (out.kind !== 'adjustment') continue
      offers++; expect(out.blockingErrors.filter(v => /CURVE-CLIMBS|DELIVERED/.test(v.code)).map(v => v.message)).toEqual([])
    }
    expect(offers).toBeGreaterThan(0)
  })

  it('🔴 a recovery ease after a worn-out cut leaves the block resuming', () => {
    let n = 0
    for (const { plan, w } of cases) {
      const one = ask(plan, w, 'worn')
      if (one.kind !== 'adjustment' || one.blockingErrors.length || one.proposed.wordsOnly) continue
      const from = orderedWeekSessions(at(one.updatedPlan, w.n)) as Session[]
      if (!from.some(s => s.role === 'long_run')) continue   // the ease under test shortens a long run
      const to = from.map(s => s.role === 'long_run' ? scaleSessionAnchors(s, 0.85) : s)
      const r = adapt({ kind: 'proposal_answered', plan: one.updatedPlan, weekN: w.n, triggerType: 'readiness_signal', now: `${w.date}T06:00:00Z`, answer: 'confirmed', from, to })
      if (!r.ok) throw new Error(r.reason)
      n++; expect(at(r.plan, w.n).eased_from!.why).toEqual(['fatigue_accumulation', 'readiness_signal'])
      expect(errors(r.plan).filter(v => v.week === w.n + 1).map(v => v.message)).toEqual([])
    }
    expect(n).toBeGreaterThan(0)
  })

  it('runs back at their planned distance leave no cut standing, and a make-up never raises a cut total', () => {
    let back = 0, makeUps = 0
    for (const { plan, w } of cases) {
      const one = ask(plan, w, 'worn')
      if (one.kind !== 'adjustment') continue
      const cutWeek = at(one.updatedPlan, w.n), two = ask(one.updatedPlan, cutWeek, 'load')
      if (two.kind === 'adjustment' && two.proposed.trigger.type === 'acute_chronic_high') {
        const r = adapt({ kind: 'proposal_answered', plan: two.updatedPlan, weekN: w.n, triggerType: 'fatigue_accumulation', now: `${w.date}T06:00:00Z`, answer: 'undone', from: one.proposed.sessionsAfter, to: one.proposed.sessionsBefore })
        // The load cut took the runs the first one left (§112 Am. 5), so both are undone before the week is whole again.
        const r2 = r.ok ? adapt({ kind: 'proposal_answered', plan: r.plan, weekN: w.n, triggerType: 'acute_chronic_high', now: `${w.date}T06:00:00Z`, answer: 'undone', from: two.proposed.sessionsAfter, to: two.proposed.sessionsBefore.map((x, i) => orderedWeekSessions(w)[i] ?? x) }) : r
        if (r2.ok && placed(at(r2.plan, w.n)) >= placed(w) - 0.01) { back++; expect(at(r2.plan, w.n).eased_from!.why).toEqual([]) }
      }
      for (const day of DAYS) {
        if (cutWeek.sessions[day]?.type !== 'easy') continue
        const up = hurt(one.updatedPlan, cutWeek, 'Life got busy', day)
        if (up.kind === 'adjustment') { makeUps++; expect(at(up.updatedPlan, w.n).weekly_km).toBe(cutWeek.weekly_km) }
      }
    }
    expect([back > 0, makeUps > 0]).toEqual([true, true])
  })

  it('a make-up run before or after a cut: every undo gives the planned total back', () => {
    let n = 0, kept = 0
    for (const { plan: stamped, w } of cases) for (const day of DAYS) {
      if (w.sessions[day]?.type !== 'easy') continue
      const plan = structuredClone(stamped); delete (plan.meta as { onramp_placed?: boolean }).onramp_placed   // an older ramp accepts a make-up
      const madeUp = hurt(plan, w, 'Life got busy', day)
      if (madeUp.kind !== 'adjustment') continue
      const go = (p: Plan, o: typeof madeUp, triggerType: string, undone = false) => {
        const { sessionsBefore: b, sessionsAfter: a } = o.proposed
        const r = adapt({ kind: 'proposal_answered', plan: p, weekN: w.n, triggerType, now: `${w.date}T06:00:00Z`, answer: undone ? 'undone' : 'confirmed', from: undone ? a : b, to: undone ? b : a })
        if (!r.ok) throw new Error(r.reason); return r.plan
      }
      const p1 = go(plan, madeUp, 'skip_with_reason'), cut = ask(p1, at(p1, w.n), 'worn')
      if (cut.kind !== 'adjustment') continue
      expect(at(go(p1, cut, 'fatigue_accumulation'), w.n).weekly_km).toBeCloseTo(w.weekly_km + placed(at(cut.updatedPlan, w.n)) - placed(at(p1, w.n)), 1)
      const p2 = go(p1, cut, 'fatigue_accumulation'), back = go(go(p2, cut, 'fatigue_accumulation', true), madeUp, 'skip_with_reason', true)
      expect([at(p1, w.n).weekly_km, at(back, w.n).weekly_km, at(back, w.n).eased_from!.why]).toEqual([w.weekly_km, w.weekly_km, []])
      const injured = hurt(p1, at(p1, w.n))   // the same trigger as the make-up: undoing the make-up must not forget the injury cut
      if (injured.kind === 'adjustment') {
        const left = at(go(go(p1, injured, 'skip_with_reason'), madeUp, 'skip_with_reason', true), w.n)
        if (placed(left) < placed(w) - 0.01) { expect(left.eased_from!.why).toEqual(['skip_with_reason']); kept++ }
      }
      const other = at(go(go(p2, madeUp, 'skip_with_reason', true), cut, 'fatigue_accumulation', true), w.n)
      expect(other.weekly_km).toBeCloseTo(Math.min(w.weekly_km, w.weekly_km + placed(other) - placed(w)), 1)
      n++
    }
    expect([n > 0, kept > 0]).toEqual([true, true])
  })

  it('a make-up run never raises the stated total, and undoing a cut made before totals moved leaves it alone', () => {
    let madeUp = 0
    for (const { plan, w } of cases) for (const day of DAYS) {
      if (w.sessions[day]?.type !== 'easy') continue
      const out = hurt(plan, w, 'Life got busy', day)
      if (out.kind !== 'adjustment') continue
      madeUp++; expect(at(out.updatedPlan, w.n).weekly_km).toBeLessThanOrEqual(w.weekly_km)
    }
    expect(madeUp).toBeGreaterThan(0)
    const { w, out } = cases.map(c => ({ ...c, out: ask(c.plan, c.w, 'worn') })).find(c => c.out.kind === 'adjustment')!
    if (out.kind !== 'adjustment') throw new Error('no offer')
    const old = structuredClone(out.updatedPlan); at(old, w.n).weekly_km = w.weekly_km; delete at(old, w.n).eased_from
    const r = adapt({ kind: 'proposal_answered', plan: old, weekN: w.n, triggerType: 'fatigue_accumulation', now: `${w.date}T06:00:00Z`, answer: 'undone', from: out.proposed.sessionsAfter, to: out.proposed.sessionsBefore })
    expect(r.ok && at(r.plan, w.n).weekly_km).toBe(w.weekly_km)
    expect(r.ok && at(r.plan, w.n).eased_from).toBeUndefined()
  })

  // ── §112 Am. 6 ──────────────────────────────────────────────────────────────
  const isRun = (s: Session | undefined) => !!s && s.type !== 'rest' && s.type !== 'strength'
  const equalWeek = (w: Week) => { const r = Object.values(w.sessions).filter(isRun) as Session[]; return r.length > 0 && r.every(s => s.type === 'easy' && !s.role && !s.walk_run_level) }
  const midweek = (plan: Plan, w: Week, day: number, over: { status?: string; done?: number } = {}) => runAdjustmentEngine({ plan, weekN: w.n, isManual: false, adjustmentsThisWeek: 0, analyses: [], weeklyLoad: new Map(),
    now: new Date(Date.parse(`${w.date}T06:00:00Z`) + day * 864e5).toISOString(),
    completions: [...heavy(w.n - 1), ...DAYS.slice(0, over.done ?? day).filter(d => isRun(w.sessions[d])).map(d => ({ week_n: w.n, session_day: d, fatigue_tag: over.status === 'skipped' ? null : 'Heavy', skip_reason: over.status === 'skipped' ? 'Too tired' : null, status: over.status ?? 'complete' }))] })
  const guarded = (p: Plan, n: number) => p.weeks[p.weeks.length - 1].n - n <= TAPER_PROTECTION_WEEKS   // no automatic check runs in the last weeks of a plan
  const equal = [...cases, ...sixDays].filter(c => equalWeek(c.w) && !guarded(c.plan, c.w.n))

  it('🔴 Am. 6: worn out in a week of three equal runs or more, one run still to do becomes a rest day, and it always asks', () => {
    let start = 0, mid = 0, notFirst = 0, short = 0
    for (const { plan, w } of equal) for (const day of [0, 2]) {
      const out = midweek(plan, w, day), runs = DAYS.filter(d => isRun(w.sessions[d]))
      const open = runs.filter(d => DAYS.indexOf(d) >= day)
      if (!open.length) { expect(out.kind).toBe('none'); continue }
      if (out.kind !== 'adjustment') throw new Error(`wk ${w.n} day ${day}: no answer`)
      expect(out.blockingErrors.map(v => v.message)).toEqual([])
      if (out.proposed.adjustmentType !== 'extend_recovery') { short++; continue }
      expect(runs.length).toBeGreaterThanOrEqual(3)
      const off = DAYS.filter((_, i) => isRun(out.proposed.sessionsBefore[i]) && out.proposed.sessionsAfter[i].type === 'rest')
      expect([off.length, open.includes(off[0]), out.status]).toEqual([1, true, 'pending'])
      expect(out.proposed.sessionsAfter.filter((_, i) => !DAYS[i].startsWith(off[0]))).toEqual(out.proposed.sessionsBefore.filter((_, i) => !DAYS[i].startsWith(off[0])))
      expect(out.proposed.summary).toMatch(/^Three heavy sessions in a row\. \w+day's run becomes a rest day\./)
      if (off[0] !== open[0]) notFirst++
      if (day) mid++; else start++
      const next = at(plan, w.n + 1)
      if (next) expect(errors(out.updatedPlan).filter(v => v.week === next.n).length).toBe(errors(plan).filter(v => v.week === next.n).length)
    }
    expect([start > 0, mid > 0, notFirst > 0, short > 0], JSON.stringify({ start, mid, notFirst, short })).toEqual([true, true, true, true])
  })

  it('🔴 Am. 6: confirm saves the plan that was checked, and undo gives the run, the total and the record back', () => {
    let n = 0
    for (const { plan, w } of equal) {
      const out = midweek(plan, w, 0)
      if (out.kind !== 'adjustment' || out.proposed.adjustmentType !== 'extend_recovery') continue
      const { sessionsBefore: from, sessionsAfter: to } = out.proposed
      const e = { kind: 'proposal_answered' as const, weekN: w.n, triggerType: 'fatigue_accumulation', now: `${w.date}T06:00:00Z` }
      const yes = adapt({ ...e, plan, from, to, answer: 'confirmed' })
      if (!yes.ok) throw new Error(yes.reason)
      const said = (p: Plan) => { const { sessions: _s, ...rest } = at(p, w.n); return [rest, orderedWeekSessions(at(p, w.n))] }
      expect(said(yes.plan)).toEqual(said(out.updatedPlan))
      expect(midweek(yes.plan, at(yes.plan, w.n), 0).kind).toBe('none')
      const back = adapt({ ...e, plan: yes.plan, from: to, to: from, answer: 'undone' })
      if (!back.ok) throw new Error(back.reason)
      expect(orderedWeekSessions(at(back.plan, w.n))).toEqual(orderedWeekSessions(w))
      expect([at(back.plan, w.n).weekly_km, at(back.plan, w.n).eased_from!.why]).toEqual([w.weekly_km, []])
      n++
    }
    expect(n).toBeGreaterThan(0)
  })

  it('🔴 Am. 6: a run already skipped is not counted, so a three-run week never drops to one', () => {
    let n = 0
    for (const { plan, w } of equal) {
      const runs = DAYS.filter(d => isRun(w.sessions[d]))
      if (runs.length !== 3) continue
      const out = midweek(plan, w, DAYS.indexOf(runs[0]) + 1, { status: 'skipped' })
      if (out.kind !== 'adjustment') throw new Error('no answer')
      n++; expect(out.proposed.adjustmentType).not.toBe('extend_recovery')
    }
    expect(n).toBeGreaterThan(0)
  })

  it('🔴 Am. 6: a run whose day has passed is never the one taken out, answered or not', () => {
    let n = 0
    for (const { plan, w } of equal) for (const day of [1, 3]) {
      const out = midweek(plan, w, day, { done: 0 })
      if (out.kind !== 'adjustment' || out.proposed.adjustmentType !== 'extend_recovery') continue
      n++; expect(DAYS.findIndex((_, i) => isRun(out.proposed.sessionsBefore[i]) && out.proposed.sessionsAfter[i].type === 'rest')).toBeGreaterThanOrEqual(day)
    }
    expect(n).toBeGreaterThan(0)
  })

  // Code review, 2026-12-29: each of these was reproduced on every sampled week before it was fixed.
  const threeRuns = equal.filter(c => DAYS.filter(d => isRun(c.w.sessions[d])).length === 3)
  const asked = (plan: Plan, w: Week, day: number, over: object) => runAdjustmentEngine({ plan, weekN: w.n, isManual: false, adjustmentsThisWeek: 0, analyses: [], weeklyLoad: new Map(), completions: heavy(w.n - 1),
    now: new Date(Date.parse(`${w.date}T06:00:00Z`) + day * 864e5).toISOString(), ...over })
  const restDayOf = (o: ReturnType<typeof asked>) => o.kind === 'adjustment' && o.proposed.adjustmentType === 'extend_recovery'
    ? DAYS.find((_, i) => isRun(o.proposed.sessionsBefore[i]) && o.proposed.sessionsAfter[i].type === 'rest') : undefined

  it('🔴 Am. 6: a run skipped with no reason, or missed with nothing logged, is not one the week holds', () => {
    let n = 0
    for (const { plan, w } of threeRuns) {
      const first = DAYS.find(d => isRun(w.sessions[d]))!, day = DAYS.indexOf(first) + 1
      if (!restDayOf(asked(plan, w, day, { loggedDays: [first] }))) continue   // done, not skipped: the offer stands
      n++
      expect(restDayOf(asked(plan, w, day, { loggedDays: [first], skippedDays: [first] }))).toBeUndefined()
      expect(restDayOf(asked(plan, w, day, {}))).toBeUndefined()
    }
    expect(n).toBeGreaterThan(0)
  })

  it('🔴 Am. 6: a moved run is never named, and the day is the runner\'s own, not UTC\'s', () => {
    let moved = 0, local = 0
    for (const { plan, w } of equal) {
      const off = restDayOf(asked(plan, w, 0, {}))
      if (!off) continue
      moved++; expect(restDayOf(asked(plan, w, 0, { overrides: [{ week_n: w.n, original_day: off, new_day: 'sun' }] }))).not.toBe(off)
      const i = DAYS.indexOf(off), tomorrow = new Date(Date.parse(`${w.date}T00:00:00Z`) + (i + 1) * 864e5).toISOString().slice(0, 10)
      local++; expect(restDayOf(asked(plan, w, i, { today: tomorrow }))).not.toBe(off)
    }
    expect([moved > 0, local > 0]).toEqual([true, true])
  })

  it('🔴 Am. 6: already Monday for the runner, still Sunday on the server: Sunday\'s run is answered, not passed over', () => {
    let n = 0
    for (const { plan, w } of threeRuns) {
      const p = structuredClone(plan), week = at(p, w.n), last = DAYS.filter(d => isRun(week.sessions[d])).at(-1)!
      if (last !== 'sun') { week.sessions.sun = week.sessions[last]; week.sessions[last] = { type: 'rest', label: 'Rest' } as Session }
      const monday = new Date(Date.parse(`${w.date}T00:00:00Z`) + 7 * 864e5).toISOString().slice(0, 10)
      const out = asked(p, week, 6, { today: monday, loggedDays: DAYS.filter(d => d !== 'sun') })
      n++; expect(out.kind).toBe('adjustment')
      expect(restDayOf(out), 'a date already gone for the runner, which confirming would refuse').toBeUndefined()
    }
    expect(n).toBeGreaterThan(0)
  })

  it('🔴 Am. 6: no timezone stored, server a day ahead: last night\'s run is still held, and is never the one named', () => {
    let n = 0
    for (const { plan, w } of threeRuns) {
      const [a, b] = DAYS.filter(d => isRun(w.sessions[d])), day = DAYS.indexOf(b) + 1, over = { loggedDays: [a] }
      const off = restDayOf(asked(plan, w, day, { ...over, timezone_known: false }))
      expect(restDayOf(asked(plan, w, day, { ...over, timezone_known: true }))).toBeUndefined()
      if (off) { n++; expect(off).not.toBe(b) }
    }
    expect(n).toBeGreaterThan(0)
  })

  it('🔴 a cut to other runs is told apart from the one before it', () => {
    let n = 0
    for (const { plan, w } of threeRuns) {
      const signals = buildAdjustmentSignals({ plan, weekN: w.n, isManual: false, adjustmentsThisWeek: 0, analyses: [], weeklyLoad: new Map(), completions: heavy(w.n - 1), now: `${w.date}T06:00:00Z` })
      const cut = (settledDays: number[]) => checkAdjustmentTriggers({ ...signals, settledDays, offerPart: 'without_long' })
      const all = cut([]), first = DAYS.findIndex(d => isRun(w.sessions[d])), rest = cut([first])
      if (all?.adjustmentType !== 'reduce_volume' || rest?.adjustmentType !== 'reduce_volume') continue
      const changed = (o: typeof all) => DAYS.filter((_, i) => o.sessionsAfter[i].distance_km !== o.sessionsBefore[i].distance_km || o.sessionsAfter[i].duration_mins !== o.sessionsBefore[i].duration_mins)
      n++; expect([all.trigger.detail, rest.trigger.detail]).toMatchObject([{ days: changed(all) }, { days: changed(rest) }])
      expect(rest.trigger.detail).not.toEqual(all.trigger.detail)
    }
    expect(n).toBeGreaterThan(0)
  })

  it('🔴 Am. 6: running well over plan does not silence the words, and asking by hand gives nothing to confirm', () => {
    let n = 0
    for (const { plan, w } of equal) {
      const p = structuredClone(plan); for (const s of Object.values(at(p, w.n).sessions)) if (isRun(s)) s!.trimmed = true
      const out = asked(p, at(p, w.n), 0, { isManual: true, weeklyLoad: new Map([[w.n, { linkedKm: 0, offPlanKm: w.weekly_km * 2 }]]) })
      if (out.kind !== 'adjustment') throw new Error('no answer')
      n++; expect([out.proposed.wordsOnly, out.status, out.requiresConfirmation]).toEqual([true, 'auto_applied', false])
    }
    expect(n).toBeGreaterThan(0)
  })

  it('🔴 Am. 6: a moved run is judged by the day it is on now: still to do is answered, missed is not held', () => {
    let open = 0, missed = 0
    for (const { plan, w } of threeRuns) {
      const [a, b, c] = DAYS.filter(d => isRun(w.sessions[d])), move = (new_day: string) => ({ overrides: [{ week_n: w.n, original_day: a, new_day }] })
      if (c === 'sun') continue
      const out = asked(plan, w, DAYS.indexOf(c) + 1, { loggedDays: [b, c], ...move('sun') })
      open++; expect(out.kind).toBe('adjustment')
      const next = DAYS.indexOf(a) + 1
      if (DAYS[next] === b) continue
      missed++; expect(restDayOf(asked(plan, w, next + 1, move(DAYS[next])))).toBeUndefined()
    }
    expect([open > 0, missed > 0]).toEqual([true, true])
  })

  it('🔴 Am. 6: asked again after the words, the advice comes back, and no coaching line is pushed out', () => {
    let n = 0
    for (const { plan, w } of equal) {
      const p = structuredClone(plan), week = at(p, w.n), full = DAYS.find(d => isRun(week.sessions[d]))!
      for (const s of Object.values(week.sessions)) if (isRun(s)) s!.trimmed = true
      week.sessions[full]!.coach_notes = ['one', 'two', 'three']
      const out = asked(p, week, 0, { isManual: true })
      if (out.kind !== 'adjustment') throw new Error('no answer')
      expect(at(out.updatedPlan, w.n).sessions[full]!.coach_notes).toEqual(['one', 'two', 'three'])
      n++; expect(asked(out.updatedPlan, at(out.updatedPlan, w.n), 0, { isManual: true })).toEqual({ kind: 'none', advice: out.proposed.summary })
      const fresh = [{ week_n: w.n, session_day: 'mon', fatigue_tag: 'Fresh', skip_reason: null, status: 'complete' }, ...heavy(w.n - 1)]
      expect(asked(out.updatedPlan, at(out.updatedPlan, w.n), 1, { isManual: true, completions: fresh }), 'recovered since').not.toHaveProperty('advice')
    }
    expect(n).toBeGreaterThan(0)
  })

  it('🔴 Am. 6: a day that holds a second run is not offered as a rest day, nor accepted as one', () => {
    let n = 0
    for (const { plan, w } of threeRuns) {
      const out = asked(plan, w, 0, {}), off = restDayOf(out), other = DAYS.filter(d => isRun(w.sessions[d])).at(-1)!
      if (!off || off === other || out.kind !== 'adjustment') continue
      const doubled = [{ week_n: w.n, original_day: other, new_day: off, new_slot: 'pm' as const }]
      n++; expect(restDayOf(asked(plan, w, 0, { overrides: doubled }))).not.toBe(off)
      expect(adapt({ kind: 'proposal_answered', plan, weekN: w.n, triggerType: 'fatigue_accumulation', from: out.proposed.sessionsBefore, to: out.proposed.sessionsAfter, now: `${w.date}T06:00:00Z`, answer: 'confirmed', since: { today: w.date.slice(0, 10), overrides: doubled } }))
        .toEqual({ ok: false, reason: 'rest_day_gone' })
    }
    expect(n).toBeGreaterThan(0)
  })

  it('🔴 Am. 6: a rest day cannot be accepted once the run is done or its day has gone', () => {
    let n = 0
    for (const { plan, w } of equal) {
      const out = asked(plan, w, 0, {}), off = restDayOf(out)
      if (!off || out.kind !== 'adjustment') continue
      const i = DAYS.indexOf(off), on = (d: number) => new Date(Date.parse(`${w.date}T06:00:00Z`) + d * 864e5).toISOString()
      const say = (over: object) => adapt({ kind: 'proposal_answered', plan, weekN: w.n, triggerType: 'fatigue_accumulation', from: out.proposed.sessionsBefore, to: out.proposed.sessionsAfter, now: on(i), answer: 'confirmed', ...over })
      n++
      expect(say({}).ok).toBe(true)
      expect(say({ since: { today: on(0).slice(0, 10), loggedDays: [off] } })).toEqual({ ok: false, reason: 'rest_day_gone' })
      if (i < 6) expect(say({ since: { today: on(0).slice(0, 10), overrides: [{ week_n: w.n, original_day: off, new_day: 'sun' }] } })).toEqual({ ok: false, reason: 'rest_day_gone' })
      const yesterday = on(i + 1).slice(0, 10)   // a day after, by a clock that may not be the runner's
      expect(say({ since: { today: yesterday, timezone_known: false } }).ok).toBe(true)
      expect(say({ since: { today: yesterday, timezone_known: true } })).toEqual({ ok: false, reason: 'rest_day_gone' })
      expect(say({ now: on(i + 1) })).toEqual({ ok: false, reason: 'rest_day_gone' })
      expect(say({ since: { today: on(0).slice(0, 10), loggedDays: [off] }, answer: 'declined' }).ok).toBe(true)
    }
    expect(n).toBeGreaterThan(0)
  })

  it('the sentence says the number the check uses', () => expect(FATIGUE_ACCUMULATION_THRESHOLD).toBe(3))

  it('🔴 Am. 6: the words alone change no run, are said once, and never on a run that has passed', () => {
    let n = 0
    for (const { plan, w } of equal) for (const day of [0, 2, 4]) {
      const out = midweek(plan, w, day)
      if (out.kind !== 'adjustment' || !out.proposed.wordsOnly) continue
      n++
      const strip = (ss: Session[]) => ss.map(({ coach_notes: _c, ...s }) => s)
      expect(strip(out.proposed.sessionsAfter)).toEqual(strip(out.proposed.sessionsBefore))
      out.proposed.sessionsAfter.forEach((s, i) => expect((s.coach_notes ?? []).some(x => /Still worn out/.test(x ?? '')), DAYS[i]).toBe(isRun(s) && i >= day))
      expect(at(out.updatedPlan, w.n).weekly_km).toBe(w.weekly_km)
      expect(midweek(out.updatedPlan, at(out.updatedPlan, w.n), day).kind).toBe('none')
    }
    expect(n).toBeGreaterThan(0)
  })

  it('a ramp that really stalls is still caught', () => {
    const { plan, w } = cases.find(c => c.w.type !== 'deload' && at(c.plan, c.w.n - 1)?.phase === 'base_build' && at(c.plan, c.w.n - 1).type !== 'deload')!
    const p = structuredClone(plan); at(p, w.n).weekly_km = at(p, w.n - 1).weekly_km - 1
    expect(errors(p).map(v => v.code)).toContain('INV-PLAN-ONRAMP-CURVE-CLIMBS')
  })
})
