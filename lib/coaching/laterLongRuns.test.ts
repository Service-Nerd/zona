// EASE-TRIMS-HOLD-BACK-01 — §112 Amendment 4, §66 Amendment 2, ui-patterns § 10 *Changes to later weeks*.
import { describe, it, expect } from 'vitest'
import { acceptAiSummary, runAdjustmentEngine } from './adjustmentEngine'
import { holdLaterLongRuns, LATER_LONG_RUN_NOTE, laterLongRunsOf, writeLaterLongRuns, type LaterLongRun } from './laterLongRuns'
import { computeReshapeMagnitude } from './reshapeMagnitude'
import { labelChange } from './diff/sessionDiff'
import { buildAdjustmentExplanationPrompt } from '@/lib/ai/prompts/planAdjustment'
import { adapt } from '@/lib/engine/adapt'
import { cohortGrid, targetedGrid, COHORT_PLAN_START } from '@/lib/plan/cohortGrid'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { FUELLING_PRACTICE_NOTE, ULTRA_FUELLING_PREFIX } from '@/lib/plan/fuellingNotes'
import { sessionFloorsFor } from '@/lib/plan/sessionFloors'
import { sessionKmSelfPaced } from '@/lib/plan/sessionDistance'
import { isLongRun } from '@/lib/plan/sessionRole'
import type { Plan, Session, Week } from '@/types/plan'

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
const plans: Plan[] = [...cohortGrid().filter((_, i) => i % 2003 === 0), ...targetedGrid().filter((_, i) => i % 397 === 0)]
  .flatMap(i => { try { return [generateRulePlan(i, 'paid', COHORT_PLAN_START)] } catch { return [] } })
const at = (p: Plan, n: number) => p.weeks.find(w => w.n === n)
const longDay = (w: Week | undefined) => DAYS.find(d => w?.sessions[d] && isLongRun(w.sessions[d] as Session))
const longOf = (p: Plan, n: number) => { const w = at(p, n), d = longDay(w); return d ? w!.sessions[d] as Session : undefined }
const worn = (n: number) => [0, 1, 2].map(i => ({ week_n: n, session_day: DAYS[i], fatigue_tag: 'Wrecked', skip_reason: null, status: 'complete' }))
const shortRuns = (p: Plan, n: number) => [1, 2, 3].flatMap(k => {
  const s = longOf(p, n - k)
  if (!s) return []
  const km = s.distance_km ?? null, mins = km == null ? s.duration_mins ?? null : null
  return [{ week_n: n - k, session_day: longDay(at(p, n - k))!, planned_load_km: km, actual_load_km: km && km * 0.7, planned_load_mins: mins, actual_load_mins: mins && mins * 0.7 }]
})
const ask = (plan: Plan, w: Week, why: 'worn' | 'short' | 'hurt') => {
  const out = runAdjustmentEngine({ plan, weekN: w.n, isManual: false, adjustmentsThisWeek: 0, analyses: why === 'short' ? shortRuns(plan, w.n) : [],
    completions: why === 'worn' ? worn(w.n - 1) : [], weeklyLoad: new Map(), now: `${w.date}T06:00:00Z`,
    ...(why === 'hurt' && { skipSignal: { reason: 'Injury / illness', sessionType: 'easy', sessionDay: 'mon' } }) } as unknown as Parameters<typeof runAdjustmentEngine>[0])
  return out.kind === 'adjustment' ? out : null
}
type Offer = NonNullable<ReturnType<typeof ask>>
const cases: { plan: Plan; w: Week; why: string; out: Offer }[] = []
let firstWorn = 0, firstWornHeld = 0
for (const plan of plans) for (const w of plan.weeks) {
  const last = plan.weeks[plan.weeks.length - 1].n
  if (w.n < 1 || w.phase === 'taper' || w.type === 'race' || last - w.n <= 2) continue
  for (const why of ['short', 'hurt'] as const) { const out = ask(plan, w, why); if (out) cases.push({ plan, w, why, out }) }
  const one = ask(plan, w, 'worn'), next = at(plan, w.n + 1)
  if (!one) continue
  firstWorn++; if (one.proposed.laterLongRuns) firstWornHeld++
  if (one.blockingErrors.length || !next || next.phase === 'taper' || last - next.n <= 2) continue
  const two = ask(one.updatedPlan, next, 'worn')
  if (two) cases.push({ plan: one.updatedPlan, w: next, why: 'worn', out: two })
}
const held = cases.filter(c => c.out.proposed.laterLongRuns)
const later = (c: { out: Offer }) => c.out.proposed.laterLongRuns!

