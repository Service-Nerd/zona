/**
 * §110 / CB-HSR-AVOID-01 — `avoid` is a FLOOR, not a switch.
 *
 * `suppressQuality` set plannedQuality = 0 for every week of every plan when
 * `hard_session_relationship: 'avoid'` OR the runner had an Achilles history.
 * 2,197 non-beginner plans on the property sweep got zero quality across 8+
 * weeks, and — because §1 is a CEILING with no floor — nothing fired.
 *
 * These tests fail on the pre-§110 engine. That is the point: the defect was
 * silent, so a test that only passes after the fix is the only durable defence.
 */
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from './ruleEngine'

import { GENERATION_CONFIG } from './generationConfig'
import type { GeneratorInput, Session } from '@/types/plan'
// TEST-CLOCK-PINSWEEP-01 — pinned, or nextMonday() walks this fixture into §44.
import { PINNED_PLAN_START_0921 } from './__fixtures__/pinnedPlanStart'
import { gateViolations } from '@/lib/engine/gate'

const mk = (extra: Record<string, unknown> = {}): GeneratorInput => ({
  race_distance_km: 10, race_date: '2027-03-14', goal: 'time_target',
  target_time: '0:45:00', current_weekly_km: 30, longest_recent_run_km: 12,
  days_available: 5, age: 42, fitness_level: 'intermediate',
  training_age: '2-5yr', recent_quality_training: 'occasional',
  hard_session_relationship: 'neutral', injury_history: [],
  plan_start: '2026-11-23', ...extra,
} as unknown as GeneratorInput)

const gen = (extra: Record<string, unknown> = {}) => {
  const input = mk(extra)
  const r = generateRulePlan(input, 'paid', PINNED_PLAN_START_0921) as unknown as Record<string, unknown>
  const plan = (r.plan ?? r) as ReturnType<typeof generateRulePlan> extends { plan: infer P } ? P : never
  return { input, plan: plan as never as { weeks: Array<{ n: number; phase: string; sessions?: Record<string, Session | undefined> }>; meta: Record<string, unknown> } }
}

const qualityCount = (plan: { weeks: Array<{ sessions?: Record<string, Session | undefined> }> }) =>
  plan.weeks.flatMap(w => Object.values(w.sessions ?? {}).filter(Boolean) as Session[])
    .filter(s => s.type === 'quality').length

