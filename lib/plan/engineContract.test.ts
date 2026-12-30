import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { generateRulePlan } from './ruleEngine'
import { isDesignedRefusal, DESIGNED_REFUSAL_ERROR_NAMES } from './designedRefusal'
import { runEngine } from './engine'
import { runAdjustmentEngine } from '@/lib/coaching/adjustmentEngine'
import { stripTsComments } from '@/lib/ops/stripTsComments'

/**
 * ENGINE-CONTRACT-01 — `docs/contracts/engine.md` must still describe the engine.
 *
 * 🎯 The contract exists because the engine is to be lifted out to a hosted service: it is
 * the one interface anything external would call, and it was governed by nothing. A contract
 * nobody checks is a comment, and this repo has measured that twice — a route comment that
 * claimed a rate limit which never existed, and a contract asserting a charity half-state
 * that a migration had falsified three days earlier.
 *
 * ⚠️ WHAT THIS DELIBERATELY DOES NOT DO: re-state `GeneratorInput`. `types/plan.ts` is the
 * source, and a second copy of a 31-field shape is exactly how `deloadCadence` and
 * `sumWeeklyKm` started. It checks the CLAIMS the prose makes instead — the ones that would
 * silently rot and that a reader would act on.
 */

const CONTRACT = readFileSync('docs/contracts/engine.md', 'utf8')
const TYPES = readFileSync('types/plan.ts', 'utf8')
// ADR027-B4Z: `ruleEngine.ts` is re-exports only; the generation entry is `ruleGeneration.ts` and the clock `wallClock.ts`.
const ENGINE = ['lib/plan/ruleEngine.ts', 'lib/plan/ruleGeneration.ts', 'lib/plan/wallClock.ts'].map(f => readFileSync(f, 'utf8')).join('\n')

