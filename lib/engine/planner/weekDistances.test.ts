// ADR-027 B4t — what byte-identity and `verify:parity` cannot say about `computeWeekDistances`.
//
// 🔑 THE MOVED BODY IS BYTE-IDENTICAL to `5d568419:lib/plan/ruleEngine.ts:2101-2305` (205 lines) and
// `verify:parity` is IDENTICAL over 6,210. Neither proves a PROPERTY of the result — they prove it
// did not change. These three arms are properties, and none of them had a check before.
//
// 🔴 THE OBVIOUS ARM IS FALSE AND WAS MEASURED BEFORE IT WAS WRITTEN. §9 — "the long run is the
// longest run of the week" — is this seam's stated purpose, so `longKm >= easyKm * minRatio` reads
// like the arm to write. Across a 9,600-case grid it FAILS in 3,355 of the 7,680 cases where
// `easyKm > 0` (43.7%), e.g. a 2-day 8 km/week base week: long 2.00, easy 3.56, needs 4.44. That is
// not a defect: `easyKm` is PROVISIONAL (see the field's own doc) and re-derived after placement,
// and `longKm` passes through the floors and the placement caps afterwards. **§9 is a property of
// the PLACED week, which `INV-PLAN-LONG-RUN-LONGEST` owns, not of this function's output.** Had the
// measurement come after the assertion, this file would assert something untrue of the engine.
// ⚠️ AND THE FIRST FIGURE PUBLISHED FOR IT — 2,997 of 7,120, 42.1% — CAME FROM THE SAME BROKEN
// FIXTURE this file diagnoses below, in six places, in the wave that diagnosed it. `NaN > 0` is
// false, so the NaN rows fell out of the denominator AND their violations out of the numerator.
// Re-derived with the shipped fixture by code review: **3,355 of 7,680, 43.7%.**
//
// 📐 FALSIFIED, SIX MUTATIONS, EACH FIRING ON ITS OWN ARM — `min`→`max` on the VO2max ceiling
// (SC-10 arm) · the ceiling's category test disabled (population arm) · the finish-goal condition
// dropped (§80 arm) · the deload condition dropped (§80 arm's direct case) · a non-finite
// `vo2maxCapKm` (finiteness arm) · a drifting module-level accumulator (purity arm).
// ⚠️ THE FIRST CUT OF THE SC-10 ARM SURVIVED `min`→`max` AND I RECORDED IT AS FALSIFIED. With a
// NaN pace guide every comparison was `NaN > NaN`. Both facts had to be fixed before the mutation
// meant anything: `when a mutation stays green, suspect your own check` — it was the check.
import { describe, it, expect } from 'vitest'
import { computeWeekDistances } from './weekDistances'
import { raceDistanceKey } from '@/lib/plan/generationConfig'
import { buildPaceFromVDOT } from '@/lib/plan/paceBands'
import type { GeneratorInput, GeneratorPhase, Phase } from '@/types/plan'

const PHASES: Phase[] = [
  { name: 'base', start_week: 1, end_week: 4 },
  { name: 'build', start_week: 5, end_week: 10 },
  { name: 'peak', start_week: 11, end_week: 14 },
  { name: 'taper', start_week: 15, end_week: 16 },
] as Phase[]

const WEEK_OF: Record<string, number> = { base: 2, build: 7, peak: 12, taper: 15 }

// 🔴 THE FIXTURE IS TWO ARGUMENTS AND THE FIRST CUT PASSED ONE, which TypeScript rejects
// (`Expected 2 arguments, but got 1`) and `vitest` does not typecheck. `rawVdot` was therefore
// `undefined`, so `minPerKmInterval` came back **NaN** — and `Math.min(x, NaN)` is `NaN`, so
// `qualKmPrimary` was non-finite on **1,200 of 9,600** rows. `NaN !== NaN` is TRUE, so the
// population arm below read those 1,200 as "the VO2max ceiling bites here" and passed, while both
// ceiling arms compared `NaN > NaN` and passed vacuously. **A green `vitest` run on a file `tsc`
// rejects is not a green run**, and the product never builds a pace guide this way
// (`invariants.ts` passes `meta.vdot_training_anchor, meta.vdot`).
// Discounted ≤ raw is the relationship the product guarantees (§10/§42's conservatism).
const PACE = buildPaceFromVDOT(38, 40)

function run(o: {
  raceKm: number; goal: 'finish' | 'time_target'; weeklyKm: number; days: number
  q: number; phase: GeneratorPhase; lr: number; isDeload?: boolean
}) {
  const input = {
    race_distance_km: o.raceKm, goal: o.goal, current_weekly_km: o.weeklyKm,
    longest_recent_run_km: o.lr, days_per_week: o.days,
  } as unknown as GeneratorInput
  return computeWeekDistances({
    weekN: WEEK_OF[o.phase], phase: o.phase, phases: PHASES, weeklyKm: o.weeklyKm,
    isDeload: o.isDeload ?? false, isRaceWeek: false, input,
    distKey: raceDistanceKey(o.raceKm), pace: PACE,
    daysAvailable: o.days, includeQualityCount: o.q,
    buildRotationIndex: 0, vo2MustOpenBuild: false, peakRotationIndex: 0,
    vo2BuildSlotIndex: undefined, intensityReentryActive: false,
  })
}

/** The grid is built once and shared: 4 distances x 2 goals x 5 volumes x 5 day counts x 3 quality
 *  counts x 4 phases x 4 longest-recent values = 9,600 cases. */