describe('§112 Am. 4 — the next long runs are held back to a fair step', () => {
  it('🔴 every trigger reaches it, in distance and in minutes, and what is offered passes the plan check', () => {
    for (const why of ['short', 'hurt', 'worn']) expect(held.filter(c => c.why === why).length, why).toBeGreaterThan(3)
    expect(held.some(c => later(c).some(l => l.before.distance_km == null)), 'a run set in minutes').toBe(true)
    expect(held.some(c => later(c).length > 1), 'two or more later runs').toBe(true)
    for (const c of held) expect(c.out.blockingErrors.map(v => v.message), `${c.why} wk ${c.w.n}`).toEqual([])
  })

  it('🔴 the first worn-out week is not held back: the plan resumes (Coaching Board)', () => {
    expect(firstWorn).toBeGreaterThan(100)
    expect(firstWornHeld).toBe(0)
  })

  it('🔴 every later run that changed is on the list, and nothing else in a later week moved', () => {
    for (const c of held) {
      const listed = new Map(later(c).map(l => [l.weekN, l]))
      for (const w of c.plan.weeks) {
        if (w.n === c.w.n) continue
        const now = at(c.out.updatedPlan, w.n)!, l = listed.get(w.n)
        const back = l ? { ...now, sessions: { ...now.sessions, [l.day]: l.before } } : now
        expect(back.sessions, `wk ${w.n}`).toEqual(w.sessions)
      }
    }
  })

  it('🔴 each one is shorter, no shorter than it must be, over the floor, says why, and keeps its fuelling line', () => {
    let fuelled = 0
    for (const c of held) for (const l of later(c)) {
      const size = (s: Session) => (l.before.distance_km != null ? s.distance_km : s.duration_mins)!
      expect(size(l.after)).toBeLessThan(size(l.before))
      expect(sessionKmSelfPaced(l.after)!).toBeGreaterThanOrEqual(sessionFloorsFor(c.plan.meta.generator_input?.longest_recent_run_km).long)
      if (l.before.distance_km != null && l.before.duration_mins != null) expect(Math.abs(l.after.duration_mins! / l.before.duration_mins - size(l.after) / size(l.before))).toBeLessThan(0.01)
      expect(l.after.coach_notes?.[0]).toBe(LATER_LONG_RUN_NOTE)
      expect(l.after.trimmed ?? l.after.softened_to, 'next week can still be cut on its own evidence').toBeUndefined()
      const line = (l.before.coach_notes ?? []).find(n => n === FUELLING_PRACTICE_NOTE || n?.startsWith(ULTRA_FUELLING_PREFIX))
      if (line) { fuelled++; expect(l.after.coach_notes).toContain(line) }
      expect(at(c.plan, l.weekN)!.phase).not.toBe('base_build')
      expect(l.date).toBe(new Date(Date.parse(`${at(c.plan, l.weekN)!.date}T00:00:00Z`) + DAYS.indexOf(l.day) * 864e5).toISOString().slice(0, 10))
    }
    expect(fuelled).toBeGreaterThan(0)
  })

  it('🔴 it always asks, even when this week’s own cut is small enough to apply by itself', () => {
    for (const c of held) expect(c.out.status).toBe('pending')
    const small = held.find(c => c.why === 'short' && computeReshapeMagnitude({ ...c.out.proposed, laterLongRuns: undefined }) === 'low')
    expect(small, 'no case where the later runs are what makes it ask').toBeDefined()
  })

  it('the words are the approved ones, with the runner’s own figures', () => {
    const short = held.find(c => c.why === 'short')!, second = held.filter(c => c.why === 'worn' && /^A second heavy/.test(c.out.proposed.summary))
    expect(short.out.proposed.summary).toBe('You\'ve finished about 70% of your last two long runs. This one comes down to match, and the plan builds back from there.')
    expect(second.length).toBeGreaterThan(0)
    expect(second[0].out.proposed.summary).toBe('A second heavy week running. This week eases, and the long runs after it build back up more slowly.')
    for (const c of held.filter(x => x.why === 'hurt')) expect(c.out.proposed.summary).toMatch(/\. The long runs after it build back up more slowly\.$/)
  })

  it('no row reads the same on both sides, in km or miles', () => {
    for (const c of held) for (const l of later(c)) for (const u of ['km', 'mi'] as const) {
      const [a, b] = labelChange(l.before, l.after, u)
      expect(a, `${u} ${l.before.distance_km} → ${l.after.distance_km}`).not.toBe(b)
    }
  })

  it('the AI is told every later run, and prose saying later weeks carry on is refused', () => {
    const c = held.find(x => later(x).length > 1)!, p = c.out.proposed
    const text = buildAdjustmentExplanationPrompt(p, 'km')
    expect(text.match(/Later week, long run:/g)).toHaveLength(later(c).length)
    expect(acceptAiSummary(p, 'This week eases. The following weeks stay as planned.').ok).toBe(false)
    for (const s of ['Nothing else changes.', 'Everything else stays the same.', 'Only this week changes, the plan carries on from there.', "The rest of your plan hasn't changed.", 'Next week goes ahead as normal.', 'Back to the full build next week.',
      'The rest of the plan is unaffected.', 'No other weeks change.', 'The long runs after this stay at full distance.', 'Then it is back to normal.'])
      expect(acceptAiSummary(p, s).ok, s).toBe(false)
    for (const s of ['The next few long runs are shorter so the step up stays fair.', 'This week eases, and the long runs after it build back more slowly.', p.summary])
      expect(acceptAiSummary(p, s), s).toEqual({ ok: true })
    expect(acceptAiSummary({ ...p, laterLongRuns: undefined }, 'This week eases. The following weeks stay as planned.').ok).toBe(true)
  })
})

