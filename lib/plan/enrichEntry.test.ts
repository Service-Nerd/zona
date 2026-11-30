import { describe, it, expect } from 'vitest'
import { generateRulePlan } from './ruleEngine'
import { composePlanWithFoundation } from './foundationCompose'
import { enrichPlanForRunner } from './enrichEntry'
import { statusForReason } from './enrichAttribution'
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
 * ⚠️ NO NETWORK, AND THAT IS MEASURED, NOT ASSUMED. `vitest.config.ts` sets no `setupFiles`
 * and no `env`, and vitest does not read `.env.local` into `process.env` — probed
 * 2026-11-30: `ANTHROPIC_API_KEY`, `NEXT_PUBLIC_SUPABASE_URL` and
 * `SUPABASE_SERVICE_ROLE_KEY` are all **absent** under `npx vitest run`. So `enrich()`
 * returns `{ reason: 'no_api_key' }` on its first line without calling Anthropic, and
 * `recordOpsEvent` fails to build a client, catches its own error and writes nothing. The
 * first arm below asserts that state rather than trusting it.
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

/** A long runway, so compose really does prepend foundation weeks (`n <= 0`). */
function fixture() {
  const input = runner(raceIn(30))
  const rulePlan = generateRulePlan(input, 'paid', TODAY, undefined, TODAY)
  const { plan: composedRule, gapClass, violations } =
    composePlanWithFoundation(rulePlan, input, TODAY, 'add')
  return { input, rulePlan, composedRule, gapClass, composeViolations: violations }
}

const call = (f: ReturnType<typeof fixture>) => enrichPlanForRunner({
  rulePlan: f.rulePlan, composedRule: f.composedRule, composeViolations: f.composeViolations,
  input: f.input, tier: 'paid', userId: 'u-test', displayUnits: 'km', gapClass: f.gapClass,
})

describe('enrichPlanForRunner — L6 behind one door', () => {
  // 🔴 FIXTURE VALIDITY FIRST, BEFORE ANYTHING ABOUT THE SUBJECT. B4t shipped a file where
  // `buildPaceFromVDOT(40)` (a two-argument function) produced NaN on 1,200 of 9,600 rows,
  // and the ceiling arms compared `NaN > NaN` — vacuously green. A fixture that cannot
  // produce the case is not measuring it.
  it('the fixture is real: foundation weeks exist, no API key, no pre-existing violations', () => {
    const f = fixture()
    expect(process.env.ANTHROPIC_API_KEY, 'an API key here would make this suite call Anthropic')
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
  // ⚠️ AND THE PROBE IS `rulePlan.meta`, NOT `composedRule.meta`, for a reason worth keeping:
  // on this path `finalPlan` is spread from `result.plan`, which IS `rulePlan` — so
  // `composedRule.meta` is never read at all here, and nulling it resolved too. The two plans
  // are not interchangeable at any point in this function, which is FOUNDATION-META-ALIAS-01's
  // whole lesson restated as a test.
  it('does NOT swallow past the enrich backstop — it propagates, and the route owns the fallback', async () => {
    const f = fixture()
    await expect(call({ ...f, rulePlan: { ...f.rulePlan, meta: undefined as never } }))
      .rejects.toThrow()
  })
})
