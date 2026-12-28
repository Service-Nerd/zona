// EASE-TRIMS-NEXT-WEEK-01 (beginners) — §116 Amendment 17: a build-up week that is cut says so, and the block carries on.
import { describe, it, expect } from 'vitest'
import { buildAdjustmentSignals, judgeProposal, runAdjustmentEngine } from './adjustmentEngine'
import { checkAdjustmentTriggers } from './planAdjustment'
import { easeRuns } from './easeRuns'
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

  it('a second worn-out week is offered the smaller cut that fits: a tenth off the long run, else the easy runs alone', () => {
    let tenth = 0, easyOnly = 0, atFloor = 0, kneeCap = 0
    for (const { plan, w, injury } of cases) {
      const one = ask(plan, w, 'worn')
      if (one.kind !== 'adjustment') continue
      const next = at(one.updatedPlan, w.n + 1), two = ask(one.updatedPlan, next, 'worn')
      if (two.kind !== 'adjustment') continue
      const cut = Number(/trimmed (\d+)%/.exec(two.proposed.summary)?.[1])
      if (!two.blockingErrors.length) { if (/long run left as it was/.test(two.proposed.summary)) easyOnly++; else if (cut <= 10) tenth++; continue }
      // What is still refused, and why nothing smaller fits: every easy run is at its floor, the week is already a
      // two-run step-back (§52's 60%), or §12's cap on a knee history holds.
      const week = orderedWeekSessions(next) as Session[]
      if (easeRuns(week, { factor: 0.8, runs: 'easy', plan, note: () => null }).every((s, i) => s === week[i]) || (next.type === 'deload' && !injury)) atFloor++
      else { expect(injury, `wk ${next.n}: ${two.blockingErrors.map(v => v.message)}`).toBe('knee'); kneeCap++ }
    }
    expect([tenth > 0, easyOnly > 0, atFloor > 0, kneeCap > 0], JSON.stringify([tenth, easyOnly, atFloor, kneeCap])).toEqual([true, true, true, true])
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
      if (one.kind !== 'adjustment') continue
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
      if (one.kind !== 'adjustment' || one.blockingErrors.length) continue
      const from = orderedWeekSessions(at(one.updatedPlan, w.n)) as Session[]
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

  it('a ramp that really stalls is still caught', () => {
    const { plan, w } = cases.find(c => c.w.type !== 'deload' && at(c.plan, c.w.n - 1)?.phase === 'base_build' && at(c.plan, c.w.n - 1).type !== 'deload')!
    const p = structuredClone(plan); at(p, w.n).weekly_km = at(p, w.n - 1).weekly_km - 1
    expect(errors(p).map(v => v.code)).toContain('INV-PLAN-ONRAMP-CURVE-CLIMBS')
  })
})