describe('§110 — `avoid` gets fewer hard sessions, never none', () => {
  it('an avoid runner still gets quality', () => {
    expect(qualityCount(gen({ hard_session_relationship: 'avoid' }).plan)).toBeGreaterThan(0)
  })

  it('caps at HARD_AVERSE_QUALITY_PER_WEEK_MAX per week, never more', () => {
    const { plan } = gen({ hard_session_relationship: 'avoid', fitness_level: 'experienced' })
    for (const w of plan.weeks) {
      const q = (Object.values(w.sessions ?? {}).filter(Boolean) as Session[])
        .filter(s => s.type === 'quality').length
      expect(q).toBeLessThanOrEqual(GENERATION_CONFIG.HARD_AVERSE_QUALITY_PER_WEEK_MAX)
    }
  })

  it('the cap BINDS for an experienced runner — it is not inert', () => {
    // The per-week cap's only observable effect is the experienced runner's
    // SECOND peak quality session, so that is where it must be asserted. On an
    // intermediate it cannot bind at all, which is what made the first sitting's
    // numeric inert for 100% of them (see §110 Am.1).
    const neutral = gen({ fitness_level: 'experienced' }).plan
    const avoid = gen({ fitness_level: 'experienced', hard_session_relationship: 'avoid' }).plan
    const maxPerWeek = (p: typeof neutral) => Math.max(...p.weeks.map(w =>
      (Object.values(w.sessions ?? {}).filter(Boolean) as Session[]).filter(s => s.type === 'quality').length))
    expect(maxPerWeek(neutral)).toBe(2)
    expect(maxPerWeek(avoid)).toBe(1)
  })

  it('§110 Am.1 — the dose is never LARGER for avoid, and never erased', () => {
    // 🔴 THIS USED TO ASSERT `avoid < neutral` ON QUALITY KM, AND IT PASSED ON A NUMBER NOBODY RUNS. The only
    // difference in this fixture was week 11's hill session stated at 8 km vs 7.5 km: the same 54-minute session,
    // its km read off the weekly quality budget. §40b Am. 5 (S9-QUALITY-FLOOR-REACH-01) derives that km from the
    // session's own structure, and the two plans are then identical. Measured on paired cohortGrid rows (stride 37,
    // 1,074 pairs): avoid has fewer quality MINUTES in 56, more in 2, the same in 1,016 — HARD-AVERSE-DOSE-REACH-01.
    // Asserted on minutes, the dose a runner actually does.
    const qMins = (p: { weeks: Array<{ sessions?: Record<string, Session | undefined> }> }) =>
      p.weeks.flatMap(w => Object.values(w.sessions ?? {}).filter(Boolean) as Session[])
        .filter(s => s.type === 'quality')
        .reduce((t, s) => t + (s.duration_mins ?? 0), 0)
    const neutral = qMins(gen().plan)
    const avoid = qMins(gen({ hard_session_relationship: 'avoid' }).plan)
    expect(neutral).toBeGreaterThan(0)
    expect(avoid).toBeLessThanOrEqual(neutral)
    // A REDUCTION at most, never an erasure — §110's floor still holds.
    expect(avoid).toBeGreaterThan(0)
  })

  it('§110 — avoid gets FEWER quality minutes where its levers reach (removing them goes red)', () => {
    // One of HARD-AVERSE-DOSE-REACH-01's 56 pairs, inlined (cohortGrid row 4403 on 2026-12-13): measured 350 → 260
    // quality minutes. Falsified: disabling the caution brake (`buildPlan.ts`, `cautionBrake`) turns this red.
    // ⚠️ Disabling §110 Am.1's own dose lever (`weekDistances.ts`, `hardAverseDose`) leaves EVERY case here green:
    // nothing in this file proves Am.1 moves a minute. That is HARD-AVERSE-DOSE-REACH-01's open question.
    const base = {
      age: 35, primary_metric: 'distance', plan_start: '2026-04-27', race_distance_km: 5, race_date: '2026-07-19',
      goal: 'time_target', target_time: '0:25:00', resting_hr: 55, max_hr: 184, current_weekly_km: 35,
      longest_recent_run_km: 14, user_declared_level: 'experienced', recent_quality_training: 'regular',
      injury_history: [], max_weekday_mins: 30, training_age: '5yr+', days_available: 3,
      days_cannot_train: ['tuesday', 'thursday'],
    }
    const qMins = (p: { weeks: Array<{ sessions?: Record<string, Session | undefined> }> }) =>
      p.weeks.flatMap(w => Object.values(w.sessions ?? {}).filter(Boolean) as Session[])
        .filter(s => s.type === 'quality')
        .reduce((t, s) => t + (s.duration_mins ?? 0), 0)
    const run = (h: string) => {
      const r = generateRulePlan({ ...base, hard_session_relationship: h } as unknown as GeneratorInput, 'paid', base.plan_start) as unknown as Record<string, unknown>
      return qMins((r.plan ?? r) as never)
    }
    const neutral = run('neutral'), avoid = run('avoid')
    expect(avoid).toBeLessThan(neutral)
    expect(avoid).toBeGreaterThan(0)
  })

  it('§40c — the suppression is DECLARED, not absorbed silently', () => {
    // Before §110 `hard_pref_note` fired for `love` only, so the runner was
    // never told. §40c also requires the note to NAME THE LEVER.
    const note = gen({ hard_session_relationship: 'avoid' }).plan.meta.hard_pref_note as string | undefined
    expect(note).toBeTruthy()
    expect(note).toMatch(/one a week/i)
  })
})

describe('§110 / §21 — Achilles gets SUBSTITUTION, not removal', () => {
  it('an Achilles runner still gets quality', () => {
    // §21: "Substitutes are progression runs or flat tempo at equivalent
    // intensity." `excludeHillSessions` already does that; suppressQuality then
    // deleted the substituted session, for 756 plans.
    expect(qualityCount(gen({ injury_history: ['Achilles'] }).plan)).toBeGreaterThan(0)
  })

  it('and still gets NO hills — §21\'s actual restriction is untouched', () => {
    const { plan } = gen({ injury_history: ['Achilles'] })
    const labels = plan.weeks.flatMap(w => Object.values(w.sessions ?? {}).filter(Boolean) as Session[])
      .map(s => (s.label ?? '').toLowerCase())
    expect(labels.some(l => l.includes('hill'))).toBe(false)
  })
})