const GRID = (() => {
  const out: Array<{ o: Parameters<typeof run>[0]; r: ReturnType<typeof run> }> = []
  for (const raceKm of [5, 10, 21.097, 42.195])
    for (const goal of ['finish', 'time_target'] as const)
      for (const weeklyKm of [8, 20, 40, 70, 100])
        for (const days of [2, 3, 4, 5, 6])
          for (const q of [0, 1, 2])
            for (const phase of ['base', 'build', 'peak', 'taper'] as GeneratorPhase[])
              for (const lr of [0, 3, 10, 25]) {
                const o = { raceKm, goal, weeklyKm, days, q, phase, lr }
                out.push({ o, r: run(o) })
              }
  return out
})()

describe('computeWeekDistances (ADR-027 B4t)', () => {
  it('the FIXTURE is well formed — every pace band finite', () => {
    // ⚠️ ASSERTED BEFORE ANYTHING ABOUT THE SUBJECT, because the version of this file that did not
    // do so reported four green arms over 1,200 NaN rows. A fixture is code and can be wrong.
    for (const [k, v] of Object.entries(PACE)) {
      if (typeof v === 'number') expect(Number.isFinite(v), `PACE.${k} is ${v}`).toBe(true)
    }
  })

  it('every output is finite across the grid', () => {
    const bad = GRID.filter(g => Object.entries(g.r)
      .some(([, v]) => typeof v === 'number' && !Number.isFinite(v)))
    expect(bad.map(g => JSON.stringify(g.o)), 'a non-finite distance reached the caller').toEqual([])
  })

  it('the grid is not empty and reaches every branch these arms judge', () => {
    // ⚠️ An empty or one-sided population would make all three arms below vacuous — the
    // `sweep-colours` lesson (`CLEAN — 0 files` was its first cut's answer to selecting nothing).
    expect(GRID.length).toBe(9600)
    // 📐 MEASURED, not asserted loosely: the ceiling bites on exactly 480 of the 9,600 rows, with
    // 0 raises and 0 non-finite. An exact count makes a silent population shift visible — if a
    // config change moves it, re-measure and change this number in the same commit with the reason.
    expect(GRID.filter(g => g.r.qualKmPrimary < g.r.qualKmPerSession - 1e-9).length,
      'the VO2max ceiling population moved — re-measure before changing this number').toBe(480)
    expect(GRID.filter(g => g.r.isFinishGoalPeakLongRun).length,
      'the finish-goal flag is never true — arm 2 would be vacuous').toBeGreaterThan(0)
  })

  it('🔴 SC-10 / CD-14 — the VO2max main-set ceiling only ever LOWERS the primary slot', () => {
    // It is a Math.min on an absolute minute budget converted at I-pace. A ceiling that could
    // RAISE a distance would mean quality growing past §8's own budget with nothing to say so —
    // and `qualKmPerSession` is what the SECONDARY slot is a fraction of, so a raise would leak.
    const raised = GRID.filter(g => g.r.qualKmPrimary > g.r.qualKmPerSession + 1e-9)
    expect(raised.map(g => JSON.stringify(g.o)), 'the ceiling raised a quality distance').toEqual([])
  })

  it('🔴 §80 (D3) — the finish-goal long-run flag implies finish goal, build-or-peak, not deload', () => {
    // The run-walk permission and the duration floor both key on this flag, so a true value on a
    // time-targeted plan would attach run-walk language to a runner chasing a time.
    const wrong = GRID.filter(g => g.r.isFinishGoalPeakLongRun
      && !(g.o.goal === 'finish' && (g.o.phase === 'peak' || g.o.phase === 'build')))
    expect(wrong.map(g => JSON.stringify(g.o)), 'the flag fired outside its cohort').toEqual([])
    // The deload half of the predicate is not reachable from the grid above (every row is
    // `isDeload: false`), so it is asserted directly rather than claimed.
    expect(run({ raceKm: 42.195, goal: 'finish', weeklyKm: 40, days: 5, q: 1, phase: 'peak', lr: 25, isDeload: true })
      .isFinishGoalPeakLongRun).toBe(false)
  })

  it('is a pure function of its request', () => {
    // 16 inputs and no writes to `sessions`/`used` is the property that made this seam reachable
    // at all (see the header). A hidden read of module state would break the strangler's premise.
    for (const g of GRID.filter((_, i) => i % 7 === 0)) {
      expect(JSON.stringify(run(g.o))).toBe(JSON.stringify(g.r))
    }
  })
})

describe('§89 Am. 2 — the tendon onset cap (code review of ACHILLES-QUALITY-ONSET-01)', () => {
  const at = (phase: GeneratorPhase, cap?: number, goal: 'finish' | 'time_target' = 'finish', raceKm = 10) => {
    const input = {
      race_distance_km: raceKm, goal, current_weekly_km: 40, longest_recent_run_km: 14, days_per_week: 4,
    } as unknown as GeneratorInput
    return computeWeekDistances({
      weekN: WEEK_OF[phase], phase, phases: PHASES, weeklyKm: 40, isDeload: false, isRaceWeek: false, input,
      distKey: raceDistanceKey(raceKm), pace: PACE, daysAvailable: 4, includeQualityCount: 1,
      buildRotationIndex: 0, vo2MustOpenBuild: false, peakRotationIndex: 0, vo2BuildSlotIndex: undefined,
      intensityReentryActive: false, tendonOnsetLongCapKm: cap,
    }).longKm
  }
  it('holds a build week, and leaves a peak week to §47', () => {
    expect(at('build', 7)).toBeLessThan(at('build'))
    expect(at('build', 7)).toBeLessThanOrEqual(7)
    expect(at('peak', 7)).toBe(at('peak'))
  })
  it('holds below §35\'s ramped race floor for the one week, as the board measured it', () => {
    expect(at('build', undefined, 'time_target', 42.195)).toBeGreaterThan(12)
    expect(at('build', 12, 'time_target', 42.195)).toBe(12)
  })
})
