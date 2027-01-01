// §81 Am. 4 (WEEKDAY-OVERRUN-BOUND-01) — the corpus gate the ruling asked for instead of a per-plan invariant: whether
// a fitting same-category row EXISTED is a fact about the selector's alternatives, and a validator that re-ran the
// sizer would share the producer.
//
// Corpus: cohortGrid at stride 53 (coprime to its size), capped runners, production shape. Measured 2026-12-13:
// structured weekday sessions past §81's tolerance 536 → 167, 0 category changes, 0 error findings before and after.
// ⚠️ The ruling's ratchet was 124, measured on the prototype, and 58 of the prototype's clearance came from repeating
// the only fitting row, which produced the §53 and §36 errors its own condition C2 forbids. 167 is the figure with
// those repeats refused. Falsified: with the producer's re-selection switched off the count returns to 536.
import { describe, it, expect } from 'vitest'
import { cohortGrid, COHORT_PLAN_START } from './cohortGrid'
import { generateRulePlan } from '@/lib/engine'
import { gateViolations } from '@/lib/engine/gate'
import { isLongRun, isStructuredSession } from './sessionRole'
import { weekdayBudgetFor, WEEKDAY_ORDER } from './weekdayOverrunNote'
import { GENERATION_CONFIG } from './generationConfig'
import type { GeneratorInput, Plan, Session } from '@/types/plan'

// 167 → 169 (FOUNDER-PLAN-REVIEW-01, §119 Am. 2): one plan (grid row 30899), whose week 10 is now a loading week
// rather than a deload, carries two HM-pace sessions over its weekday cap. Isolated by switching each of the release's
// four changes off in turn; only the deload placement moves this count.
// 169 → 175 (PACE-GUIDE-PROVENANCE-01, §136, accepted by the founder 2027-01-01): interval work for a runner with no race
// time takes longer at an honest pace. Experienced 5K/10K runners with a 30-minute weekday limit, one or two minutes over.
const RATCHET = 175
const STRIDE = 53
// The gate's own bound, never the producer's function: a check sharing the producer's arithmetic goes blind with it.
const bound = (cap: number) => cap * (1 + GENERATION_CONFIG.LONG_RUN_WEEKDAY_OVERRUN_MAINTENANCE_PCT / 100)

describe('§81 Am. 4 — capped weekday sessions past tolerance (corpus ratchet)', () => {
  const grid = cohortGrid()
  let pastTolerance = 0, capped = 0
  const errors: string[] = []
  for (let i = 0; i < grid.length; i += STRIDE) {
    const input = grid[i] as GeneratorInput
    if (input.max_weekday_mins == null && !input.day_budgets) continue
    let plan: Plan
    // Under test generation THROWS on an error-level violation, so a refusal is kept apart from a broken plan:
    // swallowing both would skip exactly the plans this gate exists to catch.
    try { plan = generateRulePlan(input, 'paid', COHORT_PLAN_START) } catch (e) {
      if (/invariant violation/i.test(String((e as Error)?.message ?? e))) errors.push(`${i} ${String((e as Error).message).slice(0, 160)}`)
      continue
    }
    capped++
    for (const v of gateViolations(plan, input, 'saved')) if (v.severity === 'error') errors.push(`${i} ${v.code}`)
    for (const w of plan.weeks) for (const [day, s] of Object.entries(w.sessions ?? {}) as [string, Session | undefined][]) {
      if (!s || !(WEEKDAY_ORDER as readonly string[]).includes(day) || isLongRun(s)) continue
      // Structured, not "a non-aerobic row": a repurposed aerobic row can serve as quality (SC-02) and is re-selected
      // like any other. Measured equal on this corpus today (167 either way).
      const cap = weekdayBudgetFor(input, day)?.cap
      if (!isStructuredSession(s) || cap == null) continue
      if ((s.duration_mins ?? 0) > bound(cap)) pastTolerance++
    }
  }

  it('the corpus is the one measured (refuses an empty population)', () => {
    expect(capped).toBeGreaterThan(400)
  })
  it(`sessions past tolerance stay at or under the ratchet (${RATCHET})`, () => {
    expect(pastTolerance).toBeLessThanOrEqual(RATCHET)
  })
  it('no error finding on any capped plan (§22/§93 race-specific, §110 quality, §53 and §36 variety included)', () => {
    expect(errors).toEqual([])
  })
})