describe('INV-PLAN-QUALITY-NOT-ZERO — the floor §1 never had', () => {
  it('is silent on a healthy plan', () => {
    const { input, plan } = gen({ hard_session_relationship: 'avoid' })
    const v = gateViolations(plan as never, input, 'saved').filter(x => x.code === 'INV-PLAN-QUALITY-NOT-ZERO')
    expect(v).toHaveLength(0)
  })

  it('FIRES when every quality session is stripped — proven wakeable, not merely quiet', () => {
    // An invariant that has never been seen to fire is UNPROVEN, not proven
    // healthy. This mutation reproduces exactly what suppressQuality emitted.
    const { input, plan } = gen({ hard_session_relationship: 'avoid' })
    for (const w of plan.weeks) {
      for (const d of Object.keys(w.sessions ?? {})) {
        if (w.sessions?.[d]?.type === 'quality') delete w.sessions[d]
      }
    }
    const v = gateViolations(plan as never, input, 'saved').filter(x => x.code === 'INV-PLAN-QUALITY-NOT-ZERO')
    expect(v).toHaveLength(1)
    expect(v[0].severity).toBe('error')
  })

  it('stays silent for a genuine beginner — the ratified case', () => {
    // 2026-08-30 classifier ruling: "A genuine beginner ... still gets no
    // quality sessions, and that remains correct."
    const { input, plan } = gen({ fitness_level: 'beginner', user_declared_level: 'beginner' })
    const v = gateViolations(plan as never, input, 'saved').filter(x => x.code === 'INV-PLAN-QUALITY-NOT-ZERO')
    expect(v).toHaveLength(0)
  })
})

describe('§40c — a target that was never reachable is STATED, not absorbed', () => {
  // The sweep found 3 plans carrying a peak below 75% of `peak_km_target` with
  // NO note of any kind. All three are 5K time goals off a 5-12km week, where
  // the target is 28km and a 10%/week ramp from 5km over 11 weeks tops out near
  // 13. The target was unreachable on day one and nothing said so.
  //
  // Every existing declaration missed it for the same reason: they measure
  // delivered volume against the internal volume CURVE, and the curve is itself
  // ramp-limited, so it reports no shortfall. The gap is between the CURVE and
  // the TARGET, which nothing was comparing.
  const future = (n: number) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10) }
  const unreachable = (): GeneratorInput => ({
    athlete_name: 'A', age: 35, primary_metric: 'distance', injury_history: ['Back'],
    race_distance_km: 5, target_time: '0:22:00', current_weekly_km: 5,
    longest_recent_run_km: 3, days_available: 7, fitness_level: 'beginner',
    hard_session_relationship: 'avoid', recent_quality_training: 'none',
    max_weekday_mins: 30, weeks_at_current_volume: 8, foundation_decision: 'add',
    max_hr: 184, goal: 'time_target', preferred_long_run_day: 'sat',
    benchmark: { type: 'race', distance_km: 10, time: '0:48:30' },
    plan_start: future(1), race_date: future(1 + 7 * 11),
  } as unknown as GeneratorInput)

  it('declares the shortfall instead of shipping silently', () => {
    const input = unreachable()
    const r = generateRulePlan(input, 'paid', PINNED_PLAN_START_0921) as unknown as Record<string, unknown>
    const plan = (r.plan ?? r) as { weeks: Array<{ n: number; weekly_km?: number; sessions?: Record<string, Session | undefined> }>; meta: Record<string, unknown> }
    const training = plan.weeks.filter(w => w.n >= 1
      && !Object.values(w.sessions ?? {}).some(s => s?.type === 'race'))
    const peak = Math.max(...training.map(w => w.weekly_km ?? 0))
    const target = Number(plan.meta.peak_km_target ?? 0)

    // The shortfall is real — this asserts the FIXTURE still reproduces it, so
    // the test cannot pass by the plan quietly becoming adequate.
    expect(peak).toBeLessThan(target * 0.75)

    const declared = ['volume_shortfall_note', 'volume_constraint_note', 'long_run_shortfall_note',
      'peak_shortfall_note', 'load_residual_note'].filter(k => plan.meta[k])
    expect(declared.length).toBeGreaterThan(0)
  })

  it('§40c — the note NAMES THE LEVER rather than only reporting the loss', () => {
    // §40c's own words: a note that reports only the loss is a disclaimer.
    // The lever here is runway and starting base, NOT the weekday cap — naming
    // the cap would be naming the wrong one, since the cap is not what stopped
    // this plan.
    const note = String((generateRulePlan(unreachable(), 'paid', PINNED_PLAN_START_0921) as unknown as { meta: Record<string, unknown> }).meta.peak_shortfall_note ?? '')
    expect(note).toMatch(/more weeks before race day|higher base/i)
    expect(note).not.toMatch(/minute weekday ceiling/i)
  })
})

