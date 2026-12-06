// ADR-027 B4i (ADR027-B4I-TAPER-DEPTH).
//
// ✅ `verify:parity` IS GENUINE EVIDENCE FOR BOTH PASSES THIS BRICK MOVES, and the figures say which:
// 📐 `applyTaperDeliveredDepth` reaches its loop on **100% of 9,182 generated plans** and
// `applyV4LongRunRepeatCeiling` records an adjustment on **1,030 (11.2%)**. Stated because B4a–B4d
// each came back IDENTICAL on a change the grid could not reach, and B4h's V3 was 0 of 6,210.
//
// What parity cannot see, and these arms do: that the engine still has ONE of each.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execSync } from 'node:child_process'
import { engineSources, engineCode, stripComments } from './__enginePopulation'
// ADR-027 B4y moved `buildRulePlanOnce`'s body to `lib/engine/planner/buildPlan.ts`, so "the old engine" these arms read is
// that file AND `ruleEngine.ts`: every call site that was here is there, and "gone" must hold for both.

describe('ADR-027 B4i — one owner for each pass', () => {
  const root = process.cwd()

  it('🔴 neither pass is declared anywhere but its new home', () => {
    // BY FILE, not by a negative match over the engine: the owner's own `export function` satisfies
    // any pattern a rival would, which is the defect B4h's first cut of this arm shipped.
    for (const [fn, home] of [
      ['applyTaperDeliveredDepth', 'lib/engine/planner/taperDepth.ts'],
      ['applyV4LongRunRepeatCeiling', 'lib/engine/planner/longRunCaps.ts'],
    ] as const) {
      const re = new RegExp(`function\\s+${fn}\\s*\\(`)
      expect(engineSources(root).filter(f => re.test(f.code)).map(f => f.path),
        `${fn} is declared in more than one engine file`).toEqual([home])
      // 🔴 THE CALL CHECK MUST EXCLUDE THE OWNER, AND MY FIRST CUT DID NOT — the same hollow arm
      // B4h shipped and review caught, written again hours later. `engineCode` contains the owner,
      // whose own `export function <fn>(` line matches `<fn>\(`, so the assertion passed with BOTH
      // call sites deleted. Read `ruleEngine.ts` alone: it is the only caller either pass has.
      const callers = stripComments(['lib/plan/ruleEngine.ts', 'lib/plan/ruleGeneration.ts', 'lib/engine/planner/buildPlan.ts'].map(f => readFileSync(join(root, f), 'utf8')).join('\n'))
      // Exactly ONE call each, and the import line cannot inflate it: an import names the symbol
      // without a following `(`. 📐 Verified by making the expected value wrong first — it read 1.
      const calls = (callers.match(new RegExp(`${fn}\\(`, 'g')) ?? []).length
      expect(calls, `${fn} must be CALLED from the planner, not merely imported`).toBe(1)
    }
  })

  it('🔴 the week-km accumulator census is THREE, and each one is named', () => {
    // 📐 `deliveredVolume.sumWeeklyKm` is the owner. `verifyPlan.deliveredKm` and `invariants.ts`'s
    // inline total are L5 deriving independently — doctrine, not duplication. `taperDepth`'s
    // `exactWeekKm` is the fourth and differs twice: it does not round (deliberate, D-16 — the
    // invariant that checks this pass measures unrounded) and it does not exclude `type: 'race'`
    // (undocumented; 0 of 9,182 plans have a non-race week holding one → TAPER-DEPTH-EXACT-WEEK-KM-01).
    // A FIFTH is a decision: say which of the two differences it needs, and why.
    const files = execSync("git ls-files 'lib/plan/*.ts' 'lib/engine/**/*.ts'",
      { cwd: root, encoding: 'utf8' }).trim().split('\n').filter(f => f && !f.includes('.test.'))
    expect(files.length, 'the population is empty').toBeGreaterThan(50)
    const accumulators = files.filter(f =>
      /\+=\s*sessionKmOrZero\(/.test(stripComments(readFileSync(join(root, f), 'utf8'))))
    expect(
      accumulators,
      'the week-km accumulator census moved. Route a new one through `sumWeeklyKm`, or state which ' +
      'of its two documented differences you need and add it to this arm with the reason.',
    ).toEqual([
      'lib/engine/planner/deliveredVolume.ts',
      'lib/engine/planner/taperDepth.ts',
      'lib/engine/verifier/verifyPlan.ts',
      // 'lib/plan/invariants.ts' left the census (4 → 3): ADR-027 B8 deleted the old checker that held it.
    ])
  })

  it('🔴 V4 reads §9/§40\'s time cap from its owner and never re-derives it', () => {
    // `LONG-RUN-TIME-CAP-OWNER-01`: V4 was the second of three hand-written copies. The import is
    // the point of this arm — a local `208 - 0.7` style re-derivation would pass every other check.
    const caps = readFileSync(join(root, 'lib/engine/planner/longRunCaps.ts'), 'utf8')
    expect(caps).toMatch(/import \{ longRunTimeCapMins \} from '@\/lib\/plan\/longRunTimeCap'/)
    expect(stripComments(caps), 'V4 must call the owner, not compute a cap').toMatch(/longRunTimeCapMins\(/)
  })
})
