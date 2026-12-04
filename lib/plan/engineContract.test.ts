import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { generateRulePlan } from './ruleEngine'
import { isDesignedRefusal, DESIGNED_REFUSAL_ERROR_NAMES } from './designedRefusal'
import { runEngine } from './engine'
import { runAdjustmentEngine } from '@/lib/coaching/adjustmentEngine'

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
const ENGINE = readFileSync('lib/plan/ruleEngine.ts', 'utf8')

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
    // The contract's most load-bearing claim: these FOUR are the engine working, and a
    // service must not map them to 500. A fifth added in code and not here would be
    // invisible to whoever writes the HTTP layer.
    expect(DESIGNED_REFUSAL_ERROR_NAMES.length).toBe(4)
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
    expect(ENGINE, 'applyVdotDiscount no longer reads the wall clock — update the contract')
      .toMatch(/applyVdotDiscount\([^)]*new Date\(\)/)
    expect(CONTRACT).toContain('NOT a pure function of its arguments')
  })

  it('the tier values in the contract are the tier values in the code', () => {
    const m = /export type Tier = ([^\n]+)/.exec(ENGINE)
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

  it('adjust-plan imports TWO engine modules, and the contract says so', () => {
    // 🔴 This claim said TEN, then FOURTEEN, then FIVE (ADJUST-ENGINE-ENTRY-01), then SIX
    // (ADJUST-LEDGER-DUPLICATE-01), then FOUR on 2026-12-01, then THREE on 2026-12-03 when tier
    // policy left the engine, and it is **TWO** since 2026-12-04 — `coaching/weeklyActualLoad`
    // left for `lib/supabase/` (`ENGINE-DB-REACH-STRUCTURAL-01`). ⚠️ **The last three steps moved
    // no code in this route: each time a module that was never engine stopped living inside it.**
    // It said ten and nothing
    // read it at all: 9 of the 14 were `@/lib/coaching/*`, invisible to the reader written to
    // protect the claim beside it.
    //
    // ✅ SIX → FOUR BY RELOCATION, WHICH IS THE ONE WAY A MOVE LOWERS THIS NUMBER
    // (`ADR027-B7-PROMPTS-OUT`). `coaching/prompts/planAdjustment` and
    // `coaching/prompts/athleteContext` moved to `lib/ai/prompts/`, and this counter reads
    // ENGINE directories, so it no longer sees them. They were already assigned to the CALLER
    // by the contract's own table; the assignment stopped being a declaration and became
    // structural. ⚠️ The route still imports both — nothing about the HTTP path changed.
    //
    // ⚠️ `coaching/adjustmentLedger` IS DECLARED, NOT ABSORBED (ADJUST-LEDGER-DUPLICATE-01).
    // `duplicateOf` decides whether the route WRITES a ledger row — persistence, which the
    // engine holds no opinion about — so it is the CALLER's by the same rule the two prompt
    // builders were held to. The alternative was to put it in a module this counter does not
    // read (`lib/ops/*`, `lib/supabase/*`), keeping the headline lower; that is precisely the
    // behaviour the count exists to prevent, and this arm going red is it working.
    const mods = directModules('app/api/adjust-plan/route.ts')
    expect(
      mods.size,
      `adjust-plan imports ${mods.size} engine modules, not 2 — update the contract. ` +
      `Found: ${Array.from(mods).sort().join(', ')}`,
    ).toBe(2)
    // ⚠️ `two`, not `four`: this pin read the stale sentence and passed, which is the shape the
    //    contract paragraph itself documents. Changed in the same commit as the doc.
    expect(CONTRACT).toContain('`adjust-plan` two')

    // Not just the count — the SHAPE. One door, plus the three the contract
    // assigns to the caller. A fifth engine module creeping back would hold the
    // count at 4 only by displacing one of these.
    expect(mods, 'the entry point itself must be imported').toContain('coaching/adjustmentEngine')
    // `plan/canUseFeature` left the engine on 2026-12-03 (`ENGINE-TIER-GATE-PLACEMENT-01`) and
    // `coaching/weeklyActualLoad` on 2026-12-04 (`ENGINE-DB-REACH-STRUCTURAL-01`) — in both cases
    // the CONCERN stayed the caller's and the MODULE stopped being engine, so neither is a missing
    // assertion here. What is left engine-side is the ledger.
    for (const m of ['coaching/adjustmentLedger']) {
      expect(mods, `${m} is the CALLER's and must stay in the route`).toContain(m)
    }
    // And the positive form for the two that left, so their departure cannot quietly become their
    // absence: the route must still DO both things, through modules outside the engine.
    const adjustSrc = readFileSync('app/api/adjust-plan/route.ts', 'utf8')
    for (const m of ['@/lib/featureAccess', '@/lib/supabase/fetchWeeklyLoad']) {
      expect(adjustSrc, `adjust-plan must still reach ${m} — it kept the concern, not the location`)
        .toContain(`from '${m}'`)
    }
  })

  it('🔴 and the BARREL is counted too, so it cannot grow back invisibly', () => {
    // The hole this reader had until 2026-10-15. `getCurrentWeekIndex` is engine
    // and `savePlanForUser` is persistence, and both arrive through one import
    // the old pattern could not see. Pinned so a THIRD symbol cannot join them
    // without this going red — which is how `adjust-plan` would quietly reacquire
    // engine surface while the headline count stayed at six (five until 2026-11-10).
    const all = engineModules('app/api/adjust-plan/route.ts')
    expect(all.size, `with the barrel: ${Array.from(all).sort().join(', ')}`).toBe(3)
    expect(all).toContain('plan (barrel)')
    expect(CONTRACT).toContain('three counting the `@/lib/plan` barrel')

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
      'adjust-plan reaches a new symbol through the `@/lib/plan` barrel. Decide which ' +
      'it is: `getCurrentWeekN` is engine and is here out of NECESSITY (it scopes ' +
      'the route\'s own queries); `savePlanForUser` is persistence and belongs to the ' +
      'caller. Anything else is engine surface re-entering the route while the headline ' +
      'count stays at five.',
      // PLANS-SINGLE-NOT-MAYBE-01 (2026-10-16): `readPlanJson` joins as the READ twin of
      // `savePlanForUser` — persistence, the caller's, not engine surface.
      // ADJUST-WEEK-COORD-01 (2026-11-21): `getCurrentWeekN` REPLACES `getCurrentWeekIndex`, same
      // necessity: the position + 1 it was used for keyed the adjustment on the wrong week.
    ).toEqual(['getCurrentWeekN', 'readPlanJson', 'savePlanForUser'])

    // generate-plan has none, and that is a FACT about it rather than an
    // accident: it reaches the engine through `lib/plan/engine.ts` only.
    expect(engineModules('app/api/generate-plan/route.ts')).not.toContain('plan (barrel)')
  })

  it('the entry point is real, callable, and the route does not bypass it', () => {
    // A count can be satisfied by an unused import. This asserts the engine is
    // actually on the path: the route calls it, and it is a function.
    expect(typeof runEngine).toBe('function')
    const route = readFileSync('app/api/generate-plan/route.ts', 'utf8')
    expect(route).toMatch(/runEngine\(\{/)

    // Same for the adaptive engine's door (ADJUST-ENGINE-ENTRY-01).
    expect(typeof runAdjustmentEngine).toBe('function')
    const adjust = readFileSync('app/api/adjust-plan/route.ts', 'utf8')
    expect(adjust).toMatch(/runAdjustmentEngine\(\{/)
  })
})
