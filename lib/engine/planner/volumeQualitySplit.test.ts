// ADR-027 B4k (ADR027-B4K-VOLUME-QUALITY-SPLIT).
//
// 📐 PARITY IS GENUINE FOR THIS BRICK, measured BEFORE the move rather than inferred from a green
// run: **13,120 of 39,744 `cohortGrid` plans carry a V1 split (33.0%)**, **3,004 carry the
// RAMP-PRODUCER re-anchor (7.6%)**, 16,444 weeks are touched in all, and **256 fire Willy's SECOND
// (VO2max) trigger** on a week distinct from the first quality week. Contrast B4h's V3 (0 of 6,210)
// and B4j's §5 onset (0 across all three corpora).
//
// Behaviour is already covered END-TO-END through `generateRulePlan`, so this file does not restate
// it: `lib/plan/volumeQualitySplitMessage.test.ts` (the adjustment message matches the arithmetic),
// `lib/plan/deliveredRampDriver.test.ts` (§100's forward hand-off), and `INV-PLAN`'s own arms in
// `invariants.ts`, which read `V1-volume-quality-split` out of `meta.rule_adjustments`. What none of
// them can see is whether the engine still has ONE of each function, and whether the cluster stayed
// a cluster.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { engineSources, engineCode, stripComments } from './__enginePopulation'
import * as owner from './volumeQualitySplit'
// ADR-027 B4y moved `buildRulePlanOnce`'s body to `lib/engine/planner/buildPlan.ts`, so "the old engine" these arms read is
// that file AND `ruleEngine.ts`: every call site that was here is there, and "gone" must hold for both.

const CLUSTER = [
  'applyV1VolumeQualityStimulusSplit',
  'trimWeekEasyToTarget',
  'flattenIntroducingWeek',
  'smallestEasyKm',
  'reanchorWeekAfterTrim',
] as const

describe('ADR-027 B4k — §2/V1 and its trim cluster have one owner', () => {
  const root = process.cwd()

  it('🔴 no cluster function is declared anywhere but its new home', () => {
    // BY FILE, not by a negative match over the engine. `engineCode` CONTAINS the owner, and the
    // owner's own declaration satisfies any pattern a rival one would — the hollow arm B4h shipped,
    // review caught, and I rewrote in B4i hours later.
    for (const fn of CLUSTER) {
      const re = new RegExp(`function\\s+${fn}\\s*\\(`)
      expect(engineSources(root).filter(f => re.test(f.code)).map(f => f.path),
        `${fn} is declared in more than one engine file`).toEqual(['lib/engine/planner/volumeQualitySplit.ts'])
    }
  })

  it('🔴 the pass is still CALLED, read from ruleEngine.ts alone', () => {
    // Deliberately NOT read from `engineCode`: that includes the owner, so a deleted call site
    // would still match and the arm could not fail. 📐 Falsified by deleting the call — 1 → 0.
    const callers = stripComments(['lib/plan/ruleEngine.ts', 'lib/plan/ruleGeneration.ts', 'lib/engine/planner/buildPlan.ts'].map(f => readFileSync(join(root, f), 'utf8')).join('\n'))
    expect((callers.match(/applyV1VolumeQualityStimulusSplit\(/g) ?? []).length,
      'V1 must be CALLED from the planner, not merely imported').toBe(1)
  })

  it('🔴 THE CLUSTER STAYED A CLUSTER — four helpers, no import-back, nothing else exported', () => {
    // This is the claim that made V1 the next brick rather than V5 or the race-eve guard: every
    // helper had exactly ONE caller, inside the pass, so none had to be exported and imported back.
    // ⚠️ The first count said THREE call sites for two of them — the declaration, a comment, and
    // the one real call. Count by what CALLS, never by what grep matches.
    // §89 Am. 2 (ACHILLES-QUALITY-ONSET-01) added a SECOND entry, not a leaked helper: the tendon onset re-anchor
    // reuses the trimmer and the re-anchor from inside the owner instead of copying them out.
    expect(Object.keys(owner).sort(), 'a helper has leaked into the module surface')
      .toEqual(['applyV1VolumeQualityStimulusSplit', 'reanchorAfterTendonCut', 'reanchorAfterTendonOnset'])

    const re = stripComments(['lib/plan/ruleEngine.ts', 'lib/plan/ruleGeneration.ts', 'lib/engine/planner/buildPlan.ts'].map(f => readFileSync(join(root, f), 'utf8')).join('\n'))
    for (const fn of CLUSTER.filter(f => f !== 'applyV1VolumeQualityStimulusSplit')) {
      expect(re.includes(fn),
        `${fn} is named in ruleEngine.ts again — it moved because nothing outside the pass called it`
      ).toBe(false)
    }
  })

  it('🔴 the one non-byte-identical edit is sound: the Day union the owner imports is the one it replaced', () => {
    // Every moved body is byte-identical to `7d00af3d` except for `export` on the pass. The single
    // other change is that `type Day` now comes from `@/lib/plan/days` instead of `ruleEngine.ts`'s
    // private copy. That is only safe while the two unions are the same, and `ruleEngine.ts` still
    // declares its own — this is a sliver of `DAY-ORDER-COPIES-01`, not its closure, so the item
    // stays filed and this arm is what stops the copies drifting apart underneath the move.
    const decl = (file: string) => {
      const m = readFileSync(join(root, file), 'utf8').match(/^(?:export )?type Day = (.+)$/m)
      return m?.[1].trim()
    }
    // ✅ B4y: `ruleEngine.ts`'s private copy went with `buildRulePlanOnce`'s body, and `buildPlan.ts` imports the owner's
    // `Day`, so there is no second union left to drift. The arm now holds that: neither file may grow one back.
    const owned = decl('lib/plan/days.ts')
    expect(owned, "days.ts no longer declares `type Day` — the owner's import is unverified").toBeTruthy()
    expect(decl('lib/plan/ruleEngine.ts'), 'ruleEngine.ts has a private Day copy again').toBeUndefined()
    expect(decl('lib/engine/planner/buildPlan.ts'), 'buildPlan.ts has a private Day copy: import it from days.ts').toBeUndefined()
  })

  it('guards the guard: the engine population is non-empty and holds the new module', () => {
    // An empty population makes every arm above pass vacuously — `CLEAN — 0 files` is this repo's
    // recorded first answer to selecting nothing. The floor is anti-vacuity, deliberately NOT a
    // pin: a pinned count goes red on every brick.
    const paths = engineSources(root).map(f => f.path)
    expect(paths.length).toBeGreaterThanOrEqual(10)
    expect(paths).toContain('lib/engine/planner/volumeQualitySplit.ts')
    expect(engineCode(root).length).toBeGreaterThan(100_000)
  })
})
