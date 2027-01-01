// ARCH-ENG-001 for L3 — ONE boundary arm, ONE allow-list, globbed population.
//
// 🔴 THERE WERE FOUR HAND-TYPED COPIES OF THIS CHECK WITH FOUR MUTUALLY INCONSISTENT ALLOW-LISTS,
// one added by each of B4a–B4d, each widened only enough for its own module. Code review falsified
// the result: a new `lib/engine/planner/__reviewProbe.ts` importing `@/lib/plan/ruleEngine` passed
// **all four planner suites, 50/50 green**. Four copies of a guard are not four guards.
//
// This is `DELOAD-OWNER-01`'s own lesson applied to a test: the thing being checked has one answer,
// so the check has one owner. The population is globbed from git, never listed.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { execSync } from 'node:child_process'

/**
 * What L3 may reach DOWN to. Every entry is a module the HLD names as becoming "L3's metrics owner,
 * used by the planner and the verifier alike", or L2 config that a rule REFERENCES (ARCH-ENG-003).
 * ⚠️ Adding to this list is a decision: it widens what the strangler permits. Reaching
 * `ruleEngine.ts` or `invariants.ts` is what it exists to forbid — that is the old planner, and an
 * L3 module importing it has no grip on anything.
 *
 * ⚠️ **"TYPE-ONLY" IS AN INTENT, NOT A CONSTRAINT THIS ARM CAN ENFORCE.** The reader below matches
 * the import PATH; it cannot tell `import type` from a value import, so `@/lib/plan/zones` and
 * `@/lib/plan/sessionCatalogueData` would also admit `V1_SESSION_CATALOGUE` or a zone computation.
 * Code review named it on B4r. Enforcing it needs the `type` keyword in the match, which is a
 * widening of this arm's job and a decision of its own — recorded here rather than implied by an
 * annotation that reads like a rule.
 */