describe('when it cannot be done', () => {
  const c = held.find(x => x.why === 'short')!
  const never = (phase: Week['phase']) => {
    const n = later(c)[0].weekN, sizes: number[] = [], cut = structuredClone(c.plan)
    at(cut, n)!.phase = phase
    const out = holdLaterLongRuns(c.plan, cut, c.w.n, p => {
      if (p === c.plan) return []
      sizes.push(sessionKmSelfPaced(longOf(p, n)!)!)
      return [{ code: 'INV-PLAN-LR-PROGRESSION-CAP', week: n }] as never
    }, (_, after) => after)
    return { out, sizes }
  }
  it('🔴 stops at the floor and offers nothing, rather than go under it', () => {
    const { out, sizes } = never('build'), floor = sessionFloorsFor(c.plan.meta.generator_input?.longest_recent_run_km).long
    expect(out).toBeNull()
    expect(sizes.length).toBeGreaterThan(3)
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(floor)
    expect(Math.min(...sizes)).toBeLessThan(floor + 1)
  })
  it('🔴 a build-up block is never held back (the board asked for evidence first)', () => {
    expect(never('base_build' as Week['phase'])).toMatchObject({ out: null, sizes: { length: 1 } })
  })
})

describe('confirm and undo', () => {
  const jsonb = <T,>(v: T): T => JSON.parse(JSON.stringify(v), (_, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).reverse()) : x)
  const c = held.find(x => later(x).length > 1 && later(x).every(l => l.before.distance_km != null))!
  const now = `${c.w.date}T06:00:00Z`, row = jsonb({ avgCompletionPct: 70, later_long_runs: later(c) })
  const answer = (plan: Plan, a: 'confirmed' | 'undone' | 'declined', when = now) => {
    const { sessionsBefore: b, sessionsAfter: s } = c.out.proposed
    const out = adapt({ kind: 'proposal_answered', plan, weekN: c.w.n, from: a === 'confirmed' ? b : s, to: a === 'confirmed' ? s : b,
      triggerDetail: row, triggerType: c.out.proposed.trigger.type, now: when, answer: a })
    if (!out.ok) throw new Error(out.reason)
    return out.plan
  }
  const laterWeeks = (p: Plan) => p.weeks.filter(w => w.n > c.w.n).map(w => w.sessions)

  it('🔴 confirm writes every listed run, and undo puts every one back', () => {
    const on = answer(c.plan, 'confirmed')
    for (const l of later(c)) expect(longOf(on, l.weekN)).toEqual(l.after)
    expect(laterWeeks(answer(on, 'undone'))).toEqual(laterWeeks(c.plan))
  })

  it('🔴 a declined change leaves later weeks alone, unless its confirm had already saved the plan', () => {
    const on = answer(c.plan, 'confirmed'), never = structuredClone(on)
    at(never, c.w.n)!.sessions = structuredClone(at(c.plan, c.w.n)!.sessions)
    expect(laterWeeks(answer(never, 'declined'))).toEqual(laterWeeks(on))
    expect(laterWeeks(answer(on, 'declined'))).toEqual(laterWeeks(c.plan))
  })

  it('🔴 a run already behind them, or changed since, is left alone', () => {
    const on = answer(c.plan, 'confirmed'), [first, second] = later(c)
    const past = answer(on, 'undone', `${second.date}T06:00:00Z`)
    expect(longOf(past, first.weekN)).toEqual(first.after)
    expect(longOf(past, second.weekN)).toEqual(second.before)
    const changed = structuredClone(on)
    longOf(changed, first.weekN)!.distance_km = 3
    expect(longOf(answer(changed, 'undone'), first.weekN)).toEqual(longOf(changed, first.weekN))
  })

  it('🔴 a pace update in between is kept, and the minutes follow the distance', () => {
    const on = answer(c.plan, 'confirmed'), l = later(c)[0], run = longOf(on, l.weekN)!
    run.pace_target = '4:44 /km'; run.duration_mins = Math.round(l.after.duration_mins! * 0.9)
    const back = longOf(answer(on, 'undone'), l.weekN)!
    expect(back).toMatchObject({ distance_km: l.before.distance_km, pace_target: '4:44 /km' })
    expect(Math.abs(back.duration_mins! - l.before.duration_mins! * 0.9)).toBeLessThanOrEqual(1.5)
  })

  it('🔴 confirmed after this week’s long run day, it is refused whole: that run was already done in full', () => {
    const day = (n: number) => new Date(Date.parse(`${c.w.date}T06:00:00Z`) + n * 864e5).toISOString(), long = DAYS.indexOf(longDay(c.w)!)
    expect(() => answer(c.plan, 'confirmed', day(long + 1))).toThrow('long_run_done')
    expect(laterWeeks(answer(c.plan, 'confirmed', day(long)))).not.toEqual(laterWeeks(c.plan))
  })

  it('🔴 a race-pace line re-priced in between is kept, and the held-back note still goes', () => {
    const first = later(c)[0], l: LaterLongRun = { ...first,
      before: { ...first.before, coach_notes: ['Settle in.', 'Final 40% (≈9 km) at MP: 5:41 /km.'] }, after: { ...first.after, coach_notes: [LATER_LONG_RUN_NOTE, 'Final 40% at MP: 5:41 /km.'] } }
    const p = structuredClone(c.plan), w = at(p, l.weekN)!
    w.sessions[l.day] = { ...l.after, coach_notes: [LATER_LONG_RUN_NOTE, 'Final 40% at MP: 5:30 /km.'] }
    writeLaterLongRuns(p, [l], 'undo', now)
    expect(longOf(p, l.weekN)!.coach_notes).toEqual(['Settle in.', 'Final 40% at MP: 5:30 /km.'])
    w.sessions[l.day] = { ...l.after, coach_notes: [LATER_LONG_RUN_NOTE, 'Fuel.'] }
    writeLaterLongRuns(p, [{ ...l, before: { ...l.before, coach_notes: ['Settle in.', 'Final 40% at MP: 5:41 /km.', 'Fuel.'] }, after: { ...l.after, coach_notes: [LATER_LONG_RUN_NOTE, 'Final 40% at MP: 5:41 /km.', 'Fuel.'] } }], 'undo', now)
    expect(longOf(p, l.weekN)!.coach_notes, 'no line twice').toEqual(['Settle in.', 'Final 40% at MP: 5:41 /km.', 'Fuel.'])
  })

  it('a row without later runs, or with a broken one, holds none', () => {
    for (const d of [null, {}, { later_long_runs: 'x' }, { later_long_runs: [{ weekN: 1 }] }, { later_long_runs: [null] }]) expect(laterLongRunsOf(d)).toEqual([])
    const p = structuredClone(c.plan)
    writeLaterLongRuns(p, [{ ...later(c)[0], weekN: 999 } as LaterLongRun], 'apply', now)
    expect(p).toEqual(c.plan)
  })
})
