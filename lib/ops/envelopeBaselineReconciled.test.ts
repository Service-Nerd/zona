// ENVELOPE-TWO-REGISTERS-01 — the envelope's fit rates are recorded TWICE, and nothing compared them.
//
// 🔴 WHAT THIS COST, measured 2026-11-30. Hotfix 6 (`686c141b`, `MONDAY-RACE-EVE-LONG-RUN-01`)
// removed a long run from the eve of a Monday race. Its own commit message records the consequence
// in full: *"The 100K envelope moved: fit-for-purpose 100 -> 98 (BINGE-WEEK 0 -> 2) … The runner's
// load fell; the share rose. Re-baselined with this reason."* It re-baselined
// `envelopeBaseline.json` — and `scorecardBaseline.json` holds **the same figure** and was not
// touched. **Eight days later the scorecard still exited 1 on that line**, and nobody knew, because
// nothing ran the scorecard: it was in no CI job and no `verify` chain.
//
// 🔑 TWO REGISTERS OF THE SAME NUMBER WITH A HUMAN IN BETWEEN. `CLAUDE.md`'s completion rule § 5
// ("reconcile the adjacent register") is exactly this case, and it held in neither direction: the
// hotfix updated one, the scorecard's gate was off, and the only reader was a person remembering.
// ⚠️ The same shape as `TIER-OWNER-01`, `deloadCadence.test.ts` and the `RESHAPE_SKIP_INVARIANTS`
// derivation — a second copy nothing compares.
//
// ⚠️ WHY A COMPARISON AND NOT A SINGLE OWNER. The honest fix is for the scorecard to stop holding
// its own copy of the envelope's figures and read the envelope's register instead. That is a change
// to how the scorecard's ratchet composes, it moves 7 lines out of a 457-line table, and it is a
// decision rather than a repair — so it is filed, not done here. This arm is the cheap half: the two
// registers may disagree only by never being compared, and now they are compared every build.
//
// ⚠️ WHAT IT DOES NOT CHECK: whether either number is RIGHT. Both could be stale together. That is
// the scorecard's own job, which is why this ships in the same wave as gating it.
//
// 🔴 AND IT COMPARES AT THE DECLARED TOLERANCE, NOT EXACTLY — the first cut used `!==` and that was
// a defect code review caught. Both registers are gated at **±0.6pp** (`ENVELOPE_TOLERANCE.fitPct`
// and `ENVELOPE_PRODUCT_TOLERANCE`), and `measure:envelope --write` snapshots every band. So an
// exact comparison is STRICTER than either gate it reconciles: a sub-tolerance drift that both
// ratchets call OK would fail `npm run test`, which `.githooks/pre-push` runs — **blocking every
// push over a move neither owner considers a move.** That is the shape this same commit fixes in
// `audit-docs.sh`, and it would have shipped in the gate written to make a register honest.
// 🔑 The tolerances are IMPORTED from `envelopeMeasure.ts`, their owner, never copied: a third
// declaration of the same number is the fault this file exists to remove.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ENVELOPE_TOLERANCE, ENVELOPE_PRODUCT_TOLERANCE } from '@/lib/plan/envelopeMeasure'

const ROOT = join(__dirname, '..', '..')

/**
 * The scorecard keys a band as `<band>km`; the envelope's own register keys it as the bare number.
 * ⚠️ The suffix is not decoration — `scripts/scorecard.ts` SCRAPES the envelope's printed table with
 * `/^\s+([\d.]+)km\s+([\d.]+)%/gm` and builds `review.envelope.fit_pct.${band}km` from the match.
 * So the convention belongs to that parser, and it is written here once rather than assumed at each
 * use. 🔻 A corollary worth knowing: if the envelope's print format ever changes, that regex matches
 * nothing and the lines vanish — which the ratchet catches as MISSING, not as a pass.
 */
const scorecardKey = (band: string) => `review.envelope.fit_pct.${band}km`
const read = (p: string) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'))

interface EnvelopeBaseline {
  stride: number
  productFitPct: number
  byDistance: Record<string, { fitPct: number }>
}
interface ScorecardBaseline {
  modes: Record<string, Record<string, { value: number }>>
}

describe('ENVELOPE-TWO-REGISTERS-01 — the scorecard and the envelope agree on the envelope', () => {
  const env: EnvelopeBaseline = read('lib/plan/__fixtures__/envelopeBaseline.json')
  const sc: ScorecardBaseline = read('lib/plan/__fixtures__/scorecardBaseline.json')
  const full = sc.modes.full as Record<string, { value: number }>

  it('the tolerances are real numbers, so the comparisons below cannot be vacuous', () => {
    // An undefined tolerance would make `drift > undefined` false for every drift — the arm would
    // pass on any disagreement at all. The import is the owner; this asserts it resolved.
    expect(typeof ENVELOPE_TOLERANCE.fitPct).toBe('number')
    expect(ENVELOPE_TOLERANCE.fitPct).toBeGreaterThan(0)
    expect(typeof ENVELOPE_PRODUCT_TOLERANCE).toBe('number')
    expect(ENVELOPE_PRODUCT_TOLERANCE).toBeGreaterThan(0)
  })

  it('both registers exist and are non-empty — neither arm below may be vacuous', () => {
    expect(Object.keys(env.byDistance).length, 'no bands in the envelope baseline').toBeGreaterThanOrEqual(4)
    expect(Object.keys(full).length, 'no lines in the scorecard baseline').toBeGreaterThanOrEqual(100)
    expect(typeof env.productFitPct).toBe('number')
  })

  it('🔴 every band the envelope records has the SAME fit rate in the scorecard', () => {
    // Both directions: a band in one register and not the other is the drift this arm exists for,
    // so a missing line fails rather than being skipped. `undefined === undefined` would pass.
    const wrong: string[] = []
    for (const [band, m] of Object.entries(env.byDistance)) {
      const key = scorecardKey(band)
      const line = full[key]
      if (!line) { wrong.push(`${key}: MISSING from the scorecard baseline (envelope says ${m.fitPct})`); continue }
      const drift = Math.abs(line.value - m.fitPct)
      if (drift > ENVELOPE_TOLERANCE.fitPct) {
        wrong.push(`${key}: scorecard ${line.value}, envelope ${m.fitPct} (${drift.toFixed(2)}pp > ${ENVELOPE_TOLERANCE.fitPct})`)
      }
    }
    // And the other direction: a scorecard fit line for a band the envelope no longer has.
    for (const key of Object.keys(full)) {
      const band = /^review\.envelope\.fit_pct\.(.+)km$/.exec(key)?.[1]
      if (band && !(band in env.byDistance)) wrong.push(`${key}: the envelope baseline has no such band`)
    }
    expect(wrong, 'the two registers of the envelope disagree — re-baseline the one that is stale, '
      + 'with the reason, and say which measurement moved').toEqual([])
  })

  it('🔴 the whole-product fit rate agrees too', () => {
    const line = full['review.envelope.product_fit_pct']
    expect(line, 'review.envelope.product_fit_pct is missing from the scorecard baseline').toBeTruthy()
    expect(Math.abs(line!.value - env.productFitPct),
      `the scorecard says ${line!.value}, the envelope ${env.productFitPct} — past the ${ENVELOPE_PRODUCT_TOLERANCE}pp both gates allow`)
      .toBeLessThanOrEqual(ENVELOPE_PRODUCT_TOLERANCE)
  })
})
