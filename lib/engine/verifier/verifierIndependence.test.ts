// ADR027-B3-VERIFIER — the verifier shares only what the HLD allows with the planner.
//
// HLD § Verifier independence: "Two kinds of shared code are allowed: the rule data and the metrics
// owner ... Predicates are never shared with construction logic." If the verifier reused a planner
// derivation (the floors, the level, the week builder), a bug there would be invisible to both: the
// plyo-dose case. This walks every non-test file under lib/engine/verifier and refuses any import
// outside the list.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { PORTED_RULES } from './verifyPlan'
import { RULES } from '@/lib/engine/catalogue/rules'

const DIR = join(process.cwd(), 'lib/engine/verifier')
const ALLOWED = new Set([
  '@/types/plan',                        // types only
  '@/lib/engine/contracts/rule',         // the rule contract
  '@/lib/engine/contracts/profile',      // L1's output type: the runner, as the verifier must read them
  '@/lib/engine/catalogue/rules',        // rule data
  '@/lib/engine/catalogue/checkParams',   // rule data: each rule's own check parameters (ADR-027 B3 D2/D3)
  '@/lib/plan/generationConfig',         // rule data (the numerics the rules reference)
  '@/lib/plan/sessionRole',              // the classification owner (INV-CLASS), fixture-tested
  '@/lib/plan/sessionDistance',          // the measurement owner (`sessionKm`), fixture-tested
])

/** A planner module that also holds rule data or an input-format owner: only the NAMED exports may be
 *  imported, so the rest of the module (construction logic) stays out of reach. */
const ALLOWED_NAMES: Record<string, string[]> = {
  // days.ts also owns placement (the long-run day, `dayGap`), so only the input parser (batch 7 review):
  '@/lib/plan/days': ['normaliseDays'],               // input format ('monday' | 'mon')
  '@/lib/plan/injuryScope': ['hasInjuryKeyword', 'hasDeliveredCapInjury', 'hasVolumeCappedInjuryHistory', 'hasTendonOnsetHistory'],      // matches a runner's injury chips to a keyword (input format); §89 Am. 2's scope is the same kind of answer
  '@/lib/plan/benchmarkCheck': ['BENCHMARK_VDOT_MAX'], // a human ceiling: rule data
  '@/lib/plan/sessionCatalogueData': ['V1_SESSION_CATALOGUE'], // the session catalogue: rule data
  '@/lib/plan/fuellingNotes': ['FUELLING_PRACTICE_NOTE', 'ULTRA_FUELLING_PREFIX'], // the notes' identity strings
  '@/lib/plan/coachCues': ['isZ2CeilingCue'],         // the cue's identity, not where it goes
  '@/lib/plan/planSignatures': ['PLAN_SIGNATURES'],  // per-distance plan shape: rule data
  '@/lib/plan/paceParse': ['parsePaceMidpoint'],       // input format: a pace string to min/km, fixture-tested
  '@/lib/plan/catalogueLink': ['catalogueRowFor'],     // ADR-018's session-to-row join (the stamped id), fixture-tested
  '@/lib/plan/sessionFormat': ['SESSION_FORMAT'],      // the universal session format: rule data (the split is derived here)
  '@/lib/plan/sessionStructureV2': ['workAnchorsOf', 'goalPaceShapeWord', 'isV2Structure', 'StructureV2Schema'], // read a catalogue row's anchors and shape noun: rule data
  '@/lib/plan/hrBand': ['isEffortGovernedRow'],        // classifies a row by its targets (INV-CLASS, the builder's same test), fixture-tested
  // ✅ FOUNDER DECISION 2026-11-27: two CLASSIFIERS, by name, nothing else from this module.
  // `hasHillRestrictingInjury` matches a runner's injury chips to §21's restricted list and
  // `strideCarrierDay` names the day §28's strides attach to — both are the same class as
  // `hasInjuryKeyword` and `normaliseDays` already allowed above: a question with ONE right answer,
  // where a second copy is an opportunity to disagree about a fact rather than a check on a
  // decision. ⚠️ The module's PLACEMENT and PRESCRIPTION functions stay out of reach, which is why
  // this is a named allowance and not the module.
  // ⚠️ THE GRANT AS USED WAS NOT THE GRANT AS ASKED FOR, and it was recorded rather than quietly
  // matched: the founder allowed `strideCarrierDay` and `hasHillRestrictingInjury`, and §28 turned
  // out to need `strideCarrierDay` and `isDayAfterLongRun` instead. `isDayAfterLongRun` is the same
  // class (arithmetic over the day order) and its own docstring forbids re-deriving it.
  //
  // ✅ `hasHillRestrictingInjury` IS LISTED NOW, AND THE ENTRY IT REPLACES IS WHY THIS ARM EARNED
  // ITS KEEP (`HELD-RULE-DERIVE-01`, 2026-12-04). This line read *"NOT listed, because its only
  // consumer (`INJURY-NO-HILLS`) is still held — an allowed name with no call site is a permission
  // nobody checked."* **That consumer now exists**: the held-rule list was re-derived, `INJURY-NO-
  // HILLS` turned out to need nothing but this one already-granted name, and it is ported. So the
  // grant is finally exercised, thirty-seven days after it was given. 🔑 **The permission was never
  // the blocker; believing it was, was** — ADR-027 had the rule down as needing *"B18's structural
  // rewrite"*, which the measurement contradicted.
  '@/lib/plan/neuromuscular': ['strideCarrierDay', 'isDayAfterLongRun', 'hasHillRestrictingInjury'],
  '@/lib/coaching/zoneRules': ['zoneStringFromZoneKeys'], // the zone-string format owner (keys to "Zone 3–4")
  '@/lib/plan/goalPaceReach': ['quotesGoalPace', 'explainsWithholding'], // match the plan's OWN copy (the gap sentence), not maths
  // The strength package's index, named exports only: the catalogue and config (rule data) and types, never its
  // generator, placement or session code.
  '@/packages/strength': ['CATALOGUE_BY_ID', 'PATTERN_REGION', 'STRENGTH_CONFIG', 'InjuryTag', 'Prescription', 'RunContext', 'StrengthPlan', 'StrengthSession'],
  '@/lib/dates': ['calendarDaysBetween', 'calendarWeeksBetween'], // the calendar owner (dates are input format)
  // ✅ HELD-RULE-DERIVE-02 (2026-12-04), architect's calls under the founder's "finish engine v2":
  // the copy-claim reader and the week flags CLASSIFY the plan's own copy and session types (the
  // `quotesGoalPace` class); `planWeekCap` is §17's declared bound, rule data. `assessBaseBuild` and
  // `runWalkPlan` were refused: they are the refusal's and the prescription's own decisions, so those
  // two rules derive them in the verifier instead.
  '@/lib/plan/copyClaims': ['COPY_CLAIMS_INTENSITY_NAMED', 'COPY_CLAIMS_INTENSITY_IMPLIED', 'COPY_CLAIMS_HARD', 'withoutNonClaimClauses'],
  '@/lib/plan/weekIntensityFlags': ['weekIntensityFlags', 'isOverloadWeek'],
  '@/lib/plan/length': ['planWeekCap'],
}

