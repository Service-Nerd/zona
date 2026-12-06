// UX-BEGINNER-01 — a first-time runner's honest answers must not be refused in
// schema language.
//
// The reported case, verbatim from a real device: a beginner dragged "longest
// recent run" to 0 — which the wizard's Ruler permits (LONGEST_RUN_KM_MIN: 0) —
// and got back:
//
//   "Invalid input: longest_recent_run_km=0 (acceptable range: 1–300).
//    Empty or out-of-range physiological inputs are rejected."
//
// Three faults in one: two owners disagreeing (the wizard offers a value the API
// refuses), an internal field name shown to a runner, and a voice belonging to
// no part of this brand. This cohort — first-time charity marathoners — is
// exactly who Make-A-Wish sends.

import { describe, it, expect } from 'vitest'
import { validateInputFields, InputFieldError } from './inputs'
import { generateRulePlan } from './ruleEngine'
import { LongRunReadinessError } from './longRunReadiness'

import { GENERATION_CONFIG } from './generationConfig'
import { BaseVolumeError } from './baseVolume'
import type { GeneratorInput } from '@/types/plan'
import { gateViolations } from '@/lib/engine/gate'

const beginner = (over: Record<string, unknown> = {}) => ({
  athlete_name: 'A', age: 38, race_name: 'Charity', primary_metric: 'distance',
  plan_start: '2026-04-27', race_distance_km: 42.2, race_date: '2026-10-05',
  goal: 'finish', current_weekly_km: 5, longest_recent_run_km: 0,
  fitness_level: 'beginner', recent_quality_training: 'none',
  hard_session_relationship: 'avoid', injury_history: [],
  days_available: 4, days_cannot_train: [],
  ...over,
}) as unknown as GeneratorInput

describe('a beginner who has never run', () => {
  it('is ACCEPTED with longest run = 0', () => {
    expect(() => validateInputFields(beginner())).not.toThrow()
  })

  // The wizard's Ruler goes to 0, so the API must too. A control that offers a
  // value the server rejects is the two-owner split this item is about.
  it('the wizard floor and the API floor agree', () => {
    expect(GENERATION_CONFIG.WIZARD_VOLUME_RULER.LONGEST_RUN_KM_MIN).toBe(0)
    expect(() => validateInputFields(
      beginner({ longest_recent_run_km: GENERATION_CONFIG.WIZARD_VOLUME_RULER.LONGEST_RUN_KM_MIN }),
    )).not.toThrow()
  })

  // ⚠️ READ `weekly_km`, NOT a sum of `distance_km`. A beginner's plan is
  // DURATION-ANCHORED: sessions carry `duration_mins` with `distance_km` null,
  // because without pace data the engine prescribes time. A first draft of this
  // test summed distance, read 0, and reported an empty week 1 for a plan that
  // is four sessions of 32–44 minutes. The same flaw was in `cohortShape.ts`
  // and understated mean peak volume by 30%.
  // §111 (2026-09-18) — a never-run beginner targeting a MARATHON is now refused
  // with a governed "not yet" (BaseVolumeError), because the week-1 floor (18km)
  // is a 3.6x acute jump off a 5km base. So this positive case moves to the 10K,
  // which §111 does not govern — where the never-run beginner still gets a real,
  // duration-anchored plan, which is UX-BEGINNER-01's actual claim.
  it('generates a real plan, not an empty one (10K — a distance §111 permits)', () => {
    const input = beginner({ race_distance_km: 10, race_date: '2026-08-17' })
    const plan = generateRulePlan(input, 'paid', '2026-04-27', undefined, '2026-04-27')
    const week1 = plan.weeks.find(w => w.n === 1)!
    expect(week1.weekly_km, 'week 1 must contain actual running').toBeGreaterThan(0)
    const sessions = Object.values(week1.sessions).filter(s => s && s.type !== 'rest')
    expect(sessions.length, 'week 1 must contain sessions').toBeGreaterThan(0)
    // Duration-anchored is CORRECT here — assert the runner gets a prescription
    // of some kind, not that it is expressed in kilometres.
    for (const s of sessions) {
      expect((s!.distance_km ?? 0) > 0 || (s!.duration_mins ?? 0) > 0,
        'every session must state a distance or a duration').toBe(true)
    }
    expect(gateViolations(plan, input, 'saved').filter(v => v.severity === 'error')).toEqual([])
  })

  // §111 — the marathon case: a never-run beginner is not crash-refused and not
  // handed the reckless 18km-week-1 plan; they get a governed "not yet" naming
  // the base to reach. UX-BEGINNER-01's spirit (a coaching answer, not a DB
  // field name), honoured through a refusal rather than a hazardous plan.
  // ⚠️ WHICH GATE SPEAKS CHANGED, THE REFUSAL DID NOT (§10 Amendment,
  // `WIZARD-ZERO-VOLUME-REFUSAL-01` Am.3, 2026-10-09). `beginner()` declares a
  // longest recent run of ZERO, and §113 is an INPUT gate while §111 is a
  // PLAN-EXIT gate, so §113 now speaks first for this runner. It used to fall
  // through because its guard read `!(longest > 0)` and treated the answer as a
  // gap. Both throw the same refusal shape and render the same "not yet" screen;
  // §113's ask ("build up to one 5 km run, then come back") is a smaller and
  // clearer first step than a weekly base. UX-BEGINNER-01's claim — a coaching
  // answer, not a schema field name — is asserted against whichever gate fires.
  it('a never-run beginner targeting a MARATHON gets a governed "not yet"', () => {
    let err: Error | null = null
    try { generateRulePlan(beginner(), 'paid', '2026-04-27', undefined, '2026-04-27') }
    catch (e) { err = e as Error }
    expect(err).toBeInstanceOf(LongRunReadinessError)
    const r = (err as LongRunReadinessError).readiness
    expect(r.message).toMatch(/longest recent run/)
    expect(r.message).not.toMatch(/[a-z]+_[a-z_]+/) // no schema words, per UX-BEGINNER-01
    expect(r.alternatives.length, 'a refusal names what would change it (§44)').toBeGreaterThan(0)
    expect(r.alternatives.join(' ')).not.toMatch(/[a-z]+_[a-z_]+/)
  })

  it('§111 still owns the never-run marathon refusal once the long run is adequate', () => {
    // Keeps §111's assertion alive: the arm above no longer reaches it.
    let err: Error | null = null
    try { generateRulePlan(beginner({ longest_recent_run_km: 12 }), 'paid', '2026-04-27', undefined, '2026-04-27') }
    catch (e) { err = e as Error }
    expect(err).toBeInstanceOf(BaseVolumeError)
    const base = (err as BaseVolumeError).base
    expect(base.message).toMatch(/too low to build safely/)
    expect(base.message).not.toMatch(/[a-z]+_[a-z_]+/)
    expect(base.min_base_km).toBeGreaterThan(0)
  })
})

