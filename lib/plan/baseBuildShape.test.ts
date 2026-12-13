// BASEBUILD-SHAPE-01 — a base-build ramp must not change shape silently (§116 Am. 13, condition 1).
//
// `measure:fitness` and `cohort:shape` never build a ramp, so before this nothing could see a change to one. A move here
// is not automatically wrong; it is something to DECLARE. Re-baseline with
// `ZONNA_WRITE_BASEBUILD_SHAPE=1 npm run basebuild:shape`, and say in the commit which number moved and why. Never
// re-baseline to turn this green. (A test, not a script, on purpose: a script here would be one more deep consumer of
// the engine, which `engineConsumerSurface.test.ts` ratchets down.)

import { describe, it, expect } from 'vitest'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import baseline from './__fixtures__/baseBuildShapeBaseline.json'
import { baseBuildShape, buildBaseBuildCases, type BaseBuildShape, type BaseBuildCorpus } from './baseBuildShape'
import { gateViolations } from '@/lib/engine/gate'
import type { Plan, Session } from '@/types/plan'

const cases = buildBaseBuildCases()
const actual = baseBuildShape(cases)
const WRITING = process.env.ZONNA_WRITE_BASEBUILD_SHAPE === '1'
if (WRITING) {
  writeFileSync(join(__dirname, '__fixtures__', 'baseBuildShapeBaseline.json'), JSON.stringify(actual, null, 2) + '\n')
}
const base = baseline as unknown as Record<BaseBuildCorpus, BaseBuildShape>
/** One plan of ~5,900 is ~0.02pp; one rounded session ~0.1 km. Anything a human would call a change is far above. */
const TOLERANCE_PP = 0.5
const TOLERANCE_KM = 0.3

describe('base-build shape — the ramp must not change silently', () => {
  it('is not re-baselining (a write compares against the OLD baseline, so every arm below is skipped)', () => {
    expect(WRITING, 'baseline written; re-run without ZONNA_WRITE_BASEBUILD_SHAPE to check it').toBe(false)
  })
  for (const corpus of ['cohort', 'design', 'capped'] as const) {
    it.skipIf(WRITING)(`${corpus}: the corpus still builds what it used to (a corpus that stopped building would pass every rate)`, () => {
      expect(actual[corpus].plans).toBe(base[corpus].plans)
      expect(actual[corpus].failed).toBe(base[corpus].failed)
      expect(actual[corpus].plans).toBeGreaterThan(1000)
    })
    it.skipIf(WRITING)(`${corpus}: every rate and distance is where it was`, () => {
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

  // Code review of 837fbf61: a held week can end the block under the curve's target, and the handover card prints
  // `base_build_target_km` as "to Y a week". It must never promise more than the last week prescribes.
  it('the stamped target is never above what the last ramp week prescribes', () => {
    const over = cases.filter(c => c.plan).filter(c => {
      const m = c.plan!.meta as unknown as { base_build_target_km?: number }
      const ramp = c.plan!.weeks.filter(w => w.phase === 'base_build')
      return m.base_build_target_km != null && ramp.length > 0 && m.base_build_target_km > ramp[ramp.length - 1].weekly_km + 1e-9
    })
    expect(over.length).toBe(0)
  })

  // Code review of 837fbf61: arm (c) measured the step from the previous week's LONG run, which an equal-run week does
  // not have, so the first long run after one was never step-checked. It now steps from the previous LONGEST run.
  it('a long run that jumps after an equal-run week is caught', () => {
    const runsOf = (w: Plan['weeks'][number]) =>
      (Object.values(w.sessions ?? {}) as (Session | undefined)[]).filter((s): s is Session => !!s && s.type !== 'rest' && s.type !== 'cross-train')
    let tried = 0, caught = 0
    for (const c of cases) {
      if (!c.plan || tried >= 25) continue
      const ramp = c.plan.weeks.filter(w => w.phase === 'base_build')
      const k = ramp.findIndex((w, i) => i + 1 < ramp.length && w.type !== 'deload' && ramp[i + 1].type !== 'deload'
        && runsOf(w).length >= 2 && new Set(runsOf(w).map(s => s.distance_km)).size === 1 && (runsOf(w)[0].distance_km ?? 0) > 0
        && runsOf(ramp[i + 1]).some(s => s.role === 'long_run'))
      if (k < 0) continue
      const p = JSON.parse(JSON.stringify(c.plan)) as Plan
      const r = p.weeks.filter(w => w.phase === 'base_build')
      const prev = runsOf(r[k])[0].distance_km as number
      const lr = runsOf(r[k + 1]).find(s => s.role === 'long_run')!
      lr.distance_km = Math.round((prev * 1.2 + 1) * 10) / 10
      tried++
      if (gateViolations(p, c.input, 'saved').some(v => v.code === 'INV-PLAN-ONRAMP-LONG-RUN')) caught++
    }
    expect(tried, 'no equal-run week followed by a long run in the corpus').toBeGreaterThan(0)
    expect(caught).toBe(tried)
  })

  it('every base build in the corpus passes the production gate', () => {
    const bad = cases.filter(c => c.plan).flatMap(c =>
      gateViolations(c.plan!, c.input, 'saved').filter(v => v.severity === 'error').map(v => `${v.code} W${v.week}`))
    expect(bad.slice(0, 5)).toEqual([])
  })
})
