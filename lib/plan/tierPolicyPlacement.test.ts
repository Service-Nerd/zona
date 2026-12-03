import { describe, it, expect } from 'vitest'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import BASELINE from './__fixtures__/engineConsumerBaseline.json'

/**
 * ENGINE-TIER-GATE-PLACEMENT-01 — the engine does not decide what a tier buys.
 *
 * 🎯 ADR-003: *"`lib/plan/*` modules are pure functions of inputs and a `tier` parameter. The API
 * route is the auth boundary."* The engine may be TOLD a tier; it does not get to rule on one.
 *
 * 🔴 AND `lib/plan/canUseFeature.ts` RULED ON ONE FROM INSIDE THE ENGINE UNTIL 2026-12-03, with
 * its own header saying *"Server-side only — call from API routes, not from client components...
 * per ADR-003"* — the boundary stated in the module that was on the wrong side of it. 📐 **27
 * `app/api` routes imported it from there**, so tier policy counted as engine consumer surface and
 * would have become public API on extraction; `lib/engine/index.ts` had to exclude it BY NAME.
 *
 * 🔑 WHAT THIS GATES, AND WHY NOT THE OBVIOUS THING. The obvious arm is *"no engine module takes a
 * `UserTier`"*, and it would pass: 📐 measured 2026-12-03, **exactly one engine module referenced
 * `UserTier` and it was the one that moved, so the count is now ZERO.** ⚠️ **But gating it would
 * forbid what doctrine permits** — ADR-003 and CLAUDE.md both allow a `tier` PARAMETER, and the
 * engine acting on a tier it was handed is behaviour, not policy. 🔻 So the measurement is recorded
 * and NOT gated, and what is gated is the thing that makes it policy: **reaching the Option A
 * table, or the functions that read it.**
 *
 * ⚠️ WORTH SAYING PLAINLY: that permission currently has no user. *"An allowed name with no call
 * site is a permission nobody checked"* is already written in CLAUDE.md about §28's classifier
 * grant. If a tier parameter is still right in principle, it is right with zero instances.
 */

/** ⚠️ REUSED, NOT RE-DECLARED — `engineConsumerBaseline.json` carries the list, as
 *  `engineConsumerSurface.test.ts` does. A third copy would be the `DELOAD-OWNER-01` shape in
 *  the set of gates that guard this one boundary. (My first cut read it from
 *  `enginePurityBaseline.json`, which has no such key — that register is EMPTY since
 *  `ADR027-B7-PURITY-PAID` took it to zero, so the import yielded `undefined` and the suite
 *  reported `no tests` rather than failing an arm. **A suite that cannot load passes nothing and
 *  fails nothing** — `test:hooks` records that as the one state in which a gutted suite looks fine.) */
const ENGINE_DIRS = BASELINE.engine_dirs as readonly string[]

/** Engine source, tests excluded: a test may import anything to assert about it. */
const ENGINE_FILES = execSync(`git ls-files ${ENGINE_DIRS.map(d => `'${d}'`).join(' ')}`, { encoding: 'utf8' })
  .trim().split('\n').filter(f => /\.tsx?$/.test(f) && !f.includes('.test.'))

/**
 * 🔴 REUSED, NOT RE-WRITTEN. My first cut was the two-regex version — block comments stripped
 * file-wide, THEN line comments — which is the defect `scripts/lib/strip-comments.py`'s header
 * documents: a block-comment OPENER inside a `//` comment starts a block that runs to the next
 * CLOSER, blanking real code. ⚠️ And this very docblock proved the point: my first draft wrote
 * that closer out literally, which ENDED THE COMMENT and turned the rest of the file into syntax
 * errors. Falsified by code review: planting the forbidden import into `lib/plan/generationConfig.ts`
 * (whose line 1285 holds such a comment) made the pattern match raw source and **not** stripped
 * source, so the gate missed it. **Fourth day running that I have shipped a hand-rolled comment
 * stripper** — after `clientBundleBoundary`, `engineIndex` and `previewPageGuard`. The engine's own
 * `stripComments` is ordered and string-aware; it is one import away.
 */
import { stripComments as strip } from '@/lib/engine/planner/__enginePopulation'

/**
 * What the engine may not reach for. Both spellings of each — the alias and the relative form —
 * because `ENGINE-SURFACE-RELATIVE-BLIND-01` cost 45% of a surface measurement by matching the
 * alias only, and this file sits one directory from both targets.
 */