const ALLOWED = [
  '@/lib/plan/generationConfig',   // L2 data (ARCH-ENG-003)
  '@/lib/plan/deloadCadence',      // §87's cadence owner — HLD: becomes L3's metrics owner
  '@/lib/plan/sessionDistance',    // SESSION-KM-01's owner
  '@/lib/plan/sessionRole',        // isLongRun / isStructuredSession — the classifiers
  '@/lib/plan/weekIntensityFlags', // claim 4a's peak owner, one answer for rule copy, prompt flag (ENRICH-PEAK-CLAIM-01)
  '@/lib/plan/sessionFloors',      // §82's floor owner
  '@/lib/plan/weekdayOverrunNote', // weekdayBudgetFor — one owner shared with the note
  '@/lib/plan/days',               // the Day type
  '@/lib/plan/paceBands',          // the PaceGuide type
  '@/lib/plan/longRunTimeCap',     // §9/§40's long-run TIME cap — single owner, LONG-RUN-TIME-CAP-OWNER-01
  '@/lib/plan/catalogueLink',      // ADR-018's session→row join — catalogueRowFor, single owner
  '@/lib/plan/zones',              // §14's ZoneTargets — TYPE-ONLY here; zones.ts itself stays L2 (B4l)
  '@/lib/plan/length',             // parseDateLocal — L1's buildRunnerProfile already depends on it (B4m)
  '@/lib/plan/goalPaceReach',      // RACE_OPENING_PREFIX — the note's own marker, single owner (B4m)
  '@/lib/plan/neuromuscular',      // §28's owner — strideCarrierDay, neuromuscularLabel/Note (B4o)
  '@/lib/plan/fitnessAssessment',  // FitnessLevel — TYPE-ONLY; §79's assessor stays L2 (B4o)
  '@/lib/plan/injuryScope',        // §2/§12's injury-scope owner — INJURY-GUARD-PREDICATE-01 (B4p)
  '@/lib/plan/qualityCeiling',     // the per-level quality ceiling, single owner (B4p)
  '@/lib/plan/easyDistribution',   // waterFillEasyKm — §9's easy-volume distributor (B4q)
  '@/lib/coaching/zoneRules',      // zoneStringFromZoneKeys — §14's zone-key→string owner, shared with invariants (B4r)
  '@/lib/plan/planSignatures',     // PLAN_SIGNATURES — L2 data (ARCH-ENG-003), the same class as generationConfig; L5 already reads it (B4s)
  // 🔴 THE "TYPE-ONLY by INTENT" NOTE THAT USED TO SIT HERE IS NOW FALSE AND IS REMOVED RATHER
  // THAN LEFT TO READ AS A RULE. B4u's `qualityPlace.ts` imports FOUR VALUES from this module -
  // `selectCatalogueSession`, `requiredPaceAnchors`, `rowFitsLevel`, `isRepStructured` - and that is
  // correct, not a breach: choosing a session from the catalogue is exactly L3's job, and it must go
  // through the catalogue's OWN selector rather than reimplement the eligibility rules beside it
  // (DELOAD-OWNER-01). The arm below cannot tell a type import from a value one, so this comment was
  // the only record of the intent, and a false record is worse than none.
  '@/lib/plan/sessionCatalogueData', // L2's catalogue: the row type AND its selector (B4r, widened B4u)
  // ADR-019's structure schema for a catalogue row's `main_set_structure`, plus `PACE_ANCHORS`.
  // Same class as `generationConfig` and `planSignatures`: L2 data a rule references. A planner that
  // reads a row's structure must be able to PARSE it, and a second parser beside the schema is the
  // duplication this list exists to prevent (B4u).
  '@/lib/plan/sessionStructureV2',
  '@/lib/plan/sessionFormat',      // durationForMainSet — SESSION_FORMAT's owner; L2 config a rule references, the generationConfig class (B4t)
  // B4v's quality-session constructors. Each is the named single owner of one question the constructor asks;
  // a second copy beside it is the duplication this list exists to prevent. Every one's FULL import closure is
  // clean of the old engine (the transitive arm below). ⚠️ B4v was committed red here: its suite ran while
  // `paceString.ts` was untracked, and git-derived populations do not see untracked files.
  '@/lib/format',                  // ADR-015's display-format owner (formatDuration / formatPaceRange)
  '@/lib/plan/hrBand',             // which HR band a session is in, single owner
  '@/lib/plan/anchorBand',         // ADR-026's pace-anchor → HR band, single owner
  '@/lib/plan/resolveMainSet',     // ADR-019's shape + runner → concrete set, single owner (SC-08b)
  '@/lib/plan/qualityHeaderPace',  // §120/§85/§19's header pace, single owner
  '@/lib/plan/fitnessAnchorMap',   // the anchors that move with fitness, single owner
  // B4w's pace/level helpers.
  '@/lib/plan/vdot',               // the Daniels VDOT model: algorithm formulas, not coaching choices (CLAUDE.md § exempt)
  '@/lib/plan/runnerPace',         // VDOT, §79's levels, the fallback pace guide: shared with L1 (B4w, after code review)
  '@/lib/plan/aerobicEstimate',    // racePaceMinPerKm — repointed off a `ruleEngine` re-export in B4w so its closure is clean
  // B4x's recalibration (§125). Each is the named owner of one step of a re-price; the transitive arm covers them.
  '@/lib/plan/derivedSetAnchors',     // recovering a stored step's anchor (RECAL-PACE-TWO-WRITER-01)
  '@/lib/plan/recalibrationScope',    // §125's declared write scope, enforced at the write
  '@/lib/plan/progressionTransition', // §8 Am.: a progression's ramp as a string, single owner
  '@/lib/plan/rescalePaceBand',       // rescale a pace band preserving its form
  // B4y — `buildRulePlanOnce`'s body moved to `buildPlan.ts`; each of these is a leaf it called in place. Every one was
  // walked to the bottom of its import tree before it was added, and none reaches `ruleEngine.ts` or `invariants.ts`.
  '@/lib/plan/coachCues',             // §96 Am. 1's easy cue and §40c's injury line: strings and one insert
  '@/lib/plan/fuellingNotes',         // §24e / §115 fuelling cue strings
  '@/lib/plan/runWalkPlan',           // the beginner run-walk progression
  '@/lib/plan/baseVolume',            // §111 base-build ceiling
  '@/lib/plan/longRunReadiness',      // §113 long-run readiness floor
  '@/lib/plan/hrZones',               // §50 runner inputs → HR zones + provenance
  '@/lib/plan/mastersCadence',        // does §3's masters recovery cadence apply
  '@/lib/plan/startVolume',           // §111 Am. 1 weekly volume the engine starts at
  '@/lib/plan/inputs',                // input-side validation before generation
  '@/lib/plan/intensityReentry',      // is VO2max/hill work withheld in week N
  '@/lib/plan/foundationBlock',       // §57 foundation block generator
  '@/lib/plan/copyClaims',            // does a copy line claim intensity
  '@/lib/plan/qualityCounts',         // quality counts, moved out of invariants.ts so the builder need not import the checker
  '@/lib/plan/planAdjustments',      // §135's stamp helpers: which injury labels a rule matched; imports only generationConfig and injuryScope
  '@/lib/plan/difficultyNotes',      // the difficulty sentence shared with the preview card; no imports
] as const

