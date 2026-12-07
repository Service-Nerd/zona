import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { composePlanWithFoundation } from '@/lib/plan/foundationCompose'
import { enrichPlanForRunner } from './enrichEntry'
import { statusForReason } from '@/lib/plan/enrichAttribution'
import type { GeneratorInput } from '@/types/plan'

/**
 * ENGINE-ENRICH-ENTRY-01 (2026-11-30) — L6 behind one door, and the first test that can
 * reach the enrichment chain at all.
 *
 * 🔑 WHY THIS COULD NOT BE TESTED BEFORE. The 169 lines this asserts lived inside a
 * `ReadableStream` handler in `app/api/generate-plan/route.ts`, so reaching them needed a
 * `NextRequest`, an authenticated Supabase session and a tier lookup. Every existing arm on
 * that path is therefore a SOURCE assertion — `enrichRepair.test.ts` greps the file for call
 * ORDER, `foundationMetaAlias.test.ts` greps it for a forbidden assignment. Those are real
 * guards and they stay, but none of them runs the code. This does.
 *
 * ⚠️ NO NETWORK, AND THE ABSENCE IS **ENFORCED**, NOT OBSERVED. `vitest.config.ts` sets no
 * `setupFiles` and no `env`, and vitest does not read `.env.local` into `process.env` — probed
 * 2026-11-30: `ANTHROPIC_API_KEY`, `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`
 * are all absent under `npx vitest run`. So `enrich()` returns `{ reason: 'no_api_key' }` on
 * its first line, and `recordOpsEvent` fails to build a client and catches its own error.
 *
 * 🔴 BUT THE FIRST CUT **ASSERTED** THAT ABSENCE RATHER THAN CAUSING IT, AND CODE REVIEW
 * FALSIFIED IT: `ANTHROPIC_API_KEY=sk-test-not-real npx vitest run` made a **real call to
 * api.anthropic.com** and two arms went red. Anyone with a key exported in their shell would
 * have had non-deterministic arms **and a token bill on every push** — and the pre-push hook
 * runs the whole suite. The key is now deleted in `beforeAll` and restored in `afterAll`, the
 * pattern `freeIntro.test.ts` already uses. **An environment assumption a test merely checks
 * is an assumption; one it imposes is a fixture.**
 *
 * 🥇 AND THE `no_api_key` PATH IS NOT A DEGENERATE ONE — it is the path where
 * `result.plan` IS the foundation-free `rulePlan`, so the §57 re-attach is the only thing
 * standing between the runner and a plan with its foundation block missing. That makes the
 * cheapest-to-reach branch the one carrying the most load.
 */

const TODAY = '2026-09-21'

/** ⚠️ `user_declared_level`, NOT `fitness_level` (COHORT-GRID-UNSET-LEVEL-01): no production
 *  caller sets the structural override, and a fixture that does is not the shape the wizard
 *  posts. Immaterial to the arms below, correct anyway. */
const runner = (raceDate: string): GeneratorInput => ({
  athlete_name: 'A', race_name: 'C', primary_metric: 'distance',
  race_distance_km: 21.1, goal: 'finish', current_weekly_km: 15,
  longest_recent_run_km: 8, days_available: 4, age: 38, training_age: '<6mo',
  recent_quality_training: 'none', user_declared_level: 'beginner',
  hard_session_relationship: 'neutral', injury_history: [],
  resting_hr: 55, max_hr: 184, race_date: raceDate, plan_start: TODAY,
  foundation_decision: 'add',
} as unknown as GeneratorInput)

/** `weeks` from TODAY, landing a day short of the full week — the repo's own convention. */
const raceIn = (weeks: number): string =>
  new Date(new Date(`${TODAY}T00:00:00Z`).getTime() + (weeks * 7 - 1) * 86_400_000)
    .toISOString().slice(0, 10)

/** A long runway. `add` prepends foundation weeks (`n <= 0`); `skip` prepends none but still
 *  declares the surplus runway on compose's meta — and per the 3,406-row grid, `skip` is the
 *  MAJORITY of the rows that carry `uncovered_runway_weeks`. Both branches are exercised. */
function fixture(decision: 'add' | 'skip' = 'add') {
  const input = runner(raceIn(30))
  const rulePlan = generateRulePlan(input, 'paid', TODAY, undefined, TODAY)
  const { plan: composedRule, gapClass, violations } =
    composePlanWithFoundation(rulePlan, input, TODAY, decision)
  return { input, rulePlan, composedRule, gapClass, composeViolations: violations }
}