const FORBIDDEN: ReadonlyArray<{ what: string; pattern: RegExp; why: string }> = [
  {
    what: 'lib/featureGates',
    pattern: /from\s+['"](?:@\/lib\/featureGates|(?:\.\.\/)+(?:lib\/)?featureGates)['"]/,
    why: 'the Option A category table. Which features a tier buys is the SLT\'s question and the route\'s enforcement, never the engine\'s',
  },
  {
    what: 'lib/featureAccess',
    pattern: /from\s+['"](?:@\/lib\/featureAccess|(?:\.\.\/)+(?:lib\/)?featureAccess)['"]/,
    why: 'the gate functions themselves (`canUseFeature`, `isFeatureAllowed`, `canGenerateDistance`). Importing them back is how this brick gets undone',
  },
]

/**
 * 🔴 `(?:\.\.\/)+` — ANY RELATIVE DEPTH, and the first cut hardcoded one and two hops. 📐 Code
 * review measured it: **50 of the engine's files sit at depth ≥ 3**, `lib/engine/planner/` among
 * them, which is where ADR-027 is actively moving code — so `'../../../featureAccess'` would have
 * sailed through. ⚠️ **And arm 4 below tested only the depth-1 forms, so it CERTIFIED the gap.**
 * That is `ENGINE-SURFACE-RELATIVE-BLIND-01` in its third costume: an alias-and-shallow-relative
 * pattern that reads complete and is not.
 */

describe('ENGINE-TIER-GATE-PLACEMENT-01 — tier POLICY lives outside the engine', () => {
  it('the population is real', () => {
    // ~700 engine source files. A floor just under live, because an empty population passes every
    // arm below and `CLEAN — 0 files` was a real answer a sibling sweep once gave.
    expect(ENGINE_FILES.length, `only ${ENGINE_FILES.length} engine files — the population broke`)
      .toBeGreaterThan(200)
    expect(ENGINE_FILES).toContain('lib/plan/paidDistance.ts')
  })

  it('🔴 no engine module reaches the tier policy table or its gate functions', () => {
    const bad: string[] = []
    for (const f of ENGINE_FILES) {
      const src = strip(readFileSync(f, 'utf8'))
      for (const r of FORBIDDEN) if (r.pattern.test(src)) bad.push(`${f} → ${r.what}\n      ${r.why}`)
    }
    expect(bad, bad.length
      ? `AN ENGINE MODULE DECIDES WHAT A TIER BUYS.\n${bad.join('\n')}\n\n`
        + 'Take the decision at the route (ADR-003: the API route is the auth boundary) and pass\n'
        + 'the result in. The engine may be TOLD a tier; it does not rule on one.'
      : 'ok').toEqual([])
  })

  it('the split line held: `isPaidDistance` stays, and takes no tier', () => {
    /**
     * The arm that stops the split being undone from the other side. `isPaidDistance` is engine
     * BECAUSE it asks the signature table about a distance rather than about a user — give it a
     * tier argument and it becomes policy, in the engine, with nothing else to notice.
     */
    const src = strip(readFileSync('lib/plan/paidDistance.ts', 'utf8'))
    expect(src, '`isPaidDistance` must still be the engine\'s').toContain('export function isPaidDistance')
    expect(src, 'a tier argument would make this policy again').not.toMatch(/UserTier/)
    expect(src, 'it reads the signature table, which is what keeps it engine')
      .toContain('PLAN_SIGNATURES')
    // And the engine still needs it: this is why the split was a split and not a move.
    const wizard = strip(readFileSync('lib/plan/wizardOptions.ts', 'utf8'))
    // ⚠️ WORD-BOUNDARIED, because /isPaidDistance/ is a SUBSTRING of `isPaidDistanceXX`: the
    //    mutation that renamed the symbol in `wizardOptions` left this arm GREEN on the first cut.
    //    My own notes say *anchor it when the thing being matched is a NAME*, and I did not.
    expect(wizard, 'wizardOptions is why isPaidDistance stayed — if this goes, re-ask the question')
      .toMatch(/\bisPaidDistance\b/)
  })

  it('🔑 the forbidden patterns match the real specifiers, not just a plausible shape', () => {
    // An arm that matches nothing passes vacuously. These are the forms the repo actually writes.
    const [gates, access] = FORBIDDEN
    expect(gates.pattern.test("import { FEATURE_GATES } from '@/lib/featureGates'")).toBe(true)
    expect(gates.pattern.test("import { X } from '../featureGates'")).toBe(true)
    expect(access.pattern.test("import { isFeatureAllowed } from '@/lib/featureAccess'")).toBe(true)
    // The depth the first cut missed, from `lib/engine/planner/` and deeper.
    expect(access.pattern.test("import { x } from '../../featureAccess'")).toBe(true)
    expect(access.pattern.test("import { x } from '../../../lib/featureAccess'")).toBe(true)
    expect(gates.pattern.test("import { x } from '../../../lib/featureGates'")).toBe(true)
    // And must NOT fire on the engine's own neighbour, whose name starts the same way.
    expect(gates.pattern.test("import { x } from '@/lib/featureGatesOther'")).toBe(false)
    expect(access.pattern.test("import { isPaidDistance } from './paidDistance'")).toBe(false)
  })
})
