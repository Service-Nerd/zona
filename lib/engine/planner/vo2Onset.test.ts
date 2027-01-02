// ADR-027 B4j (ADR027-B4J-VO2-ONSET).
//
// 🔴 PARITY IS GENUINE FOR ONE OF THIS BRICK'S TWO PASSES AND WORTHLESS FOR THE OTHER, and the
// figures are what say so rather than a judgement:
// 📐 `applyRacePaceSegmentDuration` — **29,552 segmented long runs across 15,552 of 39,744
//    `cohortGrid` plans (39.1%)**, 22,064 distance-anchored and so re-priced; its trailing
//    `long_run_hrs` recompute runs on **570,240 weeks (100%)**.
// 📐 `applyV2Vo2MaxOnsetTiming` — **0 of 39,744**, 0 of `targetedGrid`'s 6,164, 0 of
//    `targetedGridExtra`'s 20. Neither of its two adjustments appears once.
// 📐 The DE-DUPLICATED site is reached, both ways — `vo2MustOpenBuild` measured **true 19,872 /
//    false 20,404** over 40,276 evaluations, so IDENTICAL over 6,210 does bear on the routing even
//    though it bears on nothing inside V2.
//
// So V2's evidence is byte-identity of its body against `7d00af3d` (which holds for every input,
// not for 6,210) plus `lib/plan/vo2maxOnsetPlacement.test.ts`'s CD-22 arm, which reaches the
// unreachable branch. What none of that can see is whether the engine still has ONE of each.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { engineSources, engineCode, stripComments } from './__enginePopulation'
import { vo2MaxOnsetDeadlineWeekN } from './vo2Onset'
import type { Phase } from '@/types/plan'
// ADR-027 B4y moved `buildRulePlanOnce`'s body to `lib/engine/planner/buildPlan.ts`, so "the old engine" these arms read is
// that file AND `ruleEngine.ts`: every call site that was here is there, and "gone" must hold for both.

const phases = (taperStart: number | null): Phase[] => ([
  { name: 'base',  start_week: 1, end_week: 4 },
  { name: 'build', start_week: 5, end_week: 8 },
  { name: 'peak',  start_week: 9, end_week: 10 },
  ...(taperStart == null ? [] : [{ name: 'taper', start_week: taperStart, end_week: 12 }]),
] as Phase[])