/** L3 modules with no imports at all, each a pure leaf. */
const IMPORT_FREE_LEAVES = new Set([
  'lib/engine/planner/paceString.ts', // `paceStrToMins`: a regex and two parseInts (B4v)
  'lib/engine/planner/tier.ts',       // the `Tier` union, one declaration (B4x)
  'lib/engine/planner/reentryCopy.ts', // the re-entry note's opener, one string (B5-NOTE-TRUTH-REENTRY-WORDING-01)
])

describe('ARCH-ENG-001 — L3 depends downward only', () => {
  // ⚠️ FROM GIT, NOT `readdirSync`. A directory listing includes untracked scratch files: code
  // review verified that restoring an equivalence probe took the look-alike count 8 → 9 and
  // produced a wrong diagnosis ("add a THIRTEENTH to the docstring"). A probe is never a module.
  const modules = execSync("git ls-files 'lib/engine/planner/*.ts'", { cwd: process.cwd(), encoding: 'utf8' })
    .trim().split('\n').filter(f => f && !f.endsWith('.test.ts'))

  it('the population comes from git and is not empty', () => {
    expect(modules.length, 'no tracked L3 modules found — every arm below would be vacuous').toBeGreaterThanOrEqual(4)
    expect(modules.every(m => m.startsWith('lib/engine/planner/'))).toBe(true)
    expect(modules.some(m => m.includes('.probe.')), 'a probe is tracked — it must never be committed').toBe(false)
  })

  it('🔴 no L3 module imports the engine it replaces', () => {
    const offenders: string[] = []
    for (const m of modules) {
      const src = readFileSync(join(process.cwd(), m), 'utf8')
      // `export … from` too (code review, B4x): a re-export from the old engine is a reach, and `export *` has
      // bypassed a gate in this repo before.
      const imports = Array.from(src.matchAll(/^\s*(?:import|export)[^;]*?from\s+'([^']+)'/gm)).map(x => x[1])
      // A LEAF with no imports at all is legitimate, and is named here so the anti-vacuity arm still binds every
      // other module. ⚠️ Found because B4v's suite ran while `paceString.ts` was untracked, so this git-derived
      // population did not contain it; the commit that added it was red here and nothing ran it.
      if (IMPORT_FREE_LEAVES.has(m)) { expect(imports, `${m} is declared import-free and now imports`).toEqual([]); continue }
      expect(imports.length, `${m}: no imports read — this file would pass vacuously`).toBeGreaterThan(0)
      for (const raw of imports) {
        // 🔴 A RELATIVE IMPORT USED TO EVADE THIS ARM ENTIRELY (code review, B4i). The test matched
        // `@/lib/(plan|coaching)/…` only, so `'../../plan/ruleEngine'` — a perfectly ordinary
        // spelling, and relative imports are already normal INSIDE L3 — reached the old engine with
        // nothing to say about it. Normalise to the alias form first, then judge.
        const i = raw.startsWith('.')
          ? '@/' + resolve(dirname(join(process.cwd(), m)), raw).slice(process.cwd().length + 1)
          : raw
        // 🔴 WIDENED 2026-11-29 (B4m, code review). This matched `@/lib/(plan|coaching)/` ONLY, so the
        // ALLOWED list READ as governing `@/lib/*` while an L3 import of `@/lib/supabase/server`,
        // `@/lib/ai/*` or anything else outside those two folders passed in silence — and
        // `enginePurity` matches the `@supabase/` PACKAGE, not the wrapper, so nothing caught it.
        // 📐 Measured before widening: L3's only non-plan/coaching `@/lib` imports are `@/lib/engine/*`
        // (6 across the tracked modules), so this costs nothing today and closes the hole. It also
        // means a stale ALLOWED entry is now reachable: `@/lib/format` was added for an import that
        // turned out to be unused and has been removed.
        const ownLayer = i.startsWith('@/lib/engine/')
        if (/^@\/lib\//.test(i) && !ownLayer && !(ALLOWED as readonly string[]).includes(i)) {
          offenders.push(`${m} → ${raw}${raw === i ? '' : ` (resolves to ${i})`}`)
        }
      }
    }
    expect(offenders, 'an L3 module reached back into the old engine').toEqual([])
  })

  // 🔴 THE ARM ABOVE READS DIRECT IMPORTS ONLY, so an allowed module that itself imports the old engine passed
  // it. Not hypothetical: `aerobicEstimate.ts` took `velocityAtFraction` through `ruleEngine.ts`'s re-export
  // until B4w, so an L3 module importing it reached the old planner one hop removed, green. This walks the
  // whole VALUE closure of every ALLOWED module AND every L3 module (B4w; widened after code review, B4x,
  // because the direct arm exempts `@/lib/engine/*` as own-layer and so an L3 → `lib/engine/contracts` →
  // old-engine hop was seen by neither arm).
  // ⚠️ TYPE-ONLY statements (`import type …`, `export type … from`) are not walked: they are erased at runtime
  // and reach nothing. `composeBlocks`/`composeWeekVolumes` → `contracts/decision` → `invariants` is exactly that
  // shape today. A VALUE import added on that path is what this arm catches.
  it('🔴 no ALLOWED or L3 module reaches the old engine through its value imports', () => {
    const resolveSpec = (from: string, spec: string): string | null => {
      const base = spec.startsWith('@/') ? join(process.cwd(), spec.slice(2))
        : spec.startsWith('.') ? resolve(dirname(from), spec) : null
      if (!base) return null
      for (const c of [base + '.ts', base + '.tsx', join(base, 'index.ts')]) {
        try { readFileSync(c); return c } catch { /* next */ }
      }
      return null
    }
    const roots = [
      ...ALLOWED.map(a => join(process.cwd(), a.replace('@/', '') + '.ts')),
      ...modules.map(m => join(process.cwd(), m)),
    ]
    const reaches: string[] = []
    let edges = 0
    for (const root of roots) {
      const seen = new Set<string>()
      const stack = [root]
      while (stack.length) {
        const f = stack.pop()!
        if (seen.has(f)) continue
        seen.add(f)
        const src = readFileSync(f, 'utf8')
        for (const x of Array.from(src.matchAll(/^\s*(import|export)(\s+type\b)?[^;]*?from\s+'([^']+)'/gm))) {
          if (x[2]) continue // type-only: erased at runtime
          const r = resolveSpec(f, x[3])
          if (!r) continue
          edges++
          if (/lib\/plan\/(ruleEngine|invariants)\.ts$/.test(r)) reaches.push(`${root.slice(process.cwd().length + 1)} → … → ${f.slice(process.cwd().length + 1)} → ${x[3]}`)
          else stack.push(r)
        }
      }
    }
    // Anti-vacuity on what was actually FOLLOWED, not on files visited: the root is always visited, so a
    // `seen.size > 0` check could never fail (code review, B4x). If the import regex stopped matching, this
    // count collapses to zero.
    expect(edges, 'the walk followed no import edges — the regex no longer matches this code').toBeGreaterThan(roots.length)
    expect(reaches, 'a module reaches the old engine through its own value imports').toEqual([])
  })

  it('every allowed path still exists, so the list cannot rot into permissiveness', () => {
    // A stale entry is worse than a missing one: it reads as a considered decision and permits a
    // path nobody checked. `resolveRuleConfigKey` exists for the same reason one layer down.
    for (const a of ALLOWED) {
      const f = a.replace('@/', '') + '.ts'
      expect(() => readFileSync(join(process.cwd(), f), 'utf8'), `${a} no longer exists`).not.toThrow()
    }
  })
})