const call = (f: ReturnType<typeof fixture>) => enrichPlanForRunner({
  rulePlan: f.rulePlan, composedRule: f.composedRule, composeViolations: f.composeViolations,
  input: f.input, tier: 'paid', userId: 'u-test', displayUnits: 'km', gapClass: f.gapClass,
})

describe('enrichPlanForRunner — L6 behind one door', () => {
  // Imposed, not observed — see the header. `delete` rather than `= ''` because `enrich()`
  // tests truthiness, and an empty string is falsy for the wrong reason.
  const savedKey = process.env.ANTHROPIC_API_KEY
  beforeAll(() => { delete process.env.ANTHROPIC_API_KEY })
  afterAll(() => { if (savedKey !== undefined) process.env.ANTHROPIC_API_KEY = savedKey })

  // 🔴 FIXTURE VALIDITY FIRST, BEFORE ANYTHING ABOUT THE SUBJECT. B4t shipped a file where
  // `buildPaceFromVDOT(40)` (a two-argument function) produced NaN on 1,200 of 9,600 rows,
  // and the ceiling arms compared `NaN > NaN` — vacuously green. A fixture that cannot
  // produce the case is not measuring it.
  it('the fixture is real: foundation weeks exist, no API key, no pre-existing violations', () => {
    const f = fixture()
    expect(process.env.ANTHROPIC_API_KEY, 'beforeAll must have removed it — a key here calls Anthropic for real')
      .toBeUndefined()
    expect(f.composedRule.weeks.filter(w => w.n <= 0).length,
      'a long runway must actually prepend foundation weeks, or the re-attach arm is vacuous')
      .toBeGreaterThan(0)
    expect(f.rulePlan.weeks.some(w => w.n <= 0),
      'the rule plan is foundation-FREE by §57 — that asymmetry is the whole point').toBe(false)
    expect(f.composeViolations.filter(v => v.severity === 'error'),
      'a dirty baseline would route this through plan_rule_invalid and change what is tested')
      .toEqual([])
  })

  it('returns the plan STAMPED rather than throwing when the model is unreachable', async () => {
    const plan = await call(fixture())
    // ADR-006: enrichment failure is silent to the runner and visible to us.
    expect(plan.meta.enrichment).toBe(statusForReason('no_api_key'))
    expect(plan.meta.enrichment).toBe('failed_no_api_key')
  })

  // §57 / ADR-020. The enricher never sees a foundation week, so the entry must put them
  // back — and in FRONT, because `week.n <= 0` is the pre-plan runway (ADR-013 keys on
  // `week.n`, not array position, but the runner reads them in order).
  it('re-attaches the foundation weeks the model never saw, in front', async () => {
    const f = fixture()
    const expected = f.composedRule.weeks.filter(w => w.n <= 0).map(w => w.n)
    const plan = await call(f)
    expect(plan.weeks.slice(0, expected.length).map(w => w.n)).toEqual(expected)
    expect(plan.weeks.length).toBe(f.composedRule.weeks.length)
  })

  // 🔴 ENRICH-META-RUNWAY-LOST-01 — found by code review of the move that created this file.
  //
  // `result.plan` IS `rulePlan`, and a spread copies `meta` by reference, so the final plan
  // used to inherit `rulePlan.meta` and lose everything compose had added to its own fresh
  // one. 📐 Over a 3,406-row grid compose adds exactly two keys and changes none:
  // `uncovered_runway_weeks` (2,268 rows) and `uncovered_runway_note` (2,046). Both vanished.
  //
  // 🔑 RUNNER-VISIBLE, not cosmetic: the runway declaration renders off the `rule_plan`
  // frame and then DISAPPEARS when `final_plan` arrives, and the saved plan has no record of
  // what the runner was told. Two invariants guard those fields and both were blind, because
  // the fields went missing together.
  it('carries compose-added meta through to the final plan — it does not inherit rulePlan.meta', async () => {
    const f = fixture()
    const composed = f.composedRule.meta as unknown as Record<string, unknown>
    // Fixture validity: if compose did not add the field, the arm below proves nothing.
    expect(composed.uncovered_runway_weeks,
      'the fixture must actually have surplus runway, or this arm is vacuous').toBeDefined()
    const plan = await call(f)
    const final = plan.meta as unknown as Record<string, unknown>
    expect(final.uncovered_runway_weeks).toBe(composed.uncovered_runway_weeks)
    expect(final.uncovered_runway_note).toBe(composed.uncovered_runway_note)
    // And the identity that caused it: a fresh meta, never the one handed to the model.
    expect(plan.meta, 'the final plan must not share rulePlan\'s meta object')
      .not.toBe(f.rulePlan.meta)
  })

  // 🔴 THIS ARM EXISTS BECAUSE A MUTATION STAYED GREEN. Fixing only the foundation branch
  // and leaving `: result.plan` untouched passed every arm above — the `add` fixture never
  // reaches the other branch. And that branch is the one that MATTERS MORE: the grid counted
  // `uncovered_runway_weeks` on 2,268 rows against 1,515 rows with foundation weeks, so most
  // affected runners go through the path with no weeks to prepend. **A fix measured on the
  // minority branch, verified by a test that could only see the minority branch.**
  it('and on the SKIP branch too, which has no foundation weeks and is the majority', async () => {
    const f = fixture('skip')
    const composed = f.composedRule.meta as unknown as Record<string, unknown>
    expect(f.composedRule.weeks.some(w => w.n <= 0),
      'skip must prepend NO foundation weeks, or this is the same branch as above').toBe(false)
    expect(composed.uncovered_runway_weeks,
      'skip must still declare the surplus runway, or the arm is vacuous').toBeDefined()
    const plan = await call(f)
    expect((plan.meta as unknown as Record<string, unknown>).uncovered_runway_weeks)
      .toBe(composed.uncovered_runway_weeks)
  })

  // B5-NOTE-TRUTH-JUDGED-01 (code review): compose can now REMOVE a runway note the rule plan carried, and the
  // merge spread enrich's meta (which is the rule plan's) last, so the removed note came back.
  it('a runway or ramp note compose removed stays removed: compose owns those keys', async () => {
    const input = runner(raceIn(12))
    const rulePlan = generateRulePlan(input, 'paid', TODAY, undefined, TODAY)
    const rm = rulePlan.meta as unknown as Record<string, unknown>
    rm.uncovered_runway_note = 'stale'; rm.uncovered_runway_weeks = 9
    rm.load_residual_note = 'stale ramp'; rm.load_residual_week = 99
    const { plan: composedRule, gapClass, violations } = composePlanWithFoundation(rulePlan, input, TODAY, 'add')
    expect((composedRule.meta as unknown as Record<string, unknown>).uncovered_runway_note,
      'fixture: compose must have dropped the stale note, or this arm is vacuous').toBeUndefined()
    const plan = await enrichPlanForRunner({ rulePlan, composedRule, composeViolations: violations,
      input, tier: 'paid', userId: 'u-test', displayUnits: 'km', gapClass })
    const meta = plan.meta as unknown as Record<string, unknown>
    expect(meta.uncovered_runway_note).toBeUndefined()
    expect(meta.uncovered_runway_weeks).toBeUndefined()
    // The ramp pair follows compose's re-validation of the assembled plan, not the rule plan's copy.
    const cm = composedRule.meta as unknown as Record<string, unknown>
    expect(cm.load_residual_note, 'fixture: compose must have re-derived the ramp note').not.toBe('stale ramp')
    expect(meta.load_residual_note).toBe(cm.load_residual_note)
    expect(meta.load_residual_week).toBe(cm.load_residual_week)
  })

  // §32 Am. 1 (code review, 2026-12-07): compose can MOVE the tune-up offer, writing copies of the weeks it touches.
  // The merge rebuilt the weeks from the rule plan, so the callout went back to the week compose's verdict warned.
  it('a tune-up compose moved stays where compose put it', async () => {
    const f = fixture()
    const from = f.composedRule.weeks.find(w => !!w.tune_up_callout)
    expect(from, 'fixture: the plan must carry a tune-up offer').toBeTruthy()
    const to = f.composedRule.weeks.find(w => w.n >= 1 && w.phase === 'build' && w.n !== from!.n)!
    // As compose does it: copies of the two weeks, the rule plan's own weeks untouched.
    const composedRule = { ...f.composedRule, weeks: f.composedRule.weeks.map(w =>
      w === from ? { ...w, tune_up_callout: undefined } : w === to ? { ...w, tune_up_callout: from!.tune_up_callout } : w) }
    const plan = await call({ ...f, composedRule })
    const at = (p: { weeks: { n: number; tune_up_callout?: string }[] }) => p.weeks.filter(w => !!w.tune_up_callout).map(w => w.n)
    expect(at(f.rulePlan), 'fixture: the rule plan still holds the original placement').toEqual([from!.n])
    expect(at(plan)).toEqual([to.n])
  })

  it('stamps the foundation gap class, which the stream frame depends on', async () => {
    const f = fixture()
    const plan = await call(f)
    expect(plan.meta.foundation_gap_class).toBe(f.gapClass)
  })

  // 🔑 THE CONTRACT THE CALLER'S `waitUntil` RESTS ON, asserted from the other side. The
  // route documents that the entry MAY reject and that catching is the route's job, because
  // the fallback (`composedRule`, stamped `fetch_failed`) is a decision about the RESPONSE.
  // If the entry ever swallowed instead, that documented catch would become a guard aimed at
  // an impossible failure mode — so this pins the direction rather than the wording.
  //
  // 🔴 AND WRITING IT MEASURED WHERE THE SWALLOWING ACTUALLY STOPS. The first cut nulled
  // `composedRule.weeks` and RESOLVED: `composedRule.weeks.filter(w => w.n <= 0)` — the §57
  // foundation re-attach — runs INSIDE the inner `try` whose catch is documented as the
  // backstop for `enrich()` alone. So a re-attach defect is caught there and recorded as
  // `plan_enrich_failed / fetch_failed`, i.e. attributed to the MODEL. That is the
  // ENRICH-ATTRIB-01 class from the other direction and it is pre-existing, unchanged by the
  // move; filed as `ENRICH-REATTACH-MISATTRIB-01` rather than fixed here, because narrowing
  // that catch changes what a live ops event means. The throw below is the stamp, which is
  // genuinely outside that guard — the same region as `repairEnrichedCopy` and `validatePlan`,
  // the synchronous pair the route's catch exists for.
  //
  // ⚠️ AND FINDING THE PROBE TOOK THREE GOES, EACH ONE TELLING SOMETHING ABOUT THE SHAPE.
  // Nulling `composedRule.weeks` RESOLVED (it is read inside the enrich backstop — see
  // above). Nulling `rulePlan.meta` then worked, and `ENRICH-META-RUNWAY-LOST-01`'s fix
  // closed it the same hour, because a merged meta is always a valid object — **the arm
  // became unfalsifiable by a fix that was unambiguously right**, which is the healthy
  // version of a probe going stale. `composeViolations` is the durable one: `errorBaseline`
  // is synchronous and runs BEFORE every guard in this function, exactly like the
  // `validatePlan`/`repairEnrichedCopy` pair the route's own catch names.
  it('does NOT swallow past the enrich backstop — it propagates, and the route owns the fallback', async () => {
    const f = fixture()
    await expect(call({ ...f, composeViolations: null as never })).rejects.toThrow()
  })
})