describe('ENGINE-CONTRACT-01 — the contract matches the engine', () => {
  it('the required-field count is still 6, and the contract says 6', () => {
    // The number a reader builds a request from. If a field becomes required and the
    // contract still says 7, an external caller sends an invalid payload.
    const i = TYPES.indexOf('GeneratorInput')
    const open = TYPES.indexOf('{', i)
    let depth = 0, end = open
    for (let k = open; k < TYPES.length; k++) {
      if (TYPES[k] === '{') depth++
      else if (TYPES[k] === '}') { depth--; if (depth === 0) { end = k; break } }
    }
    const body = TYPES.slice(open, end)
    const required = Array.from(body.matchAll(/^ {2}([a-z_][a-zA-Z_0-9]*)(\??):/gm))
      .filter(m => m[2] !== '?').map(m => m[1])
    // 🔴 WAS 7 UNTIL 2026-11-17. `age` left the required set (`MAXHR-AGE-ABSENT-01`, Coaching
    // Board) because it was only ever required on paper: `GeneratePlanScreen`, its sole producer,
    // satisfied the `number` with a hardcoded `: 30` for any runner who skipped the optional
    // birth-year step. ⚠️ This arm is the reason the contract moved WITH the type rather than
    // weeks later — which is exactly what it was written for.
    expect(required.length, `GeneratorInput now has ${required.length} required fields`).toBe(6)
    expect(CONTRACT).toContain('**6 required**')
    for (const f of required) {
      expect(CONTRACT, `required field \`${f}\` is missing from the contract table`).toContain(f)
    }
  })

  it('the total and optional field counts are the type\'s, and the contract says them', () => {
    // ADR027-B1-CONTRACTS: the contract said "31 fields … 25 optional" while the type had
    // 33 / 27, because the arm above pinned the REQUIRED count only. A count with no check drifts.
    const i = TYPES.indexOf('export interface GeneratorInput')
    const open = TYPES.indexOf('{', i)
    let depth = 0, end = open
    for (let k = open; k < TYPES.length; k++) {
      if (TYPES[k] === '{') depth++
      else if (TYPES[k] === '}') { depth--; if (depth === 0) { end = k; break } }
    }
    const fields = Array.from(TYPES.slice(open, end).matchAll(/^ {2}([a-z_][a-zA-Z_0-9]*)(\??):/gm))
    const optional = fields.filter(m => m[2] === '?').length
    expect(CONTRACT).toContain(`## Input — \`GeneratorInput\`, ${fields.length} fields`)
    expect(CONTRACT).toContain(`**${optional} optional.**`)
  })

  it('every designed-refusal name in the code appears in the contract table', () => {
    // The contract's most load-bearing claim: these FIVE are the engine working, and a
    // service must not map them to 500. A fifth added in code and not here would be
    // invisible to whoever writes the HTTP layer.
    // 4 → 5 on 2026-12-13: `BudgetCannotClimbError`, §116 Am. 14 (BASEBUILD-DURATION-01).
    expect(DESIGNED_REFUSAL_ERROR_NAMES.length).toBe(5)
    for (const name of DESIGNED_REFUSAL_ERROR_NAMES) {
      expect(CONTRACT, `refusal \`${name}\` is not in the contract`).toContain(name)
    }
  })

  it('🔴 a designed refusal is THROWN, not returned — asserted against the real engine', () => {
    // Not a claim about the source text. Run an input that cannot work and prove the
    // shape, because this is the fact a hosted engine gets wrong by defaulting to 500.
    const impossible = {
      race_date: '2026-10-20',            // days away, for a marathon
      race_distance_km: 42.2, goal: 'finish' as const,
      current_weekly_km: 10, longest_recent_run_km: 5,
      days_available: 3, age: 40,
    }
    let threw = false
    try {
      generateRulePlan(impossible as never, 'paid', '2026-10-19')
    } catch (e) {
      threw = true
      expect(isDesignedRefusal(e), 'the engine threw something that is NOT a designed refusal').toBe(true)
      expect(DESIGNED_REFUSAL_ERROR_NAMES).toContain((e as Error).name)
    }
    expect(threw, 'the engine RETURNED for an impossible input — the contract is now wrong').toBe(true)
    expect(CONTRACT).toContain('the engine THROWS')
  })

  it('the engine still reads the wall clock, which is the contract\'s central warning', () => {
    // If someone "fixes" this to use todayOverride, the contract's whole clock section
    // becomes wrong in the direction that matters: a service WOULD then be cacheable.
    // The arm fails either way, which is the point — the doc and the code move together.
    // B4w/B4x: the discount itself moved to L3 and takes `now`; the wall-clock read is `ruleEngine.ts`'s
    // `wallClock()`. B4y: GENERATION reaches it through `buildRulePlanOnce`, which reads it once and hands it
    // to `buildPlan` — not through the `vdotFor` wrapper below, which generation no longer calls (code review).
    // The wrapper and `applyRecalibration` are still public, so they are held too.
    expect(ENGINE, 'the wall-clock source moved or went — update the contract').toMatch(/export const wallClock = \(\): Date => new Date\(\)/)
    expect(ENGINE, 'generation no longer reads the wall clock').toMatch(/function buildRulePlanOnce\([\s\S]*?const now = wallClock\(\)[\s\S]*?buildPlan\([^)]*\bnow\b/)
    expect(ENGINE, 'vdotFor no longer defaults to the wall clock').toMatch(/export function vdotFor\([^)]*now: Date = wallClock\(\)/)
    expect(ENGINE, 'applyRecalibration no longer passes the wall clock').toMatch(/applyRecalibrationAt\([^)]*wallClock\(\)\)/)
    expect(CONTRACT).toContain('NOT a pure function of its arguments')
  })

  it('🥇 B4z: ruleEngine.ts holds no code, and the onset ladder judges through the gate', () => {
    // An emptied file satisfies every ABSENCE arm that reads it, so this asserts what it must still be: re-exports.
    const re = stripTsComments(readFileSync('lib/plan/ruleEngine.ts', 'utf8'))
      .split('\n').map(l => l.trim()).filter(Boolean)
    expect(re.length).toBeGreaterThan(5)
    expect(re.filter(l => !/^export (type )?\{[^}]*\} from ['"][^'"]+['"]$/.test(l))).toEqual([])
    // The two searches use the judge runEngine uses (ADR027-B4Z), so the ladder cannot pass a rung the gate refuses.
    // Read over the whole of generateRulePlan, not a line window. Since ADR-027 B8 `finalise` judges through the gate
    // too (the ramp findings carry their numbers), so the old checker is named nowhere in it.
    const gen = stripTsComments(readFileSync('lib/plan/ruleGeneration.ts', 'utf8'))
    const ladder = gen.slice(gen.indexOf('export function generateRulePlan('), gen.indexOf('function buildRulePlanOnce('))
    expect(ladder.length).toBeGreaterThan(1000)
    expect(ladder.match(/validatePlan\(/g) ?? []).toHaveLength(0)
    expect(ladder).toMatch(/const violations = judged\(plan\)/) // finalise's, for v.ramp: a crashed ramp check throws
    expect(ladder).toMatch(/const judged = \(plan: Plan\) => \{\s*return judgeForConstruction\(plan, input, 'generateRulePlan'\)/)
    // The throw-on-unverified now lives in the gate's one owner, shared with composePlanWithFoundation (ADR-027 B8).
    const gate = stripTsComments(readFileSync('lib/engine/gate.ts', 'utf8'))
    expect(gate).toMatch(/export function judgeForConstruction[\s\S]*?vs\.find\(v => v\.unverified && \(!readsOnly \|\| readsOnly\.includes\(v\.code\)\)\)\s*if \(broken\) throw/)
    expect(ladder).toMatch(/const breachesIntensity = \(plan: Plan\) =>\s*judged\(plan\)/)
    expect(ladder).toMatch(/const errorCount = \(plan: Plan\) =>\s*judged\(plan\)/)
  })

  it('the tier values in the contract are the tier values in the code', () => {
    // B4x: one owner in L3; `ruleEngine.ts` re-exports it.
    expect(ENGINE).toMatch(/export type \{ Tier \} from '@\/lib\/engine\/planner\/tier'/)
    const m = /export type Tier = ([^\n]+)/.exec(readFileSync('lib/engine/planner/tier.ts', 'utf8'))
    expect(m, 'the Tier type moved').not.toBeNull()
    for (const t of ['free', 'trial', 'paid']) {
      expect(m![1], `Tier no longer includes '${t}'`).toContain(t)
      expect(CONTRACT).toContain(`'${t}'`)
    }
  })

  it('the catalogue is still a DEFAULT ARGUMENT, which the contract calls a constraint', () => {
    // The moment someone wires it properly, the contract's versioning warning is stale
    // and should be deleted rather than left to mislead.
    expect(ENGINE).toMatch(/catalogue:\s*SessionCatalogueRow\[\]\s*=\s*V1_SESSION_CATALOGUE/)
    expect(CONTRACT).toContain('a default argument, and that is a constraint')
  })

  /**
   * ENGINE-ENTRY-01 (2026-10-15) — 18 → 7, and the READER of this count was itself
   * part of the problem.
   *
   * 🔴 THE OLD PATTERN WAS `from '@/lib/plan/([a-zA-Z]+)'`, WHICH IS THREE BUGS IN
   * ONE REGEX, and they are the reason a sibling claim in the same contract rotted
   * for weeks with a gate sitting next to it:
   *
   *   1. it matches `@/lib/plan/` only, so **`@/lib/coaching/*` is invisible** —
   *      and 9 of `adjust-plan`'s 14 engine imports are exactly that;
   *   2. `[a-zA-Z]+` cannot match a nested path like
   *      `@/lib/coaching/diff/sessionDiff`, nor a name with a digit or underscore;
   *   3. it only ever read generate-plan, so the contract's *"`adjust-plan` ten"*
   *      had **no arm at all** — and the real figure is **14**.
   *
   * **A number in a doc drifts; a number a script checks does not** — but only if the
   * script can see it. Both routes are counted now, by one shared reader.
   */
  const engineModules = (file: string): Set<string> => {
    const src = readFileSync(file, 'utf8')
      // A path inside a comment is prose, not an import.
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n').map(l => l.replace(/\/\/.*$/, '')).join('\n')
    const mods = new Set(
      Array.from(src.matchAll(/from\s+['"]@\/lib\/(plan|coaching)\/([A-Za-z0-9_\-/.]+)['"]/g))
        .map(m => `${m[1]}/${m[2]}`),
    )
    // 🔴 FOURTH HOLE IN THE SAME REGEX, FOUND BY ADJUST-ENGINE-ENTRY-01: the
    // pattern requires `@/lib/plan/`, so `from '@/lib/plan'` — the BARREL,
    // `lib/plan.ts` — was invisible. adjust-plan reached `getCurrentWeekIndex`
    // and `savePlanForUser` through it the whole time, so the figure this gate
    // protects was short by one module. Same class as the `@/lib/coaching/` hole
    // this reader was rewritten to close, one character further along.
    //
    // ⚠️ IT IS COUNTED SEPARATELY, NOT FOLDED IN, because the barrel is NOT pure
    // engine: `lib/plan.ts` imports `@supabase/supabase-js` and sits outside
    // `enginePurity`'s glob (which covers `lib/plan/**`, not `lib/plan.ts`). It
    // re-exports engine leaves AND owns persistence, so calling it an engine
    // module would be as wrong as ignoring it. Both counts are reported.
    for (const m of Array.from(src.matchAll(/from\s+['"]@\/lib\/(plan|coaching)['"]/g))) {
      mods.add(`${m[1]} (barrel)`)
    }
    return mods
  }

  /** The count the contract quotes: direct engine modules, excluding the barrel. */
  const directModules = (file: string): Set<string> =>
    new Set(Array.from(engineModules(file)).filter(m => !m.endsWith('(barrel)')))

  /**
   * 🔴 EVERY symbol a file takes through the door, from EVERY import statement naming it.
   *
   * ⚠️ IT WAS `.exec()` IN BOTH ARMS BELOW AND THAT PINNED THE FIRST STATEMENT ONLY — found by
   * code review, falsified live: a SECOND `import { runEngine, composePlanWithFoundation } from
   * '@/lib/engine'` added to `confirm-adjustment` left both suites green. **Second instance of
   * *a boundary is only as tight as what it meters*, one layer in from the first:** yesterday the
   * door had no pin at all, and the pin I wrote to close that read one line of it. ESM permits
   * any number of import statements from one specifier and `tsc` does not mind, so the exhaustive
   * `toEqual` was exhaustive about a statement rather than about the route.
   *
   * Returns null when the file names the door nowhere, so the callers can keep failing loudly
   * rather than vacuously — an arm that matches nothing passes.
   */
  const doorSymbols = (src: string): string[] | null => {
    const stmts = Array.from(src.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*['"]@\/lib\/engine['"]/g))
    if (stmts.length === 0) return null
    return stmts
      .flatMap(m => m[1].split(','))
      .map(x => x.trim().replace(/^type\s+/, ''))
      .filter(Boolean)
      .sort()
  }

  /**
   * 🥇 "Does this file import this exact module specifier?" — ONE reader, three callers.
   *
   * ⚠️ IT TAKES ALREADY-STRIPPED SOURCE, which is the whole point. A raw `toContain` is wrong
   * in BOTH directions and code review found exactly that: a comment naming the old engine path
   * fails a negative arm on correct code, and a comment naming the new owner satisfies a positive
   * arm after the real import has been deleted (`HOOK-RGBA-COMMENTS-01`).
   *
   * ⚠️ AND IT IS QUOTE-AGNOSTIC, because a double-quoted specifier is the same import.
   *
   * 🔑 WRITTEN ONCE because the THIRD identical copy is where this repo has paid before —
   * `DELOAD-OWNER-01` (five copies of one expression in one file), `OPS-AI-OWNER-01` (fourteen
   * hand-written copies of one POST). `doorSymbols` above was hoisted for the same reason the day
   * before, after its `.exec()` hole turned out to be in two arms rather than one.
   */
  const importsModule = (src: string, mod: string): boolean =>
    new RegExp(`from\\s*['"]${mod.replace(/\//g, '\\/')}['"]`).test(src)

  it('🥇 generate-plan reaches the engine ONLY through the index — B7\'s exit, for one route', () => {
    /**
     * 🥇 **18 → 8 → 4 → 3 → 2 → 1 → ZERO, and the last step is the one that changes the KIND of
     * claim this arm makes.** ADR-027 B7's exit reads *"the app, website and scripts all call the
     * API; there are no direct engine imports (gated)"*. For `app/api/generate-plan` — the engine's
     * flagship caller — that is now true and this is the gate.
     *
     * 📐 The ladder, each step its own brick: `ENGINE-ENTRY-01` 18 → 8 · `ENGINE-ENRICH-ENTRY-01`
     * 8 → 4 · `ENGINE-AI-LAYER-01` 4 → 3 · `ADR027-B7-ENGINE-INDEX` 3 → 2 (the door) ·
     * `ENGINE-TIER-GATE-PLACEMENT-01` 2 → 1 (tier policy left the engine) ·
     * `ENGINE-DB-REACH-STRUCTURAL-01` 1 → 0 (the activity-log read left it).
     *
     * 🔑 **AND THE LAST TWO ARE THE SAME SHAPE: neither moved the route, both moved a module that
     * was never engine.** The residual was always the route's own non-engine concerns — tier policy
     * and a database read — sitting inside `lib/plan/` and `lib/coaching/` because of where their
     * files were, not because of what they did. **The route did not get cleaner; the engine did.**
     *
     * ⚠️ WHAT THIS DOES NOT CLAIM. One route of 32 with engine imports. The index is still
     * imported as a BARREL here and `engineConsumerSurface` counts it as one; zero means zero DEEP
     * imports, which is the thing that becomes public API on extraction.
     */
    const mods = directModules('app/api/generate-plan/route.ts')
    expect(
      mods.size,
      `generate-plan imports ${mods.size} engine modules, not 0 — B7's exit for this route is ZERO. ` +
      `Found: ${Array.from(mods).sort().join(', ')}`,
    /**
     * ✅ AND IT FELL AGAIN ON 2026-12-03 (`ENGINE-TIER-GATE-PLACEMENT-01`): `plan/canUseFeature`
     * was TIER POLICY inside the engine — `canUseFeature`, `isFeatureAllowed`,
     * `canGenerateDistance` all take a `UserTier` and decide what it buys, which ADR-003 puts at
     * the route boundary. It is `lib/featureAccess.ts` now, outside the engine, so it stops being
     * engine surface without the route losing a capability. 🔑 **The routes still call the same
     * functions; they simply no longer reach into the engine to find them.**
     */
    ).toBe(0)
    expect(CONTRACT).toContain('it imports **none**')
    // The route must reach the engine through the INDEX, never back through a file inside it.
    const src = readFileSync('app/api/generate-plan/route.ts', 'utf8')
    expect(src, "generate-plan must reach the engine through `@/lib/engine`, the declared API")
      .toContain("from '@/lib/engine'")
    expect(src, 'a direct import of `@/lib/plan/engine` bypasses the index B7 step 2 built')
      .not.toContain("from '@/lib/plan/engine'")

    // Not just the count — the SHAPE. The L1-L5 entry plus the two the contract assigns to the
    // caller outright. A fourth engine module sneaking back in would keep the count at 3 only by
    // displacing one of these.
    //
    // 🔴 THIS ARM SAID EIGHT UNTIL 2026-11-30 (`ENGINE-ENRICH-ENTRY-01`), AND IT IS THE ARM
    // THAT MEASURED THE MOVE: five of the eight (`plan/enrich`, `plan/enrichAttribution`,
    // `plan/enrichRepair`, `plan/enrichServerSave`, `plan/freeIntro`) now sit behind
    // `plan/enrichEntry`. They are still the CALLER's by contract — § *What this contract
    // does NOT cover* is unchanged — but the route no longer sequences them.
    // 🔴 AND IT IS NO LONGER A DEEP MODULE EITHER, FOR THE SAME REASON L6'S DOOR STOPPED BEING ONE
    // (`ADR027-B7-ENGINE-INDEX`, 2026-12-03). The L1-L5 entry is reached through `@/lib/engine`,
    // the declared API, so `plan/engine` leaves the deep set.
    //
    // ⚠️ AND IT DOES **NOT** "ARRIVE AS A BARREL" HERE, WHICH IS WHAT THIS COMMENT CLAIMED UNTIL
    // CODE REVIEW MEASURED IT. This file's barrel pattern is `@/lib/(plan|coaching)` only (line
    // ~164), so `@/lib/engine` matches neither half of its accounting: the route's barrel set is
    // EMPTY, and the door leaves the ledger rather than moving within it. `engineConsumerSurface`
    // is the gate that counts `@/lib/engine` as a barrel. **Two gates, two populations, and the
    // convenient sentence was true of the other one.**
    //
    // The arm that
    // matters is not "is this module in the deep set" but "does the route reach the entry, and
    // through the door it is supposed to" — asserted above by specifier, and here by the symbols,
    // because a count is satisfied by an unused import and a specifier by a type-only one.
    for (const sym of ['runEngine', 'evaluateCheckpoint', 'isBaseBuildPlan']) {
      expect(src, `the route must reach ${sym} through the index`).toMatch(
        new RegExp(`import\\s*\\{[^}]*\\b${sym}\\b[^}]*\\}\\s*from\\s*'@/lib/engine'`),
      )
    }
    // 🔴 L6's DOOR IS NO LONGER AN ENGINE MODULE (`ENGINE-AI-LAYER-01`, 2026-11-30): `enrichEntry`
    // moved to `lib/ai/` with the three modules that actually call Anthropic, so the route still
    // imports it — it just is not engine surface any more. That is the whole point of the move,
    // and it is why this count fell 4 → 3 without the route losing a capability.
    expect(mods, "L6's entry has LEFT the engine — it is lib/ai now, not engine surface")
      .not.toContain('plan/enrichEntry')
    //
    // 🔴 AND THE POSITIVE CLAIM HAD TO COME BACK, BECAUSE INVERTING IT LOST IT (code review,
    // 2026-11-30). This read `toContain('plan/enrichEntry')` until the AI layer moved; replacing
    // it with the `not.toContain` above left **nothing asserting the route still goes through
    // L6's door at all**. Falsified end-to-end: pointing the route's import at `@/lib/ai/enrich`
    // — bypassing the door the previous brick existed to create — kept all 11 arms green.
    //
    // ⚠️ It is a SOURCE assertion rather than a `mods` membership check, and it has to be:
    // `engineModules()` matches `@/lib/(plan|coaching)/…` only, so no `lib/ai/…` key can ever
    // appear in that set. **An `ai/*` entry in a `mods` loop asserts nothing** — which is what my
    // first cut of the forbidden list below did.
    const routeSrc = readFileSync('app/api/generate-plan/route.ts', 'utf8')
    expect(routeSrc, "the route must still reach enrichment through L6's door")
      .toContain("from '@/lib/ai/enrichEntry'")
    for (const bypass of ['@/lib/ai/enrich\'', '@/lib/ai/freeIntro', '@/lib/ai/enrichMaintenance']) {
      expect(routeSrc, `the route must not import ${bypass} directly — that bypasses the entry`)
        .not.toContain(`from '${bypass}`)
    }
    /**
     * 🔴 THIS LOOP IS EMPTY NOW, WHICH WOULD MAKE IT VACUOUS — so it is replaced rather than left.
     * It used to pin the modules that were *the caller's and must stay*: `plan/canUseFeature`
     * (tier policy) and `coaching/weeklyActualLoad` (the activity-log read the base-build
     * checkpoint needs). Both were right that the CONCERN is the caller's, and both have now left
     * the engine instead — `lib/featureAccess.ts` and `lib/supabase/fetchWeeklyLoad.ts` — so there
     * is nothing engine-side to pin. **An empty `for` over an empty list asserts nothing and
     * passes**, which this repo records as equal to having no check, so the assertion below is the
     * positive form: the route still DOES both things, through modules outside the engine.
     */
    for (const m of ['@/lib/featureAccess', '@/lib/supabase/fetchWeeklyLoad']) {
      expect(routeSrc, `the route must still reach ${m} — the concern is the caller's, and it kept it`)
        .toContain(`from '${m}'`)
    }

    // ⚠️ AND THE FIVE MUST NOT COME BACK. A count of 3 is also satisfied by a route that imports
    // `plan/enrich` directly and drops `plan/canUseFeature` — the displacement the comment above
    // warns about, asserted rather than described.
    //
    // ⚠️ `plan/*` KEYS ONLY. My first cut added `'ai/enrich'` and `'ai/freeIntro'` here, and
    // `engineModules()` cannot produce an `ai/…` key at all — so both entries were unreachable by
    // construction while the comment claimed they were asserted. That is a gate aimed at an
    // impossible failure mode; the `lib/ai` bypasses are checked on the route's SOURCE above.
    for (const m of ['plan/enrich', 'plan/enrichAttribution', 'plan/enrichRepair',
                     'plan/enrichServerSave', 'plan/freeIntro']) {
      expect(mods, `${m} belongs behind the L6 entry, not in the route`).not.toContain(m)
    }
  })

  it('🥇 adjust-plan reaches the engine ONLY through the index — B7\'s exit, for the second route', () => {
    /**
     * 📐 **THE LADDER: 10 → 14 → 5 → 6 → 4 → 3 → 2 → ZERO**, and the first two steps are
     * the claim being CORRECTED rather than the route changing: it said ten and nothing read it at
     * all — 9 of the 14 were `@/lib/coaching/*`, invisible to the reader written to protect the
     * number beside it. Then `ADJUST-ENGINE-ENTRY-01` 14 → 5 · `ADJUST-LEDGER-DUPLICATE-01` 5 → 6
     * (a module DECLARED rather than absorbed) · `ADR027-B7-PROMPTS-OUT` 6 → 4 ·
     * `ENGINE-TIER-GATE-PLACEMENT-01` 4 → 3 · `ENGINE-DB-REACH-WEEKLYLOAD-OUT` 3 → 2 ·
     * `ADR027-B7-LEDGER-OUT` 2 → 0 (the ledger adapter left, and the door became the index).
     *
     * 🔑 **FOUR OF THOSE STEPS MOVED NO CODE IN THIS ROUTE.** Each time a module that was never
     * engine stopped living inside the engine: two prompt builders, tier policy, the activity-log
     * read, and now the ledger adapter. **The route did not get cleaner; the engine did.**
     *
     * 🔴 **AND THIS ARM USED TO BE A COUNT, WHICH IS WHY THE LAST STEP HAD TO ARGUE WITH IT.**
     * `docs/contracts/engine.md` assigned `adjustmentLedger` to the CALLER the day it was written,
     * and warned in the same breath that moving it to *"a module this counter does not read
     * (`lib/ops/*`, `lib/supabase/*`)"* would keep the headline lower and is *"precisely the
     * behaviour the count exists to prevent"*. **That objection is about a COUNT.** A count of two
     * can be flattered by relocation; `toBe(0)` plus the positive-form arm below — which names
     * `@/lib/supabase/adjustmentLedger` and fails if the route stops reaching it — cannot. The
     * relocation is visible rather than hidden, which is what the warning actually asked for.
     *
     * ⚠️ WHAT THIS DOES NOT CLAIM. Two routes of 31 with engine imports. The index is imported
     * as a BARREL here and `engineConsumerSurface` counts it as one; zero means zero DEEP imports,
     * which is the thing that becomes public API on extraction. The `@/lib/plan` barrel is still
     * imported too — for persistence only now, pinned by the next arm.
     */
    const mods = directModules('app/api/adjust-plan/route.ts')
    expect(
      mods.size,
      `adjust-plan imports ${mods.size} engine modules, not 0 — B7's exit for this route is ZERO. ` +
      `Found: ${Array.from(mods).sort().join(', ')}`,
    ).toBe(0)
    expect(CONTRACT).toContain('`adjust-plan` imports **none**')

    // The route must reach the engine through the INDEX, never back through a file inside it.
    const adjustSrc = readFileSync('app/api/adjust-plan/route.ts', 'utf8')
    expect(adjustSrc, 'adjust-plan must import the engine from `@/lib/engine`, the declared API')
      .toContain("from '@/lib/engine'")

    /**
     * 🥇 THE POSITIVE FORM, FOR EVERY CONCERN THAT LEFT THE ENGINE RATHER THAN THE ROUTE.
     * An arm that only asserts ABSENCE cannot tell a module that moved from a capability that was
     * dropped — and the `for` loop this replaced had run out of entries entirely, which asserts
     * nothing and passes (`ENGINE-DB-REACH-WEEKLYLOAD-OUT`, code review). Each path below is a
     * thing the route must still DO, from outside the engine.
     */
    for (const m of ['@/lib/featureAccess', '@/lib/supabase/fetchWeeklyLoad',
                     '@/lib/supabase/adjustmentLedger']) {
      expect(adjustSrc, `adjust-plan must still reach ${m} — it kept the concern, not the location`)
        .toContain(`from '${m}'`)
    }

    /**
     * 🔴 AND THE SYMBOLS THROUGH THE DOOR, EXHAUSTIVELY — BECAUSE THE FIRST CUT OF THIS ARM
     * DROPPED EVERY SYMBOL PIN THIS ROUTE HAD (code review, 2026-12-04).
     *
     * The arm this replaced pinned the BARREL's symbol set with `toEqual`, so engine surface could
     * not re-enter the route unseen. Turning the count into a boundary moved the route's engine
     * reach to `@/lib/engine` and left that import pinned by **nothing**: falsified by adding
     * `generateRulePlan, validatePlan` to it — both suites stayed green. **`toBe(0)` counts DEEP
     * imports, and the door is not one**, so without this the door is an unmetered opening.
     *
     * ⚠️ EXHAUSTIVE (`toEqual`), not "must contain", and the asymmetry with `generate-plan`'s arm
     * above is deliberate rather than an oversight: that one asserts the three entry points are
     * PRESENT, which cannot see a fourth symbol joining. Stated here because a declared asymmetry
     * is a decision and an undeclared one is a hole. `validatePlan` is the live example — the index
     * forbids exporting it, so a route importing it from the door would fail `engineIndex`'s own
     * arm; `generateRulePlan` is not exported either. The risk this pins is a symbol the index DOES
     * export being taken by a route that has no business with it.
     */
    const door = doorSymbols(adjustSrc)
    expect(door, 'no `from \'@/lib/engine\'` import found — an arm that matches nothing passes ' +
      'vacuously, which is the hole this replaced').not.toBeNull()
    expect(
      door!,
      'adjust-plan takes a new symbol from the engine\'s door. Three are the adjustment entry ' +
      '(`ADJUST-ENGINE-ENTRY-01`, reached through `adapt` since ADR027-B4B-ADAPT); `getCurrentWeekN` is ADR-016 read-model API and scopes three ' +
      'of this route\'s own queries. Anything else is engine surface entering the route through ' +
      'the door while the DEEP count stays at zero.',
      // EASE-TRIMS-BEGINNER-HOLD-01 (2026-12-29): the runner's moves and own date are read here, and a rest day
      // that can no longer be taken is retired here, because both are reads and writes of rows.
    ).toEqual(['SESSION_OVERRIDE_COLUMNS', 'acceptAiSummary', 'adapt', 'changesSessions', 'findWeekByN', 'getCurrentWeekN', 'resolveAsOf', 'restDayGone'])

    // And never back through a file inside the engine.
    for (const bypass of ['@/lib/coaching/adjustmentEngine', '@/lib/plan/engine',
                          '@/lib/plan/weekResolution']) {
      expect(adjustSrc, `a direct import of ${bypass} bypasses the index B7 step 2 built`)
        .not.toContain(`from '${bypass}'`)
    }
  })

  it('🥇 confirm- and revert-adjustment reach the engine ONLY through the index — B7\'s exit, for two more', () => {
    /**
     * 🥇 **`ADR027-B7-ADJUST-DAYS-API`, 2026-12-04 — the FIFTH and SIXTH routes to reach B7's exit,
     * and the first ruling in four where the module was GENUINELY ENGINE and therefore stayed put.**
     * ⚠️ Both ordinals were wrong in this docstring's first draft and disagreed with the ADR and
     * the contracts; code review counted them. The six, in order: `generate-plan`, `adjust-plan`,
     * `push/send-weekly-report`, `strava/link-activity`, and these two.
     * `fetchWeeklyLoad` was a database read, the tier gates were route policy and
     * `getInternalBaseUrl` was the app's own hostname; each LEFT. `applyAdjustmentDays` owns
     * *"write an adjustment's sessions back into the plan week"*, refuses a malformed row rather
     * than guessing, and was filed from a coaching-correctness defect — so it was PUBLISHED.
     *
     * 📐 **AND THE COHORT SCRIPT'S "ONE RULING AWAY" IS ONE RULING, TWO IMPORTS.** Both routes also
     * deep-imported `findWeekByN`, which had been an index export since the day before and simply
     * had not been repointed — `npm run engine:step4` counts outstanding RULINGS, not imports, and
     * a repoint needs no ruling. Worth stating because the two numbers read alike in that report.
     *
     * ⚠️ WHAT THIS DOES NOT CLAIM. `@/lib/plan` — the persistence barrel — is still imported by
     * both for `readPlanJson`, which § B7 decision 4 rules correct in as many words. Zero means
     * zero DEEP imports, which is what becomes public API on extraction.
     */
    for (const route of ['app/api/confirm-adjustment/route.ts',
                         'app/api/revert-adjustment/route.ts']) {
      const mods = directModules(route)
      expect(
        mods.size,
        `${route} imports ${mods.size} engine modules, not 0 — B7's exit for this route is ZERO. ` +
        `Found: ${Array.from(mods).sort().join(', ')}`,
      ).toBe(0)

      // ⚠️ STRIPPED AND QUOTE-AGNOSTIC, for the reason the arm below records: a raw `toContain`
      // is wrong in both directions, and code review found exactly that in its first cut.
      const src = stripTsComments(readFileSync(route, 'utf8'))
      const door = doorSymbols(src)
      expect(door, `${route} must reach the engine through the index`).not.toBeNull()

      // 🥇 THE DOOR IS PINNED EXHAUSTIVELY, because a boundary is only as tight as what it
      // meters. `toBe(0)` counts DEEP imports and the index is not one, so without this the
      // route's whole engine reach would be metered by nothing — the regression code review
      // found in `ADR027-B7-LEDGER-OUT` the hour after I wrote it.
      expect(
        door!,
        `${route} takes a different set through the door. Each addition is engine surface ` +
        'entering the route while the DEEP count stays at zero.',
      // ADR027-B4B-ADAPT: the week lookup and splice moved behind `proposal_answered`. Confirm also reads the
      // runner's moves and own date (EASE-TRIMS-BEGINNER-HOLD-01) and hands both to `adapt`, which decides.
      ).toEqual(route.includes('confirm-') ? ['SESSION_OVERRIDE_COLUMNS', 'adapt', 'resolveAsOf'] : ['adapt'])

      // The persistence barrel stays, and must: ADR-027 § B7 decision 4 keeps the writer in the app.
      expect(importsModule(src, '@/lib/plan'),
        `${route} stopped reading the plan through the persistence barrel`).toBe(true)

      for (const bypass of ['@/lib/coaching/applyAdjustmentDays', '@/lib/plan/weekResolution']) {
        expect(importsModule(src, bypass),
          `a direct import of ${bypass} bypasses the index B7 step 2 built`).toBe(false)
      }
    }
  })

  it('🥇 two routes left the engine\'s surface WITHOUT a door — they never needed one', () => {
    /**
     * 🥇 **ADR027-B7-BASEURL-OUT, and this is a THIRD shape of progress, not a third flip.**
     * `generate-plan` and `adjust-plan` reached zero DEEP imports while still importing the index,
     * because they genuinely use the engine. These two reached zero by importing **nothing at
     * all**: each took exactly one symbol, `getInternalBaseUrl`, from `lib/analysis/autoAnalyse.ts`
     * — a fourteen-line read of `process.env` returning the app's own hostname, which is
     * infrastructure and was inside `ENGINE_DIRS` purely because of the file it sat in.
     *
     * 🔑 **SO THE COHORT SCRIPT WAS RIGHT ABOUT THE BLOCKER AND WRONG ABOUT THE WORK.**
     * `npm run engine:step4` named `lib/coaching/autoAnalyse` (now `lib/analysis/`) as the only one-away blocker shared
     * by two routes, and the module is 498 lines reading three tables. The brick that cleared it
     * moved fourteen of those lines. **Measure the SYMBOLS a route takes, not the size of the
     * module it takes them from** — a one-symbol dependency on a large module is the cheapest
     * flip there is, and the per-module count cannot see the difference.
     *
     * ⚠️ WHAT THIS DOES NOT CLAIM. The three table reads inside `autoAnalyse` are
     * untouched and `ENGINE-DB-REACH-STRUCTURAL-01` still tracks them; `health/ingest` still
     * imports the module for `autoMatchAndAnalyse` and `noteRunUnmatched`. Nothing here says the
     * engine got smaller — it says two routes stopped being counted as its consumers, correctly.
     */
    for (const route of ['app/api/push/send-weekly-report/route.ts',
                         'app/api/strava/link-activity/route.ts']) {
      const mods = engineModules(route)
      expect(
        mods.size,
        `${route} imports ${mods.size} engine module(s), barrel included, and should import NONE. ` +
        `Found: ${Array.from(mods).sort().join(', ')}`,
      ).toBe(0)

      // ⚠️ A ZERO ON ITS OWN IS NOT A CHECK — a route that stopped calling the base at all
      // would also score zero. The positive form names where the symbol must now come from, so
      // deleting the call, or moving the owner back inside the engine, both go red.
      // ⚠️ STRIPPED, AND QUOTE-AGNOSTIC, BECAUSE A RAW `toContain` IS WRONG IN BOTH
      // DIRECTIONS — `HOOK-RGBA-COMMENTS-01`, found by code review in the arm below the
      // reader that already strips for this exact reason. A comment naming the old engine
      // path fails the negative arms on correct code, and a comment naming the new one
      // satisfies the positive arm after the real import is deleted.
      const src = stripTsComments(readFileSync(route, 'utf8'))
      const imports = (m: string) => importsModule(src, m)

      expect(imports('@/lib/internalBaseUrl'),
        `${route} must take the server→server base from its owner outside the engine`).toBe(true)
      expect(imports('@/lib/analysis/autoAnalyse'),
        `${route} still names the engine path the base moved OUT of`).toBe(false)
      // And it must not reach the index either: these routes need no engine API.
      expect(imports('@/lib/engine'),
        `${route} imports the engine index, which it has no use for`).toBe(false)
    }
  })

  it('🥇 race-readiness reaches the engine ONLY through the index — B7\'s exit, the eighth route', () => {
    /**
     * 🥇 **`ADR027-B7-COMPLETION-TYPE-API`, 2026-12-04 — the EIGHTH route past B7's exit, and
     * the brick the PREVIOUS one promoted.** `completionVerification` leaving the engine took this
     * route from two deep modules to one, which is how it entered the one-away cohort; this clears
     * the one that was left.
     *
     * 🔑 **PUBLISHED, not moved, and the module's own header is the argument.**
     * `lib/coaching/completionSessionType.ts` is 50 lines with one export and has never had a
     * non-test importer other than this route. `AI-COMPLETION-COLUMN-01` ruled that a completion's
     * session type *"is not a column and should not become one: it lives in the plan JSON, where the
     * engine put it"*, and that `coachingSessionType` stays the single owner of what the type IS
     * (INV-CLASS — never a label substring, which the enricher rewrites, D-17). So the join walks
     * `plan.weeks[n].sessions[day]`, which is plan-schema traversal. **Moving it to the app would
     * push plan-JSON addressing OUT of the engine — the opposite of what B7 is for.**
     *
     * ⚠️ WHAT THIS DOES NOT CLAIM. The defect behind that module is not re-fixed here and
     * nothing about it changed: both `phase-summary` and `race-readiness` once selected a
     * `session_type` column that has never existed, Supabase answered with an error both
     * destructured away, and a `?? []` turned the failure into *"completed nothing"* — which
     * `phase-summary` then divided to report **0%** to the model. This brick moves one import line.
     */
    const route = 'app/api/race-readiness/route.ts'

    const mods = directModules(route)
    expect(
      mods.size,
      `${route} imports ${mods.size} engine modules deeply, not 0 — B7's exit for this route is ` +
      `ZERO. Found: ${Array.from(mods).sort().join(', ')}`,
    ).toBe(0)

    const src = stripTsComments(readFileSync(route, 'utf8'))
    const door = doorSymbols(src)
    expect(door, `${route} must reach the engine through the index`).not.toBeNull()

    // 🥇 PINNED EXHAUSTIVELY, via the shared `matchAll` reader — `.exec()` here would read
    // only the first import statement, which is the regression code review falsified in two arms
    // of this file on 2026-12-04. A boundary is only as tight as what it meters.
    expect(
      door!,
      `${route} takes a different set through the door. ONE symbol is the whole of its engine ` +
      'reach; each addition is engine surface entering the route while the DEEP count stays at zero.',
    ).toEqual(['withSessionType'])

    // The persistence barrel stays, and must (§ B7 decision 4).
    expect(importsModule(src, '@/lib/plan'),
      `${route} stopped reading the plan through the persistence barrel`).toBe(true)

    // ⚠️ AND THE PREDICATE THE LAST BRICK MOVED MUST STILL BE CALLED FROM ITS NEW OWNER.
    // A route that stopped filtering bare stubs would pass every arm above — ADR-011 § 3 is a
    // separate obligation from the import count, and this route is one of its four surfaces.
    const imports = (m: string) => importsModule(src, m)
    expect(imports('@/lib/supabase/completionVerification'),
      `${route} must still filter bare stubs — ADR-011 § 3`).toBe(true)

    for (const bypass of ['@/lib/coaching/completionSessionType', '@/lib/plan/sessionRole',
                          '@/lib/coaching/completionVerification']) {
      expect(imports(bypass),
        `a direct import of ${bypass} bypasses the index B7 step 2 built, or names a path that moved`).toBe(false)
    }
  })

  it('🥇 phase-summary reaches no engine module — a FOURTH shape, not a repeat of the third', () => {
    /**
     * 🥇 **`ADR027-B7-COMPLETION-VERIFY-OUT`, 2026-12-04 — the seventh route to reach B7's exit,
     * and the shape is different again, which is worth pinning rather than filing under the last one.**
     *
     * The three shapes so far: `generate-plan` and `adjust-plan` reached zero DEEP imports while
     * still importing the index, because they use the engine. `push/send-weekly-report` and
     * `strava/link-activity` reached zero engine modules of ANY kind, barrel included, because they
     * never needed one. **This route is neither.** It takes no index import and never will — it
     * asks the engine for nothing — but it keeps the `@/lib/plan` persistence barrel for
     * `readPlanJson`, which § B7 decision 4 rules correct. So the honest claim is ZERO DEEP and NO
     * DOOR, with the barrel named, and `engineModules` is asserted EXACTLY rather than at zero.
     *
     * 🔑 **The blocker was engine surface by DIRECTORY and by nothing else.**
     * `completionVerification` is 77 lines of predicate over one table's column shape; its doctrine
     * is ADR-011 § 3's read boundary, not `CoachingPrinciples.md`; it has no principle, no config
     * constant and no invariant, because it prescribes nothing; and nothing inside the engine ever
     * imported it. All four consumers were `app/api` routes taking the same single symbol.
     *
     * ⚠️ WHAT THIS DOES NOT CLAIM. The other three consumers are NOT flipped — measured
     * AFTER the move: `daily-coach-note` keeps 5 deep modules, `weekly-report` 6,
     * `race-readiness` 1. ⚠️ **The first draft of this comment gave 6 and 7, which are the
     * PRE-move figures**, while the baseline JSON and the build-log beside it both said 6→5 and
     * 7→6 — code review measured it. No gate can compare a comment with a fixture. This brick
     * flipped one route and shortened three lists, which is what a blocker with four importers and
     * one one-away route is worth.
     */
    const route = 'app/api/phase-summary/route.ts'

    const deep = directModules(route)
    expect(
      deep.size,
      `${route} imports ${deep.size} engine modules deeply, not 0. Found: ${Array.from(deep).sort().join(', ')}`,
    ).toBe(0)

    // Exactly the barrel, nothing else. `toBe(0)` would be the WRONG assertion: this route
    // legitimately keeps one, and an exact-equal is what catches the barrel being DROPPED — one
    // of this arm's five mutations, and a zero could not have caught it.
    //
    // ⚠️ IT DOES **NOT** CATCH THE INDEX APPEARING, WHICH IS WHAT THIS COMMENT CLAIMED UNTIL
    // CODE REVIEW FALSIFIED IT — and the correction is already written ~300 lines above, by an
    // earlier review of the same file. `engineModules`' barrel pattern is `@/lib/(plan|coaching)`
    // only, so `@/lib/engine` matches neither half of its accounting and the set stays exactly
    // `['plan (barrel)']` with the index imported. **The load-bearing arm for that case is the
    // `imports('@/lib/engine')` one below**, which the old comment gave no credit to — so a tidy-up
    // reading this would have deleted the only arm that works.
    const all = engineModules(route)
    expect(
      Array.from(all).sort(),
      `${route}'s engine reach, barrel included`,
    ).toEqual(['plan (barrel)'])

    // ⚠️ A ZERO ON ITS OWN IS NOT A CHECK — a route that stopped filtering completions
    // altogether would also score zero, and that is the ADR-011 § 3 regression, not progress.
    // Stripped and quote-agnostic for the reason the arms above record.
    const src = stripTsComments(readFileSync(route, 'utf8'))
    const imports = (m: string) => importsModule(src, m)

    expect(imports('@/lib/supabase/completionVerification'),
      `${route} must still filter bare stubs, from the owner's new home — ADR-011 § 3`).toBe(true)
    expect(imports('@/lib/coaching/completionVerification'),
      `${route} still names the engine path the predicate moved OUT of`).toBe(false)
    expect(imports('@/lib/engine'),
      `${route} imports the engine index, which it has no use for`).toBe(false)
  })

  it('🔴 and the BARREL is counted too, so it cannot grow back invisibly', () => {
    // The hole this reader had until 2026-10-15. `getCurrentWeekIndex` is engine
    // and `savePlanForUser` is persistence, and both arrive through one import
    // the old pattern could not see. Pinned so a THIRD symbol cannot join them
    // without this going red — which is how `adjust-plan` would quietly reacquire
    // engine surface while the headline count stayed at six (five until 2026-11-10).
    const all = engineModules('app/api/adjust-plan/route.ts')
    // ✅ THREE UNTIL 2026-12-04, AND ONE NOW — the two deep imports left the engine
    // (`ADR027-B7-LEDGER-OUT`) and the barrel is all that remains. 🔑 **Which makes this arm
    // STRONGER, not redundant:** the symbol set below is persistence-only, so ANY engine symbol
    // appearing in it is a violation by definition rather than a judgement call.
    expect(all.size, `with the barrel: ${Array.from(all).sort().join(', ')}`).toBe(1)
    expect(all).toContain('plan (barrel)')
    expect(CONTRACT).toContain('one counting the `@/lib/plan` barrel')

    // ⚠️ AND THE SYMBOLS, NOT JUST THE MODULE — the first cut of this arm counted
    // modules and its own comment claimed it stopped a third symbol joining. It
    // did not: a third name added to the SAME import statement leaves the count at
    // six. That is the `a-plausible-name-is-not-a-running-check` class, caught by
    // trying to falsify the claim rather than by reading it.
    const route = readFileSync('app/api/adjust-plan/route.ts', 'utf8')
    const barrel = /import\s*\{([^}]*)\}\s*from\s*'@\/lib\/plan'/.exec(route)
    expect(barrel, 'no `from \'@/lib/plan\'` import found — an arm that matches ' +
      'nothing passes vacuously, which is the hole it replaced').not.toBeNull()
    const symbols = barrel![1].split(',').map(x => x.trim()).filter(Boolean).sort()
    expect(
      symbols,
      'adjust-plan reaches a new symbol through the `@/lib/plan` barrel. This list is ' +
      'PERSISTENCE ONLY since 2026-12-04, so anything joining it is engine surface ' +
      're-entering the route past the index — take it from `@/lib/engine` instead, or ' +
      'rule that it belongs to the caller and move the module out of the engine.',
      // PLANS-SINGLE-NOT-MAYBE-01 (2026-10-16): `readPlanJson` joins as the READ twin of
      // `savePlanForUser` — persistence, the caller's, not engine surface.
      // ✅ `getCurrentWeekN` LEFT THIS LIST on 2026-12-04 (`ADR027-B7-LEDGER-OUT`) and nothing
      //    about the route's behaviour changed: it is ADR-016 read-model API, an index export since
      //    `ADR027-B7-READ-MODEL-API` the day before, and it came through the barrel only because
      //    `lib/plan.ts` re-exports the leaf. ⚠️ The barrel kept the necessity argument alive one
      //    day too long — the symbol was engine, so the honest home was the door, not a NECESSITY
      //    note beside a persistence import.
    ).toEqual(['readPlanJson', 'savePlanForUser', 'saveWasRefused'])

    // generate-plan reaches the ENGINE through `lib/plan/engine.ts` only. Since
    // BROWSER-PLAN-WRITES-01 (2026-12-06) its enrichment backstop saves through the one
    // writer, so the barrel is back in the route for PERSISTENCE, and for that alone:
    // the same rule as adjust-plan above, held by symbol.
    const gen = readFileSync('app/api/generate-plan/route.ts', 'utf8')
    const genBarrel = Array.from(gen.matchAll(/import\s*\{([^}]*)\}\s*from\s*'@\/lib\/plan'/g))
    expect(genBarrel.length, 'one barrel import, or none').toBeLessThanOrEqual(1)
    const genSymbols = genBarrel.flatMap(m => m[1].split(',').map(x => x.trim()).filter(Boolean)).sort()
    expect(genSymbols, 'generate-plan takes only the writer from the barrel').toEqual(['savePlanForUser'])
  })

  it('the entry point is real, callable, and the route does not bypass it', () => {
    // A count can be satisfied by an unused import. This asserts the engine is
    // actually on the path: the route calls it, and it is a function.
    expect(typeof runEngine).toBe('function')
    const route = readFileSync('app/api/generate-plan/route.ts', 'utf8')
    expect(route).toMatch(/runEngine\(\{/)

    // Same for the adaptive engine's door (ADJUST-ENGINE-ENTRY-01), reached through `adapt` since ADR027-B4B-ADAPT.
    expect(typeof runAdjustmentEngine).toBe('function')
    const adjust = readFileSync('app/api/adjust-plan/route.ts', 'utf8')
    expect(adjust).toMatch(/adapt\(\{ kind: 'adjustment_check', request: \{/)
  })
})