/** Every non-test source file under the verifier, recursively. */
function sources(dir = DIR): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? sources(join(dir, e.name))
      : e.name.endsWith('.ts') && !e.name.endsWith('.test.ts') ? [join(dir, e.name)] : [])
}

/** Every module specifier a file pulls in: static and type imports, re-exports, dynamic import, require. */
const specifiers = (src: string) => [
  ...Array.from(src.matchAll(/^\s*(?:import|export)\b[^'"]*?\bfrom\s*['"]([^'"]+)['"]/gm), m => m[1]),
  ...Array.from(src.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm), m => m[1]),
  ...Array.from(src.matchAll(/\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]/g), m => m[1]),
]

describe('ADR027-B3-VERIFIER — independence', () => {
  it('there is verifier source to check', () => expect(sources().length).toBeGreaterThan(0))

  it('🔴 every verifier import is on the allowed list (never validatePlan, never a planner derivation)', () => {
    const bad: string[] = []
    for (const f of sources()) {
      for (const spec of specifiers(readFileSync(f, 'utf8'))) {
        // A relative import must stay inside the verifier, where it is itself checked.
        if (spec.startsWith('.')) { if (!resolve(dirname(f), spec).startsWith(DIR)) bad.push(`${f}: ${spec}`); continue }
        if (ALLOWED.has(spec)) continue
        if (ALLOWED_NAMES[spec]) {
          // EVERY statement importing this module, comments stripped (code review: the first cut read only the
          // first statement, so a second import line from the same module passed unchecked).
          const src = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
          const esc = spec.replace(/[/@.]/g, c => '\\' + c)
          const stmts = Array.from(src.matchAll(new RegExp(`\\bimport\\s*(?:type\\s*)?([^'";]*?)\\s*from\\s*['"]${esc}['"]`, 'g')))
          const names = stmts.flatMap(m => {
            const braces = /\{([^}]*)\}/.exec(m[1])
            return braces ? braces[1].split(',').map(x => x.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]).filter(Boolean) : ['<not a named import>']
          })
          const extra = names.filter(n => !ALLOWED_NAMES[spec].includes(n))
          if (extra.length) bad.push(`${f}: ${spec} { ${extra.join(', ')} }`)
          continue
        }
        bad.push(`${f}: ${spec}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('the specifier scan sees every form it must (falsified on a fixture string)', () => {
    const fx = [
      "import { a } from '@/lib/plan/invariants'", "import type { B } from '@/x'", "export { c } from '@/y'",
      "const d = await import('@/z')", "const e = require('@/w')", "import '@/side-effect'",
    ].join('\n')
    expect(specifiers(fx).sort()).toEqual(['@/lib/plan/invariants', '@/side-effect', '@/w', '@/x', '@/y', '@/z'])
  })

  it('every ported rule is in the catalogue, so its severity comes from there', () => {
    const ids = new Set(RULES.map(r => r.id))
    expect(PORTED_RULES.filter(r => !ids.has(r))).toEqual([])
  })
})