describe('ZONE-TEXT-NO-ZONES-01 — words written after the engine\'s strip go through it too', () => {
  const savedKey = process.env.ANTHROPIC_API_KEY
  beforeAll(() => { delete process.env.ANTHROPIC_API_KEY })
  afterAll(() => { if (savedKey !== undefined) process.env.ANTHROPIC_API_KEY = savedKey })

  it('🔴 a no-zones plan whose notes say "Zone 2" after generation comes back saying "Easy only."', async () => {
    const input = { ...runner(raceIn(30)), age: undefined, resting_hr: undefined, max_hr: undefined } as unknown as GeneratorInput
    const rulePlan = generateRulePlan(input, 'paid', TODAY, undefined, TODAY)
    expect((rulePlan.meta as unknown as Record<string, unknown>).hr_derived_max).toBeUndefined()
    const { plan: composedRule, gapClass, violations } = composePlanWithFoundation(rulePlan, input, TODAY, 'add')
    // Stand in for the model: a note in its voice, written after the strip.
    const s = composedRule.weeks.find(w => w.n === 1)!
    const first = Object.values(s.sessions).find(x => x && x.type === 'easy')!
    first.coach_notes = ['Zone 2 only. Hold back.']
    const out = await enrichPlanForRunner({ rulePlan, composedRule, composeViolations: violations, input, tier: 'paid', userId: 'u-test', displayUnits: 'km', gapClass })
    const notes = out.weeks.flatMap(w => Object.values(w.sessions)).flatMap(x => x?.coach_notes ?? [])
    expect(notes.filter(n => /Zone 2/.test(n ?? ''))).toEqual([])
    expect(notes).toContain('Easy only. Hold back.')
  })
})