describe('ADR-027 B4j — one owner for each pass', () => {
  const root = process.cwd()

  it('🔴 neither pass is declared anywhere but its new home', () => {
    // BY FILE, not by a negative match over the engine. `engineCode` CONTAINS the owner, and the
    // owner's own `export function` line satisfies any pattern a rival declaration would — the
    // hollow arm B4h shipped, review caught, and I then rewrote in B4i hours later.
    for (const [fn, home] of [
      ['applyRacePaceSegmentDuration', 'lib/engine/planner/segmentPricing.ts'],
      ['applyV2Vo2MaxOnsetTiming', 'lib/engine/planner/vo2Onset.ts'],
      ['vo2MaxOnsetDeadlineWeekN', 'lib/engine/planner/vo2Onset.ts'],
    ] as const) {
      const re = new RegExp(`function\\s+${fn}\\s*\\(`)
      expect(engineSources(root).filter(f => re.test(f.code)).map(f => f.path),
        `${fn} is declared in more than one engine file`).toEqual([home])
    }
  })

  it('🔴 each moved pass is still CALLED, read from ruleEngine.ts alone', () => {
    // Deliberately NOT read from `engineCode`: that includes the owner, so a deleted call site
    // still matched and the arm could not fail. 📐 Falsified by deleting each call — 1 → 0.
    const callers = stripComments(['lib/plan/ruleEngine.ts', 'lib/plan/ruleGeneration.ts', 'lib/engine/planner/buildPlan.ts'].map(f => readFileSync(join(root, f), 'utf8')).join('\n'))
    // FOUNDER-PLAN-REVIEW-02: segment pricing is called a SECOND time, only if the final §45 pass after the hold
    // trimmed a long run (it re-prices a segment the trim wrote at easy pace).
    // LR-STEP-SIZE-01 (§45 Am. 5): a THIRD, only when a gentler climb lowered a long run.
    for (const [fn, calls] of [['applyRacePaceSegmentDuration', 3], ['applyV2Vo2MaxOnsetTiming', 1]] as const) {
      // An import names the symbol with no following `(`, so it cannot inflate the count.
      expect((callers.match(new RegExp(`${fn}\\(`, 'g')) ?? []).length,
        `${fn} must be CALLED from the planner, not merely imported`).toBe(calls)
    }
  })

  it('🔴 the §5 deadline has ONE producer, and the two CHECKERS are deliberately not it', () => {
    // 🔑 COUNTED BY ROLE, NOT BY NAME. Four files read VO2MAX_ONSET_MIN_ADAPTATION_WEEKS. Two were
    // producers computing the same number — `applyV2Vo2MaxOnsetTiming` and `vo2MustOpenBuild`
    // inside `buildWeekSessions`, reconciled by the comment "Mirrors applyV2Vo2MaxOnsetTiming's
    // arithmetic deliberately". The other two are CHECKERS (`INV-PLAN-VO2MAX-ONSET` and L5's
    // `verifyPlan`), they derive the window from the PLACED sessions, and routing them through this
    // owner would have read as tidying while blinding both gates.
    const producers = engineSources(root)
      .filter(f => /totalWeeks\s*-\s*taperWeeks|weeks\.length\s*-\s*taperWeeks/.test(f.code))
      .map(f => f.path)
    expect(producers, 'the §5 deadline arithmetic is written in more than one producer')
      .toEqual(['lib/engine/planner/vo2Onset.ts'])

    // ADR-027 B8 deleted the old checker (`INV-PLAN-VO2MAX-ONSET` in invariants.ts); the verifier is the one left.
    const checkers = ['lib/engine/verifier/verifyPlan.ts']
    for (const c of checkers) {
      const src = stripComments(readFileSync(join(root, c), 'utf8'))
      expect(src.includes('VO2MAX_ONSET_MIN_ADAPTATION_WEEKS'),
        `${c} must keep reading §5's constant — it is the independent check`).toBe(true)
      expect(src.includes('vo2MaxOnsetDeadlineWeekN'),
        `${c} must NOT share the producer's predicate: a checker that does cannot catch the ` +
        `producer being wrong (DELOAD-OWNER-01's lesson, from the other side)`).toBe(false)
    }
  })

  it('the deadline owner computes §5 and refuses only a plan with no taper', () => {
    const MIN = GENERATION_CONFIG.VO2MAX_ONSET_MIN_ADAPTATION_WEEKS
    // 12 weeks, taper opens W11 ⇒ taperWeeks = 2 ⇒ deadline = 12 − 2 − MIN.
    expect(vo2MaxOnsetDeadlineWeekN(12, phases(11))).toBe(12 - 2 - MIN)
    // A deeper taper moves the deadline earlier, by exactly the weeks it took.
    expect(vo2MaxOnsetDeadlineWeekN(12, phases(9))).toBe(12 - 4 - MIN)
    // Short plans return a number BELOW 1 rather than null — the `< 1` refusal is V2's policy and
    // stays at V2's call site, because the other caller guards differently.
    expect(vo2MaxOnsetDeadlineWeekN(6, phases(2))).toBeLessThan(1)
    // The one input on which neither caller can compute anything.
    expect(vo2MaxOnsetDeadlineWeekN(12, phases(null))).toBeNull()
  })

  it('guards the guard: the engine population is non-empty and holds both new modules', () => {
    // An empty population makes every arm above pass vacuously — `CLEAN — 0 files` is this repo's
    // recorded first answer to selecting nothing.
    // 📐 12 today (`ruleEngine.ts` + 11 L3 modules), read from the code — my first cut guessed
    // ">20" and failed, which is the "count from the code, never from memory" rule charging for
    // itself. The floor is anti-vacuity, deliberately NOT a pin: a pinned count would go red on
    // every brick, and this arm's job is to refuse an EMPTY population, nothing more.
    const paths = engineSources(root).map(f => f.path)
    expect(paths.length).toBeGreaterThanOrEqual(10)
    expect(paths).toContain('lib/engine/planner/segmentPricing.ts')
    expect(paths).toContain('lib/engine/planner/vo2Onset.ts')
    expect(engineCode(root).length).toBeGreaterThan(100_000)
  })
})
