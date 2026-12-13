// BASEBUILD-SHAPE-01 — a base-build ramp must not change shape silently (§116 Am. 13, condition 1).
//
// `measure:fitness` and `cohort:shape` never build a ramp, so before this nothing could see a change to one. A move here
// is not automatically wrong; it is something to DECLARE. `npm run basebuild:shape -- --write`, and say in the commit
// which number moved and why. Never re-baseline to turn this green.

import { describe, it, expect } from 'vitest'
import baseline from './__fixtures__/baseBuildShapeBaseline.json'
import { baseBuildShape, buildBaseBuildCases, type BaseBuildShape, type BaseBuildCorpus } from './baseBuildShape'
import { gateViolations } from '@/lib/engine/gate'

const cases = buildBaseBuildCases()
const actual = baseBuildShape(cases)
const base = baseline as unknown as Record<BaseBuildCorpus, BaseBuildShape>
/** One plan of ~5,900 is ~0.02pp; one rounded session ~0.1 km. Anything a human would call a change is far above. */
const TOLERANCE_PP = 0.5
const TOLERANCE_KM = 0.3

describe('base-build shape — the ramp must not change silently', () => {
  for (const corpus of ['cohort', 'design', 'capped'] as const) {
    it(`${corpus}: the corpus still builds what it used to (a corpus that stopped building would pass every rate)`, () => {
      expect(actual[corpus].plans).toBe(base[corpus].plans)
      expect(actual[corpus].failed).toBe(base[corpus].failed)
      expect(actual[corpus].plans).toBeGreaterThan(1000)
    })
    it(`${corpus}: every rate and distance is where it was`, () => {
      for (const k of Object.keys(base[corpus]) as (keyof BaseBuildShape)[]) {
        if (k === 'plans' || k === 'failed') continue
        const tol = k.endsWith('Pct') ? TOLERANCE_PP : TOLERANCE_KM
        expect(Math.abs(actual[corpus][k] - base[corpus][k]), `${corpus}.${k}: ${base[corpus][k]} → ${actual[corpus][k]}`)
          .toBeLessThanOrEqual(tol)
      }
    })
  }

  // §116 Am. 13's own figure, held as a property rather than a baseline: no ramp is equal runs end to end.
  it('no base build is equal runs in every week (§116 Am. 13)', () => {
    expect(actual.cohort.equalRunPlansPct).toBe(0)
    expect(actual.design.equalRunPlansPct).toBe(0)
    expect(actual.capped.equalRunPlansPct).toBe(0)
  })

  it('every base build in the corpus passes the production gate', () => {
    const bad = cases.filter(c => c.plan).flatMap(c =>
      gateViolations(c.plan!, c.input, 'saved').filter(v => v.severity === 'error').map(v => `${v.code} W${v.week}`))
    expect(bad.slice(0, 5)).toEqual([])
  })
})