describe('what a refused runner is told', () => {
  const refusalFor = (over: Record<string, unknown>) => {
    try { validateInputFields(beginner(over)); return null }
    catch (e) { return e as InputFieldError }
  }

  // "I run nothing at all" is ACCEPTED. Verified against the engine's own
  // `Week.weekly_km`: 0/0/beginner gives week 1 of 13–18km over 3–4 sessions,
  // zero invariant errors, at every distance. The engine applies a beginner
  // floor, so 0 and 1 produce the same plan — accepting zero changes no
  // prescription, it only stops us refusing the honest answer.
  it('ACCEPTS "I run nothing at all"', () => {
    expect(() => validateInputFields(beginner({ current_weekly_km: 0 }))).not.toThrow()
  })

  it('still refuses input that is broken rather than honest', () => {
    expect(refusalFor({ current_weekly_km: -1 })).toBeInstanceOf(InputFieldError)
    expect(refusalFor({ current_weekly_km: Number.NaN })).toBeInstanceOf(InputFieldError)
    expect(refusalFor({ longest_recent_run_km: Number.NaN })).toBeInstanceOf(InputFieldError)
  })

  // Tests the SHAPE of a leaked identifier, not the bare word: "age" is also
  // ordinary English and "your age" is exactly what a person should be told.
  // What must never appear is snake_case or a `field=value` fragment.
  it.each([
    ['current_weekly_km', { current_weekly_km: -1 }],
    ['age', { age: 3 }],
    ['resting_hr', { resting_hr: 5 }],
    ['max_hr', { max_hr: 5 }],
    ['longest_recent_run_km', { longest_recent_run_km: -4 }],
  ])('never shows the runner the %s field name', (field, over) => {
    const err = refusalFor(over)!
    expect(err, `expected a refusal for ${JSON.stringify(over)}`).toBeInstanceOf(InputFieldError)
    expect(err.message, `snake_case identifier in: "${err.message}"`).not.toMatch(/[a-z]+_[a-z_]+/)
    expect(err.message, `field=value fragment in: "${err.message}"`).not.toMatch(/\w+\s*=\s*-?\d/)
    // The structured payload keeps it — /api/generate-plan returns field/value/
    // range so the client can still highlight the offending input.
    expect(err.field).toBe(field)
  })

  it.each([
    ['current_weekly_km', { current_weekly_km: -1 }],
    ['age', { age: 3 }],
    ['longest_recent_run_km', { longest_recent_run_km: -4 }],
  ])('speaks plainly for %s — no schema words', (_f, over) => {
    const m = refusalFor(over)!.message
    for (const banned of ['Invalid input', 'physiological inputs are rejected', 'acceptable range', '_km', '=']) {
      expect(m, `"${banned}" in: ${m}`).not.toContain(banned)
    }
    expect(m.length, 'a refusal that says nothing is not an improvement').toBeGreaterThan(30)
  })

  it('tells a runner that zero is allowed, when their input was broken', () => {
    const m = refusalFor({ current_weekly_km: -1 })!.message
    expect(m.toLowerCase()).toContain('zero is fine')
  })
})