describe('GOAL-COHERENCE-01 — a time goal with no time is not a time goal', () => {
  // `goalPace` is null without `target_time`, yet 14 call sites read
  // `goal === 'time_target'` as though a goal pace exists. §22's checker then
  // demanded a goal-pace rename the engine had no goal pace to produce:
  // 3 error-severity violations, which THROW in dev and test.
  //
  // Not reachable from the wizard (it blocks the step without a time). This
  // pins the boundary normalisation for the next path that creates plans.
  const incoherent = (): GeneratorInput => ({
    race_distance_km: 10, race_date: '2027-03-14', goal: 'time_target',
    current_weekly_km: 30, longest_recent_run_km: 12, days_available: 5,
    age: 42, fitness_level: 'intermediate', training_age: '2-5yr',
    recent_quality_training: 'occasional', hard_session_relationship: 'neutral',
    injury_history: [], plan_start: '2026-11-23',
  } as unknown as GeneratorInput)

  it('generates without throwing, and reports the goal it actually built', () => {
    const plan = generateRulePlan(incoherent(), 'paid', PINNED_PLAN_START_0921) as unknown as { meta: Record<string, unknown> }
    expect(plan.meta.goal).toBe('finish')
    expect(plan.meta.goal_pace_per_km).toBeUndefined()
  })

  it('raises no error violations — the checker normalises the same way', () => {
    // THE HALF THAT WAS MISSED FIRST. Normalising only inside generateRulePlan
    // left every EXTERNAL caller of validatePlan (the sweep, the matrix, the API
    // route) passing the raw input, so the checker went on failing plans the
    // producer had already corrected. This asserts the CHECKER's behaviour by
    // handing it the RAW input, which is what those callers do.
    const input = incoherent()
    const plan = generateRulePlan(input, 'paid', PINNED_PLAN_START_0921)
    const errors = gateViolations(plan, input, 'saved').filter(v => v.severity === 'error')
    expect(errors).toHaveLength(0)
  })

  it('leaves a real time goal completely alone', () => {
    const input = { ...incoherent(), target_time: '0:45:00' } as GeneratorInput
    const plan = generateRulePlan(input, 'paid', PINNED_PLAN_START_0921) as unknown as { meta: Record<string, unknown> }
    expect(plan.meta.goal).toBe('time_target')
    expect(plan.meta.goal_pace_per_km).toBeTruthy()
  })
})

describe('§110 / §40c — the note describes the PLAN, not the rule that ran', () => {
  // Shipped wrong and caught by the board's cold re-review, not by a check:
  // the note fired on `avoid` alone and told 1,615 runners "the plan keeps one
  // a week at most" while delivering ZERO quality — the §10/§79 beginner
  // ceiling zeroes quality before §110's cap has anything to cap.
  //
  // Claim/computation mismatch, and worse here than elsewhere: every honest-
  // residual rule the engine has (§34, §40c) is undone by a sentence that is
  // not true.
  const avoidPlan = (extra: Record<string, unknown>) => {
    const input = mk({ hard_session_relationship: 'avoid', ...extra })
    const r = generateRulePlan(input, 'paid', PINNED_PLAN_START_0921) as unknown as Record<string, unknown>
    const plan = (r.plan ?? r) as { weeks: Array<{ n: number; sessions?: Record<string, Session | undefined> }>; meta: Record<string, unknown> }
    const q = plan.weeks.filter(w => w.n >= 1)
      .flatMap(w => Object.values(w.sessions ?? {}).filter(Boolean) as Session[])
      .filter(s => s.type === 'quality').length
    return { note: String(plan.meta.hard_pref_note ?? ''), quality: q }
  }

  it('claims the one-a-week cap ONLY when quality is actually delivered', () => {
    const { note, quality } = avoidPlan({})
    expect(quality).toBeGreaterThan(0)
    expect(note).toMatch(/keeps one a week/i)
  })

  it('does NOT claim a cap when the plan is all easy — the T2 case', () => {
    // A genuine beginner ON A FINISH GOAL: the ratified ceiling zeroes quality,
    // so there is no cap operating and nothing to promise.
    //
    // ⚠️ `goal: 'finish'` is load-bearing as of 2026-09-19 (§110 Am.2). This
    // fixture inherited the suite's `time_target`, and a beginner with a time
    // target now DOES receive quality (1/week, once the week reaches
    // BEGINNER_QUALITY_MIN_WEEKLY_KM) — so the plan stopped being all-easy and
    // the note correctly began claiming the cap. The T2 case this guards is
    // "the plan is all easy", and the finish goal is what makes it all easy
    // now. Changing the fixture keeps the test's subject; leaving it would have
    // turned it into an assertion that §110 Am.2 had not shipped.
    const { note, quality } = avoidPlan({
      fitness_level: 'beginner', training_age: '<6mo', goal: 'finish',
      recent_quality_training: 'none', current_weekly_km: 10,
      longest_recent_run_km: 4, days_available: 3,
    })
    expect(quality).toBe(0)
    expect(note).not.toMatch(/keeps one a week/i)
    // Still acknowledges what the runner told us — silence reads as ignoring it.
    expect(note).toMatch(/avoid hard sessions/i)
    expect(note).toBeTruthy()
  })
})
